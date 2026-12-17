# frozen_string_literal: true

require 'action_dispatch'

module I18nProofreading
  # Runs on every request to (1) flip key-marking on for the duration of the
  # request when a proofreader has the tool switched on, and (2) inject the widget
  # into HTML responses so the host needs no layout changes. Text a script will
  # render later is unmarked on the way out (see #unmark). All are strictly
  # gated by I18nProofreading.available?, so nothing happens in a disabled environment.
  class Middleware
    COOKIE = 'i18n_proofreading'

    # A JSON response, and a JSON block inside a page (a widget's config, say).
    JSON_TYPE = %r{\Aapplication/(?:[\w.+-]+\+)?json\b}i
    JSON_BLOCK = %r{<script\b[^>]*\btype=["']application/(?:[\w.+-]+\+)?json["'][^>]*>.*?</script>}mi

    def initialize(app)
      @app = app
    end

    def call(env)
      request = ActionDispatch::Request.new(env)
      available = I18nProofreading.available?(request)

      # "?i18n_proofreading=true|false" is a one-shot command, not a sticky URL state:
      # set the cookie and redirect to the same URL without the parameter. That
      # keeps the cookie the single source of truth (so the pill's reload can turn
      # suggest mode off) and stops the parameter from lingering in the address bar.
      if available && request.get? && !(desired = toggle_override(request)).nil?
        return toggle_redirect(request, desired)
      end

      marking = available && cookie_on?(request)
      env[PageScope::MARKING] = marking
      Marking.enabled = marking && PageScope.enabled?(request)

      status, headers, body = @app.call(env)
      status, headers, body = unmark(status, headers, body) if Marking.enabled?

      if available && PageScope.enabled?(request) && I18nProofreading.config.auto_inject &&
         html?(headers) && !request.xhr?
        status, headers, body = inject(status, headers, body, marking, csp_nonce(request))
      end

      [status, headers, body]
    ensure
      Marking.enabled = false
    end

    private

    def cookie_on?(request)
      !request.cookies[COOKIE].to_s.empty?
    end

    def toggle_redirect(request, desired)
      headers = persist_choice({ 'Content-Type' => 'text/html', 'Location' => url_without_toggle(request) }, desired)
      [303, headers, []]
    end

    def url_without_toggle(request)
      query = Rack::Utils.parse_query(request.query_string)
      query.delete(I18nProofreading.config.toggle_param)
      built = Rack::Utils.build_query(query)
      built.empty? ? request.path : "#{request.path}?#{built}"
    end

    # The request's CSP nonce, so the injected scripts run under a nonce-based
    # Content-Security-Policy. Reads the value Rails memoizes on the env, which is
    # the same nonce the CSP header uses. nil when the app sets no nonce.
    def csp_nonce(request)
      request.content_security_policy_nonce
    rescue StandardError
      nil
    end

    # Not request.params: Rails memoizes those on the env, and a controller's
    # param_encoding only applies if they are first read after routing.
    def toggle_override(request)
      query = Rack::Utils.parse_query(request.query_string)
      param = I18nProofreading.config.toggle_param
      return nil unless query.key?(param)

      %w[1 true on yes].include?(Array(query[param]).last.to_s.strip.downcase)
    end

    def persist_choice(headers, desired)
      headers = headers.dup
      cookie = if desired
                 "#{COOKIE}=1; path=/; SameSite=Lax"
               else
                 "#{COOKIE}=; path=/; max-age=0; SameSite=Lax"
               end
      key = header_key(headers, 'set-cookie') || 'set-cookie'
      existing = headers[key]
      headers[key] = case existing
                     when nil then cookie
                     when Array then existing + [cookie]
                     else "#{existing}\n#{cookie}"
                     end
      headers
    end

    def header_key(headers, name)
      headers.key?(name) ? name : headers.keys.find { |k| k.to_s.casecmp?(name) }
    end

    def html?(headers)
      content_type(headers).to_s.include?('text/html')
    end

    # The locale the page was actually rendered in, read from its `<html lang>`
    # attribute. Auto-injection runs after the controller action, so I18n.locale
    # may already have been reset from whatever the request used — the rendered
    # `lang` is the reliable record of the page's language. Falls back to the
    # ambient locale when the page declares none.
    def page_locale(html)
      lang = html[/<html[^>]*\blang=["']([^"']+)["']/i, 1]
      (lang && normalize_locale(lang)) || I18n.locale
    end

    # Map an HTML lang value ("es", "pt-BR") to a locale the app actually offers,
    # trying the value as-is, its underscore form, then its language subtag. nil
    # if none match, so the caller can fall back rather than emit an unknown one.
    def normalize_locale(lang)
      available = I18n.available_locales.map(&:to_s)
      [lang, lang.tr('-', '_'), lang.split(/[-_]/).first].uniq.find { |c| available.include?(c) }&.to_sym
    end

    # The widget strips markers from the page as it loads, and never sees text a
    # script puts there afterwards. So strings that travel as JSON lose their
    # marker here: they cannot be clicked to suggest, but they read as written.
    def unmark(status, headers, body)
      json = content_type(headers).to_s.match?(JSON_TYPE)
      return [status, headers, body] unless (json || html?(headers)) && body.respond_to?(:each)

      text = +''.b
      body.each { |part| text << part.to_s.b }
      body.close if body.respond_to?(:close)
      text.force_encoding(Encoding::UTF_8)
      return [status, headers, [text]] unless text.valid_encoding? && text.include?(Marking::LEFT)

      text = json ? Marking.strip(text) : text.gsub(JSON_BLOCK) { |block| Marking.strip(block) }
      length = header_key(headers, 'content-length')
      headers = headers.merge(length => text.bytesize.to_s) if length
      [status, headers, [text]]
    end

    def content_type(headers)
      headers['Content-Type'] || headers['content-type']
    end

    def inject(status, headers, body, marking, nonce)
      html = +''
      body.each { |part| html << part.to_s }
      body.close if body.respond_to?(:close)

      snippet = Widget.snippet(
        endpoint: I18nProofreading.config.suggestions_endpoint,
        locale: page_locale(html),
        active: marking,
        nonce: nonce
      )
      html = html.include?('</body>') ? html.sub('</body>', "#{snippet}</body>") : html + snippet

      headers = headers.dup
      headers['Content-Length'] = html.bytesize.to_s if headers.key?('Content-Length') || headers.key?('content-length')

      [status, headers, [html]]
    end
  end
end
