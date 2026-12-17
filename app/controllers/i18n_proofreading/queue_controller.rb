# frozen_string_literal: true

module I18nProofreading
  # The dashboard as JSON: every read it makes, for dashboard.js. Read-only, as
  # the dashboard always was: there is no write here, and the tool never edits
  # the host's locale files. Gated by config.authorize_admin.
  #
  # Inherits DashboardController, so a host's base_controller_class applies
  # here too.
  class QueueController < DashboardController
    PER_PAGE = 50

    before_action :set_suggestion, only: :show

    # GET dashboard/suggestions?status=&locale=&page=
    def index
      status = Suggestion::STATUSES.include?(params[:status]) ? params[:status] : 'pending'
      locale = params[:locale].presence
      page = params[:page].to_i.clamp(1, 1_000_000)
      scope = Suggestion.where(status: status)
      scope = scope.where(locale: locale) if locale
      rows = scope.newest_first.offset((page - 1) * PER_PAGE).limit(PER_PAGE + 1).to_a
      counts = Suggestion.group(:status).count

      render json: {
        status: status,
        counts: Suggestion::STATUSES.index_with { |name| counts.fetch(name, 0) },
        locales: Suggestion.distinct.pluck(:locale).compact.sort,
        page: page,
        more: rows.size > PER_PAGE,
        token: queue_token,
        suggestions: rows.first(PER_PAGE).map { |suggestion| row_json(suggestion) }
      }
    end

    # GET dashboard/suggestions/token — cheap: changes whenever the list would.
    def token
      render json: { token: queue_token }
    end

    # GET dashboard/suggestions/:id
    def show
      render json: { suggestion: suggestion_json(@suggestion) }
    end

    private

    def set_suggestion
      @suggestion = Suggestion.find_by(id: params[:id])
      render json: { errors: ['Not found'] }, status: :not_found unless @suggestion
    end

    # Changes with every new suggestion, and with any that is edited or removed.
    def queue_token
      [Suggestion.count, Suggestion.maximum(:updated_at)&.to_f].join('-')
    end

    # One row of the list.
    def row_json(suggestion)
      {
        id: suggestion.id,
        status: suggestion.status,
        translation_key: suggestion.translation_key,
        locale: suggestion.locale,
        excerpt: suggestion.proposed_value.truncate(110),
        author: suggestion.author_label.presence,
        created_at: suggestion.created_at.iso8601
      }
    end

    def suggestion_json(suggestion)
      {
        id: suggestion.id,
        status: suggestion.status,
        translation_key: suggestion.translation_key,
        locale: suggestion.locale,
        author: suggestion.author_label.presence || (suggestion.author_id.presence && "##{suggestion.author_id}"),
        page_url: suggestion.page_url.presence,
        created_at: suggestion.created_at.iso8601,
        old_value: suggestion.old_value.presence,
        proposed_value: suggestion.proposed_value,
        comment: suggestion.comment.presence
      }
    end
  end
end
