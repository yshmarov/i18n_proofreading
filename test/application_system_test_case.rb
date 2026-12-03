# frozen_string_literal: true

require 'test_helper'
require 'capybara/rails'
require 'capybara/minitest'
require 'capybara/selenium/driver'

# Capybara 3.40 sends "*" as the origin when resetting Chrome.
# Chrome requires a URL, so clear storage for the test server's origin.
module ClearStorageForServerOrigin
  def execute_cdp(cmd, **params)
    if cmd == 'Storage.clearDataForOrigin' && params[:origin] == '*'
      server = Capybara.current_session.server
      return unless server

      params = params.merge(origin: server.base_url)
    end
    super
  end
end
Capybara::Selenium::Driver::ChromeDriver.prepend(ClearStorageForServerOrigin)

class ApplicationSystemTestCase < ActionDispatch::SystemTestCase
  driven_by :selenium, using: :headless_chrome, screen_size: [1400, 900]
end
