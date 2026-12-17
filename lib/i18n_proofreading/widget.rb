# frozen_string_literal: true

require 'json'
require 'digest'

module I18nProofreading
  # Serves the self-contained browser widget. The JavaScript is plain ES (no
  # framework, no build step) and styles itself inline, so it drops into any Rails
  # app regardless of its CSS or JS setup. It is served by the engine's own
  # controller (see WidgetsController) rather than through an asset pipeline, to
  # avoid any dependency on the host's asset setup.
  module Widget
    # Lives under lib/ (not app/assets/), so a host that runs an asset
    # pipeline never ingests it: Rails auto-registers every engine's
    # app/assets/* directory, which would put this file in the host's asset
    # namespace as a bare "widget.js" and into its precompiled output.
    SOURCE = File.expand_path('widget.js', __dir__).freeze
    DASHBOARD_SOURCE = File.expand_path('dashboard.js', __dir__).freeze
    DASHBOARD_STYLESHEET_SOURCE = File.expand_path('dashboard.css', __dir__).freeze

    # Right-to-left scripts, so the popover renders mirrored for those locales.
    # Matched on the language subtag, so region variants ("ar-EG") count too.
    RTL_LANGUAGES = %w[ar arc ckb dv fa ha he ks ku ps sd ug ur yi].freeze

    class << self
      def javascript
        @javascript ||= File.read(SOURCE)
      end

      def dashboard_javascript
        @dashboard_javascript ||= File.read(DASHBOARD_SOURCE)
      end

      def dashboard_stylesheet
        @dashboard_stylesheet ||= File.read(DASHBOARD_STYLESHEET_SOURCE)
      end

      # Content fingerprint for the cache-busting script URL: a changed file is
      # a changed URL, so no browser can ever run stale widget code — Safari
      # has been caught ignoring must-revalidate on same-URL scripts.
      def fingerprint
        @fingerprint ||= Digest::MD5.hexdigest(javascript)
      end

      def dashboard_fingerprint
        @dashboard_fingerprint ||= Digest::MD5.hexdigest(dashboard_javascript)
      end

      def dashboard_stylesheet_fingerprint
        @dashboard_stylesheet_fingerprint ||= Digest::MD5.hexdigest(dashboard_stylesheet)
      end

      # The two <script> tags to place before </body>.
      #
      # The config rides in a `type="application/json"` block: it is *data*, not
      # code, so the browser never executes it and Turbo never tries to re-run it
      # on a soft visit — which means it needs no CSP nonce and, crucially, the
      # widget can re-read the *current* page's config after every Turbo render
      # instead of being stuck with whatever the last full load evaluated. A
      # page without the block is a page the tool is off for, and the widget
      # switches itself off there.
      #
      # The code is a same-origin `src` script served by the engine — NOT
      # inlined. Under a nonce-based CSP, Turbo Drive body swaps re-run body
      # scripts against the *original* page's CSP header, so a fresh inline
      # nonce gets refused; a same-origin src is covered by `'self'` on every
      # visit. `nonce:` is still stamped for hosts whose script-src has no
      # 'self'; pass nil when the app has no nonce.
      def snippet(endpoint:, locale:, active:, nonce: nil)
        config = {
          endpoint: endpoint,
          locale: locale.to_s,
          active: active ? true : false,
          showPill: show_pill,
          pillLabel: I18nProofreading.config.pill_label,
          toggleParam: I18nProofreading.config.toggle_param,
          labels: labels(locale),
          rtl: rtl?(locale)
        }
        # Escape "</" so a value can't close the <script> block early.
        json = config.to_json.gsub('</', '<\/')
        nonce_attr = nonce ? %( nonce="#{nonce}") : ''
        src = "#{I18nProofreading.config.mount_path.chomp('/')}/widget.js?v=#{fingerprint}"

        # In suggest mode the page carries ⟦key⟧ markers that the widget strips
        # on load. A `defer` script runs *after* the browser paints, so the
        # markers would flash; drop `defer` when markers are present so this
        # end-of-body src script runs before paint. Normal pages keep `defer` —
        # there is nothing to strip, and a blocking script would only cost
        # render time. (Soft Turbo visits are handled in the widget's
        # `turbo:before-render` hook, which strips the incoming body first.)
        defer = active ? '' : ' defer'

        %(<script type="application/json" data-i18n-proofreading-config>#{json}</script>) +
          %(<script src="#{src}"#{defer}#{nonce_attr} data-i18n-proofreading-widget></script>)
      end

      private

      # true, false, or "auto": the widget then shows the pill only on a page
      # without a host toggle link, decided in the browser on every render.
      def show_pill
        setting = I18nProofreading.config.show_pill
        return 'auto' if setting.to_s == 'auto'

        setting ? true : false
      end

      # Every user-facing string in the widget, resolved through Rails I18n so the
      # popover matches the locale the page was rendered in. The locale is passed
      # explicitly (not read from I18n.locale) because auto-injection runs in
      # middleware *after* the controller action, by which point an
      # `around_action { I18n.with_locale(...) }` has reset the ambient locale
      # back to the default. Each lookup carries an English default, so the widget
      # stays fully worded even for a locale the gem ships no translation for.
      def labels(locale)
        {
          pill: t(locale, :pill, 'Improve translation'),
          pillActive: t(locale, :pill_active, 'Stop suggesting (Esc)'),
          title: t(locale, :title, 'Suggest a translation fix'),
          currentText: t(locale, :current_text, 'Current text'),
          suggestedText: t(locale, :suggested_text, 'Suggested text'),
          comment: t(locale, :comment, 'Comment'),
          commentPlaceholder: t(locale, :comment_placeholder, 'Optional note for the developer'),
          priorTitle: t(locale, :prior_title, 'Already suggested (pending)'),
          cancel: t(locale, :cancel, 'Cancel'),
          save: t(locale, :save, 'Send suggestion'),
          errorBlank: t(locale, :error_blank, 'Please enter a suggestion.'),
          errorSave: t(locale, :error_save, 'Could not save the suggestion.')
        }
      end

      # Resolve under the given locale, tolerating one the app doesn't list in
      # available_locales (enforce_available_locales would otherwise raise) — the
      # English default still applies.
      def t(locale, key, default)
        I18n.t(key, scope: :i18n_proofreading, locale: locale, default: default)
      rescue I18n::InvalidLocale
        default
      end

      def rtl?(locale)
        RTL_LANGUAGES.include?(locale.to_s.downcase.split(/[-_]/).first)
      end
    end
  end
end
