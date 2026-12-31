/*
 * i18n_proofreading widget — self-contained, no framework, no build step.
 *
 * Reads its config from the <script type="application/json"
 * data-i18n-proofreading-config> the server injects — re-read on every render so a
 * Turbo visit always reflects the current page's suggest state.
 *
 * A floating pill toggles "suggest mode", which is server state: the pill visits
 * the page with the toggle parameter, the middleware sets or clears the
 * i18n_proofreading cookie and redirects back, so the backend only prints the
 * "…text… ⟦some.key.path⟧" markers while proofreading. The markers are never shown
 * to the user — on load the widget strips each ⟦key⟧ token out of the DOM and
 * stashes the key on its element. A click on any such element opens a popover to
 * suggest a wording; navigation is frozen while the popover is open. Esc, or the
 * pill, exits.
 */
(function () {
  "use strict";

  var config = readConfig();
  if (!config || window.__i18nProofreadingLoaded) return;
  window.__i18nProofreadingLoaded = true;

  // The state of a page without a config block: the middleware injected
  // nothing, so the tool is not available there (signed out, `enabled` false,
  // a layout without the tag). Handlers read `config.active`, so this keeps
  // them inert instead of acting on the last page's config.
  var UNAVAILABLE = { active: false, showPill: false };

  var LEFT = "⟦"; // ⟦
  var RIGHT = "⟧"; // ⟧
  var TOKEN = new RegExp(LEFT + "([^" + RIGHT + "]+)" + RIGHT);
  // Stripping also takes an empty "⟦⟧": it names no key to attribute, but it
  // must never reach the screen either.
  var ANY_TOKEN = new RegExp(LEFT + "[^" + RIGHT + "]*" + RIGHT);
  var TOKENS = new RegExp("\\s*" + LEFT + "[^" + RIGHT + "]*" + RIGHT, "g");
  // The query parameter that switches suggest mode ("?i18n_proofreading=true"),
  // and a host's own on/off link carrying it. Server configuration, the same on
  // every page.
  var TOGGLE_PARAM = config.toggleParam || "i18n_proofreading";
  var TOGGLE_LINK = 'a[href*="' + TOGGLE_PARAM + '="]';
  var MARKED_ATTRS = ["placeholder", "title", "aria-label", "value"];
  var Z = 2147483000;

  var overlay = null;
  var proposedInput = null;
  var commentInput = null;
  var errorNode = null;
  var saveButton = null;
  var priorNode = null;
  var openerNode = null;
  var savedOverflow = null; // pre-lock inline overflow of <html>; null = not locked
  var panelNode = null; // the open dialog's .i18np-panel (for keyboard pinning)
  var viewportHandler = null; // visualViewport listener while open; null = detached
  var prefersDark = window.matchMedia("(prefers-color-scheme: dark)");

  function ready(fn) {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", fn);
    } else {
      fn();
    }
  }

  ready(function () {
    // Document-level listeners survive Turbo navigations, so register them once.
    // handleClick is always attached and gates on the *current* config.active, so
    // toggling suggest mode across a Turbo visit needs no re-registration.
    document.addEventListener("keydown", handleKeydown);
    document.addEventListener("click", handleClick, true);
    // A toggle link is a GET that flips suggest mode, and Turbo 8 prefetches a
    // link once the pointer rests on it: without this, a hover toggles the mode.
    document.addEventListener("turbo:before-prefetch", function (event) {
      if (event.target.closest && event.target.closest(TOGGLE_LINK)) event.preventDefault();
    });

    // Everything else lives in <body>, which Turbo replaces on every visit —
    // taking the pill and the active-mode highlighting with it. Re-run the
    // per-page setup after every body swap so the widget keeps working without
    // a hard reload. render() also runs now for the initial (or non-Turbo) load.
    // turbo:render covers swaps with no turbo:load after them (a form answered
    // with a 422 or 500, a morph refresh); turbo:load covers the rest. render()
    // is idempotent, so a visit that fires both only rebuilds one button.
    render();
    document.addEventListener("turbo:render", render);
    document.addEventListener("turbo:load", render);
    document.addEventListener("turbo:frame-load", function () { strip(); });
    followColorScheme();

    // Strip the incoming <body> BEFORE Turbo paints it, so a soft navigation
    // into or within suggest mode never flashes the ⟦key⟧ markers. (Full
    // document loads are covered server-side: the widget script drops `defer`
    // when markers are present, so it strips before the first paint.)
    document.addEventListener("turbo:before-render", function (event) {
      var body = event.detail && event.detail.newBody;
      if (!body) return;
      var cfg = body.querySelector("script[data-i18n-proofreading-config]");
      try {
        if (cfg && JSON.parse(cfg.textContent).active) strip(body);
      } catch (e) { /* malformed config — turbo:load strip still covers it */ }
    });
  });

  function readConfig() {
    var el = document.querySelector("script[data-i18n-proofreading-config]");
    if (!el) return null;
    try {
      return JSON.parse(el.textContent);
    } catch (e) {
      return null;
    }
  }

  function render() {
    // Re-read on each visit: the injected config is data (not an executed
    // script), so it reflects the page Turbo just rendered. No config means the
    // tool is not available on this page, so the widget switches off rather
    // than keep the previous page's pill or suggest mode across the visit.
    config = readConfig() || UNAVAILABLE;
    // A body swap can detach the dialog; a custom render can preserve it even
    // after suggest mode is disabled. Both must release its scroll/focus lock.
    if (overlay && (!config.active || !document.body.contains(overlay))) close();
    // A cached snapshot or a morph can carry the previous page's pill; the
    // current config alone decides whether one is shown.
    removePill();
    // <html> survives a Turbo visit, so the suggest-mode class must be cleared
    // as well as set.
    document.documentElement.classList.toggle("i18np-active", !!config.active);
    if (config === UNAVAILABLE) return;

    injectStyles();
    if (showPill()) buildPill();
    if (config.active) strip();
  }

  // "auto" leaves the pill to pages without a host toggle link: where the host
  // offers its own on/off control, a second one would only cover the page.
  function showPill() {
    if (config.showPill === "auto") return !document.querySelector(TOGGLE_LINK);
    return config.showPill !== false;
  }

  // --- suggest-mode toggle --------------------------------------------------

  // Hand the switch to the middleware, the same way a host link does, rather
  // than writing the cookie here: a host that hardens every cookie (HttpOnly,
  // as SecureHeaders does) makes it unwritable from JavaScript, so a script-side
  // delete was silently dropped and the reload came back still in suggest mode.
  // The middleware sets the cookie and redirects back without the parameter.
  function toggle() {
    var url = new URL(window.location.href);
    url.searchParams.set(TOGGLE_PARAM, config.active ? "false" : "true");
    window.location.assign(url.toString());
  }

  // --- marker stripping -----------------------------------------------------

  // root defaults to the live document body; turbo:before-render passes the
  // incoming (not-yet-painted) body so markers are gone before it swaps in.
  function strip(root) {
    var scope = root || document.body;
    if (!scope) return;

    var walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT, {
      acceptNode: function (node) {
        var tag = node.parentElement && node.parentElement.tagName;
        if (tag === "SCRIPT" || tag === "STYLE") return NodeFilter.FILTER_REJECT;
        return ANY_TOKEN.test(node.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
      },
    });

    var nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);

    nodes.forEach(function (node) {
      var match = node.nodeValue.match(TOKEN);
      node.nodeValue = node.nodeValue.replace(TOKENS, "");
      var element = node.parentElement;
      if (match && element) {
        element.dataset.i18nKey = match[1];
        element.dataset.i18nValue = node.nodeValue.trim();
      }
    });

    MARKED_ATTRS.forEach(function (attr) {
      var selector = "[" + attr + '*="' + LEFT + '"]';
      scope.querySelectorAll(selector).forEach(function (element) {
        element.setAttribute(attr, element.getAttribute(attr).replace(TOKENS, ""));
      });
    });
  }

  // --- interaction ----------------------------------------------------------

  function handleClick(event) {
    if (!config.active) return;
    if (overlay && overlay.contains(event.target)) return;
    if (event.target.closest && event.target.closest(".i18np-pill")) return;
    // Let a host's own suggest-mode toggle link through (e.g. "?i18n_proofreading=false"
    // in a nav menu); otherwise navigation-freezing would trap the user in suggest
    // mode with no way out but the pill.
    if (event.target.closest && event.target.closest(TOGGLE_LINK)) return;

    // Freeze navigation so a stray click can't leave the page mid-proofread.
    event.preventDefault();
    event.stopPropagation();

    var element = event.target.closest && event.target.closest("[data-i18n-key]");
    if (element) open(element.dataset.i18nKey, element.dataset.i18nValue || "");
  }

  function handleKeydown(event) {
    if (event.key === "Tab" && overlay) {
      trapTab(event);
      return;
    }
    if (event.key !== "Escape") return;
    if (overlay) close();
    else if (config.active) toggle();
  }

  // Keep Tab/Shift+Tab cycling inside the open dialog.
  function trapTab(event) {
    var focusable = overlay.querySelectorAll("button, [href], input, textarea, select");
    if (!focusable.length) return;
    var first = focusable[0];
    var last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  // --- pill -----------------------------------------------------------------

  function removePill() {
    document.querySelectorAll(".i18np-pill").forEach(function (pill) {
      pill.remove();
    });
  }

  function buildPill() {
    var pill = document.createElement("button");
    pill.type = "button";
    pill.className = "i18np-pill" + (config.active ? " i18np-pill-on" : "");
    pill.textContent = config.active ? "✓ " + t("pillActive", "Suggesting — tap to exit (Esc)") : "✎ " + labelText();
    pill.addEventListener("click", toggle);
    document.body.appendChild(pill);
    applyColorScheme();
  }

  function labelText() {
    return config.pillLabel || t("pill", "Improve translation");
  }

  // Resolve a server-translated label, falling back to English if the config
  // predates the labels payload (e.g. a cached page from an older gem version).
  function t(name, fallback) {
    return (config.labels && config.labels[name]) || fallback;
  }

  // --- popover --------------------------------------------------------------

  function open(key, currentValue) {
    close();

    openerNode = document.activeElement;

    overlay = el("div", "i18np-overlay");
    overlay.addEventListener("click", function (event) {
      if (event.target === overlay) close();
    });

    var panel = el("div", "i18np-panel");
    panelNode = panel;
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "true");
    panel.setAttribute("aria-labelledby", "i18np-title");
    // Mirror the popover for right-to-left locales (Arabic, Urdu, …). The i18n
    // key stays LTR — it's a code identifier, not prose (see heading()).
    panel.dir = config.rtl ? "rtl" : "ltr";
    panel.appendChild(heading(key));

    priorNode = el("div");
    panel.appendChild(priorNode);

    panel.appendChild(field(t("currentText", "Current text"), readonly(currentValue)));

    proposedInput = textarea(currentValue);
    panel.appendChild(field(t("suggestedText", "Suggested text"), proposedInput));

    commentInput = input(t("commentPlaceholder", "Optional note for the developer"));
    panel.appendChild(field(t("comment", "Comment"), commentInput));

    errorNode = el("p", "i18np-error");
    errorNode.setAttribute("role", "alert");
    errorNode.style.display = "none";
    panel.appendChild(errorNode);

    panel.appendChild(actions(key, currentValue));

    overlay.appendChild(panel);
    document.body.appendChild(overlay);
    applyColorScheme();
    lockScroll();
    watchViewport();
    proposedInput.focus();
    loadPrior(key);
  }

  function close() {
    if (overlay) {
      unwatchViewport();
      overlay.remove();
      overlay = null;
      unlockScroll();
      if (openerNode && document.body.contains(openerNode)) openerNode.focus();
      openerNode = null;
    }
  }

  // --- keep the mobile full-screen dialog above the on-screen keyboard ------
  //
  // On phones the panel is a 100dvh fixed box (see the max-width:480px CSS).
  // iOS Safari opens the keyboard *over* that fixed box without resizing it, so
  // the Save/Cancel row ends up hidden behind the keyboard. visualViewport
  // reports the actually-visible area, so while the dialog is open we pin the
  // panel to it — its height and top follow the viewport as the keyboard slides
  // in, keeping the action row just above it. Desktop is untouched: the media
  // query gates every write, and we clear the inline styles whenever it doesn't
  // match (e.g. a phone rotated to a wide viewport). Browsers without
  // visualViewport keep the plain CSS behaviour (no-op).

  function pinPanelToViewport() {
    if (!panelNode) return;
    var vv = window.visualViewport;
    if (window.matchMedia("(max-width: 480px)").matches) {
      panelNode.style.height = vv.height + "px";
      panelNode.style.top = vv.offsetTop + "px";
    } else {
      panelNode.style.height = "";
      panelNode.style.top = "";
    }
  }

  function watchViewport() {
    if (!window.visualViewport) return; // older browsers: leave the CSS as-is
    pinPanelToViewport(); // pin once on open, before the keyboard even appears
    viewportHandler = pinPanelToViewport;
    window.visualViewport.addEventListener("resize", viewportHandler);
    window.visualViewport.addEventListener("scroll", viewportHandler);
  }

  function unwatchViewport() {
    if (viewportHandler && window.visualViewport) {
      window.visualViewport.removeEventListener("resize", viewportHandler);
      window.visualViewport.removeEventListener("scroll", viewportHandler);
    }
    viewportHandler = null;
    if (panelNode) {
      panelNode.style.height = "";
      panelNode.style.top = "";
    }
    panelNode = null;
  }

  // Scroll-lock the page behind the modal, remembering the inline value so
  // close() can put it back exactly as it was.
  function lockScroll() {
    if (savedOverflow === null) savedOverflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
  }

  function unlockScroll() {
    if (savedOverflow === null) return;
    document.documentElement.style.overflow = savedOverflow;
    savedOverflow = null;
  }

  function loadPrior(key) {
    var params = new URLSearchParams({ key: key, locale: config.locale });
    fetch(config.endpoint + "/context?" + params.toString(), { headers: { Accept: "application/json" } })
      .then(function (response) {
        return response.ok ? response.json() : [];
      })
      .then(function (items) {
        if (items && items.length) renderPrior(items);
      })
      .catch(function () {
        // Best-effort context; ignore fetch/parse errors.
      });
  }

  function renderPrior(items) {
    if (!priorNode) return;

    var box = el("div", "i18np-prior");
    var title = el("p", "i18np-prior-title");
    title.textContent = t("priorTitle", "Already suggested (pending)");
    box.appendChild(title);

    var list = el("ul", "i18np-prior-list");
    items.forEach(function (item) {
      var row = document.createElement("li");
      var who = item.author_label ? " — " + item.author_label : "";
      row.textContent = "“" + item.proposed_value + "”" + who;
      list.appendChild(row);
    });
    box.appendChild(list);

    priorNode.replaceWith(box);
    priorNode = box;
  }

  function actions(key, currentValue) {
    var wrapper = el("div", "i18np-actions");

    var cancel = el("button", "i18np-btn i18np-btn-ghost");
    cancel.type = "button";
    cancel.textContent = t("cancel", "Cancel");
    cancel.addEventListener("click", close);

    saveButton = el("button", "i18np-btn i18np-btn-primary");
    saveButton.type = "button";
    saveButton.textContent = t("save", "Send suggestion");
    saveButton.addEventListener("click", function () {
      submit(key, currentValue);
    });

    wrapper.appendChild(cancel);
    wrapper.appendChild(saveButton);
    return wrapper;
  }

  function submit(key, currentValue) {
    var proposed = proposedInput.value.trim();
    if (!proposed) {
      showError(t("errorBlank", "Please enter a suggestion."));
      return;
    }

    saveButton.disabled = true;

    fetch(config.endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "X-CSRF-Token": csrfToken(),
      },
      body: JSON.stringify({
        suggestion: {
          translation_key: key,
          locale: config.locale,
          old_value: currentValue,
          proposed_value: proposed,
          comment: commentInput.value.trim(),
          page_url: window.location.href,
        },
      }),
    })
      .then(function (response) {
        if (response.ok) {
          close();
        } else {
          saveButton.disabled = false;
          showError(t("errorSave", "Could not save the suggestion."));
        }
      })
      .catch(function () {
        saveButton.disabled = false;
        showError(t("errorSave", "Could not save the suggestion."));
      });
  }

  function showError(message) {
    errorNode.textContent = message;
    errorNode.style.display = "";
  }

  // --- small DOM builders ---------------------------------------------------

  function heading(key) {
    var wrapper = el("div", "i18np-heading");
    var title = el("p", "i18np-title");
    title.id = "i18np-title"; // aria-labelledby target; only one dialog at a time
    title.textContent = t("title", "Suggest a translation fix");
    var code = el("code", "i18np-key");
    code.dir = "ltr"; // the key is a code path, never RTL prose
    code.textContent = key;
    wrapper.appendChild(title);
    wrapper.appendChild(code);
    return wrapper;
  }

  function field(label, control) {
    var wrapper = el("label", "i18np-field");
    var text = el("span", "i18np-label");
    text.textContent = label;
    wrapper.appendChild(text);
    wrapper.appendChild(control);
    return wrapper;
  }

  function readonly(value) {
    var node = el("p", "i18np-readonly");
    node.textContent = value;
    return node;
  }

  function textarea(value) {
    var node = el("textarea", "i18np-input");
    node.rows = 3;
    node.value = value;
    return node;
  }

  function input(placeholder) {
    var node = el("input", "i18np-input");
    node.type = "text";
    node.placeholder = placeholder;
    return node;
  }

  function el(tag, className) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    return node;
  }

  function csrfToken() {
    var meta = document.querySelector('meta[name="csrf-token"]');
    return meta ? meta.content : "";
  }

  // Light or dark as the page is, not as the system is: an app with its own
  // theme switch can differ from the system. Every such app marks its theme
  // differently (data-theme, a class), but `color-scheme` is where CSS says
  // which it is. A page that names neither or both leaves it to the system.
  function applyColorScheme() {
    var declared = (getComputedStyle(document.body).colorScheme || "").split(" ");
    var light = declared.indexOf("light") !== -1;
    var dark = declared.indexOf("dark") !== -1;
    if (light === dark) dark = prefersDark.matches;
    document.querySelectorAll(".i18np-pill,.i18np-overlay").forEach(function (node) {
      node.classList.toggle("i18np-dark", dark);
    });
  }

  // A theme switch changes an attribute on <html>, which outlives Turbo visits.
  function followColorScheme() {
    new MutationObserver(applyColorScheme).observe(document.documentElement, { attributes: true });
    if (prefersDark.addEventListener) prefersDark.addEventListener("change", applyColorScheme);
  }

  // --- styles ---------------------------------------------------------------

  function injectStyles() {
    var css = [
      // Only the strings that actually resolve to a key are editable, so only
      // those are highlighted. `outline` (not `border`) avoids any layout shift.
      ".i18np-active [data-i18n-key] { cursor: copy; outline: 1px dashed rgba(37, 99, 235, 0.5); outline-offset: 2px; }",
      ".i18np-active [data-i18n-key]:hover { outline: 2px dashed #2563eb; outline-offset: 2px; background: rgba(37, 99, 235, 0.08); }",
      ".i18np-pill { position: fixed; bottom: 16px; left: 16px; z-index: " + (Z + 1) + ";",
      "  font: 13px/1.2 system-ui, sans-serif; padding: 9px 14px; border-radius: 999px;",
      "  border: 1px solid rgba(0,0,0,.15); background: #fff; color: #111; cursor: pointer;",
      "  box-shadow: 0 4px 14px rgba(0,0,0,.18); }",
      ".i18np-pill-on { background: #2563eb; color: #fff; border-color: #2563eb; }",
      ".i18np-overlay { position: fixed; inset: 0; z-index: " + (Z + 2) + "; display: flex;",
      "  align-items: center; justify-content: center; padding: 16px;",
      "  background: rgba(0,0,0,.45); cursor: default; }",
      ".i18np-panel { width: 28rem; max-width: 100%; max-height: 90vh; overflow: auto;",
      "  overscroll-behavior: contain;",
      "  background: #fff; color: #111; border-radius: 12px; padding: 20px;",
      "  box-shadow: 0 20px 60px rgba(0,0,0,.35); font: 14px/1.5 system-ui, sans-serif; }",
      ".i18np-panel > * + * { margin-top: 14px; }",
      ".i18np-title { font-weight: 700; font-size: 15px; margin: 0; }",
      ".i18np-key { display: block; margin-top: 2px; font-size: 12px; color: #666;",
      "  word-break: break-all; font-family: ui-monospace, monospace; }",
      ".i18np-field { display: block; }",
      ".i18np-label { display: block; margin-bottom: 4px; font-size: 12px; color: #666; }",
      ".i18np-readonly { margin: 0; padding: 8px 10px; background: #f4f4f5; border-radius: 8px; }",
      ".i18np-input { display: block; width: 100%; box-sizing: border-box; padding: 8px 10px;",
      "  border: 1px solid #d4d4d8; border-radius: 8px; font: inherit; }",
      ".i18np-prior { padding: 10px 12px; background: #f4f4f5; border-radius: 8px; font-size: 13px; }",
      ".i18np-prior-title { margin: 0 0 4px; font-weight: 600; color: #555; }",
      ".i18np-prior-list { margin: 0; padding-left: 18px; }",
      ".i18np-error { margin: 0; color: #dc2626; font-size: 13px; }",
      ".i18np-actions { display: flex; justify-content: flex-end; gap: 8px; }",
      ".i18np-btn { padding: 8px 14px; border-radius: 8px; border: 1px solid transparent;",
      "  font: inherit; cursor: pointer; }",
      ".i18np-btn-ghost { background: transparent; color: #111; }",
      ".i18np-btn-primary { background: #2563eb; color: #fff; }",
      ".i18np-btn[disabled] { opacity: .6; cursor: default; }",

      // Dark mode; applyColorScheme() decides when. Only the surfaces that
      // carry their own background/color above are overridden here — the blue
      // accents stay the same in both themes.
      // :where() keeps the weight of the light rules, so a host's override of
      // one still beats both.
      ".i18np-overlay { color-scheme: light; }",
      ".i18np-overlay:where(.i18np-dark) { color-scheme: dark; }",
      ".i18np-pill:where(.i18np-dark) { background: #1f1f23; color: #f4f4f5; border-color: rgba(255,255,255,.18);",
      "  box-shadow: 0 4px 14px rgba(0,0,0,.5); }",
      ".i18np-pill-on:where(.i18np-dark) { background: #2563eb; color: #fff; border-color: #2563eb; }",
      ".i18np-overlay:where(.i18np-dark) { background: rgba(0,0,0,.65); }",
      ":where(.i18np-dark) .i18np-panel { background: #1f1f23; color: #f4f4f5;",
      "  box-shadow: 0 20px 60px rgba(0,0,0,.7); }",
      ":where(.i18np-dark) .i18np-key { color: #a1a1aa; }",
      ":where(.i18np-dark) .i18np-label { color: #a1a1aa; }",
      ":where(.i18np-dark) .i18np-readonly { background: #2a2a30; }",
      ":where(.i18np-dark) .i18np-input { background: #2a2a30; color: #f4f4f5; border-color: #3f3f46; }",
      ":where(.i18np-dark) .i18np-input::placeholder { color: #a1a1aa; }",
      ":where(.i18np-dark) .i18np-prior { background: #2a2a30; }",
      ":where(.i18np-dark) .i18np-prior-title { color: #d4d4d8; }",
      ":where(.i18np-dark) .i18np-error { color: #f87171; }",
      ":where(.i18np-dark) .i18np-btn-ghost { color: #f4f4f5; }",

      // Full-screen popover on small screens — no bottom sheet, no animation.
      // Selectors are at least as specific as the base rules and this block
      // comes last, so the mobile values win.
      "@media (max-width: 480px) {",
      "  .i18np-overlay { padding: 0; }",
      "  .i18np-overlay .i18np-panel { position: fixed; top: 0; right: 0; bottom: 0; left: 0;",
      "    width: 100%; height: 100dvh; max-height: 100dvh; border-radius: 0; margin: 0; }",
      // 16px inputs stop iOS Safari from zooming the page on focus.
      "  .i18np-panel input.i18np-input, .i18np-panel textarea.i18np-input,",
      "  .i18np-panel select { font-size: 16px; }",
      // Keep the action row clear of the iPhone home indicator (its own
      // padding-bottom is 0; the panel padding sits outside the row).
      "  .i18np-panel .i18np-actions { padding-bottom: calc(0px + env(safe-area-inset-bottom)); }",
      "}",
    ].join("\n");

    // Re-inject only when the CSS changed. Turbo keeps <head> across visits, so
    // a stale <style> would otherwise pin old CSS after a shipped update, even
    // while fresh widget.js runs — as self-freshening as the fingerprinted URL.
    var existing = document.getElementById("i18np-styles");
    if (existing && existing.textContent === css) return;
    if (existing) existing.remove();

    var style = document.createElement("style");
    style.id = "i18np-styles";
    style.textContent = css;
    document.head.appendChild(style);
  }
})();
