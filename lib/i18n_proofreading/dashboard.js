/*
 * i18n_proofreading dashboard — the suggestion queue, drawn in the browser from
 * its JSON API (<mount>/dashboard/...). Served as a same-origin script so it
 * works under strict CSPs (no inline handlers), with no framework and no build
 * step.
 *
 * The page is a shell: a <script data-i18n-proofreading-dashboard> config block
 * (which page this is, the API's path, the labels) and an empty #ip-inbox. Two
 * pages fill it:
 *
 *   index   the queue, with the selected suggestion beside it (?suggestion_id=)
 *   show    one suggestion on its own (/suggestions/:id)
 *
 * The dashboard is read-only: nothing here writes. Two sections follow: what
 * only this gem has, then the shared core every gem in the family draws its
 * dashboard with. What people submit is only ever set as text (textContent,
 * attribute values), never as HTML.
 */
(function () {
  "use strict";

  var GEM = "i18n_proofreading";
  var ROOT_ID = "ip-inbox";
  var config = null;
  var strings = {};

  /* -------------------------------------------------------------------------
   * GEM-SPECIFIC — i18n_proofreading only: what a row and a suggestion look
   * like. Nothing can be done to one.
   * ----------------------------------------------------------------------- */

  function pages() {
    return {
      path: "/suggestions",
      param: "suggestion_id",
      list: "suggestions",
      record: "suggestion",
      defaultStatus: "pending",
      search: false,
      selects: [{
        name: "locale",
        label: strings.locale,
        all: strings.all_locales,
        options: function (data) {
          return data.locales.map(function (locale) { return { value: locale, label: locale }; });
        }
      }],
      row: suggestionRow,
      detail: suggestionPanel,
      onList: tidyFilters
    };
  }

  function suggestionRow(suggestion) {
    var meta = [el("span", { text: "#" + suggestion.id })];
    if (suggestion.author) meta.push(el("span", { text: suggestion.author }));
    return {
      main: [
        el("span", { class: "record-topline" }, [
          el("code", { class: "key", text: suggestion.translation_key }),
          el("span", { class: "badge locale", text: suggestion.locale }),
          timeEl(suggestion.created_at)
        ]),
        el("span", { class: "record-copy", dir: "auto", text: suggestion.excerpt }),
        el("span", { class: "muted record-meta" }, meta)
      ],
      side: el("span", { class: "record-side" }, [statusBadge(suggestion.status)])
    };
  }

  function suggestionPanel(suggestion) {
    var head = el("div", { class: "panel-head" }, [
      el("h1", {}, [
        el("code", { class: "key", text: suggestion.translation_key }), " ",
        el("span", { class: "badge locale", text: suggestion.locale }), " ",
        statusBadge(suggestion.status), " ",
        el("span", { class: "case-id", text: "#" + suggestion.id })
      ])
    ]);

    var meta = definitions([
      [strings.from, suggestion.author],
      [strings.page, suggestion.page_url && outsideLink(suggestion.page_url)],
      [strings.received, dateTime(suggestion.created_at)]
    ]);
    meta.className = "meta-list";

    var diff = el("dl", { class: "diff" }, [
      el("dt", { text: strings.current_value }),
      el("dd", {}, [el("span", { class: "old", dir: "auto", text: suggestion.old_value || "—" })]),
      el("dt", { text: strings.suggested }),
      el("dd", {}, [el("span", { class: "new", dir: "auto", text: suggestion.proposed_value })])
    ]);
    var proposal = el("article", { class: "card pad" }, [diff]);
    if (suggestion.comment) proposal.appendChild(el("div", { class: "comment", dir: "auto", text: suggestion.comment }));

    return el("section", { class: "detail-panel" }, [
      head,
      el("div", { class: "detail-scroll" }, [el("article", { class: "card pad" }, [meta]), proposal])
    ]);
  }

  function statusBadge(status) {
    return el("span", { class: "badge status-" + status, text: strings.statuses[status] || status });
  }

  // The locale filter, as the page always had it: a label above the select, a
  // Filter button below it, and nothing at all (no empty bar) while there is
  // only one locale to be had. The select submits on change, so the button is
  // there for the look and for anyone who prefers it.
  function tidyFilters(_data, root) {
    var filters = root.querySelector(".filters");
    var select = filters && filters.querySelector("select");
    if (!select) return;
    select.id = "i18np-locale";
    if (!filters.querySelector("label")) {
      filters.insertBefore(el("label", { for: "i18np-locale", text: strings.locale }), select);
    }
    if (!filters.querySelector("button")) filters.appendChild(el("button", { type: "submit", text: strings.filter }));
    filters.hidden = select.hidden;
    filters.style.display = select.hidden ? "none" : "";
  }

  /* -------------------------------------------------------------------------
   * SHARED CORE — identical in testimonials, ideasbugs, product_tours and
   * i18n_proofreading. Diff it against a sibling gem before changing it, and
   * carry the change to the others. livechat's inbox is a conversation rather
   * than a queue of records, so it shares only the plumbing at the end.
   * ----------------------------------------------------------------------- */

  var POLL_MS = 15000;
  var SELECTED = {};
  SELECTED[GEM] = true;

  function ready(fn) {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", fn);
    } else {
      fn();
    }
  }

  ready(function () {
    var block = document.querySelector("script[data-" + GEM.replace(/_/g, "-") + "-dashboard]");
    var root = document.getElementById(ROOT_ID);
    if (!block || !root) return;
    try { config = JSON.parse(block.textContent); } catch (e) { return; }
    strings = config.strings || {};
    // Turbo Drive restores a page from its cache as it was left, already drawn.
    root.textContent = "";

    var page = pages();
    if (config.mode === "index") queuePage(root, page);
    else if (config.mode === "show") recordPage(root, page);
  });

  // The list on the left, the selected record on the right. State lives in the
  // URL (status, q, the selects, page, the selected record), so every row, tab
  // and pager link is a real link, and Back walks through what was opened.
  function queuePage(root, page) {
    var state = stateFromUrl(page);
    var token = null;
    var listRequest = 0;
    var detail = el("main", { class: "dashboard-detail", "aria-label": strings.current });
    var tabs = el("div", { class: "tabs" });
    var filters = el("form", { class: "filters", role: "search" });
    var list = el("div", { class: "record-list" });
    var pager = el("div", { class: "pager" });
    var sidebar = el("aside", { class: "dashboard-sidebar", "aria-label": strings.list });
    var shell = el("div", { class: "dashboard-shell" }, [sidebar, detail]);
    if (page.defaultStatus) sidebar.appendChild(tabs);
    if (page.search || page.selects.length) sidebar.appendChild(filters);
    sidebar.append(list, pager);
    root.appendChild(shell);

    var selects = page.selects.map(function (options) {
      var select = el("select", { name: options.name, "aria-label": options.label });
      select.hidden = true;
      select.addEventListener("change", function () { filters.requestSubmit(); });
      filters.appendChild(select);
      return select;
    });
    var search = null;
    if (page.search) {
      search = el("input", {
        type: "search", name: "q", placeholder: strings.search_placeholder, "aria-label": strings.search
      });
      filters.append(search, el("button", { type: "submit", text: strings.search }));
    }

    filters.addEventListener("submit", function (event) {
      event.preventDefault();
      var next = { status: state.status, q: search ? search.value.trim() : "", page: 1, record: null };
      selects.forEach(function (select) { next[select.name] = select.value; });
      go(next);
    });

    // Plain left clicks on our own links navigate in place; anything else
    // (a new tab, a modifier) is left to the browser, since the href is real.
    root.addEventListener("click", function (event) {
      var link = event.target.closest && event.target.closest("a[data-state]");
      if (!link || event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      go(JSON.parse(link.getAttribute("data-state")));
    });
    window.addEventListener("popstate", onPopState);
    document.addEventListener("visibilitychange", check);
    var timer = setInterval(check, POLL_MS);

    var open = openRecord(detail, page, {
      index: true,
      link: stateLink,
      go: function (target) { go(within(target)); },
      changed: loadList,
      // Deleted, or a link to a record that is gone: show the list.
      close: function () {
        state.record = null;
        history.replaceState(SELECTED, "", urlFor(page, state));
        apply(true);
      },
      back: function () { return stateLink({ record: null }, strings.back); }
    });

    apply(true);

    function onPopState(event) {
      if (root.isConnected) {
        state = stateFromUrl(page);
        return apply(true);
      }
      // The host replaced the page (Turbo Drive). Back into one of our own
      // entries finds nothing of ours to update, so load it afresh.
      window.removeEventListener("popstate", onPopState);
      if (event.state && event.state[GEM] && !document.getElementById(ROOT_ID)) window.location.reload();
    }

    // Where a link inside a record leads: the same list, unless it names
    // another status, whose list starts from its first page.
    function within(target) {
      var next = {};
      Object.keys(state).forEach(function (key) { next[key] = state[key]; });
      if (target.status && target.status !== state.status) next.page = 1;
      Object.keys(target).forEach(function (key) { next[key] = target[key]; });
      return next;
    }

    function go(next) {
      var listChanged = Object.keys(next).some(function (key) {
        return key !== "record" && String(next[key] || "") !== String(state[key] || "");
      });
      state = next;
      history.pushState(SELECTED, "", urlFor(page, state));
      apply(listChanged);
    }

    function apply(reloadList) {
      if (search) search.value = state.q || "";
      shell.classList.toggle("has-selected", !!state.record);
      if (reloadList) loadList();
      else markActiveRow();
      if (state.record) open(state.record);
      else showNothingSelected();
    }

    function showNothingSelected() {
      open(null);
      detail.appendChild(el("div", { class: "empty-state" }, [
        el("h2", { text: strings.select }),
        el("p", { class: "muted", text: strings.select_hint })
      ]));
    }

    function loadList() {
      var request = ++listRequest;
      var params = { status: state.status, q: state.q, page: state.page > 1 ? state.page : null };
      selects.forEach(function (select) { params[select.name] = state[select.name]; });
      return api("GET", page.path + query(params)).then(function (response) {
        // A slower answer to an earlier click must not replace a newer one.
        if (!response.ok || request !== listRequest) return;
        var data = response.data;
        token = data.token;
        if (data.status) state.status = data.status;
        if (page.defaultStatus) renderTabs(data);
        renderSelects(data);
        renderRows(data);
        renderPager(data);
        if (page.onList) page.onList(data, root);
      }).catch(ignore);
    }

    // A cheap token first; the list itself only when something moved. Never
    // in a background tab, nor while a search is being typed.
    function check() {
      if (!root.isConnected) {
        clearInterval(timer);
        document.removeEventListener("visibilitychange", check);
        return;
      }
      if (document.hidden || (search && search.value.trim() !== (state.q || ""))) return;
      api("GET", page.path + "/token").then(function (response) {
        if (response.ok && response.data.token !== token) loadList();
      }).catch(ignore);
    }

    function renderTabs(data) {
      redraw(tabs, function () {
        Object.keys(data.counts).forEach(function (status) {
          var link = stateLink({ status: status, page: 1, record: null });
          if (status === data.status) {
            link.className = "active";
            link.setAttribute("aria-current", "true");
          }
          link.append(strings.statuses[status] || status, " ");
          link.appendChild(el("span", { class: "count", text: String(data.counts[status]) }));
          tabs.appendChild(link);
        });
      });
    }

    // A select with nothing to choose between stays hidden.
    function renderSelects(data) {
      selects.forEach(function (select, index) {
        if (select === document.activeElement && !select.hidden && select.value === (state[select.name] || "")) return;
        var options = page.selects[index].options(data);
        select.hidden = options.length < 2;
        select.textContent = "";
        select.appendChild(el("option", { value: "", text: page.selects[index].all }));
        options.forEach(function (option) {
          select.appendChild(el("option", { value: option.value, text: option.label }));
        });
        select.value = state[select.name] || "";
        if (select.selectedIndex < 0) select.value = "";
      });
    }

    function renderRows(data) {
      var records = data[page.list];
      redraw(list, function () {
        if (!records.length) return list.appendChild(el("div", { class: "empty", text: strings.empty }));
        records.forEach(function (record) {
          var parts = page.row(record);
          var row = stateLink({ record: record.id });
          row.className = "record-row";
          row.setAttribute("data-record-id", record.id);
          row.appendChild(el("span", { class: "record-main" }, parts.main));
          if (parts.side) row.appendChild(parts.side);
          list.appendChild(row);
        });
      });
      markActiveRow();
    }

    function renderPager(data) {
      redraw(pager, function () {
        pager.append(
          el("span", {}, data.page > 1 ? [stateLink({ page: data.page - 1, record: null }, strings.newer)] : []),
          el("span", {}, data.more ? [stateLink({ page: data.page + 1, record: null }, strings.older)] : [])
        );
      });
    }

    function markActiveRow() {
      list.querySelectorAll(".record-row").forEach(function (row) {
        var active = String(state.record) === row.getAttribute("data-record-id");
        row.classList.toggle("active", active);
        if (active) row.setAttribute("aria-current", "true");
        else row.removeAttribute("aria-current");
      });
    }

    // The list refreshes under whoever is tabbing through it: put the focus
    // back on the link that leads where the focused one did.
    function redraw(container, draw) {
      var focused = container.contains(document.activeElement) ? document.activeElement.getAttribute("href") : null;
      container.textContent = "";
      draw();
      if (!focused) return;
      container.querySelectorAll("a[data-state]").forEach(function (link) {
        if (link.getAttribute("href") === focused) link.focus({ preventScroll: true });
      });
    }

    function stateLink(target, text) {
      var next = within(target);
      // data-turbo="false": in a host layout running Turbo Drive, these
      // clicks are ours to handle in place, not Turbo visits.
      var link = el("a", { href: urlFor(page, next), text: text, "data-turbo": "false" });
      link.setAttribute("data-state", JSON.stringify(next));
      return link;
    }
  }

  // One record, filling the page: what a link from an email or the host opens.
  function recordPage(root, page) {
    var blank = { status: page.defaultStatus, page: 1 };
    var href = function (target) {
      return urlFor(page, { status: target.status || blank.status, page: 1, record: target.record });
    };
    openRecord(root, page, {
      link: function (target, text) { return el("a", { href: href(target), text: text }); },
      go: function (target) { window.location.assign(href(target)); },
      changed: function () {},
      close: function () { window.location.assign(config.index_path); }
    })(config.record_id);
  }

  // Draws one record into `container`, and returns the function that does it
  // for an id (or clears it, for null). page.detail builds the panel from the
  // record and a `ui` to act through:
  //
  //   ui.errors         the element a refused write explains itself in
  //   ui.write          sends a change; its callback gets the response data
  //   ui.update         redraws the panel from a response, and the list; the
  //                     panel stays scrolled and focused where it was
  //   ui.open/ui.link   go to, or link to, another { status, record }
  //   ui.close          leaves a record that is gone
  function openRecord(container, page, around) {
    var shown = null;
    var request = 0;
    var pressed = -1;

    return function open(id) {
      if (id !== null && String(id) === String(shown)) return;
      shown = id;
      pressed = -1;
      request += 1;
      container.textContent = "";
      if (id === null) return;

      var current = request;
      api("GET", page.path + "/" + encodeURIComponent(id)).then(function (response) {
        if (current !== request) return;
        if (response.status === 404) return around.close();
        if (response.ok) draw(response.data);
      }).catch(ignore);

      function draw(data) {
        var before = container.querySelector(".detail-scroll");
        var top = before ? before.scrollTop : 0;
        var errors = el("p", { class: "flash alert", role: "alert" });
        errors.hidden = true;
        var ui = {
          errors: errors,
          index: !!around.index,
          link: around.link,
          // Forget what is shown, so going to this same record draws it afresh.
          open: function (target) { shown = null; around.changed(); around.go(target); },
          close: function () { shown = null; around.close(); },
          update: function (next) { around.changed(); draw(next); },
          write: function (method, path, fields, done) { write(method, path, fields, done, errors, current); }
        };
        container.textContent = "";
        if (around.back) container.appendChild(el("p", { class: "mobile-back" }, [around.back()]));
        container.appendChild(page.detail(data[page.record], ui));
        var after = container.querySelector(".detail-scroll");
        if (after) after.scrollTop = top;
        // The button just pressed is gone with the old panel: focus the one in
        // its place, so a keyboard carries on from there.
        var buttons = container.querySelectorAll("button");
        if (pressed >= 0 && buttons.length) buttons[Math.min(pressed, buttons.length - 1)].focus({ preventScroll: true });
        pressed = -1;
      }

      // Disables the panel's buttons while a change is on its way, so a double
      // click is one change.
      function write(method, path, fields, done, errors, from) {
        var buttons = Array.prototype.slice.call(container.querySelectorAll("button:not([disabled])"));
        // Noted before disabling, which takes the focus away.
        pressed = Array.prototype.indexOf.call(container.querySelectorAll("button"), document.activeElement);
        var release = function () { buttons.forEach(function (button) { button.disabled = false; }); };
        var body = null;
        if (fields) {
          body = new FormData();
          Object.keys(fields).forEach(function (key) { body.append(key, fields[key]); });
        }
        buttons.forEach(function (button) { button.disabled = true; });
        errors.hidden = true;
        api(method, path, body).then(function (response) {
          release();
          if (from !== request) return around.changed();
          if (response.ok) return done(response.data);
          if (response.status === 404) {
            shown = null;
            return around.close();
          }
          errors.hidden = false;
          errors.textContent = ((response.data && response.data.errors) || []).join(" ");
        }).catch(release);
      }
    };
  }

  // The status a record is in is lit and inert; every other one moves it there.
  function statusSwitch(statuses, current, onPick) {
    var node = el("div", { class: "status-switch" });
    Object.keys(statuses).forEach(function (status) {
      var button = el("button", { type: "button", class: "status-" + status, text: statuses[status] });
      if (status === current) {
        button.classList.add("current");
        button.setAttribute("aria-current", "true");
      } else {
        button.title = strings["move_to_" + status] || statuses[status];
        button.addEventListener("click", function () { onPick(status); });
      }
      node.appendChild(button);
    });
    return node;
  }

  // <dl> from [label, value, class] rows, leaving out those with no value.
  function definitions(rows) {
    var node = el("dl");
    rows.forEach(function (row) {
      if (row[1] === null || row[1] === undefined || row[1] === "") return;
      node.append(el("dt", { text: row[0] }), el("dd", { class: row[2] }, [row[1]]));
    });
    return node;
  }

  // A URL someone submitted. Only http(s) becomes a link.
  function outsideLink(url) {
    if (!/^https?:\/\//i.test(url)) return String(url);
    return el("a", { href: url, target: "_blank", rel: "noopener", text: url });
  }

  function timeEl(iso) {
    return el("span", { class: "muted record-time", title: dateTime(iso), text: timeAgo(iso) });
  }

  function fill(template, values) {
    return String(template).replace(/%\{(\w+)\}/g, function (_match, key) { return values[key]; });
  }

  function dateTime(iso) {
    if (!iso) return "";
    var options = { dateStyle: "medium", timeStyle: "short" };
    try {
      return new Date(iso).toLocaleString(config.locale, options);
    } catch (e) {
      return new Date(iso).toLocaleString("en", options);
    }
  }

  function stateFromUrl(page) {
    var params = new URLSearchParams(window.location.search);
    var state = {
      status: params.get("status") || page.defaultStatus || "",
      q: params.get("q") || "",
      page: Math.max(parseInt(params.get("page"), 10) || 1, 1),
      record: params.get(page.param) || null
    };
    page.selects.forEach(function (select) { state[select.name] = params.get(select.name) || ""; });
    return state;
  }

  function urlFor(page, state) {
    var params = {
      status: state.status === page.defaultStatus ? null : state.status,
      q: state.q,
      page: state.page > 1 ? state.page : null
    };
    page.selects.forEach(function (select) { params[select.name] = state[select.name]; });
    params[page.param] = state.record;
    return config.index_path + query(params);
  }

  // --- Links in text ---------------------------------------------------------

  // Text, with web addresses and emails as links. Built from text nodes and
  // anchors only, never HTML, and only http(s) and mailto hrefs come out.
  var LINK_PATTERN = /\b(?:https?:\/\/|www\.)[^\s<>"]+|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/gi;

  function linkify(parent, text) {
    var index = 0;
    var match;
    LINK_PATTERN.lastIndex = 0;
    while ((match = LINK_PATTERN.exec(text))) {
      var found = trimLink(match[0]);
      var href = linkHref(found);
      if (!href) continue;
      if (match.index > index) parent.appendChild(document.createTextNode(text.slice(index, match.index)));
      var link = el("a", { class: "msg-link", href: href, text: found });
      if (href.indexOf("mailto:") !== 0) {
        link.target = "_blank";
        link.rel = "noopener noreferrer";
      }
      parent.appendChild(link);
      index = match.index + found.length;
      LINK_PATTERN.lastIndex = index;
    }
    if (index < text.length) parent.appendChild(document.createTextNode(text.slice(index)));
  }

  // Sentence punctuation after a link isn't part of it, nor is a closing
  // bracket the link never opened: "(see https://x.com/a)" links x.com/a.
  function trimLink(url) {
    while (url.length) {
      var last = url.charAt(url.length - 1);
      var pair = { ")": "(", "]": "[", "}": "{" }[last];
      if (".,;:!?'\"*_".indexOf(last) !== -1 ||
          (pair && url.split(pair).length < url.split(last).length)) {
        url = url.slice(0, -1);
      } else {
        break;
      }
    }
    return url;
  }

  function linkHref(text) {
    if (/^https?:\/\/[^/?#.]+\.[^/?#]/i.test(text)) return text;
    if (/^www\.[^/?#.]+\.[^/?#]/i.test(text)) return "https://" + text;
    if (text.indexOf("@") > 0 && !/^[a-z]+:/i.test(text)) return "mailto:" + text;
    return null;
  }

  // --- Plumbing --------------------------------------------------------------

  // Every request to the dashboard's API. Writes carry the CSRF token from the
  // config block. A response that is not JSON is not the API answering — a
  // host's login redirect after the session expired, or an error page — so
  // reload and let the server say what it says to a full page load.
  function api(method, path, body) {
    var headers = { Accept: "application/json" };
    if (method !== "GET") headers["X-CSRF-Token"] = config.csrf_token;
    return fetch(config.api + path, {
      method: method, headers: headers, body: body || undefined, credentials: "same-origin"
    }).then(function (response) {
      if (response.status === 204) return { ok: true, status: 204, data: null };
      var type = response.headers.get("content-type") || "";
      if (response.redirected || type.indexOf("application/json") === -1) return reloadOnce();
      return response.json().then(function (data) {
        // Signed out (401/403), or a 422 that is not a validation error: the
        // CSRF token went stale, and a fresh page carries a fresh one.
        var stale = response.status === 422 && !(data && data.errors);
        if (response.status === 401 || response.status === 403 || stale) return reloadOnce();
        return { ok: response.ok, status: response.status, data: data };
      });
    });
  }

  // Reload, but never in a loop: the page itself may render fine while the
  // API keeps failing (an error page from a proxy, a host rescue_from). After
  // one reload in a minute, the failure is left to the next poll.
  function reloadOnce() {
    var key = GEM + ":dashboard-reloaded-at";
    var last = 0;
    try { last = parseInt(window.sessionStorage.getItem(key), 10) || 0; } catch (e) { /* storage off */ }
    if (Date.now() - last > 60000) {
      try { window.sessionStorage.setItem(key, String(Date.now())); } catch (e) { /* storage off */ }
      window.location.reload();
    }
    return Promise.reject(new Error("Not a dashboard API response"));
  }

  function query(params) {
    var parts = [];
    Object.keys(params).forEach(function (key) {
      var value = params[key];
      if (value === null || value === undefined || value === "") return;
      parts.push(encodeURIComponent(key) + "=" + encodeURIComponent(value));
    });
    return parts.length ? "?" + parts.join("&") : "";
  }

  // Builds an element. Every value lands as an attribute or as text, so
  // nothing a person submitted can ever become markup.
  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (key) {
      var value = attrs[key];
      if (value === null || value === undefined) return;
      if (key === "text") node.textContent = value;
      else if (key === "class") node.className = value;
      else node.setAttribute(key, value);
    });
    (children || []).forEach(function (child) {
      node.appendChild(typeof child === "object" ? child : document.createTextNode(String(child)));
    });
    return node;
  }

  function timeAgo(iso) {
    if (!iso || !window.Intl || !Intl.RelativeTimeFormat) return "";
    var seconds = (new Date(iso).getTime() - Date.now()) / 1000;
    var units = [["year", 31536000], ["month", 2592000], ["week", 604800], ["day", 86400],
                 ["hour", 3600], ["minute", 60], ["second", 1]];
    var format;
    try {
      format = new Intl.RelativeTimeFormat(config.locale, { numeric: "auto" });
    } catch (e) {
      format = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
    }
    for (var i = 0; i < units.length; i++) {
      if (Math.abs(seconds) >= units[i][1] || units[i][0] === "second") {
        return format.format(Math.round(seconds / units[i][1]), units[i][0]);
      }
    }
    return "";
  }

  function ignore() { /* a transient network error: the next tick retries */ }
})();
