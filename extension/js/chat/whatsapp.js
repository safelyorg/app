"use strict";
// Safely on WhatsApp Web: check the business you are chatting with,
// from the chat itself (backend services/features/chat_checks.rs).
//
// Runs only on web.whatsapp.com (manifest.json). The ordinary listing
// panel (core/panel.ts) does not run there.
//
// What it reads, and when (the privacy policy says the same):
// - Nothing until the user clicks "Check this chat".
// - Then only the one chat that is open: its name and its messages,
//   while the check is open. Never the chat list or other chats.
// - It never sends a message. "Put in chat" writes the question in
//   WhatsApp's message box; the user presses Enter.
//
// The flow: the user's setup (Settings: vendors or merchants) picks the
// questions. The panel shows them one by one; Claude (on the server)
// ticks the ones the other person answered. "Check now" runs the same
// check as the vendor / merchant form and shows the score here and on
// the dashboard.
(function () {
    "use strict";
    if (document.getElementById("safely-chat-root"))
        return;
    // ── Server addresses (the same rule as core/api.ts) ──
    function detectEnv() {
        try {
            const manifest = globalThis.chrome?.runtime?.getManifest?.();
            return manifest && manifest.update_url ? "production" : "local";
        }
        catch (e) {
            return "local";
        }
    }
    const ENV = detectEnv();
    const API_BASE = ENV === "local" ? "http://localhost:3000/api/v1" : "https://safely.sh/api/v1";
    const SITE_BASE = ENV === "local" ? "http://localhost:3000" : "https://safely.sh";
    // How long to wait after the last new message before reading the
    // chat (several messages in a row are read together).
    const READ_AFTER_MS = 2500;
    // Messages already in the chat when the check starts that are read
    // (the answers may be there already).
    const FIRST_READ = 20;
    // Waiting for the result after "Check now".
    const RESULT_EVERY_MS = 4000;
    const RESULT_MAX_MS = 3 * 60 * 1000;
    function tr(en, vars) {
        const i18n = window.__safelyI18n;
        if (i18n)
            return i18n.t(en, vars);
        if (!vars)
            return en;
        return en.replace(/\{(\w+)\}/g, (whole, key) => Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key]) : whole);
    }
    function esc(text) {
        const div = document.createElement("div");
        div.textContent = text == null ? "" : String(text);
        return div.innerHTML;
    }
    // ── Safely's server, through the background script (like
    // safelyFetch in scrapers/index.ts), signed in with the saved token ──
    async function token() {
        try {
            const r = await chrome.storage.local.get("safely_session_token");
            const value = r && r.safely_session_token;
            return typeof value === "string" && value ? value : null;
        }
        catch (e) {
            return null;
        }
    }
    async function api(path, method = "GET", body) {
        const t = await token();
        if (!t)
            return { status: 401, data: null };
        const headers = { Authorization: "Bearer " + t };
        if (body !== undefined)
            headers["Content-Type"] = "application/json";
        const message = {
            type: "SAFELY_API_REQUEST",
            url: API_BASE + path,
            method,
            headers,
            body: body === undefined ? null : JSON.stringify(body),
        };
        const reply = await new Promise((resolve) => {
            try {
                chrome.runtime.sendMessage(message, (response) => {
                    void chrome.runtime.lastError;
                    resolve(response ?? null);
                });
            }
            catch (e) {
                resolve(null);
            }
        });
        if (!reply || reply.networkError)
            return { status: 0, data: null };
        let data = null;
        try {
            data = reply.text ? JSON.parse(reply.text) : null;
        }
        catch (e) {
            data = null;
        }
        return { status: reply.status, data };
    }
    // ── Reading WhatsApp Web (only the open chat) ──
    // WhatsApp changes its page now and then; each reader has a second
    // way to find the same thing.
    function chatPane() {
        return document.getElementById("main");
    }
    // The name at the top of the open chat ("" when no chat is open).
    function chatName() {
        const main = chatPane();
        if (!main)
            return "";
        const header = main.querySelector("header");
        if (!header)
            return "";
        // The name is a span with dir="auto". The header also has buttons
        // with their own titles ("Contact info", "Search"...), which are
        // never the name.
        const named = header.querySelector('span[dir="auto"][title]');
        const plain = header.querySelector('span[dir="auto"]');
        const name = (named && (named.getAttribute("title") || named.textContent)) ||
            (plain && plain.textContent) ||
            "";
        return name.trim().slice(0, 120);
    }
    // The open chat's messages that have text, oldest first. A message
    // quoted inside another one is not read twice.
    function readMessages() {
        const main = chatPane();
        if (!main)
            return [];
        const out = [];
        main.querySelectorAll("[data-id]").forEach((el) => {
            if (el.parentElement && el.parentElement.closest("[data-id]"))
                return;
            const id = el.getAttribute("data-id") || "";
            const textEl = el.querySelector(".copyable-text .selectable-text") ||
                el.querySelector(".selectable-text");
            const text = ((textEl && (textEl.innerText || textEl.textContent)) || "").trim();
            if (!id || !text)
                return;
            const me = id.indexOf("true_") === 0 || !!el.closest(".message-out");
            const pre = el.querySelector("[data-pre-plain-text]");
            const at = pre ? ((pre.getAttribute("data-pre-plain-text") || "").match(/\[([^\]]+)\]/) || [])[1] || null : null;
            out.push({ id, me, text, at });
        });
        return out;
    }
    // Writes the question in WhatsApp's message box. Never sends it: the
    // user presses Enter. False when the box was not found.
    function putInChat(text) {
        const box = document.querySelector('footer div[contenteditable="true"][role="textbox"]') ||
            document.querySelector('footer div[contenteditable="true"]');
        if (!box)
            return false;
        box.focus();
        let done = false;
        try {
            done = document.execCommand("insertText", false, text);
        }
        catch (e) {
            done = false;
        }
        if (!done) {
            try {
                const data = new DataTransfer();
                data.setData("text/plain", text);
                box.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
                done = true;
            }
            catch (e) {
                done = false;
            }
        }
        return done;
    }
    // ── The panel: the same parts and styles as the listing panel
    // (core/panel.ts, css/panel_shell.css, toolbar.css, risk_tab.css,
    // intelligence_tab.css), so it looks and opens the same way ──
    // The panel's fonts, shipped in the extension (as in core/panel.ts).
    const FONTS = [
        ["Safely Sans", "fonts/inter-400.woff2", "400"],
        ["Safely Sans", "fonts/inter-500.woff2", "500"],
        ["Safely Sans", "fonts/inter-600.woff2", "600"],
        ["Safely Sans", "fonts/inter-700.woff2", "700"],
        ["Safely Sans", "fonts/inter-800.woff2", "800"],
        ["Safely Display", "fonts/gasoek-one.woff2", "400"],
    ];
    FONTS.forEach(([family, file, weight]) => {
        fetch(chrome.runtime.getURL(file))
            .then((res) => res.arrayBuffer())
            .then((data) => new FontFace(family, data, { weight, display: "swap" }).load())
            .then((face) => document.fonts.add(face))
            .catch(() => undefined);
    });
    const CHECK_ICON = '<svg class="safely-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
    const CHEVRON = '<svg class="safely-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>';
    // A speech bubble: the toolbar button and the "check this chat" icon.
    const ICON_CHAT = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.4 8.4 0 01-9 8.4 8.6 8.6 0 01-3.9-.9L3 20l1.1-4.4A8.4 8.4 0 1121 11.5z"></path></svg>';
    const ICON_SIGNIN = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h4a2 2 0 012 2v14a2 2 0 01-2 2h-4"></path><polyline points="10 17 15 12 10 7"></polyline><line x1="15" y1="12" x2="3" y2="12"></line></svg>';
    const ICON_CLOCK = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><path d="M12 6v6l4 2"></path></svg>';
    const ICON_WARNING = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>';
    const ICON_SETTINGS = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"></circle><path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3h.1a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8v.1a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z"></path></svg>';
    // The Risk and Details tab icons of the listing panel (tabs/risk.ts,
    // tabs/intelligence.ts). They replace the chat icon once a check has
    // started, like on a marketplace.
    const ICON_RISK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><polyline points="9 12 11 14 15 10"/></svg>';
    const ICON_DETAILS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="2"/><path d="M16.24 7.76a6 6 0 010 8.48"/><path d="M19.07 4.93a10 10 0 010 14.14"/><path d="M7.76 16.24a6 6 0 010-8.48"/><path d="M4.93 19.07a10 10 0 010-14.14"/></svg>';
    function stateIcon(svg) {
        return ('<div class="safely-state-icon">' + svg.replace(/width="16" height="16"/, 'width="22" height="22"') + "</div>");
    }
    const logo = chrome.runtime.getURL("icons/icon48.png");
    const root = document.createElement("div");
    root.id = "safely-root";
    root.className = "safely-chat";
    root.innerHTML =
        '<div id="safely-panel">' +
            '<div class="safely-panel-header">' +
            '<img class="safely-panel-logo" src="' +
            logo +
            '" alt="" />' +
            '<span class="safely-panel-title">Safely</span>' +
            '<span class="safely-usage-line" id="sfc-usage" style="display:none"></span>' +
            '<button type="button" class="safely-lang-btn" id="sfc-lang"></button>' +
            '<div class="safely-close-btn" data-sfc="close">' +
            '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>' +
            "</div></div>" +
            '<div class="safely-panel-tabs" id="sfc-tabs" style="display:none">' +
            '<button type="button" class="safely-panel-tab" data-sfc="tab" data-tab="risk"></button>' +
            '<button type="button" class="safely-panel-tab" data-sfc="tab" data-tab="details"></button></div>' +
            '<div class="safely-checking" id="sfc-checking"></div>' +
            '<div class="safely-tabs-area" id="sfc-area"><div class="safely-tab-content" id="sfc-body"></div></div>' +
            "</div>" +
            '<div id="safely-toolbar"><img class="safely-toolbar-letter" src="' +
            logo +
            '" alt="Safely" /><div class="safely-toolbar-inner">' +
            '<div class="safely-toolbar-icon" id="sfc-open" title="">' +
            ICON_CHAT +
            "</div>" +
            '<div class="safely-toolbar-icon" data-open="risk" style="display:none">' +
            ICON_RISK +
            "</div>" +
            '<div class="safely-toolbar-icon" data-open="details" style="display:none">' +
            ICON_DETAILS +
            "</div>" +
            '<span class="safely-toolbar-label" id="sfc-collapse">Safely</span>' +
            "</div></div>" +
            '<span class="safely-status-dot" id="sfc-dot" aria-hidden="true"></span>';
    document.body.appendChild(root);
    const panel = root.querySelector("#safely-panel");
    const toolbar = root.querySelector("#safely-toolbar");
    const area = root.querySelector("#sfc-area");
    const body = root.querySelector("#sfc-body");
    const checkingView = root.querySelector("#sfc-checking");
    const langBtn = root.querySelector("#sfc-lang");
    const usageLine = root.querySelector("#sfc-usage");
    const dot = root.querySelector("#sfc-dot");
    const openIcon = root.querySelector("#sfc-open");
    const tabsBar = root.querySelector("#sfc-tabs");
    // WhatsApp reads every key press (to type in its own box); keys typed
    // in Safely's panel stay in the panel.
    ["keydown", "keyup", "keypress"].forEach((name) => root.addEventListener(name, (e) => e.stopPropagation(), true));
    let view = "no_chat";
    let setup = null;
    let kindChoice = null;
    let check = null;
    let shownChat = "";
    let typing = null; // the field whose answer is being typed
    let note = ""; // a short line under the question ("Copied…")
    const sentIds = new Set();
    let watcher = null;
    let readTimer = null;
    let resultTimer = null;
    let panelVisible = false;
    // ── Open and close: the same as the listing panel ──
    let toolbarExpanded = false;
    let intentionallyClosed = false;
    let collapseTimer;
    function openPanel() {
        panelVisible = true;
        panel.classList.add("safely-visible");
        if (dot.classList.contains("safely-dot-done"))
            setDot("");
        refresh();
        refreshUsage();
    }
    function closePanel() {
        panelVisible = false;
        panel.classList.remove("safely-visible");
    }
    function collapseToolbar() {
        toolbarExpanded = false;
        toolbar.classList.remove("safely-toolbar-expanded");
        closePanel();
    }
    toolbar.addEventListener("mouseenter", () => {
        clearTimeout(collapseTimer);
        if (intentionallyClosed)
            return;
        toolbarExpanded = true;
        toolbar.classList.add("safely-toolbar-expanded");
    });
    toolbar.addEventListener("mouseleave", (e) => {
        if (intentionallyClosed)
            return;
        if (e.relatedTarget && panel.contains(e.relatedTarget))
            return;
        if (!panelVisible)
            collapseTimer = setTimeout(collapseToolbar, 200);
    });
    panel.addEventListener("mouseenter", () => clearTimeout(collapseTimer));
    toolbar.addEventListener("click", (e) => {
        e.stopPropagation();
        if (intentionallyClosed) {
            intentionallyClosed = false;
            toolbarExpanded = true;
            toolbar.classList.add("safely-toolbar-expanded");
        }
    });
    openIcon.addEventListener("click", (e) => {
        e.stopPropagation();
        if (panelVisible)
            closePanel();
        else
            openPanel();
    });
    // Risk / Details icons: open the panel on that tab (the same icon
    // again closes it), like the listing panel.
    root.querySelectorAll("[data-open]").forEach((icon) => icon.addEventListener("click", (e) => {
        e.stopPropagation();
        const tab = icon.dataset.open === "details" ? "details" : "risk";
        if (panelVisible && resultTab === tab) {
            closePanel();
            return;
        }
        resultTab = tab;
        if (panelVisible)
            render();
        else
            openPanel();
    }));
    // The chat icon before a check, the Risk and Details icons after.
    // The chat icon until there is a result, then Risk and Details.
    function updateToolbar() {
        const started = view === "result";
        openIcon.style.display = started ? "none" : "flex";
        root.querySelectorAll("[data-open]").forEach((icon) => {
            icon.style.display = started ? "flex" : "none";
            icon.title = tr(icon.dataset.open === "details" ? "Details" : "Risk");
        });
    }
    root.querySelector("#sfc-collapse").addEventListener("click", (e) => {
        e.stopPropagation();
        intentionallyClosed = true;
        collapseToolbar();
    });
    // A click on WhatsApp closes the panel (like on a marketplace).
    document.addEventListener("click", (e) => {
        // The path is kept from the moment of the click: a button the panel
        // has already redrawn still counts as inside it.
        const path = typeof e.composedPath === "function" ? e.composedPath() : [];
        if (path.indexOf(root) !== -1 || root.contains(e.target))
            return;
        if (panelVisible)
            closePanel();
        if (toolbarExpanded) {
            toolbarExpanded = false;
            intentionallyClosed = true;
            toolbar.classList.remove("safely-toolbar-expanded");
        }
    });
    root.addEventListener("mouseleave", () => {
        if (intentionallyClosed)
            setTimeout(() => (intentionallyClosed = false), 150);
    });
    // The dot on the round button: amber while the check runs, green
    // when the result is ready and not looked at yet.
    function setDot(state) {
        dot.className = "safely-status-dot" + (state ? " safely-dot-" + state : "");
    }
    // EN / PT, the same switch as the listing panel.
    langBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        const i18n = window.__safelyI18n;
        if (i18n)
            i18n.setLang(i18n.getLang() === "pt-br" ? "en" : "pt-br");
    });
    function applyStaticTexts() {
        const i18n = window.__safelyI18n;
        if (i18n) {
            langBtn.textContent = i18n.getLang() === "pt-br" ? "PT" : "EN";
            langBtn.title = tr("Change language");
        }
        else {
            langBtn.style.display = "none";
        }
        openIcon.title = tr("Check this chat");
    }
    // "0/Unlimited": the plan's scans, as in the listing panel.
    let lastUsage = null;
    async function refreshUsage() {
        const reply = await api("/billing/subscription-status");
        lastUsage = reply.status === 200 && reply.data ? reply.data.usage || null : null;
        showUsage();
    }
    function showUsage() {
        const format = globalThis.__safelyFormatUsageLine;
        const text = format && lastUsage ? format(lastUsage) : "";
        usageLine.textContent = text;
        usageLine.style.display = text ? "inline" : "none";
    }
    function kindWord(kind) {
        return kind === "merchant" ? tr("Merchant check") : tr("Vendor check");
    }
    // A sign-in / setup / limit / error message, like the listing panel's.
    function stateBox(icon, title, text, button, action) {
        return ('<div class="safely-state">' +
            stateIcon(icon) +
            '<div class="safely-state-title">' +
            esc(title) +
            '</div><div class="safely-state-text">' +
            esc(text) +
            "</div>" +
            (button
                ? '<button type="button" class="safely-btn safely-btn-dark safely-btn-full" data-sfc="' +
                    action +
                    '">' +
                    esc(button) +
                    "</button>"
                : "") +
            "</div>");
    }
    // ── Before the check: the chat's name, every question with its
    // answer, and one Check button. No Risk / Details yet. ──
    // One question. Answered: the answer and Change. Not answered yet:
    // Put in chat and Type answer (Skip as a small link). Skipped: Ask.
    function questionRow(q) {
        const editing = typing === q.field;
        const mark = q.state === "answered"
            ? '<span class="safely-mark safely-mark-ok">' + CHECK_ICON + "</span>"
            : q.state === "skipped"
                ? '<span class="safely-mark safely-mark-none">\u2013</span>'
                : '<span class="safely-mark safely-mark-none"></span>';
        const link = (action, words) => '<button type="button" class="safely-link sfc-q-link" data-sfc="' + action + '" data-field="' + esc(q.field) + '">' + esc(words) + "</button>";
        let side = "";
        let below = "";
        if (editing) {
            below = answerBox(q.field, q.answer || "");
        }
        else if (q.state === "answered") {
            side = link("type", tr("Change"));
        }
        else if (q.state === "skipped") {
            side = link("unskip", tr("Ask"));
        }
        else {
            below =
                '<div class="sfc-q-text">' +
                    esc(q.question) +
                    "</div>" +
                    (q.state === "asked" ? '<div class="sfc-q-wait">' + esc(tr("Asked · waiting for the answer")) + "</div>" : "") +
                    '<div class="sfc-q-actions"><button type="button" class="safely-btn safely-btn-dark sfc-q-btn" data-sfc="put" data-field="' +
                    esc(q.field) +
                    '">' +
                    esc(tr("Put in chat")) +
                    '</button><button type="button" class="safely-btn safely-btn-line sfc-q-btn" data-sfc="type" data-field="' +
                    esc(q.field) +
                    '">' +
                    esc(tr("Type answer")) +
                    "</button>" +
                    link("skip", tr("Skip")) +
                    "</div>";
        }
        const value = q.state === "answered" ? q.answer || "" : q.state === "skipped" ? tr("Skipped") : "";
        return ('<div class="safely-row sfc-q sfc-q-' +
            q.state +
            '"><div class="safely-row-head">' +
            mark +
            '<span class="safely-row-title">' +
            esc(q.label) +
            (value
                ? '<span class="safely-row-value"' +
                    (q.found_in ? ' title="' + esc(tr("From the chat: {quote}", { quote: q.found_in })) + '"' : "") +
                    ">" +
                    esc(value) +
                    "</span>"
                : "") +
            "</span>" +
            side +
            "</div>" +
            (below ? '<div class="sfc-q-below">' + below + "</div>" : "") +
            "</div>");
    }
    function questionsHtml(c) {
        return ('<div class="safely-supplier sfc-who-top"><div class="safely-supplier-name">' +
            esc(c.chat_name) +
            '</div><div class="safely-supplier-where">' +
            esc(kindWord(c.kind) + " \u00b7 " + tr("WhatsApp chat")) +
            "</div></div>" +
            '<div class="sfc-q-head"><span class="safely-heading">' +
            esc(tr("Questions")) +
            '</span><span class="sfc-q-count">' +
            esc(tr("{done} of {total} answered", { done: c.answered, total: c.total })) +
            "</span></div>" +
            (note ? '<div class="sfc-q-note">' + esc(note) + "</div>" : "") +
            '<div class="safely-rows">' +
            c.questions.map((q) => questionRow(q)).join("") +
            "</div>" +
            '<button type="button" class="safely-btn safely-btn-dark safely-btn-full sfc-run" data-sfc="run"' +
            (c.can_run ? "" : " disabled") +
            ">" +
            esc(tr("Check")) +
            '</button><div class="safely-foot">' +
            esc(c.can_run ? tr("Counts as one scan. You can check before every answer is in.") : tr("Needs at least the company name.")) +
            "</div>");
    }
    function answerBox(field, value) {
        return ('<div class="sfc-type"><input type="text" class="sfc-input" id="sfc-input" maxlength="200" value="' +
            esc(value) +
            '" placeholder="' +
            esc(tr("Type the answer")) +
            '" /><div class="safely-outcome"><button type="button" class="safely-btn safely-btn-dark" data-sfc="save" data-field="' +
            esc(field) +
            '">' +
            esc(tr("Save")) +
            '</button><button type="button" class="safely-btn safely-btn-line" data-sfc="cancel-type">' +
            esc(tr("Cancel")) +
            "</button></div></div>");
    }
    const LEVEL_LABEL = { low: "Low risk", caution: "Caution", high: "High risk" };
    // The same sentences as the dashboard: a vendor is paid, a merchant
    // is approved.
    function levelSay(kind, level, flagged) {
        if (level === "low")
            return flagged === 0 ? "No warning signs found." : "No serious warning signs.";
        if (kind === "merchant")
            return level === "caution" ? "Check these points before you approve." : "Don't approve this merchant yet.";
        return level === "caution" ? "Check these points before you pay." : "Don't pay this vendor yet.";
    }
    // Rows shown in a group before "Show more" (like the Details tab).
    const ROWS_SHOWN = 2;
    const FIRST_PLATFORMS = 3;
    let resultTab = "risk";
    // "Checked in 57 seconds": from "Check now" to the result.
    let runStartedAt = 0;
    let checkedSeconds = 0;
    // "Before you pay" steps ticked (English titles), kept while the tab
    // redraws.
    const ticked = new Set();
    const isFlagged = (type) => type === "bad" || type === "caution";
    // Every check of the result: the cards, then the outside records.
    function allChecks(c) {
        const result = c.result;
        if (!result)
            return [];
        return (result.cards || []).concat(result.records || []);
    }
    // "needs a look" / "look fine", like the Details tab. On the Free
    // plan the server sends the counts (only 3 cards come with it).
    function countsOf(c) {
        const counts = c.result && c.result.counts;
        if (counts)
            return { flagged: counts.flagged, fine: counts.total - counts.flagged, total: counts.total };
        const checks = allChecks(c);
        const flagged = checks.filter((x) => isFlagged(x.type)).length;
        return { flagged, fine: checks.length - flagged, total: checks.length };
    }
    function badgeOf(c, card) {
        const info = card.key && c.result && c.result.card_info ? c.result.card_info[card.key] : null;
        const words = { verified: "Verified", ai_read: "AI-read" };
        if (!info || !info.badge || !words[info.badge])
            return "";
        if (card.value === "Not uploaded" || card.value === "Not given" || card.value === "Not checked")
            return "";
        return '<span class="sfc-badge">' + esc(tr(words[info.badge])) + "</span>";
    }
    // One row, the same markup as tabs/intelligence.ts row().
    function row(opts) {
        const canOpen = !!opts.more;
        return ('<div class="safely-row' +
            (opts.extra ? " safely-extra" : "") +
            (opts.ticked ? " safely-ticked" : "") +
            '">' +
            (canOpen ? '<button type="button" class="safely-row-head" data-safely-open aria-expanded="false">' : '<div class="safely-row-head">') +
            opts.mark +
            '<span class="safely-row-title">' +
            esc(opts.title) +
            (opts.titleHtml || "") +
            (opts.value ? '<span class="safely-row-value">' + esc(opts.value) + "</span>" : "") +
            "</span>" +
            (canOpen
                ? CHEVRON + '</button><div class="safely-row-more"><div><div class="safely-row-text">' + opts.more + "</div></div></div>"
                : "</div>") +
            "</div>");
    }
    function moreButton(hidden) {
        if (hidden <= 0)
            return "";
        const label = tr("Show {n} more", { n: hidden });
        return '<button type="button" class="safely-more-btn" data-safely-more="' + esc(label) + '"><span>' + esc(label) + "</span>" + CHEVRON + "</button>";
    }
    const MARK_FLAG = '<span class="safely-mark safely-mark-flag">!</span>';
    const MARK_OK = () => '<span class="safely-mark safely-mark-ok">' + CHECK_ICON + "</span>";
    const MARK_INFO = '<span class="safely-mark safely-mark-none">i</span>';
    function markOf(type) {
        return isFlagged(type) ? MARK_FLAG : type === "good" ? MARK_OK() : MARK_INFO;
    }
    // One check as a Details row; it opens on click to show why.
    function checkRow(c, card, extra) {
        const why = card.detail || card.sub || "";
        return row({
            mark: markOf(card.type),
            title: card.label,
            titleHtml: badgeOf(c, card),
            value: card.value,
            more: why ? textWithLinks(why) : "",
            extra,
        });
    }
    function group(c, title, cards, shown) {
        if (!cards.length)
            return "";
        return ('<div class="safely-heading">' +
            esc(title) +
            '</div><div class="safely-rows">' +
            cards.map((card, i) => checkRow(c, card, i >= shown)).join("") +
            moreButton(cards.length - shown) +
            "</div>");
    }
    // Web addresses in a check's text become "Open on <site>" buttons,
    // like the outside records of a scan.
    const OUT_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17L17 7"/><path d="M8 7h9v9"/></svg>';
    function textWithLinks(text) {
        const links = (text.match(/https?:\/\/[^\s)]+/g) || []).map((u) => u.replace(/[.,;]+$/, ""));
        const rest = text.replace(/:?\s*https?:\/\/[^\s)]+/g, "").trim();
        const unique = links.filter((u, i) => links.indexOf(u) === i);
        return (esc(rest) +
            (unique.length
                ? '<span class="safely-sources">' +
                    unique
                        .map((url) => {
                        const site = url.replace(/^https?:\/\//, "").split(/[/?#]/)[0].replace(/^www\./, "");
                        return '<a class="safely-source-btn" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' + esc(tr("Open on {site}", { site })) + OUT_ICON + "</a>";
                    })
                        .join("") +
                    "</span>"
                : ""));
    }
    // The score ring, the same drawing as the Risk tab (tabs/risk.ts).
    // A three-digit score gets smaller numbers so it stays inside.
    function ring(score) {
        const r = 36;
        const c = 2 * Math.PI * r;
        const filled = (c * Math.max(0, Math.min(100, score))) / 100;
        return ('<div class="safely-ring' +
            (score >= 100 ? " sfc-ring-wide" : "") +
            '"><svg viewBox="0 0 84 84"><circle cx="42" cy="42" r="' +
            r +
            '" fill="none" stroke="#2e2e33" stroke-width="7"/><circle class="safely-ring-arc" cx="42" cy="42" r="' +
            r +
            '" fill="none" stroke="#ffb938" stroke-width="7" stroke-linecap="round" stroke-dasharray="' +
            filled.toFixed(1) +
            " " +
            c.toFixed(1) +
            '"/></svg><div class="safely-ring-number">' +
            score +
            "</div></div>");
    }
    function answerOf(c, field) {
        const q = c.questions.find((x) => x.field === field);
        return (q && q.answer) || "";
    }
    // The business, like the "Supplier" card of a scan.
    function businessCard(c) {
        const name = answerOf(c, "company_name") || c.chat_name;
        const where = answerOf(c, "address") || answerOf(c, "country") || tr("WhatsApp chat");
        const facts = [[tr("Contact"), c.chat_name]];
        if (c.kind === "merchant" && answerOf(c, "owner_name"))
            facts.push([tr("Owner"), answerOf(c, "owner_name")]);
        facts.push([tr("Reports on Safely"), String((c.result && c.result.report_count) || 0)]);
        if (answerOf(c, "email"))
            facts.push([tr("Email"), answerOf(c, "email")]);
        if (answerOf(c, "phone"))
            facts.push([tr("Phone"), answerOf(c, "phone")]);
        return ('<div class="safely-heading">' +
            esc(c.kind === "merchant" ? tr("Merchant") : tr("Vendor")) +
            '</div><div class="safely-supplier"><div class="safely-supplier-name">' +
            esc(name) +
            '</div><div class="safely-supplier-where">' +
            esc(where) +
            '</div><div class="safely-facts">' +
            facts.map(([label, value]) => '<div class="safely-fact"><small>' + esc(label) + "</small><div>" + esc(value) + "</div></div>").join("") +
            "</div>" +
            replyChart(c) +
            "</div>");
    }
    // Where a scan shows "Safely visits by month": how fast the business
    // answered each question (one bar each), and how many questions it
    // answered, you skipped, or it never answered.
    function replyChart(c) {
        const timed = c.questions.filter((q) => typeof q.reply_minutes === "number");
        const answered = c.answered;
        const unanswered = c.unanswered || 0;
        const line = '<div class="sfc-answer-line">' +
            esc(tr("{a} answered \u00b7 {s} skipped \u00b7 {u} not answered", { a: answered, s: c.skipped, u: unanswered })) +
            "</div>";
        // No times: say why, instead of an empty chart.
        if (!timed.length) {
            return ('<div class="sfc-chart">' +
                line +
                '<div class="sfc-chart-note">' +
                esc(tr("Reply times show for questions you ask during the check: with Put in chat, or the same question pasted in the chat. Answers you type yourself have no reply time.")) +
                "</div></div>");
        }
        const most = Math.max(1, ...timed.map((q) => q.reply_minutes));
        const average = Math.round(timed.reduce((sum, q) => sum + q.reply_minutes, 0) / timed.length);
        const minutes = (n) => (n < 1 ? tr("under 1 min") : tr("{n} min", { n }));
        return ('<div class="sfc-chart"><div class="safely-bars">' +
            timed
                .map((q) => {
                const n = q.reply_minutes;
                const height = Math.max(2, Math.round((n / most) * 34));
                // The slowest answer is dark, like the current month on a scan.
                return '<i' + (n === most ? ' class="safely-now-bar"' : "") + ' style="height:' + height + 'px" title="' + esc(q.label + ": " + minutes(n)) + '"></i>';
            })
                .join("") +
            '</div><div class="safely-bars-label"><span>' +
            esc(tr("Reply time per question")) +
            "</span><span>" +
            esc(tr("Average reply: {time}", { time: minutes(average) })) +
            "</span></div>" +
            line +
            "</div>");
    }
    function dashboardUrl(c) {
        return SITE_BASE + (c.kind === "merchant" ? "/merchants/" : "/vendors/") + encodeURIComponent(c.id);
    }
    // "I'll go ahead" / "I'll walk away": saved as the dashboard's
    // Approve / Reject (Team and Enterprise; the team sees it).
    function outcomeHtml(c) {
        if (!c.result || c.result.full_result === false)
            return "";
        if (c.status === "approved" || c.status === "rejected") {
            return ('<div class="safely-outcome-done" style="display:block">' +
                esc(c.status === "approved" ? tr("Saved: you'll go ahead. Your team sees it on the dashboard.") : tr("Saved: you'll walk away. Your team sees it on the dashboard.")) +
                "</div>");
        }
        return ('<div class="safely-outcome"><button type="button" class="safely-btn safely-btn-line" data-sfc="decide" data-decision="approve">' +
            esc(tr("I'll go ahead")) +
            '</button><button type="button" class="safely-btn safely-btn-line" data-sfc="decide" data-decision="reject">' +
            esc(tr("I'll walk away")) +
            "</button></div>");
    }
    function freeNote(c) {
        return c.result && c.result.full_result === false
            ? '<div class="safely-foot">' + esc(tr("Free plan: the score and top 3 reasons. Every check is on the Team plan.")) + "</div>"
            : "";
    }
    // ---- Report sheet: the same sheet as a marketplace scan
    // (tabs/risk.ts), with words for a vendor or a merchant. The values
    // are the five report types the server has always accepted.
    const VENDOR_REASONS = [
        ["no_delivery", "Took payment and never shipped"],
        ["fake_item", "Goods were fake or not as described"],
        ["wrong_item", "Sent the wrong goods"],
        ["non_responsive", "Stopped replying after payment"],
        ["scam", "Something else looked like a scam"],
    ];
    const MERCHANT_REASONS = [
        ["no_delivery", "Took money and disappeared"],
        ["fake_item", "Documents or details looked fake"],
        ["wrong_item", "Not the business it said it was"],
        ["non_responsive", "Stopped replying"],
        ["scam", "Something else looked like a scam"],
    ];
    // "You reported this vendor." / "You already reported…", after a report.
    let reportedNote = "";
    const CLOSE_X = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';
    function openReportSheet(c) {
        const old = document.getElementById("safely-report-sheet");
        if (old)
            old.remove();
        const merchant = c.kind === "merchant";
        const wrap = document.createElement("div");
        wrap.className = "safely-sheet-wrap";
        wrap.id = "safely-report-sheet";
        wrap.innerHTML =
            '<div class="safely-sheet-dim" data-sfc-sheet="close"></div>' +
                '<div class="safely-sheet" role="dialog" aria-modal="true">' +
                '<div class="safely-sheet-grab"></div>' +
                '<div id="safely-report-form">' +
                '<div class="safely-sheet-top"><div class="safely-sheet-title">' +
                esc(tr(merchant ? "Report this merchant" : "Report this vendor")) +
                '</div><div class="safely-close-btn" data-sfc-sheet="close" title="' +
                esc(tr("Close")) +
                '">' +
                CLOSE_X +
                '</div></div><div class="safely-sheet-lead">' +
                esc(tr(merchant ? "Your report warns other Safely users who check this merchant." : "Your report warns other Safely users who check this vendor.")) +
                "</div>" +
                (merchant ? MERCHANT_REASONS : VENDOR_REASONS)
                    .map(([value, words]) => '<label class="safely-option"><input type="radio" name="safely-report-reason" value="' +
                    value +
                    '"><span class="safely-option-dot"></span>' +
                    esc(tr(words)) +
                    "</label>")
                    .join("") +
                '<button type="button" class="safely-btn safely-btn-dark safely-btn-full" id="safely-report-submit" style="margin-top:12px" disabled>' +
                esc(tr("Send report")) +
                "</button></div>" +
                '<div class="safely-sheet-done" id="safely-report-done"><b>' +
                esc(tr("Report sent")) +
                "</b>" +
                esc(tr("Thank you for warning other Safely users.")) +
                "</div></div>";
        panel.appendChild(wrap);
        const submit = wrap.querySelector("#safely-report-submit");
        wrap.querySelectorAll("[data-sfc-sheet=close]").forEach((el) => el.addEventListener("click", (e) => {
            e.stopPropagation();
            closeReportSheet();
        }));
        wrap.querySelectorAll('input[name="safely-report-reason"]').forEach((input) => input.addEventListener("change", () => (submit.disabled = false)));
        submit.addEventListener("click", (e) => {
            e.stopPropagation();
            sendReport(c.id, wrap, submit);
        });
        void wrap.offsetWidth;
        wrap.classList.add("safely-open");
    }
    function closeReportSheet() {
        const wrap = document.getElementById("safely-report-sheet");
        if (wrap)
            wrap.classList.remove("safely-open");
    }
    async function sendReport(id, wrap, submit) {
        const picked = wrap.querySelector('input[name="safely-report-reason"]:checked');
        if (!picked)
            return;
        submit.textContent = tr("Sending…");
        submit.disabled = true;
        const reply = await api("/chat-checks/" + encodeURIComponent(id) + "/report", "POST", {
            report_type: picked.value,
            description: null,
        });
        const merchant = check ? check.kind === "merchant" : false;
        if (reply.data && reply.data.error === "already_reported") {
            reportedNote = merchant ? "You already reported this merchant." : "You already reported this vendor.";
            closeReportSheet();
            render();
            return;
        }
        if (reply.status !== 200 || !reply.data || !reply.data.id) {
            submit.textContent = tr("Send report");
            submit.disabled = false;
            note = "";
            const lead = wrap.querySelector(".safely-sheet-lead");
            if (lead)
                lead.textContent =
                    reply.status === 401 ? tr("Please sign in again to submit a report.") : tr("Failed to submit report. Please try again.");
            return;
        }
        const form = wrap.querySelector("#safely-report-form");
        const done = wrap.querySelector("#safely-report-done");
        if (form)
            form.style.display = "none";
        if (done)
            done.style.display = "block";
        // The server raised the score of this check (and every check with
        // this name) and sends the new state back.
        if (check && check.id === id)
            check = reply.data;
        reportedNote = merchant ? "You reported this merchant." : "You reported this vendor.";
        setTimeout(() => {
            closeReportSheet();
            render();
        }, 1600);
    }
    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape")
            closeReportSheet();
    }, true);
    // The Risk tab, in the order of a scan's Risk tab: the score card,
    // what we found, the business, go ahead / walk away, report.
    function riskHtml(c) {
        const level = c.risk_level || "high";
        const n = countsOf(c);
        const sub = n.flagged === 0
            ? tr("All {total} checks look fine.", { total: n.total })
            : n.flagged === 1
                ? tr("1 of {total} checks needs a look.", { total: n.total })
                : tr("{n} of {total} checks need a look.", { n: n.flagged, total: n.total });
        const checks = allChecks(c).slice();
        const rank = (t) => (t === "bad" ? 0 : t === "caution" ? 1 : t === "good" ? 2 : 3);
        checks.sort((a, b) => rank(a.type) - rank(b.type));
        const found = checks.filter((x) => x.type !== "info").slice(0, 3);
        return ('<div class="safely-verdict">' +
            ring(c.risk_score || 0) +
            '<div><div class="safely-level' +
            (level === "low" ? " safely-level-calm" : "") +
            '">' +
            esc(tr(LEVEL_LABEL[level] || "High risk")) +
            '</div><div class="safely-say">' +
            esc(tr(levelSay(c.kind, level, n.flagged))) +
            '</div><div class="safely-say-sub">' +
            esc(sub) +
            "</div></div></div>" +
            (found.length
                ? '<div class="safely-heading">' + esc(tr("What we found")) + '</div><div class="safely-rows">' + found.map((card) => checkRow(c, card, false)).join("") + "</div>"
                : "") +
            businessCard(c) +
            outcomeHtml(c) +
            '<div class="safely-report-line">' +
            (reportedNote || (c.result && c.result.reported_by_you)
                ? esc(tr(reportedNote || (c.kind === "merchant" ? "You reported this merchant." : "You reported this vendor.")))
                : esc(c.kind === "merchant" ? tr("Had a problem with this merchant?") : tr("Had a problem with this vendor?")) +
                    ' <button type="button" class="safely-link" data-sfc="report-open">' +
                    esc(tr("Report it")) +
                    "</button>") +
            "</div>" +
            '<button type="button" class="safely-btn safely-btn-line safely-btn-full sfc-again" data-sfc="again">' +
            esc(tr("Check again")) +
            '</button><div class="sfc-over"><button type="button" class="safely-link" data-sfc="again" data-over="1">' +
            esc(tr("Start over")) +
            "</button></div>" +
            '<div class="safely-foot">' +
            (checkedSeconds ? esc(tr("Checked in {s} seconds", { s: checkedSeconds })) + " \u00b7 " : "") +
            '<button type="button" class="safely-link sfc-foot-link" data-sfc="open" data-url="' +
            esc(dashboardUrl(c)) +
            '">' +
            esc(tr("Open in dashboard")) +
            "</button></div>" +
            freeNote(c));
    }
    // Outside records, grouped like a scan's (tabs/intelligence.ts).
    const OUTSIDE_GROUPS = [
        ["Official lists", ["Sanctions lists", "Company register (GLEIF)", "Company number", "Official register", "EU VAT number", "US stock market (SEC)", "US government register (SAM.gov)", "China Customs AEO"]],
        ["Reputation", ["Reclame Aqui", "BBB rating"]],
        ["Trade shows and chambers", ["Canton Fair", "HKTDC fair", "US trade show", "Brazil trade show", "France trade show", "Trade shows", "Chamber of commerce"]],
        ["Website history", ["Website history", "Website traffic", "Security certificate"]],
    ];
    function outsideHtml(c, records) {
        if (!records.length)
            return "";
        const order = (x) => (isFlagged(x.type) ? 0 : x.type === "good" ? 1 : 2);
        const placed = new Set();
        const groups = OUTSIDE_GROUPS.map(([name, labels]) => {
            const list = records.filter((x) => labels.indexOf(x.label) !== -1);
            list.forEach((x) => placed.add(x));
            return [name, list];
        });
        const other = records.filter((x) => !placed.has(x));
        if (other.length)
            groups.push(["Other records", other]);
        return ('<div class="safely-outside"><div class="safely-heading">' +
            esc(tr("Outside records")) +
            '</div><div class="safely-section-note">' +
            esc(tr("What official lists, trade fairs and review sites say about this seller.")) +
            "</div>" +
            groups
                .filter(([, list]) => list.length)
                .map(([name, list]) => '<div class="safely-subheading">' +
                esc(tr(name)) +
                '</div><div class="safely-rows">' +
                list
                    .slice()
                    .sort((a, b) => order(a) - order(b))
                    .map((x) => checkRow(c, x, false))
                    .join("") +
                "</div>")
                .join("") +
            "</div>");
    }
    // Online presence and scam warnings online, like a scan's Details tab
    // (and the dashboard's vendorSocialRows).
    const PLATFORM_ORDER = ["Facebook", "LinkedIn", "TikTok", "Instagram", "Reddit", "Trustpilot", "Reviews", "Contact (Facebook)", "Contact (LinkedIn)", "Contact (Web)"];
    const WEB_SCAM_ROWS = ["Google search", "Complaint sites"];
    function socialRows(c) {
        const r = c.result;
        if (!r)
            return [];
        if (r.social_candidates && r.social_candidates.length)
            return r.social_candidates;
        const links = r.online || [];
        const sites = r.presence || Array.from(new Set(links.map((l) => l.platform))).map((platform) => ({ platform, found: true }));
        return sites.map((site) => ({ platform: site.platform, found: site.found, candidates: links.filter((l) => l.platform === site.platform) }));
    }
    function groupLinks(results) {
        const grouped = {};
        results.forEach((entry) => {
            if (!(entry.platform in grouped))
                grouped[entry.platform] = [];
            (entry.candidates || []).forEach((link) => {
                if (!grouped[entry.platform].some((x) => x.url === link.url))
                    grouped[entry.platform].push(link);
            });
        });
        return grouped;
    }
    function linksHtml(links) {
        return links
            .map((link) => '<a class="safely-link-out" href="' + esc(link.url) + '" target="_blank" rel="noopener noreferrer">' + esc(link.title || link.url) + "</a>")
            .join("");
    }
    const CROSS_ICON = '<svg class="safely-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17"/></svg>';
    function presenceHtml(c) {
        const results = socialRows(c).filter((x) => WEB_SCAM_ROWS.indexOf(x.platform) === -1);
        if (!results.length)
            return "";
        const grouped = groupLinks(results);
        const order = PLATFORM_ORDER.filter((p) => p in grouped).concat(Object.keys(grouped).filter((p) => PLATFORM_ORDER.indexOf(p) === -1));
        const found = order.filter((p) => grouped[p].length > 0);
        const missing = order.filter((p) => grouped[p].length === 0);
        return ('<div class="safely-heading">' +
            esc(tr("Online presence")) +
            '</div><div class="safely-rows">' +
            found
                .map((p, i) => row({
                extra: i >= FIRST_PLATFORMS,
                mark: MARK_OK(),
                title: tr(p),
                value: grouped[p].length === 1 ? tr("1 link") : tr("{n} links", { n: grouped[p].length }),
                more: linksHtml(grouped[p]),
            }))
                .join("") +
            moreButton(found.length - FIRST_PLATFORMS) +
            (missing.length
                ? '<div class="safely-row"><div class="safely-row-head"><span class="safely-mark safely-mark-none">' +
                    CROSS_ICON +
                    '</span><span class="safely-row-title safely-row-quiet">' +
                    esc(tr("Not found on {list}", { list: missing.map((p) => tr(p)).join(", ") })) +
                    "</span></div></div>"
                : "") +
            "</div>");
    }
    function scamWarningsHtml(c) {
        const results = socialRows(c).filter((x) => WEB_SCAM_ROWS.indexOf(x.platform) !== -1);
        if (!results.length)
            return "";
        const grouped = groupLinks(results);
        const found = WEB_SCAM_ROWS.filter((p) => grouped[p] && grouped[p].length > 0);
        const before = c.kind === "merchant" ? "Read these before you approve. Some may be about something else." : "Read these before you pay. Some may be about something else.";
        return ('<div class="safely-heading">' +
            esc(tr("Scam warnings online")) +
            '</div><div class="safely-rows">' +
            (found.length === 0
                ? '<div class="safely-row"><div class="safely-row-head">' +
                    MARK_OK() +
                    '<span class="safely-row-title safely-row-quiet">' +
                    esc(tr("No scam warnings found for this name")) +
                    "</span></div></div>"
                : found
                    .map((p) => row({
                    mark: MARK_FLAG,
                    title: tr(p),
                    value: grouped[p].length === 1 ? tr("1 link") : tr("{n} links", { n: grouped[p].length }),
                    more: esc(tr(before)) + linksHtml(grouped[p]),
                }))
                    .join("")) +
            "</div>");
    }
    // "Before you pay" for a vendor: the supplier steps of a scan, all but
    // "Keep everything on the platform" (a vendor is paid directly), the
    // same list as the dashboard's vendor page. A bank pays its merchants
    // through its own systems, so merchants have none (as on the
    // dashboard).
    const PAY_STEPS = [
        ["Pay only to an account in the company's name", "The account must be in the company's legal name, never a person's. Call your bank to confirm who holds the account before you send money. Never pay by crypto, Western Union, MoneyGram or gift cards."],
        ["Stop if the bank details change", "If the account changes between payments, stop and check before paying. Changed bank details are a classic scam move. Check by calling a phone number you found yourself, not one in the message."],
        ["Get a proper invoice", "Ask for an invoice in the company's legal name, with its phone number and full address. The name must match the business licence and the bank account exactly."],
        ["Start with the smallest order", "Order one unit or a sample first, not a batch. Check it carefully before you order more."],
        ["Ask for new photos and a video of the real item", "Ask for photos and a short video of the exact unit you're buying, taken today, for example with today's date written on paper next to it."],
        ["Check the company's age yourself", "Look up when the website was registered (free at safely.sh/tools), then ask the supplier what year they registered it. A wrong answer is a warning. Also compare years in business with staff: 10 years with only 2-3 staff doesn't add up."],
        ["A video call proves nothing", "A phone or video call doesn't prove the company is real: scammers talk to buyers too. Trust records you can check, not how convincing someone sounds."],
    ];
    const FIRST_STEPS = 4;
    // "Before you approve" for a merchant: a bank's checks before it
    // starts paying out to a new merchant.
    const APPROVE_STEPS = [
        ["Check the owner's ID on a live video call", "Ask the owner to show their driver's license on a live video call and compare the face and the name with the license they sent. A photo alone can be borrowed or edited."],
        ["Call the business on a number you found yourself", "Look up the business's phone number yourself (its website, Google Maps, a register) and call it. Don't use the number given in the chat."],
        ["Pay out only to an account in the business's legal name", "The payout account must be in the business's legal name, never a person's. A personal account for a business is a common sign of a front company."],
        ["Check that what they sell matches their website and statements", "What the merchant says it sells should match its website and its past statements. A shop that says clothes but processes electronics or gift cards needs a closer look."],
        ["Look at the business address yourself", "Check the address on Street View or visit it. A mailbox, a virtual office or an empty lot is a warning for a business that says it has a shop or a warehouse."],
        ["Start with low limits", "For the first 90 days, set a cap on monthly volume or hold part of the payouts. Raise the limits once the merchant has a clean history with you."],
        ["Stop if the payout bank details change soon after approval", "A new payout account soon after approval is a common account takeover or bust-out trick. Confirm any change with the owner on a number you found yourself."],
        ["Watch chargebacks in the first months", "Check the merchant's chargebacks every month. Above 1% of sales needs a review; card networks start watching merchants at about this level."],
    ];
    function beforeYouPayHtml(c) {
        const merchant = c.kind === "merchant";
        const steps = merchant ? APPROVE_STEPS : PAY_STEPS;
        return ('<div class="safely-heading">' +
            esc(tr(merchant ? "Before you approve" : "Before you pay")) +
            '</div><div class="safely-rows">' +
            steps.map(([title, text], i) => row({
                mark: '<span class="safely-tick" data-safely-tick="' + esc(title) + '" role="checkbox" aria-checked="' + ticked.has(title) + '">' + CHECK_ICON + "</span>",
                title: tr(title),
                more: esc(tr(text)),
                extra: i >= FIRST_STEPS,
                ticked: ticked.has(title),
            })).join("") +
            moreButton(steps.length - FIRST_STEPS) +
            "</div>");
    }
    const LOCK_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4.5" y="10.5" width="15" height="10" rx="2.5"/><path d="M8 10.5V7.5a4 4 0 018 0v3"/></svg>';
    // The Details tab, in the order of a scan's Details tab.
    function detailsHtml(c) {
        const n = countsOf(c);
        // Free plan: locked, like a scan's Details tab.
        if (c.result && c.result.full_result === false) {
            return ('<div class="safely-unlock"><div class="safely-unlock-icon">' +
                LOCK_ICON +
                '</div><div class="safely-unlock-title">' +
                esc(tr("Details are on the Team and Enterprise plans")) +
                '</div><div class="safely-unlock-text">' +
                esc(tr("See all {total} checks with their reasons, outside records (registers, sanctions, trade shows, website history), online presence, scam warnings and the \"Before you pay\" checklist.", { total: n.total })) +
                '</div><button type="button" class="safely-btn safely-btn-dark safely-btn-full" data-sfc="plans">' +
                esc(tr("See plans")) +
                "</button></div>");
        }
        const cards = (c.result && c.result.cards) || [];
        const records = (c.result && c.result.records) || [];
        return ('<div class="safely-counts"><div class="safely-count' +
            (n.flagged > 0 ? " safely-count-hot" : "") +
            '"><b>' +
            n.flagged +
            "</b><small>" +
            esc(tr(n.flagged === 1 ? "needs a look" : "need a look")) +
            '</small></div><div class="safely-count"><b>' +
            n.fine +
            "</b><small>" +
            esc(tr(n.fine === 1 ? "looks fine" : "look fine")) +
            "</small></div></div>" +
            group(c, tr("Needs a look"), cards.filter((x) => isFlagged(x.type)), 99) +
            group(c, tr("Looks fine"), cards.filter((x) => x.type === "good"), ROWS_SHOWN) +
            group(c, tr("Not checked"), cards.filter((x) => x.type !== "good" && !isFlagged(x.type)), ROWS_SHOWN) +
            outsideHtml(c, records) +
            presenceHtml(c) +
            scamWarningsHtml(c) +
            beforeYouPayHtml(c));
    }
    function resultHtml(c) {
        return resultTab === "details" ? detailsHtml(c) : riskHtml(c);
    }
    // ── Waiting screen, the same as a marketplace scan ──
    const CHAT_STEPS = [
        "Reading the answers",
        "Checking the company",
        "Checking the email and phone",
        "Checking the bank details",
        "Searching the web for reports",
        "Checking official records",
        "Working out the score",
    ];
    let stepTimer = null;
    let step = 0;
    function renderChecking() {
        const r = 18;
        const arc = (2 * Math.PI * r * 0.3).toFixed(1);
        checkingView.innerHTML =
            '<div class="safely-wait-card"><svg class="safely-wait-spin" viewBox="0 0 44 44"><circle cx="22" cy="22" r="' +
                r +
                '" fill="none" stroke="#2e2e33" stroke-width="4"/><circle cx="22" cy="22" r="' +
                r +
                '" fill="none" stroke="#ffb938" stroke-width="4" stroke-linecap="round" stroke-dasharray="' +
                arc +
                ' 200"/></svg><div><div class="safely-wait-now">' +
                esc(tr(CHAT_STEPS[step])) +
                '</div><div class="safely-wait-sub">' +
                esc(tr("Checking this business. Usually under a minute.")) +
                '</div></div></div><div class="safely-steps">' +
                CHAT_STEPS.map((name, i) => '<div class="safely-step' +
                    (i < step ? " safely-done" : i === step ? " safely-now" : "") +
                    '"><span class="safely-step-dot">' +
                    (i < step ? CHECK_ICON : "") +
                    "</span><span>" +
                    esc(tr(name)) +
                    "</span></div>").join("") +
                "</div>";
    }
    function showChecking(on) {
        if (on) {
            if (!stepTimer) {
                step = 0;
                stepTimer = setInterval(() => {
                    if (step < CHAT_STEPS.length - 1) {
                        step += 1;
                        renderChecking();
                    }
                }, 1400);
            }
            checkingView.classList.add("safely-visible");
            area.style.display = "none";
            renderChecking();
            setDot("run");
        }
        else {
            if (stepTimer)
                clearInterval(stepTimer);
            stepTimer = null;
            if (checkingView.classList.contains("safely-visible"))
                setDot(panelVisible ? "" : "done");
            checkingView.classList.remove("safely-visible");
            checkingView.innerHTML = "";
            area.style.display = "";
        }
    }
    function render() {
        applyStaticTexts();
        showChecking(view === "checking");
        let html = "";
        switch (view) {
            case "signin":
                html = stateBox(ICON_SIGNIN, tr("Sign in to check chats"), tr("Sign in free to check the business you're chatting with. You get 5 free scans every month."), tr("Sign in free"), "signin");
                break;
            case "no_chat":
                html = stateBox(ICON_CHAT, tr("Open a chat"), tr("Open the chat with the vendor or merchant you want to check."));
                break;
            case "no_setup":
                html = stateBox(ICON_SETTINGS, tr("Choose your setup first"), tr("In Settings, choose whether you check vendors or merchants. The questions follow your choice."), tr("Open Settings"), "settings");
                break;
            case "choose_kind":
                html =
                    '<div class="safely-state">' +
                        stateIcon(ICON_CHAT) +
                        '<div class="safely-state-title">' +
                        esc(tr("Vendor or merchant?")) +
                        '</div><div class="safely-state-text">' +
                        esc(tr("Choose who you are checking in this chat.")) +
                        '</div><div class="safely-outcome"><button type="button" class="safely-btn safely-btn-dark" data-sfc="kind" data-kind="vendor">' +
                        esc(tr("Vendor")) +
                        '</button><button type="button" class="safely-btn safely-btn-dark" data-sfc="kind" data-kind="merchant">' +
                        esc(tr("Merchant")) +
                        "</button></div></div>";
                break;
            case "questions":
                html = check ? questionsHtml(check) : "";
                break;
            case "result":
                html = check ? resultHtml(check) : "";
                break;
            case "limit":
                html = stateBox(ICON_CLOCK, tr("You've used this month's scans"), tr("A chat check counts as one scan."), tr("See plans"), "plans");
                break;
            case "failed":
                html = stateBox(ICON_WARNING, tr("This didn't work"), tr("Safely couldn't reach its server. Please try again in a moment."), tr("Try again"), "retry");
                break;
            case "checking":
                html = "";
                break;
        }
        body.innerHTML = html;
        // Risk / Details only once there is a result.
        tabsBar.style.display = view === "result" ? "flex" : "none";
        updateToolbar();
        tabsBar.querySelectorAll("[data-tab]").forEach((tab) => {
            tab.textContent = tr(tab.dataset.tab === "details" ? "Details" : "Risk");
            tab.classList.toggle("safely-active", tab.dataset.tab === resultTab);
        });
        const input = body.querySelector("#sfc-input");
        if (input)
            input.focus();
    }
    // ── What to show for the chat that is open ──
    async function refresh() {
        const name = chatName();
        if (name !== shownChat) {
            stopWatching();
            check = null;
            typing = null;
            note = "";
            resultTab = "risk";
            reportedNote = "";
            sentIds.clear();
            shownChat = name;
        }
        if (!(await token())) {
            view = "signin";
        }
        else if (!shownChat) {
            view = "no_chat";
        }
        else if (check) {
            view = check.status === "opened" ? "questions" : check.status === "checking" || check.status === "no_scans" ? "checking" : "result";
            if (check.status === "opened")
                startWatching();
        }
        else {
            if (!setup) {
                const me = await api("/me");
                if (me.status === 401) {
                    view = "signin";
                    render();
                    return;
                }
                if (me.status !== 200 || !me.data) {
                    view = "failed";
                    render();
                    return;
                }
                setup = { checks_for: me.data.checks_for || null, sees_both: !!me.data.sees_both };
            }
            if (setup.sees_both && !kindChoice)
                view = "choose_kind";
            else if (!setup.sees_both && setup.checks_for !== "suppliers" && setup.checks_for !== "merchants")
                view = "no_setup";
            else {
                if (!setup.sees_both)
                    kindChoice = setup.checks_for === "merchants" ? "merchant" : "vendor";
                // Opening the panel on the chat opens its check (no button):
                // its answers, or a new one the first time.
                if (!opening) {
                    opening = true;
                    await startCheck();
                    opening = false;
                    return;
                }
            }
        }
        render();
    }
    let opening = false;
    function apply(reply) {
        if (reply.status === 401) {
            view = "signin";
            render();
            return false;
        }
        if (reply.status === 402 || (reply.data && reply.data.error === "scan_limit_reached")) {
            view = "limit";
            render();
            return false;
        }
        if (reply.status !== 200 || !reply.data || !reply.data.id) {
            view = "failed";
            render();
            return false;
        }
        check = reply.data;
        return true;
    }
    async function startCheck() {
        const i18n = window.__safelyI18n;
        const reply = await api("/chat-checks", "POST", {
            kind: kindChoice || "vendor",
            chat_name: shownChat,
            language: i18n ? i18n.getLang() : "en",
        });
        if (!apply(reply))
            return;
        if (check && check.status === "opened") {
            // The last messages already in the chat, then every new one.
            await sendMessages(readMessages().slice(-FIRST_READ));
            startWatching();
        }
        if (check && check.status !== "opened" && check.status !== "checking")
            resultTab = "risk";
        refresh();
    }
    // earlier: right after "Check again" / "Start over", the messages
    // already in the chat; their old answers are not read again.
    async function sendMessages(list, earlier = false) {
        const fresh = list.filter((m) => !sentIds.has(m.id));
        if (!check || !fresh.length)
            return;
        fresh.forEach((m) => sentIds.add(m.id));
        const reply = await api("/chat-checks/" + encodeURIComponent(check.id) + "/messages", "POST", {
            messages: fresh,
            earlier,
        });
        if (reply.status === 200 && reply.data && reply.data.id === check.id) {
            check = reply.data;
            if (view === "questions" && !typing)
                render();
        }
        else {
            // Not saved: try these again with the next read.
            fresh.forEach((m) => sentIds.delete(m.id));
        }
    }
    function startWatching() {
        const main = chatPane();
        if (!main || watcher)
            return;
        watcher = new MutationObserver(() => {
            if (readTimer)
                clearTimeout(readTimer);
            readTimer = setTimeout(() => {
                if (chatName() !== shownChat)
                    return;
                sendMessages(readMessages());
            }, READ_AFTER_MS);
        });
        watcher.observe(main, { childList: true, subtree: true });
    }
    function stopWatching() {
        if (watcher)
            watcher.disconnect();
        watcher = null;
        if (readTimer)
            clearTimeout(readTimer);
        readTimer = null;
        if (resultTimer)
            clearTimeout(resultTimer);
        resultTimer = null;
    }
    async function post(path, payload) {
        if (!check)
            return;
        const reply = await api("/chat-checks/" + encodeURIComponent(check.id) + path, "POST", payload);
        if (apply(reply))
            refresh();
    }
    function waitForResult(startedAt) {
        resultTimer = setTimeout(async () => {
            if (!check)
                return;
            const id = check.id;
            const reply = await api("/chat-checks/" + encodeURIComponent(id));
            if (!check || check.id !== id)
                return;
            if (reply.status === 200 && reply.data)
                check = reply.data;
            const waiting = check && (check.status === "checking" || check.status === "no_scans");
            if (waiting && Date.now() - startedAt < RESULT_MAX_MS) {
                waitForResult(startedAt);
                return;
            }
            if (!waiting && runStartedAt) {
                checkedSeconds = Math.max(1, Math.round((Date.now() - runStartedAt) / 1000));
                runStartedAt = 0;
            }
            refresh();
        }, RESULT_EVERY_MS);
    }
    // ── Clicks ──
    root.addEventListener("click", async (e) => {
        const target = e.target;
        const btn = target.closest("[data-sfc]");
        // "Before you pay": tick a step off (kept while the tab redraws).
        const tick = target.closest("[data-safely-tick]");
        if (tick) {
            const rowEl = tick.closest(".safely-row");
            const key = tick.getAttribute("data-safely-tick") || "";
            if (rowEl) {
                const on = rowEl.classList.toggle("safely-ticked");
                tick.setAttribute("aria-checked", on ? "true" : "false");
                if (on)
                    ticked.add(key);
                else
                    ticked.delete(key);
            }
            return;
        }
        // "Show more" in a group of checks.
        const more = !btn && target.closest("[data-safely-more]");
        if (more) {
            const list = more.closest(".safely-rows");
            if (!list)
                return;
            const all = list.classList.toggle("safely-show-all");
            const label = more.querySelector("span");
            if (label)
                label.textContent = all ? tr("Show less") : more.dataset.safelyMore || "";
            return;
        }
        // A question row opens and closes (like the Details rows).
        const opener = !btn && target.closest("[data-safely-open]");
        if (opener) {
            const rowEl = opener.closest(".safely-row");
            if (rowEl)
                opener.setAttribute("aria-expanded", rowEl.classList.toggle("safely-open") ? "true" : "false");
            return;
        }
        if (!btn)
            return;
        const action = btn.dataset.sfc || "";
        const field = btn.dataset.field || "";
        switch (action) {
            case "close":
                closePanel();
                break;
            case "report-open":
                if (check)
                    openReportSheet(check);
                break;
            case "decide": {
                if (!check)
                    return;
                const id = check.id;
                const reply = await api("/vendors/" + encodeURIComponent(id) + "/decision", "POST", {
                    decision: btn.dataset.decision === "reject" ? "reject" : "approve",
                });
                if (reply.status === 200) {
                    const fresh = await api("/chat-checks/" + encodeURIComponent(id));
                    if (fresh.status === 200 && fresh.data && check && check.id === id)
                        check = fresh.data;
                }
                render();
                break;
            }
            case "tab":
                resultTab = btn.dataset.tab === "details" ? "details" : "risk";
                render();
                area.scrollTop = 0;
                break;
            case "signin":
                window.open(SITE_BASE + "/", "_blank", "noopener");
                break;
            case "settings":
                window.open(SITE_BASE + "/settings", "_blank", "noopener");
                break;
            case "plans":
                window.open(SITE_BASE + "/dashboard/?manage_billing=1", "_blank", "noopener");
                break;
            case "open":
                window.open(btn.dataset.url || SITE_BASE + "/dashboard/", "_blank", "noopener");
                break;
            case "retry":
                setup = null;
                refresh();
                break;
            case "kind":
                kindChoice = btn.dataset.kind === "merchant" ? "merchant" : "vendor";
                startCheck();
                break;
            case "again": {
                // "Check again" (answers kept) / "Start over": a new check for
                // this chat; the old result stays on the dashboard.
                if (!check)
                    return;
                const reply = await api("/chat-checks/" + encodeURIComponent(check.id) + "/again", "POST", {
                    start_over: btn.dataset.over === "1",
                });
                if (!apply(reply))
                    return;
                sentIds.clear();
                // What is in the chat now is old: only new messages fill answers.
                await sendMessages(readMessages(), true);
                reportedNote = "";
                checkedSeconds = 0;
                resultTab = "risk";
                refresh();
                break;
            }
            case "put": {
                const q = check && check.questions.find((x) => x.field === field);
                if (!q)
                    return;
                if (putInChat(q.question)) {
                    note = tr("Press Enter in WhatsApp to send it. Safely never sends messages for you.");
                }
                else {
                    try {
                        await navigator.clipboard.writeText(q.question);
                        note = tr("Copied. Paste it in the chat and send it.");
                    }
                    catch (err) {
                        note = tr("Copy the question and send it in the chat.");
                    }
                }
                post("/asked", { field });
                break;
            }
            case "skip":
                note = "";
                post("/answer", { field, skip: true });
                break;
            case "unskip":
                post("/answer", { field, skip: false, value: "" });
                break;
            case "type":
                typing = field;
                render();
                break;
            case "cancel-type":
                typing = null;
                render();
                break;
            case "save": {
                const input = body.querySelector("#sfc-input");
                const value = input ? input.value.trim() : "";
                typing = null;
                note = "";
                post("/answer", { field, value, skip: false });
                break;
            }
            case "run": {
                if (!check || !check.can_run)
                    return;
                runStartedAt = Date.now();
                checkedSeconds = 0;
                resultTab = "risk";
                view = "checking";
                render();
                stopWatching();
                const reply = await api("/chat-checks/" + encodeURIComponent(check.id) + "/run", "POST", {});
                if (!apply(reply))
                    return;
                waitForResult(Date.now());
                refresh();
                break;
            }
        }
    });
    // Enter in the answer box saves it.
    root.addEventListener("keydown", (e) => {
        const target = e.target;
        if (e.key === "Enter" && target.id === "sfc-input") {
            const save = body.querySelector('[data-sfc="save"]');
            if (save)
                save.click();
        }
    });
    // Another chat opened: the panel follows it (the check of the last
    // chat stays saved and opens again when that chat is opened).
    setInterval(() => {
        if (panelVisible && chatName() !== shownChat)
            refresh();
    }, 1500);
    window.addEventListener("safely-lang-changed", () => {
        render();
        showUsage();
    });
    applyStaticTexts();
    chrome.storage.onChanged?.addListener((changes, area) => {
        if (area === "local" && changes.safely_session_token) {
            setup = null;
            if (panelVisible)
                refresh();
        }
    });
    // For the tests.
    window.__safelyWhatsApp = { chatName, readMessages, putInChat, questionsHtml, riskHtml, detailsHtml };
})();
