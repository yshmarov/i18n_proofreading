# frozen_string_literal: true

module I18nProofreading
  # The dashboard's pages. Each renders a shell — the host or gem layout, the
  # dashboard's assets and a config block — that dashboard.js fills from
  # QueueController, which does every read.
  class SuggestionsController < DashboardController
    # ?suggestion_id= selects one beside the list.
    def index; end

    # 404s here, before any JavaScript runs, for an id that is not there.
    def show
      @suggestion = Suggestion.find(params[:id])
    end
  end
end
