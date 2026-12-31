# Changelog

## [Unreleased]

## [1.4.2] - 2026-12-31

### Fixed

- The pill and the suggestion dialog were light or dark as the visitor's
  system is, even on a page with its own theme switch, so an app set to dark
  could show a white dialog. They now follow the page's CSS `color-scheme`,
  which daisyUI declares with each theme. A page that declares nothing, or
  `light dark`, still follows the system. A switch that changes an attribute
  or class on `<html>` applies at once, also to an open dialog.
- Costs: a page that declares only `color-scheme: light` now gets a light
  widget for visitors whose system is dark, where it was dark before. A theme
  switch that only toggles a class has to declare `color-scheme` too. The
  dashboard still follows the system.

## [1.4.1] - 2026-12-17

### Fixed

- In an app that keys its tables with uuids, suggestions were listed in random
  order, because "newest first" went by id. It now goes by when they were made.
  Rows you imported with an older `created_at` now sort by it, with integer ids
  too. No migration.

## [1.4.0] - 2026-12-17

### Changed

- The dashboard is drawn in the browser by `dashboard.js` from JSON, the way
  livechat's inbox is. It looks the same, at the same URLs (`/i18n_proofreading`,
  `?status=&locale=&page=&suggestion_id=`, `/i18n_proofreading/suggestions/:id`),
  and is still read-only. With these differences:
  - Opening a suggestion, switching tabs and filtering by locale happen in
    place, and Back and Forward walk through them.
  - The queue picks up new suggestions by itself, every 15 seconds while the tab
    is in front.
  - Times are in the reader's own time zone and language.
- Costs: the dashboard now needs JavaScript. The JSON it reads, under
  `<mount>/dashboard/suggestions`, is private and may change in any release. The
  widget's endpoints are untouched. No migration and no initializer change.

### Fixed

- Under a Content Security Policy without `unsafe-inline`, picking a locale in
  the dashboard did nothing until **Filter** was pressed, because the select
  submitted through an inline handler, which such a policy blocks.
- In suggest mode, text a script renders no longer shows its `⟦key⟧` marker.
  The widget strips markers from the page as it loads, so strings sent as JSON
  (a JSON response, or a `<script type="application/json">` block, which is how
  widgets and the livechat, ideasbugs, testimonials and product_tours dashboards
  get their labels) kept theirs on screen. Those strings are now sent unmarked,
  so they cannot be clicked to suggest a change.
- `i18n_proofreading:seed_demo` ran twice per call, because the engine loaded
  its task file on top of the copy Rails already loads from `lib/tasks`.

## [1.3.4] - 2026-12-16

### Fixed

- `enabled` receives an `ActionDispatch::Request` on every call. The widget
  middleware used to pass a plain `Rack::Request`, so a gate that read
  `request.cookie_jar` or a signed cookie worked on the engine's own endpoints
  and raised `NoMethodError` on every other page.
- The Rails 8 authentication example in the README and the generated
  initializer reads the signed `session_id` cookie that Rails' generator
  writes. The old example looked for a cookie that generator never sets.
- Costs: in a gate, `request.params` is now Rails' version, so a malformed
  query raises `ActionController::BadRequest` there, not a `Rack` error. A
  nested toggle parameter (`?i18n_proofreading[x]=1`) is ignored; it used to
  turn suggest mode off.

## [1.3.3] - 2026-12-11

### Fixed

- On Rails main, `ractorize!` failed at boot for an app with an
  `enum` on any model, raising `Ractor::IsolationError` ("cannot make a
  shareable Proc because the outer variable 'validate' may be reassigned").
  Rails main now wraps each attribute decorator in another object, and the
  Ractor bridge only recognised a bare Proc; it now follows the wrapper down
  to it. Released Rails versions were never affected.
- Costs: none. Apps that never call `ractorize!` run no new code.

## [1.3.2] - 2026-12-11

### Fixed

- Dashboard text and badge colours reach 4.5:1 contrast in light and dark
  mode. Light mode: muted text is darker (`#5f6673`), and so are the
  success (`#15803d`) and warning (`#b45309`) fills behind white badge text.
  Dark mode: the accent and status colours are lighter (`#60a5fa`, `#4ade80`,
  `#fbbf24`, `#f87171`, `#9aa2ab`) and the text on them is dark, because the
  same colours are also links and labels on the dark surface, and no single
  shade passes in both places. Links inside running text are underlined.
- The status tabs are no longer a second unnamed `nav` landmark, matching
  the sibling gems. Placeholder text in the dark widget reaches 4.5:1.
- Costs: the dark dashboard looks different. Primary buttons, the active
  tab and badges are light with dark text where they were saturated with
  white text. Badge text now comes from a new `--ip-on-fill` property
  (white in light mode, `#111418` in dark); a host that restyles badges
  through the `--ip-*` properties should set it too.

## [1.3.1] - 2026-12-03

### Added

- Add Slovenian text for translation suggestions and the host-facing toggle.
  Hosts can use the locale through Rails I18n with no setup changes.

## [1.3.0] - 2026-11-17

### Added

- Controller methods `disable_i18n_proofreading` and `enable_i18n_proofreading`
  select pages before rendering, suppressing both key markers and automatic or
  manually placed widgets without overriding middleware internals. The optional
  `controller_scoped = true` setting defaults pages to off until opted in.
- Existing installs retain their behavior. Environment and user gates still
  apply; suggestion endpoints, dashboard authorization and toggle redirects are
  unchanged. No migration or new dependency.
- Costs: hosts must call these methods before rendering, and still own fragment
  and response cache safeguards. This does not narrow marking to view rendering
  or undo markers already emitted. Excluded pages keep their cache headers.
- Request and real Turbo browser tests cover page transitions and gate behavior.

## [1.2.1] - 2026-10-30

### Fixed

- **Esc and the pill now leave suggest mode on apps that harden their
  cookies.** The widget used to switch the mode by writing the
  `i18n_proofreading` cookie from JavaScript and reloading. An app that adds
  `HttpOnly` to every cookie (SecureHeaders does in production) makes that
  cookie unwritable from a script, so the delete was silently dropped and the
  page reloaded still in suggest mode. The widget now visits the page with the
  toggle parameter, the same server-side switch a host link uses.
- Costs: turning the mode on or off is now a redirect (one extra request)
  instead of a reload. A page reached by a form POST is left with a GET to the
  same URL, where a reload used to re-submit the form.

### Changed

- **The pill reads "Improve translation"** (the `start` label, already
  translated in every bundled language) instead of "Suggest edits", which did
  not say what the tool is for. A host that overrides
  `i18n_proofreading.pill` in its own locale files, or sets `pill_label`,
  keeps its own text.

## [1.2.0] - 2026-10-30

### Fixed

- **Suggest mode no longer renders elements a page does not have.** A blank
  translation (an empty value, or a `default: ""` for a missing key) used to get
  a marker, which made it present: a view gating markup on `t(...).presence`
  rendered it in suggest mode only. Bullet Train resolves every form field's
  help and placeholder that way, so each field grew an empty help paragraph.
  Blank results are now left unmarked.
- **No more stray `⟦⟧` on the page.** Rails' `t` helper resolves a String
  `default:` for a missing key with `I18n.translate(nil, ...)`; the backend
  marked that keyless result with an empty `⟦⟧`, which the widget could not
  strip, so it showed beside the text and in placeholders. Keyless fallbacks
  are now left unmarked, and the widget strips any empty marker that still
  reaches the page.
- **Hovering a host toggle link no longer toggles suggest mode.** The link is a
  GET that flips the mode, and Turbo 8 prefetches a link when the pointer rests
  on it, so a hover alone turned suggest mode on or off. The widget now cancels
  Turbo's prefetch (`turbo:before-prefetch`) for any link carrying the toggle
  parameter. Other prefetchers (Speculation Rules) are not covered.
- Costs: a `default:` fallback for a missing key is no longer clickable in
  suggest mode. It had no key to attribute a suggestion to, so it could not be
  submitted usefully anyway. Blank strings are no longer clickable either; they
  rendered nothing to click.

### Added

- **`config.show_pill = :auto`** shows the pill only on pages without a toggle
  link of the host's own, decided by the widget on every render. For a host
  whose menu item is not on every layout: pages with the menu get only the menu
  item, the rest keep the pill. The default stays `true`.

### Fixed

- **A Turbo visit to a page without the tool now switches the widget off.**
  Before, the widget kept the previous page's config when the new page carried
  none, so the pill survived a sign-out or `enabled` turning false until a hard
  reload, and a visit made while in suggest mode (Back, `Turbo.visit`) kept
  every click on the new page frozen. A host that worked around this with a
  `data-turbo-track="reload"` element can drop it.
- **The pill comes back after a Turbo render that has no `turbo:load`**, such
  as a form answered with a 422 or a morph refresh. The widget's per-page setup
  now runs on `turbo:render` as well as `turbo:load`; it is idempotent, so a
  normal visit runs it twice at the cost of rebuilding one button.
- Costs: a page with a malformed config block now gets no widget instead of the
  previous page's; a host that injects the tag in only some layouts sees the
  pill only on those pages. No configuration, migration, or server-side change.
- Close a suggestion dialog that a custom render preserves after suggest mode
  becomes unavailable or inactive, releasing its scroll and focus locks. Any
  unsent draft in that dialog is discarded when leaving suggest mode.

### Changed

- Exercise real Turbo visits, cached history, 422 responses, and morph refreshes
  in browser tests. Turbo is a development/test dependency only; the installed
  gem still has no Turbo dependency or asset build step.

## [1.1.0] - 2026-10-18

- Add Rails edge CI and experimental Ruby 4.0+ Ractor request support. The host
  must opt into `Rails.application.ractorize!` and use the upstream Rack/I18n
  dependencies documented in `docs/ractors.md`.
- Exercise widget injection, suggestions, the read-only dashboard and request
  callbacks through the mounted engine in worker Ractors.
- Prepare immutable widget assets and a frozen configuration snapshot at
  Ractorization. Callbacks still run for each request, with isolated captures;
  callbacks that capture mutable state fail at boot with the setting name.
  Normal Rails boots retain mutable configuration and lazy asset loading.
- Bridge framework operations that are not yet Ractor safe (mounted URL
  generation, digests/key derivation and attribute factories) to the main
  Ractor. This adds dispatch overhead in Ractor mode; it is compatibility
  support, not a claim of improved throughput. Existing Rails 7.1–8.1 installs
  need no migration or initializer changes.

## [1.0.1] - 2026-08-11

- **A failing `on_submit` hook no longer turns a saved suggestion into a 500.**
  The failure is logged after persistence, so host notifications cannot make
  the review submission appear lost.
- **Stored page context is now privacy-filtered.** Only bounded HTTP(S) URLs
  without credentials, query strings, or fragments are retained.

## [1.0.0] - 2026-08-11

- **The documented integration surface is now the stable 1.x contract.**
  `I18nProofreading.configure`, every generated configuration option,
  `mount_i18n_proofreading`, `i18n_proofreading_tag`, the toggle parameter,
  `I18nProofreading::Suggestion`'s documented fields/status helpers/scopes, and
  the `on_submit` callback will follow semantic versioning. Engine controllers,
  partials, CSS classes and widget internals remain private implementation.
- **Hosts that load Action View from an initializer boot normally.** `TagHelper`
  is required from `lib` before the engine registers its Action View load hook,
  rather than relying on an `app/helpers` autoload that Rails may not have set
  up yet. A dummy-host initializer now reproduces that early load on every test
  boot. The helper constant and `i18n_proofreading_tag` API are unchanged.
- Supported combinations are Ruby 3.2 through 4.0 and Rails 7.1 through 8.1.
  Rails now has a `< 9` upper bound: future Rails majors must pass the suite
  before Bundler treats them as supported.
- Added a security policy and documented the data a suggestion stores, the
  production-off default, private vulnerability reporting, and host-owned
  retention/deletion. Upgrading from 0.12.1 requires no migration or config
  change.
- Release validation now runs the normal and browser suites, RuboCop, the
  widget syntax check and gem build on Ruby 4.0; it verifies the published
  version and creates the GitHub Release. Generator tests now write only under
  ignored root `tmp/`, so running the suite no longer rewrites tracked fixtures.

## 0.12.1

- **The demo suggestions now teach the review contract.** Pending explains the
  inbox decision, applied makes clear that a human edited and committed the
  locale file, and rejected demonstrates a proposal that changes meaning. The
  seed is now a compact tutorial for the gem's deliberately read-only role.
- `i18n_proofreading:seed_demo` updates its existing demo suggestions in place,
  so rerunning it overwrites edits to those gem-owned rows. Host locale files
  and non-demo suggestions remain untouched.

## 0.12.0

- **One design system across the family.** The stylesheet now opens with a
  shared core — the colour tokens, `.page-head`, `.tabs`, `.filters`, `.card`,
  `.badge`, buttons and form controls, and the `.dashboard-shell` +
  `.record-row` + `.detail-panel` two-pane dashboard — identical in all five
  gems of the family, apart from the `--ip-` prefix. The five had drifted:
  sidebars between 380px and 430px, reading columns between 860px and 1020px,
  two different tab styles and three different button styles. The sidebar is
  now 330–430px everywhere, a reading page 1020px, a dashboard 1280px.
  Everything below the `GEM-SPECIFIC` banner is what only this gem has.
- **The dashboard markup uses the shared class names.** `.review-shell`,
  `.review-sidebar` and `.review-detail` are `.dashboard-shell`,
  `.dashboard-sidebar` and `.dashboard-detail`; `.suggestion-list`,
  `.suggestion-row`, `.suggestion-main`, `.suggestion-topline`,
  `.suggestion-copy`, `.suggestion-meta` and `.suggestion-time` are
  `.record-*`; `.suggestion-panel` is `.detail-panel`; the page heading is a
  `.page-head` rather than a `header.page`, and the status badge in a row sits
  in `.record-side`. A card is unpadded until you add `.pad`, as in the other
  four gems, and the empty state lost its dashed border. If you styled or
  scripted any of those names in a host app, that is the breaking change — no
  configuration, route or database change is involved.
- **The narrow-screen rules work again.** The `max-width: 760px` block sat above
  the component rules it means to override, and CSS nesting adds no specificity,
  so the desktop grid won every tie: showing one pane at a time on a phone had
  quietly stopped working. The media query moved to the end of the file.
- Smaller fixes that came with the shared core: a submit input is styled as a
  button rather than a full-width field, the filter row keeps its search box and
  button on one line, and a `code.key` truncates inside a list row instead of
  wrapping over three lines.
- **The dashboard subtitle is gone,** and with it the
  `i18n_proofreading.dashboard.subtitle` translation key. The page said what the
  three tabs already say. If you overrode that key in your own locale file, the
  override is now dead weight — nothing reads it.

## 0.11.0

- **`config.admin_layout` now works on its own.** The dashboard's stylesheet was
  declared in the gem's layout, so replacing that layout dropped it and the
  dashboard rendered unstyled. It moves into the views, so every layout gets it
  with nothing asked of the host.
- **The dashboard stylesheet no longer claims selectors it does not own.** It
  styled bare `*`, `body` and `a`, and its `.container`, `.card` and `.tabs` are
  names other frameworks use too. Component rules now nest inside an
  `.ip-dashboard` wrapper the views render, and every custom property is `--ip-`
  prefixed — that collision ran both ways, so a host defining `--bg` recoloured
  the dashboard just as easily.
- **Added `config.base_controller_class`.** Name the controller your own admin
  inherits from and the dashboard adopts its layout, helpers, authentication and
  request context. Default is unchanged.
- **The widget's endpoints moved to `I18nProofreading::SubmissionsController`.**
  One controller served both them and the triage dashboard, so
  `base_controller_class` would have put staff authentication in front of every
  proofreader. `POST /suggestions` and `GET /suggestions/context` now route
  there; both URLs are unchanged, and the per-IP rate limiter moved with the
  action. If you referenced `SuggestionsController#create` or `#context`, that is
  the breaking change in this release.
- **Migrations follow the host's `primary_key_type`,** the same
  `Rails.configuration.generators` lookup Rails' own Active Storage migration
  does, so a uuid-keyed host gets a uuid table.
- A `BackboneTest` now fails the build on any of the above regressing.

## [0.10.6]

- Added `AGENTS.md`: install and integration instructions written for coding
  agents — that no layout change is needed because the widget is injected by
  middleware, that the environment gate (never production) is the usual reason
  the pill is missing, the request-shaped config lambdas, and above all that the
  gem never writes to locale files, so there is no "apply" endpoint to build
  against. It ships inside the gem, so
  `cat "$(bundle show i18n_proofreading)/AGENTS.md"` works from a host app.
- Corrected the `authorize_admin` comment in the configuration: it described the
  dashboard as changing status and deleting, but the dashboard has been
  read-only (`index` and `show` only) for as long as that route file has said so.

## [0.10.5]

- Added `config.admin_layout`, letting host apps render the proofreading
  dashboard inside their own admin layout while keeping the standalone gem
  layout as the default.

## [0.10.4]

- Redesigned the proofreading admin dashboard into a two-column review layout
  with status filters, a selected-suggestion pane, and refreshed before/after
  screenshots.
- Added independent suggestion show pages while keeping long detail content
  scrollable on narrow screens.

## [0.10.3]

- Added `mount_i18n_proofreading at: "/i18n_proofreading"` as the install-time
  route helper, keeping `config.mount_path` synchronized with the mounted
  engine path while preserving manual `mount I18nProofreading::Engine`
  compatibility.
- Extracted the dashboard stylesheet into a same-origin, fingerprinted
  `/dashboard.css` endpoint and added CSP meta tags to the dashboard layout.
  The public widget remains pipeline-free and controller-served.

## [0.10.2]

- Added the `I18nProofreading` dashboard title to every shipped locale, matching
  the gem-name default consistently across localized installs.

## [0.10.1]

- Renamed the default dashboard title to `I18nProofreading` while keeping it
  overridable through `i18n_proofreading.dashboard.title`.

## [0.10.0]

- The full-screen mobile suggestion dialog now survives the on-screen keyboard.
  On phones the panel is a `100dvh` fixed element, and iOS Safari opens the
  keyboard *over* it without resizing — hiding the Save/Cancel row behind the
  keyboard. While the dialog is open (and only when the `max-width:480px`
  full-screen media query matches), the widget uses the `visualViewport` API to
  pin the panel's `height`/`top` to the actually-visible area, so its action row
  stays just above the keyboard as it slides in. Listeners are removed and the
  inline styles cleared on close; desktop is untouched, and browsers without
  `visualViewport` keep the plain CSS behaviour.

## [0.9.7]

- The widget's injected stylesheet now refreshes when its content changes
  instead of once-and-never-again — so a shipped widget update takes effect on
  the next Turbo visit instead of needing a full page reload (Turbo keeps
  `<head>` across visits, which could otherwise pin old CSS while fresh
  widget.js runs). Backported from livechat 0.4.5.

## [0.9.6]

- No more flash of raw `⟦key⟧` markers when entering suggest mode: the widget
  script drops `defer` while markers are present (so the strip runs before the
  first paint on a full load), and strips the incoming body on
  `turbo:before-render` (so soft Turbo navigations into suggest mode are clean
  too). Delivery stays a same-origin fingerprinted script — Turbo + CSP safe.

## [0.9.5]

- Docs: show how to wire `current_user` with Rails 8's built-in authentication
  (`bin/rails generate authentication`), alongside the Devise/Warden example —
  in the README and the generated initializer.

## [0.9.4]

- **Accessibility parity for the suggestion popover.** The panel is now a real
  dialog (`role="dialog"`, `aria-modal="true"`, named by its title via
  `aria-labelledby`); Tab/Shift+Tab are trapped inside it while it is open and
  closing it returns focus to the element that opened it. Validation and save
  errors are announced to screen readers (`role="alert"`), and the previously
  hardcoded English network-failure message now goes through the localized
  `errorSave` label like the rest. The page behind the open dialog is
  scroll-locked (`overflow: hidden` on `<html>`, restored on close) — and if a
  Turbo body swap removes the overlay without `close()`, the next render
  releases the lock so the new page never arrives frozen. The floating pill is
  untouched.

## [0.9.3]

- Fix the widget going dead after a Turbo Drive visit under a nonce-based
  Content-Security-Policy. The widget code was inlined as a nonce'd `<script>`;
  Turbo body swaps re-run body scripts against the *original* page's CSP
  header, which refuses the freshly minted inline nonce — so after any soft
  visit the widget never booted until a hard reload. The code is now served as
  a **same-origin, content-fingerprinted script**
  (`GET {mount_path}/widget.js?v=<md5>`), which `script-src 'self'` (or the
  nonce the tag still carries) covers on every visit. The fingerprinted URL is
  immutable and cached for a year — new code means a new URL — while any other
  URL only ETag-revalidates. The inline JSON config block is unchanged: it is
  data, not code, and needs no nonce.

## [0.9.2]

- Make the suggestion popover **full-screen on mobile** (≤ 480px wide): edge to
  edge with no rounded corners, instead of a floating dialog — no bottom sheet
  and no animation. The widget's inputs render at 16px on small screens so iOS
  Safari no longer zooms the page when one gains focus, the action row pads
  itself past the iPhone home indicator (`env(safe-area-inset-bottom)`), and the
  panel's scrolling is contained (`overscroll-behavior`) so reaching its end
  never scrolls the page behind it. CSS only; desktop is unchanged.

## [0.9.1]

- Add Minitest **system tests** that drive the widget in headless Chrome
  (Capybara + Selenium): entering suggest mode, marker stripping, opening the
  popover, submitting a suggestion, and Escape to exit. Run with
  `rake test:system`; `rake test` stays browser-free. Dev/test only — no runtime
  change and no new runtime dependencies.

## [0.9.0]

- **Renamed the gem `i18n_feedback` → `i18n_proofreading`.** The name now says
  what it does. This renames everything: the gem, the `I18nProofreading` module,
  the `i18n_proofreading.*` locale scope, the suggest-mode cookie / toggle
  parameter (`i18n_proofreading`), the default mount path (`/i18n_proofreading`),
  and the DB table (`i18n_proofreading_suggestions`).

  **Migrating from `i18n_feedback`:** point your `Gemfile` at `i18n_proofreading`,
  rename the initializer, and rename the table + any references:

  ```ruby
  # a migration
  rename_table :i18n_feedback_suggestions, :i18n_proofreading_suggestions
  ```

  Then update `I18nFeedback` → `I18nProofreading`, the `config/initializers`
  file, the `mount` line, any `t("i18n_feedback.*")` you added, and the
  `?i18n_feedback=` toggle links to their `i18n_proofreading` equivalents.

- **Switched the test suite from RSpec to Minitest** (`test/`, `bin/rails test`
  / `rake test`). No behavior change; internal only.

## [0.8.2]

- Fix the dashboard's locale filter doing nothing under a strict (nonce-based)
  Content-Security-Policy: it relied on an inline `onchange` handler, which such
  a CSP blocks. The filter now has an always-visible **Filter** submit button, so
  it works with JS off or inline handlers blocked (the `onchange` stays as a
  nicety where allowed).
- Give the locale filter a visible **Locale** label.

## [0.8.1]

- Make the dashboard **read-only**. Apply / Reject / Reopen / Delete only ever
  flipped the stored `status` — they never touched the host's locale files, so
  offering them implied a capability the gem doesn't have. The buttons and their
  `update` / `destroy` routes and actions are removed; the dashboard now just
  lists suggestions for review, and you make the edits in your own locale files.
  A suggestion's `status` still exists on the model for out-of-band tracking and
  as groundwork for a future "apply to locale file" feature.

## [0.8.0]

- Add a built-in **triage dashboard**, mounted at the engine root (your
  `mount_path`, default `/i18n_proofreading`): pending / applied / rejected tabs
  with counts, a per-locale filter, each suggestion shown current-vs-proposed,
  and one-click Apply / Reject / Reopen / Delete. Plain server-rendered HTML
  with its own self-contained styling (light + dark via `prefers-color-scheme`)
  — no host assets or JS framework required.
- Every dashboard string renders through Rails I18n under `i18n_proofreading.dashboard.*`
  and `i18n_proofreading.statuses.*`, with English fallbacks, so a host can translate
  or reword any of it from its own locale files.
- Add `config.authorize_admin` — the dashboard's gate, **defaulting to
  development only** so a fresh install never exposes it in production. It is
  independent of `enabled` / `enabled_environments`, so a maintainer can triage
  from production even where the widget is off.
- The widget's "already suggested" context now loads from
  `GET {mount_path}/suggestions/context` (was the collection index, now the
  dashboard). Internal to the gem; the bundled widget was updated in lockstep.

## [0.7.1]

- The `i18n_proofreading.stop` toggle label now reads "Stop suggesting (Esc)" in
  every language — Esc already exits suggest mode, so the control says so.
- The widget JavaScript moved from `app/assets/` to `lib/` (it was always
  inlined server-side, never served as an asset). Rails auto-registers every
  engine's `app/assets/*` directory with the host's asset pipeline, so
  Propshaft hosts were ingesting the file into their asset namespace under
  the bare logical name `widget.js` — colliding with any other gem or host
  file of the same name — and needlessly digesting a public copy at
  precompile. The gem is now invisible to Sprockets/Propshaft entirely.
  No behavior change.

## [0.7.0]

- Reword the `i18n_proofreading.start` toggle label from "Suggest edits" to
  "Improve translation" (localized in every language) — clearer for a menu/link
  entry. The floating pill's own label (`pill`) is unchanged.
- Ship 5 more languages: Bulgarian, Greek, Croatian, Luxembourgish, and
  Romanian — 25 languages besides English now bundled.

## [0.6.1]

- Shorten the active-pill label from "Suggesting — tap to exit (Esc)" to
  "Stop suggesting (Esc)" across all bundled languages.
- Release workflow: skip the flaky post-publish propagation probe
  (`await-release: false`) so a successful push no longer fails the job.

## [0.6.0]

- Ship `i18n_proofreading.start` / `i18n_proofreading.stop` labels in every bundled
  language, for hosts that drive suggest mode from their own menu/link instead
  of the floating pill. Because the `i18n_proofreading.*` scope is exempt from
  key-marking, these are safe to render with `t(...)` — no plain-literal
  workaround needed. See the "Toggling suggest mode from your own link" README
  section for a full HTML example.

## [0.5.0]

- Add a `status` to each suggestion — a string-backed Active Record enum with
  values `pending`, `applied`, and `rejected` (`I18nProofreading::Suggestion::STATUSES`),
  `status_`-prefixed (`status_applied?`, `status_applied!`, `Suggestion.status_pending`)
  plus a `newest_first` scope. New suggestions start `pending`; the popover's
  "already suggested" context now shows only pending ones, so applied/rejected
  wordings stop resurfacing.

  **Upgrading an existing install:** add the column with a migration —

  ```ruby
  add_column :i18n_proofreading_suggestions, :status, :string, null: false, default: "pending"
  add_index  :i18n_proofreading_suggestions, :status
  ```

- Harden the public submission endpoint against abuse:
  - Per-IP rate limiting via Rails' built-in limiter (Rails 7.2+; a no-op on
    7.1). Default 30 requests / 60s, tunable or disable-able via
    `config.rate_limit`; returns `429 Too Many Requests`.
  - Length caps on the stored free-text fields (`proposed_value` / `old_value`
    5000, `comment` / `page_url` 2000, `translation_key` 500) so a client can't
    bloat the table with unbounded input.

- Add a `.github/workflows/release.yml` that publishes to RubyGems via trusted
  publishing (OIDC) when a `v*` tag is pushed — no stored credentials or MFA
  prompt.

## [0.4.0]

- Add a `config.on_submit` hook, called with each saved suggestion right after
  it's stored — notify Slack, send an email, open a ticket. Runs inline after
  save, so keep it fast or hand off to a job.

## [0.3.1]

- Fix the widget showing raw key markers (e.g. `⟦i18n_proofreading.title⟧`) in its own
  popover while suggest mode was on. The key-marking backend was tagging the
  tool's own `i18n_proofreading.*` strings; those are not part of the host app's
  translatable copy, so they're now always skipped — the widget never marks or
  offers to edit its own UI.
- Fix the popover not following the page's language under auto-injection. The
  widget is injected in middleware *after* the controller action, so an
  `around_action { I18n.with_locale(...) }` had already reset `I18n.locale` back
  to the default — the popover (and the saved suggestion's `locale`) came out in
  the wrong language. The locale is now read from the page's rendered
  `<html lang>` attribute and labels resolve under it explicitly.

## [0.3.0]

- Localize the widget's own UI. Every string in the pill and the suggestion
  popover now resolves through Rails I18n under the `i18n_proofreading.*` scope and
  follows the app's current `I18n.locale`, so the tool speaks the same language as
  the app being proofread. Any key a host hasn't translated falls back to English
  — so nothing goes blank in a locale you haven't fully covered. Override any
  string by defining the matching key in your own locale files.
- Ship translations out of the box for 20 languages in addition to English:
  Arabic, Bengali, Chinese (Simplified), Dutch, French, German, Hindi, Indonesian,
  Italian, Japanese, Korean, Polish, Portuguese, Russian, Spanish, Thai, Turkish,
  Ukrainian, Urdu and Vietnamese.
- Render the popover right-to-left for RTL locales (Arabic, Urdu, and other RTL
  scripts), detected from the active locale's language subtag. The i18n key stays
  left-to-right, since it's a code identifier rather than prose.
- `config.pill_label` now defaults to `nil`, meaning "use the localized default".
  Setting it to a string still overrides the pill text as before.
- The widget now follows the operating system's light/dark/system appearance via
  `prefers-color-scheme`. The pill and popover render with a dark surface when the
  reviewer's system is in dark mode, with no configuration required.

## [0.2.2]

- Fix suggest mode desyncing under a nonce-based CSP on Turbo visits. The runtime
  config now rides in a `<script type="application/json">` block (data, not code)
  that the widget re-reads on every `turbo:load`, instead of an executable
  `<script>` the browser refuses to re-run when Turbo re-evaluates it with a stale
  nonce. Only the widget code carries the CSP nonce now.
- Treat `?i18n_proofreading=true|false` as a one-shot command: the middleware sets the
  cookie and redirects (303) to the same URL without the parameter. The cookie is
  now the single source of truth, so the parameter no longer sticks in the address
  bar and the pill's reload can turn suggest mode off.
- Let a host's own toggle link work while suggest mode is active. Suggest mode
  freezes navigation so a stray click can't leave the page mid-proofread, but that
  also froze a `?i18n_proofreading=false` link in your own nav — so the only way out
  was the pill. Links carrying the toggle parameter are now exempt from the freeze.

## [0.2.1]

- Keep the suggest pill and active-mode highlighting working across Turbo Drive
  navigations. Turbo replaces `<body>` on each visit, which removed the pill; the
  widget now re-runs its per-page setup on `turbo:load` instead of only on the
  initial load, so it no longer requires a hard reload.

## [0.2.0]

- Stamp the injected widget scripts with the request's Content-Security-Policy
  nonce when one is present, so the tool works under a nonce-based CSP (including
  `strict-dynamic`). No-op for apps without a CSP nonce.

## [0.1.0]

- Initial release.
- In-context i18n key markers, gated to configured environments and toggled per
  request by the widget.
- Self-contained browser widget (no CSS or JS framework required) with a suggest
  pill and a per-string suggestion popover. The copy cursor and hover outline
  appear only on the strings that resolve to a key.
- Optional floating pill (`config.show_pill`) and a URL toggle
  (`?i18n_proofreading=true` / `false`, remembered in a cookie) so suggest mode can
  be triggered from a host-provided link instead.
- `I18nProofreading::Suggestion` model and mountable engine endpoints for listing and
  creating suggestions.
- `i18n_proofreading:install` generator (initializer, migration, engine mount).
