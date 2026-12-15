# frozen_string_literal: true

module I18nProofreading
  # Host-tunable settings. Everything has a safe default, so a fresh install works
  # with zero configuration in development; the hooks below let an app decide who
  # sees the tool and how suggestions are attributed.
  class Configuration
    # The gem's own dashboard layout. Compared against, so DashboardController
    # can tell "the host left this alone" from "the host chose this".
    DEFAULT_ADMIN_LAYOUT = 'i18n_proofreading/application'

    # Environments the tool is active in. It is never active anywhere else, so a
    # production deploy can't accidentally expose the key markers or the endpoint.
    attr_accessor :enabled_environments

    # Per-request gate, on top of the environment check. Return false to hide the
    # tool for this request. Receives the ActionDispatch::Request. Plug in an
    # admin check, a feature flag, an allowlist, etc.
    attr_accessor :enabled

    # Per-request gate for the triage dashboard, which is read-only — browse and
    # read suggestions; there is deliberately no update or destroy, since the
    # tool never writes to the host's locale files.
    # Independent of `enabled` and `enabled_environments`: the
    # widget is dev/staging-only, but a maintainer may want to triage from
    # production. Defaults to development only, so a fresh install never exposes
    # the dashboard until you wire it to your own admin check.
    attr_accessor :authorize_admin

    # Layout used by the triage dashboard. Override this to render it inside
    # your app's admin shell, e.g. "admin/application".
    attr_accessor :admin_layout

    # The controller the DASHBOARD inherits from, as a String so it resolves
    # lazily rather than at config time. Default: a plain
    # 'ActionController::Base', where `authorize_admin` is the only gate.
    #
    # Name the controller your own admin already inherits from and the dashboard
    # adopts that whole stack — layout, helpers, authentication, and any request
    # context your before_actions set up. `admin_layout` covers only the layout,
    # which leaves a host layout calling its own helpers to raise NameError under
    # the engine's isolated namespace.
    #
    # Only the dashboard uses it. The widget's endpoints stay on the engine's own
    # public controller, so an admin base controller here can never demand a
    # staff session from someone suggesting a translation.
    attr_accessor :base_controller_class

    # Resolve the current user for attribution (optional). Return an object
    # responding to #id, or nil. Receives the ActionDispatch::Request.
    attr_accessor :current_user

    # Turn a resolved user into a short label shown in the "already suggested"
    # list. Receives whatever #current_user returned.
    attr_accessor :author_label

    # The locales a suggestion may target. Used to validate submissions.
    attr_accessor :available_locales

    # Inject the widget into HTML responses automatically. Set false to place it
    # yourself with `<%= i18n_proofreading_tag %>` in your layout.
    attr_accessor :auto_inject

    # Default pages to off until a controller calls enable_i18n_proofreading.
    attr_accessor :controller_scoped

    # Where the engine is mounted. The widget posts suggestions to
    # "#{mount_path}/suggestions", so keep this in sync with the `mount` line in
    # your routes.
    attr_accessor :mount_path

    # Show the floating toggle pill. Set false to hide it and drive suggest mode
    # from your own link instead (see #toggle_param). Set :auto to hide it only
    # on pages that carry such a link, for a host whose menu is not on every
    # layout; the widget decides on each render.
    attr_accessor :show_pill

    # Text on the floating toggle pill. Leave nil to use the localized default
    # ("Improve translation", translated via the `i18n_proofreading.pill` I18n key).
    attr_accessor :pill_label

    # The query-string parameter that turns suggest mode on/off, so a host can
    # link to it from anywhere: "?i18n_proofreading=true" enables it, "false" exits.
    # The choice is remembered in a cookie, so the rest of the app stays in
    # suggest mode without the parameter.
    attr_accessor :toggle_param

    # Called with each saved suggestion — notify Slack, send an email, open a
    # ticket. Runs inline after save; keep it fast or hand off to a job.
    attr_accessor :on_submit

    # Per-IP throttle for the public submission endpoint, as keyword arguments
    # for Rails' rate limiter (Rails 7.2+; ignored on 7.1). Read once when the
    # controller loads — set it in an initializer. nil disables throttling.
    attr_accessor :rate_limit

    def initialize
      @enabled_environments = %w[development staging]
      @enabled = ->(_request) { true }
      @authorize_admin = ->(_request) { Rails.env.development? }
      @admin_layout = DEFAULT_ADMIN_LAYOUT
      @base_controller_class = 'ActionController::Base'
      @current_user = ->(_request) {}
      @author_label = ->(user) { user.respond_to?(:email) ? user.email : user&.to_s }
      @available_locales = -> { I18n.available_locales.map(&:to_s) }
      @auto_inject = true
      @controller_scoped = false
      @mount_path = '/i18n_proofreading'
      @show_pill = true
      @pill_label = nil
      @toggle_param = 'i18n_proofreading'
      @on_submit = ->(_suggestion) {}
      @rate_limit = { to: 30, within: 60 }
    end

    def environment_enabled?
      enabled_environments.map(&:to_s).include?(Rails.env.to_s)
    end

    def suggestions_endpoint
      "#{mount_path.chomp('/')}/suggestions"
    end
  end
end
