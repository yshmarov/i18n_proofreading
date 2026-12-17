# frozen_string_literal: true

module I18nProofreading
  module DashboardHelper
    # The labels dashboard.js renders with, from the engine's translations, so
    # the dashboard speaks the request's locale without a second copy of them.
    # Name in the config => translation key under `i18n_proofreading`, and its
    # default.
    STRINGS = {
      list: ['dashboard.suggestions', 'Suggestions'],
      current: ['dashboard.current_suggestion', 'Current suggestion'],
      locale: ['dashboard.locale', 'Locale'],
      filter: ['dashboard.filter', 'Filter'],
      all_locales: ['dashboard.all_locales', 'All locales'],
      empty: ['dashboard.empty', 'Nothing here yet.'],
      newer: ['dashboard.newer', '← Newer'],
      older: ['dashboard.older', 'Older →'],
      back: ['dashboard.back', '← All suggestions'],
      select: ['dashboard.select_suggestion', 'Select a suggestion'],
      select_hint: ['dashboard.select_suggestion_hint',
                    'Open a row to review the proposed wording beside the queue.'],
      from: ['dashboard.from', 'From'],
      page: ['dashboard.page', 'Page'],
      received: ['dashboard.received', 'Received'],
      current_value: ['dashboard.current', 'Current'],
      suggested: ['dashboard.suggested', 'Suggested']
    }.each_value(&:freeze).freeze

    # Everything dashboard.js needs to render one page: which page it is, where
    # the JSON lives, and the labels. No CSRF token: the dashboard only reads.
    def i18n_proofreading_dashboard_config(mode, **extra)
      mount = root_path.chomp('/')
      strings = STRINGS.transform_values { |(key, default)| t("i18n_proofreading.#{key}", default: default) }
      strings[:statuses] = I18nProofreading::Suggestion::STATUSES.index_with do |status|
        t("i18n_proofreading.statuses.#{status}", default: status.humanize)
      end

      {
        mode: mode,
        api: "#{mount}/dashboard",
        index_path: mount.presence || '/',
        locale: I18n.locale,
        strings: strings,
        **extra
      }
    end

    # The config as an inline JSON block, safe inside <script>: json_escape
    # turns <, > and & into \u escapes, so no value can close the tag early.
    def i18n_proofreading_dashboard_config_tag(config)
      tag.script(raw(json_escape(config.to_json)), type: 'application/json',
                                                   data: { i18n_proofreading_dashboard: '' })
    end
  end
end
