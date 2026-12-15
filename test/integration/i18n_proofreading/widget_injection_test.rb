# frozen_string_literal: true

require 'test_helper'

module I18nProofreading
  class WidgetInjectionTest < ActionDispatch::IntegrationTest
    test 'injects the widget into HTML responses when the tool is available' do
      get '/sample'

      assert_response :ok
      assert_includes response.body, 'data-i18n-proofreading-config'
      assert_includes response.body, 'data-i18n-proofreading-widget'
    end

    test 'does not emit key markers without the suggest-mode cookie' do
      get '/sample'

      assert_not_includes response.body, "#{Marking::LEFT}sample.greeting"
    end

    test 'emits key markers when the suggest-mode cookie is set' do
      get '/sample', headers: { 'HTTP_COOKIE' => 'i18n_proofreading=1' }

      assert_includes response.body, "#{Marking::LEFT}sample.greeting#{Marking::RIGHT}"
    end

    test 'never marks its own UI strings, even in suggest mode' do
      get '/sample', headers: { 'HTTP_COOKIE' => 'i18n_proofreading=1' }

      config = response.body[%r{data-i18n-proofreading-config>(.*?)</script>}m, 1]
      assert_includes config, '"labels":'
      assert_not_includes config, Marking::LEFT
      assert_not_includes config, 'i18n_proofreading.title'
    end

    test 'injects nothing when the tool is unavailable' do
      I18nProofreading.config.enabled = ->(_request) { false }

      get '/sample'

      assert_not_includes response.body, 'data-i18n-proofreading-widget'
    end

    test 'gates can read the session and signed cookies while a page is served' do
      seen = []
      I18nProofreading.config.enabled = lambda do |request|
        seen << [request.class, request.cookie_jar.signed[:missing], request.session[:missing]]
        true
      end

      get '/sample'

      assert_includes response.body, 'data-i18n-proofreading'
      assert_equal [[ActionDispatch::Request, nil, nil]], seen.uniq
    end

    test 'the toggle parameter still works when it is repeated or sits among nested ones' do
      get '/sample?filter[a]=1&i18n_proofreading=false&i18n_proofreading=true'

      assert_response :see_other
      assert_match(/i18n_proofreading=1/, response.headers['Set-Cookie'].to_s)
    end

    test 'turns suggest mode on via the toggle parameter, then redirects to the clean URL' do
      get '/sample', params: { i18n_proofreading: 'true' }

      assert_response :see_other
      assert_equal '/sample', response.location
      assert_equal '1', response.cookies['i18n_proofreading']
    end

    test 'turns suggest mode off via the toggle parameter, then redirects to the clean URL' do
      get '/sample', params: { i18n_proofreading: 'false' }, headers: { 'HTTP_COOKIE' => 'i18n_proofreading=1' }

      assert_response :see_other
      assert_equal '/sample', response.location
      assert_predicate response.cookies['i18n_proofreading'], :blank?
    end

    test 'injects localized UI labels into the config' do
      get '/sample'

      assert_includes response.body, '"labels":'
      assert_includes response.body, '"save":"Send suggestion"'
    end

    # "Suggest edits" did not say what the tool is for; the pill now uses the
    # same words as the documented menu-item label (`start`).
    test 'labels the pill with what it is for' do
      get '/sample'
      assert_includes response.body, '"pill":"Improve translation"'

      I18n.with_locale(:fr) { get '/sample' }
      assert_includes response.body, '"pill":"Améliorer la traduction"'
    end

    test 'follows the app locale for the widget labels using the shipped translations' do
      I18n.with_locale(:fr) { get '/sample' }

      assert_includes response.body, '"save":"Envoyer la suggestion"'
      assert_includes response.body, '"cancel":"Annuler"'
    end

    test "follows the page's rendered language even when the ambient locale was reset" do
      # The page renders in French while I18n.locale stays :en — the situation an
      # `around_action { I18n.with_locale(...) }` leaves the middleware in.
      get '/sample', params: { page_lang: 'fr' }

      assert_equal :en, I18n.locale
      assert_includes response.body, '"locale":"fr"'
      assert_includes response.body, '"save":"Envoyer la suggestion"'
    end

    test 'falls back to the ambient locale when the page language is not an available locale' do
      get '/sample', params: { page_lang: 'de' } # de is not in the dummy app's available_locales

      assert_includes response.body, '"locale":"en"'
      assert_includes response.body, '"save":"Send suggestion"'
    end

    test 'omits the pill from the injected config when show_pill is false' do
      I18nProofreading.config.show_pill = false

      get '/sample'

      assert_includes response.body, '"showPill":false'
    end

    test 'passes show_pill :auto to the widget, which decides per page' do
      I18nProofreading.config.show_pill = :auto

      get '/sample'

      assert_includes response.body, '"showPill":"auto"'
    end

    test 'references the widget code by fingerprinted same-origin src, not inline' do
      get '/sample'

      src = "/i18n_proofreading/widget.js?v=#{Widget.fingerprint}"
      assert_includes response.body,
                      %(<script src="#{src}" defer nonce="testnonce" data-i18n-proofreading-widget></script>)
      assert_not_includes response.body, '__i18nProofreadingLoaded' # no inlined code
    end

    test 'drops defer in suggest mode so the marker strip runs before first paint' do
      src = "/i18n_proofreading/widget.js?v=#{Widget.fingerprint}"

      # No markers on the page: the script defers, so it never blocks rendering.
      get '/sample'
      assert_match(/<script src="[^"]*widget\.js[^"]*" defer nonce=/, response.body)

      # ⟦key⟧ markers present: the script is eager (no defer), so it strips them
      # before the browser paints — no flash of raw keys. Still same-origin src
      # (Turbo + CSP safe) and still nonced.
      get '/sample', headers: { 'HTTP_COOKIE' => 'i18n_proofreading=1' }
      assert_includes response.body, "#{Marking::LEFT}sample.greeting#{Marking::RIGHT}"
      assert_includes response.body,
                      %(<script src="#{src}" nonce="testnonce" data-i18n-proofreading-widget></script>)
      assert_no_match(/widget\.js[^"]*" defer/, response.body)
    end

    test 'stamps the widget script with the CSP nonce, leaving the JSON config (data, not code) unstamped' do
      get '/sample'

      assert_match(/<script src="[^"]*widget\.js[^"]*" defer nonce="testnonce"/, response.body)
      assert_includes response.body, '<script type="application/json" data-i18n-proofreading-config>'
      assert_no_match(/data-i18n-proofreading-config[^>]*nonce=/, response.body)
    end
  end
end
