# frozen_string_literal: true

require 'test_helper'

module I18nProofreading
  # The dashboard's JSON: what dashboard.js reads.
  class QueueTest < ActionDispatch::IntegrationTest
    setup { I18nProofreading.config.authorize_admin = ->(_request) { true } }

    def create_suggestion(**attrs)
      Suggestion.create!({ translation_key: 'sample.greeting', locale: 'en', proposed_value: 'Hi' }.merge(attrs))
    end

    def queue(**params)
      get '/i18n_proofreading/dashboard/suggestions', params: params
      assert_response :ok
      response.parsed_body
    end

    def excerpts(**) = queue(**)['suggestions'].map { |row| row['excerpt'] }

    def token
      get '/i18n_proofreading/dashboard/suggestions/token'
      response.parsed_body['token']
    end

    # A host's uuid keys carry no order, so the list may not lean on ids.
    test 'the list is newest first by time, whatever the ids say' do
      newest = Suggestion.create!(locale: 'en', translation_key: 'a.b', proposed_value: 'newest')
      older = Suggestion.create!(locale: 'en', translation_key: 'a.b', proposed_value: 'older', created_at: 1.day.ago)

      assert_equal [newest, older], Suggestion.newest_first.to_a
    end

    test 'every endpoint is behind authorize_admin' do
      suggestion = create_suggestion
      I18nProofreading.config.authorize_admin = ->(_request) { false }

      ['/i18n_proofreading/dashboard/suggestions', '/i18n_proofreading/dashboard/suggestions/token',
       "/i18n_proofreading/dashboard/suggestions/#{suggestion.id}"].each do |url|
        get url
        assert_response :forbidden, url
      end
    end

    test 'lists pending suggestions with a count for every status' do
      create_suggestion(proposed_value: 'Pending wording', author_label: 'ada@example.com')
      create_suggestion(proposed_value: 'Applied wording', status: 'applied')

      data = queue

      assert_equal 'pending', data['status']
      assert_equal({ 'pending' => 1, 'applied' => 1, 'rejected' => 0 }, data['counts'])
      row = data['suggestions'].sole
      assert_equal ['Pending wording', 'sample.greeting', 'en', 'ada@example.com', 'pending'],
                   row.values_at('excerpt', 'translation_key', 'locale', 'author', 'status')
    end

    test 'switches to another status' do
      create_suggestion(proposed_value: 'Pending wording')
      create_suggestion(proposed_value: 'Applied wording', status: 'applied')

      assert_equal ['Applied wording'], excerpts(status: 'applied')
    end

    test 'filters by locale, and offers the locales there are' do
      create_suggestion(locale: 'en', proposed_value: 'English wording')
      create_suggestion(locale: 'fr', proposed_value: 'French wording')

      assert_equal ['French wording'], excerpts(status: 'pending', locale: 'fr')
      assert_equal %w[en fr], queue['locales']
    end

    test 'an unknown status or page falls back instead of failing' do
      create_suggestion

      assert_equal ['Hi'], excerpts(status: 'nope', page: '-3')
    end

    test 'a long proposal is cut to an excerpt' do
      create_suggestion(proposed_value: 'x' * 300)

      assert_equal 110, excerpts.sole.length
    end

    test 'pages through the queue' do
      51.times { |n| create_suggestion(proposed_value: "Wording #{n}") }

      assert_equal [50, true], [queue['suggestions'].size, queue['more']]
      assert_equal [['Wording 0'], false], [excerpts(page: 2), queue(page: 2)['more']]
    end

    test 'one suggestion comes with everything its panel shows' do
      suggestion = create_suggestion(old_value: 'Hello', proposed_value: 'Hi there', comment: 'friendlier',
                                     author_label: 'translator@example.test', page_url: 'http://example.com/x')

      get "/i18n_proofreading/dashboard/suggestions/#{suggestion.id}"

      data = response.parsed_body['suggestion']
      assert_equal ['Hello', 'Hi there', 'friendlier', 'translator@example.test', 'http://example.com/x'],
                   data.values_at('old_value', 'proposed_value', 'comment', 'author', 'page_url')
    end

    test 'a suggestion with no author label falls back to its author id' do
      suggestion = create_suggestion(author_id: '42')

      get "/i18n_proofreading/dashboard/suggestions/#{suggestion.id}"

      assert_equal '#42', response.parsed_body.dig('suggestion', 'author')
    end

    test 'an unknown id is a JSON 404' do
      get '/i18n_proofreading/dashboard/suggestions/0'

      assert_response :not_found
      assert_equal ['Not found'], response.parsed_body['errors']
    end

    test 'the token moves with anything the list shows' do
      suggestion = create_suggestion
      tokens = [token]
      create_suggestion
      tokens << token
      suggestion.update!(status: 'applied', updated_at: 1.minute.from_now)
      tokens << token
      suggestion.destroy!
      tokens << token

      assert_equal tokens.uniq, tokens
      assert_equal token, queue['token']
    end
  end
end
