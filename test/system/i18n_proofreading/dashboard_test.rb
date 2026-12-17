# frozen_string_literal: true

require 'application_system_test_case'

module I18nProofreading
  # The dashboard in a browser: dashboard.js drawing the queue from its JSON.
  class DashboardSystemTest < ApplicationSystemTestCase
    setup do
      I18nProofreading.config.authorize_admin = ->(_request) { true }
      @suggestion = create_suggestion(proposed_value: 'Hi there', old_value: 'Hello', comment: 'friendlier')
    end

    def create_suggestion(**attrs)
      Suggestion.create!({ translation_key: 'sample.greeting', locale: 'en', proposed_value: 'Hi' }.merge(attrs))
    end

    test 'opening and filtering happen in place, and Back walks through them' do
      create_suggestion(locale: 'fr', proposed_value: 'Salut')
      visit '/i18n_proofreading'
      page.execute_script('window.samePage = true')

      click_link 'Hi there'
      assert_selector '.detail-panel .new', text: 'Hi there'
      assert_selector '.detail-panel .old', text: 'Hello'
      assert_selector '.detail-panel .comment', text: 'friendlier'
      assert_selector '.record-row.active[aria-current]', text: 'Hi there'
      assert_current_path "/i18n_proofreading?suggestion_id=#{@suggestion.id}"

      select 'fr', from: 'locale'
      assert_no_selector '.record-row', text: 'Hi there'
      assert_selector '.record-row', text: 'Salut'
      assert_selector '.empty-state'
      assert_current_path '/i18n_proofreading?locale=fr'

      click_link(text: /Applied\s+0/)
      assert_selector '.record-list .empty'

      page.go_back
      assert_selector '.record-row', text: 'Salut'
      page.go_back
      assert_selector '.detail-panel .new', text: 'Hi there'
      assert page.evaluate_script('window.samePage'), 'the page was reloaded'
    end

    test 'the locale filter is there only when there is a locale to choose between' do
      visit '/i18n_proofreading'
      assert_selector '.record-row', text: 'Hi there'
      assert_selector '.filters', visible: :hidden
      assert_no_selector 'select'
      assert_no_selector '.filters'

      create_suggestion(locale: 'fr')
      visit '/i18n_proofreading'
      assert_selector '.filters label', text: 'Locale'
      assert_selector '.filters select option', text: 'All locales'
      assert_selector '.filters button', text: 'Filter'
    end

    test 'the dashboard has no way to change a suggestion' do
      visit "/i18n_proofreading?suggestion_id=#{@suggestion.id}"

      assert_selector '.detail-panel'
      assert_no_selector '.status-switch'
      assert_no_selector '.detail-panel button'
      assert_no_selector '.detail-panel form'
    end

    test 'a suggestion has a page of its own' do
      visit "/i18n_proofreading/suggestions/#{@suggestion.id}"

      assert_selector '.breadcrumb', text: "I18nProofreading / ##{@suggestion.id}"
      assert_selector '.detail-panel .new', text: 'Hi there'
      assert_selector '.detail-panel .badge.status-pending', text: 'Pending'
    end

    test 'the list picks up new suggestions without losing focus or the open one' do
      visit "/i18n_proofreading?suggestion_id=#{@suggestion.id}"
      assert_selector '.detail-panel'
      assert_selector '.record-row'
      page.execute_script("document.querySelector('.record-row').focus()")

      create_suggestion(proposed_value: 'Just arrived')
      page.execute_script("document.dispatchEvent(new Event('visibilitychange'))")

      assert_selector '.record-row', text: 'Just arrived'
      assert_selector '.detail-panel .new', text: 'Hi there'
      assert_equal @suggestion.id.to_s,
                   page.evaluate_script("document.activeElement.getAttribute('data-record-id')")
    end

    test 'what people submit is text, and nothing in it becomes markup' do
      hostile = create_suggestion(
        translation_key: '<i>key</i>', proposed_value: "<img src=x onerror=\"document.title='owned'\">",
        old_value: '<b>old</b>', comment: '<script>1</script>', author_label: '<b>Ada</b>',
        page_url: 'javascript:alert(1)'
      )
      visit "/i18n_proofreading?suggestion_id=#{hostile.id}"

      assert_selector '.detail-panel .new', text: '<img src=x'
      assert_selector '.detail-panel .old', text: '<b>old</b>'
      assert_selector '.detail-panel .comment', text: '<script>1</script>'
      assert_selector '.record-meta', text: '<b>Ada</b>'
      assert_no_selector '.detail-panel img'
      assert_no_selector '.detail-panel b'
      assert_no_selector 'a[href^="javascript"]'
      assert_equal 'I18nProofreading', page.title
    end

    test 'user text keeps dir=auto' do
      visit "/i18n_proofreading?suggestion_id=#{@suggestion.id}"

      assert_selector '.record-copy[dir="auto"]'
      assert_selector '.detail-panel .old[dir="auto"]'
      assert_selector '.detail-panel .new[dir="auto"]'
      assert_selector '.detail-panel .comment[dir="auto"]'
    end

    test 'a link to a suggestion that is gone shows the list' do
      visit '/i18n_proofreading?suggestion_id=0'

      assert_selector '.empty-state'
      assert_selector '.record-row', text: 'Hi there'
      assert_current_path '/i18n_proofreading'
    end

    # Turbo Drive restores a page from its cache already drawn, then runs the
    # body's scripts again.
    test 'running again on a page that is already drawn does not double it' do
      visit '/i18n_proofreading'
      assert_selector '.record-row', count: 1

      page.execute_script(<<~JS)
        var script = document.createElement('script');
        script.src = document.querySelector('script[src*="dashboard.js"]').src;
        document.body.appendChild(script);
        script.onload = function () { window.ranAgain = true; };
      JS
      assert page.evaluate_async_script(<<~JS)
        var done = arguments[0];
        setInterval(function () { if (window.ranAgain) done(true); }, 20);
      JS

      assert_selector '.dashboard-shell', count: 1
      assert_selector '.record-row', count: 1
    end
  end
end
