# frozen_string_literal: true

require 'test_helper'

module I18nProofreading
  class DashboardTest < ActionDispatch::IntegrationTest
    def admin!
      I18nProofreading.config.authorize_admin = ->(_request) { true }
    end

    def create_suggestion(**attrs)
      Suggestion.create!(
        { translation_key: 'sample.greeting', locale: 'en', proposed_value: 'Hi' }.merge(attrs)
      )
    end

    test 'index is forbidden unless authorize_admin passes' do
      # Default in the test env is development-only, i.e. false here.
      get '/i18n_proofreading/'

      assert_response :forbidden
    end

    # The block dashboard.js reads, parsed.
    def dashboard_config
      JSON.parse(css_select('script[data-i18n-proofreading-dashboard]').first.text)
    end

    test 'the index is a shell that dashboard.js fills' do
      admin!
      create_suggestion(proposed_value: 'Only in the JSON')

      get '/i18n_proofreading/', params: { suggestion_id: 1, status: 'applied' }

      assert_response :ok
      assert_includes response.body, 'name="csp-nonce"'
      assert_includes response.body, 'href="/i18n_proofreading/dashboard.css?v='
      assert_not_includes response.body, '<style>'
      assert_includes response.body, '<title>I18nProofreading</title>'
      assert_includes response.body, '<h1>I18nProofreading</h1>'
      assert_select '#ip-inbox:empty'
      assert_select 'script[src^="/i18n_proofreading/dashboard.js?v="][nonce]'
      assert_equal 'index', dashboard_config['mode']
      assert_equal '/i18n_proofreading/dashboard', dashboard_config['api']
      assert_equal '/i18n_proofreading', dashboard_config['index_path']
      assert_equal 'Applied', dashboard_config.dig('strings', 'statuses', 'applied')
      assert_not_includes response.body, 'Only in the JSON'
    end

    test 'the dashboard only reads, so its config carries no CSRF token' do
      admin!

      get '/i18n_proofreading/'

      assert_not_includes dashboard_config.keys, 'csrf_token'
    end

    test 'a label cannot close the config block early' do
      admin!
      I18n.backend.eager_load! # or loading the files later would undo the override
      I18n.backend.store_translations(:en, i18n_proofreading: { dashboard: { empty: '</script><b>' } })

      get '/i18n_proofreading/'

      assert_equal '</script><b>', dashboard_config.dig('strings', 'empty')
      assert_not_includes response.body, '</script><b>'
    ensure
      I18n.reload!
    end

    test 'serves the dashboard script as a same-origin static asset' do
      get '/i18n_proofreading/dashboard.js'

      assert_response :ok
      assert_equal 'text/javascript', response.media_type
      assert_includes response.body, 'script[data-'
    end

    test 'dashboard can render inside a host admin layout' do
      admin!
      I18nProofreading.config.admin_layout = 'host_admin'

      get '/i18n_proofreading/'

      assert_response :ok
      assert_includes response.body, 'data-host-admin-layout="i18n-proofreading"'
      assert_includes response.body, '<h1>I18nProofreading</h1>'
      assert_select '#ip-inbox'
    end

    test 'serves the dashboard stylesheet as a same-origin static asset' do
      get '/i18n_proofreading/dashboard.css'

      assert_response :ok
      assert_equal 'text/css', response.media_type
      assert_includes response.body, '.tabs'
      assert_includes response.body, '.ip-show { min-height: 100vh; overflow: auto; }'
    end

    test 'one suggestion has a page of its own, and an unknown one is a 404' do
      admin!
      suggestion = create_suggestion

      get "/i18n_proofreading/suggestions/#{suggestion.id}"

      assert_response :ok
      assert_includes response.body, 'ip-show"'
      assert_equal 'show', dashboard_config['mode']
      assert_equal suggestion.id, dashboard_config['record_id']

      get '/i18n_proofreading/suggestions/0'

      assert_response :not_found
    end

    # The dashboard never writes to the host's locale files, so it deliberately
    # exposes no way to change or delete a suggestion — status is managed out of
    # band (console / a future apply feature).
    test 'does not route PATCH or DELETE for a suggestion' do
      admin!
      suggestion = create_suggestion

      patch "/i18n_proofreading/suggestions/#{suggestion.id}", params: { status: 'applied' }
      assert_response :not_found

      delete "/i18n_proofreading/suggestions/#{suggestion.id}"
      assert_response :not_found

      patch "/i18n_proofreading/dashboard/suggestions/#{suggestion.id}", params: { status: 'applied' }
      assert_response :not_found

      delete "/i18n_proofreading/dashboard/suggestions/#{suggestion.id}"
      assert_response :not_found

      assert_equal 'pending', suggestion.reload.status
    end
  end
end
