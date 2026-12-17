# frozen_string_literal: true

module I18nProofreading
  # Appends a "⟦namespace.key⟧" marker to each translated string so the widget can
  # map rendered text back to its i18n key. The marker is never shown to the user:
  # the widget strips every token out of the DOM on load and stashes the key on the
  # element. Marking is a per-request, per-thread toggle (see Middleware), so pages
  # stay clean unless a proofreader has switched the tool on.
  module Marking
    LEFT = '⟦'
    RIGHT = '⟧'

    # Skip format/lookup namespaces — marking these would corrupt number, date,
    # and currency formatting and interpolation strings. The tool's own
    # `i18n_proofreading.*` strings are skipped too: they aren't part of the host
    # app's translatable copy, so the widget must never mark (or offer to edit)
    # its own UI.
    SKIP = /(\A|\.)(number|date|time|datetime|support|i18n_proofreading)(\.|\z)|formats?\z/

    MARKER = / ?#{LEFT}[^#{RIGHT}]*#{RIGHT}/

    class << self
      def strip(text)
        text.gsub(MARKER, '')
      end

      def enabled?
        Thread.current[:i18n_proofreading_marking] || false
      end

      def enabled=(value)
        Thread.current[:i18n_proofreading_marking] = value
      end
    end

    # Prepended onto the active I18n backend class.
    module Backend
      def translate(locale, key, options = {})
        result = super
        return result unless Marking.enabled? && result.is_a?(String)
        # Blank text has nothing to click, and a marker would make it present:
        # hosts gate markup on `t(...).presence` (Bullet Train renders every form
        # field's help and placeholder that way), so suggest mode would render
        # elements the page does not have.
        return result if result.blank?
        # Rails' `t` helper resolves a String `default:` for a missing key with
        # `I18n.translate(nil, default: ...)`: no key to attribute a suggestion to.
        return result if key.to_s.empty?

        full = [*options[:scope], key].join('.')
        return result if full.match?(SKIP)

        # `super` returns a plain String even for _html keys (ActionView marks the
        # helper's output safe after the backend returns), so the marker lands
        # inside that buffer without changing any html_safe status.
        "#{result} #{LEFT}#{full}#{RIGHT}"
      end
    end
  end
end
