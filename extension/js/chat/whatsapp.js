"use strict";
// Safely on WhatsApp Web: check the business you are chatting with,
// from the chat itself (backend services/features/chat_checks.rs).
//
// Runs only on web.whatsapp.com (manifest.json). The ordinary listing
// panel (core/panel.ts) does not run there.
//
// What it reads, and when (the privacy policy says the same):
// - Nothing until the user opens the Safely panel on a chat.
// - Then only the one chat that is open: its name and its messages,
//   while the panel is open on it. Never the chat list or other chats.
// - It sends a message only when the user taps send next to a question:
//   that one question, in this chat. Nothing else is ever sent.
//
// The flow: the user's setup (Settings: vendors or merchants) picks the
// questions. The user sends them with one tap; Claude (on the server)
// reads the other person's replies for the answers (the user never types
// them). "Check" runs the same check as the vendor / merchant form; the
// result looks the same as on a marketplace (core/view.ts).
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
    // The new look (31 Dec): like the website, questions that flow up, the
    // mascot. False brings back the list and the earlier result screen.
    const NEW_LOOK = true;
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
    // True when the user sent this message (Dec 31: in a real chat every
    // message was read as the other person's, so a question the user typed
    // never counted as asked). WhatsApp changes its page often, so several
    // signs are read, the surest first:
    // 1. the bubble's class: "message-in" (theirs) or "message-out" (mine);
    // 2. the sent / delivered / read ticks or the clock (only mine have them);
    // 3. WhatsApp's id: "true_…" mine, "false_…" theirs;
    // 4. where the bubble sits: mine are on the right of the chat.
    function isMine(el, id, textEl, pane) {
        if (el.closest(".message-in") || el.querySelector(".message-in"))
            return false;
        if (el.closest(".message-out") || el.querySelector(".message-out"))
            return true;
        const ticks = el.querySelector('[data-icon*="check"], [data-icon*="dblcheck"], [data-icon="msg-time"], [data-icon*="clock"], ' +
            '[aria-label*="Read" i], [aria-label*="Delivered" i], [aria-label*="Sent" i], ' +
            '[aria-label*="Lida" i], [aria-label*="Entregue" i], [aria-label*="Enviada" i]');
        if (ticks)
            return true;
        if (id.indexOf("true_") === 0)
            return true;
        if (id.indexOf("false_") === 0)
            return false;
        // The bubble's place: nearer the right edge than the left one.
        const box = (textEl || el).getBoundingClientRect();
        const area = pane.getBoundingClientRect();
        if (!box.width || !area.width)
            return false;
        return area.right - box.right < box.left - area.left;
    }
    // A message's own words, and the words of the message it quotes (a
    // reply). WhatsApp shows the quoted message inside the bubble, above
    // the reply, as a small box you can click; its words are not the reply.
    const QUOTE_BOX = '.quoted-mention, [data-testid*="quoted"], [aria-label*="Quoted" i], [aria-label*="Mensagem citada" i], div[role="button"]';
    function messageText(el) {
        const all = Array.from(el.querySelectorAll(".selectable-text"));
        // The outermost text spans only (a span inside another is the same text).
        const spans = all.filter((x) => !all.some((y) => y !== x && y.contains(x)));
        const inQuote = (x) => {
            const box = x.closest(QUOTE_BOX);
            // A quoted message can also carry its own data-id inside the bubble.
            return (!!box && el.contains(box)) || x.closest("[data-id]") !== el;
        };
        const own = spans.filter((x) => !inQuote(x));
        const quoted = spans.filter(inQuote);
        const textEl = own.length ? own[own.length - 1] : spans.length ? spans[spans.length - 1] : null;
        let quote = "";
        const quoteEl = quoted[0] || el.querySelector(".quoted-mention");
        if (quoteEl && quoteEl !== textEl)
            quote = (quoteEl.innerText || quoteEl.textContent || "").trim();
        return { textEl, quote };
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
            const { textEl, quote } = messageText(el);
            const own = ((textEl && (textEl.innerText || textEl.textContent)) || "").trim();
            if (!id || !own)
                return;
            // A reply that quotes an earlier message: the quote goes with it, so
            // Claude sees which question it answers (Dec 31: "Lala land" was read
            // as the quoted question "what's your company name").
            const text = quote ? '[replying to: "' + quote.slice(0, 200) + '"] ' + own : own;
            const me = isMine(el, id, textEl, main);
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
    // True while Safely presses WhatsApp's send button itself.
    let pressingSend = false;
    // WhatsApp's own send button, next to the message box.
    function sendButton() {
        const icon = document.querySelector('footer span[data-icon="send"], footer span[data-icon="wds-ic-send-filled"], footer [data-icon^="send"]');
        const fromIcon = icon ? icon.closest('button, [role="button"]') : null;
        return (fromIcon ||
            document.querySelector('footer button[aria-label="Send"], footer [role="button"][aria-label="Send"]'));
    }
    // One tap sends the question: Safely writes it in the box and presses
    // WhatsApp's send button. "typed": written, but the send button was
    // not found (WhatsApp changed its page): the user presses Enter.
    function sendInChat(text) {
        if (!putInChat(text))
            return Promise.resolve("failed");
        return new Promise((resolve) => {
            // WhatsApp shows its send button a moment after the text arrives.
            setTimeout(() => {
                const btn = sendButton();
                if (!btn) {
                    resolve("typed");
                    return;
                }
                // Safely's own click on WhatsApp's button must not close the
                // panel (a click outside the panel closes it).
                pressingSend = true;
                try {
                    btn.click();
                }
                finally {
                    pressingSend = false;
                }
                resolve("sent");
            }, 150);
        });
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
        // The website's fonts (31 Dec): Inter Tight for the text, Instrument
        // Serif for the sentence and the score.
        ["Safely Tight", "fonts/inter-tight-400.woff2", "400"],
        ["Safely Tight", "fonts/inter-tight-500.woff2", "500"],
        ["Safely Tight", "fonts/inter-tight-600.woff2", "600"],
        ["Safely Serif", "fonts/instrument-serif-400.woff2", "400"],
        ["Safely Serif", "fonts/instrument-serif-400-italic.woff2", "400", "italic"],
    ];
    FONTS.forEach(([family, file, weight, style]) => {
        fetch(chrome.runtime.getURL(file))
            .then((res) => res.arrayBuffer())
            .then((data) => new FontFace(family, data, { weight, style: style || "normal", display: "swap" }).load())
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
    const ICON_SEND = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 2L11 13"/><path d="M22 2l-7 20-4-9-9-4 20-7z"/></svg>';
    const ICON_SKIP = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 5l9 7-9 7V5z"/><path d="M19 5v14"/></svg>';
    const ICON_AGAIN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>';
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
            '<div class="safely-checking" id="sfc-checking"></div>' +
            '<div class="safely-tabs-area" id="sfc-area"><div class="safely-tab-content" id="sfc-body"></div></div>' +
            "</div>" +
            '<div id="safely-toolbar" role="button" aria-label="Safely">' +
            window.__safelyFab.LOGO +
            '<div class="safely-toolbar-inner"><span class="safely-pill-text" id="sfc-pill"></span>' +
            '<div class="safely-toolbar-icon" id="sfc-open" title="">' +
            ICON_CHAT +
            "</div>" +
            '<div class="safely-toolbar-icon" id="sfc-score" style="display:none"></div>' +
            '<span class="safely-toolbar-label" id="sfc-collapse">Safely</span>' +
            "</div></div>" +
            '<span class="safely-status-dot" id="sfc-dot" aria-hidden="true"></span>';
    document.body.appendChild(root);
    const panel = root.querySelector("#safely-panel");
    // The character peeking over the panel (core/view.ts).
    if (NEW_LOOK && window.__safelyView && window.__safelyView.attachMascot)
        window.__safelyView.attachMascot(root, panel);
    const toolbar = root.querySelector("#safely-toolbar");
    const area = root.querySelector("#sfc-area");
    const body = root.querySelector("#sfc-body");
    const checkingView = root.querySelector("#sfc-checking");
    const langBtn = root.querySelector("#sfc-lang");
    const usageLine = root.querySelector("#sfc-usage");
    const dot = root.querySelector("#sfc-dot");
    const openIcon = root.querySelector("#sfc-open");
    const scoreIcon = root.querySelector("#sfc-score");
    // WhatsApp reads every key press (to type in its own box); keys typed
    // in Safely's panel stay in the panel.
    ["keydown", "keyup", "keypress"].forEach((name) => root.addEventListener(name, (e) => e.stopPropagation(), true));
    let view = "no_chat";
    let setup = null;
    let kindChoice = null;
    let check = null;
    let shownChat = "";
    let note = ""; // a short line above the questions ("Press Enter…")
    let menuOpen = false; // "More ⋯": Check again / Start over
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
        if (dot.classList.contains("safely-dot-done"))
            setDot("");
        refresh();
        refreshUsage();
        // Opens where the button is; with no room, the button glides to the
        // bottom right first (core/fab.ts).
        fab.place().then(() => {
            // The pill stays open while the panel is (toolbar.css).
            updateToolbar();
            if (panelVisible)
                panel.classList.add("safely-visible");
        });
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
    // The round button (core/fab.ts): drag it anywhere; a click (not a
    // drag) opens or closes the panel.
    const fab = window.__safelyFab.init({
        root,
        toolbar,
        panel,
        onClick: () => (panelVisible ? closePanel() : openPanel()),
        onDragStart: () => closePanel(),
    });
    const pill = root.querySelector("#sfc-pill");
    // The pill's words on hover: the score and level once there is a
    // result, otherwise "Check this chat". (The hidden chat / score icons
    // still say which one applies.)
    function updateToolbar() {
        const done = view === "result" && !!check && typeof check.risk_score === "number";
        openIcon.style.display = done ? "none" : "flex";
        scoreIcon.style.display = done ? "flex" : "none";
        if (done && check) {
            const score = check.risk_score;
            const level = check.risk_level || (score <= 33 ? "low" : score <= 66 ? "caution" : "high");
            scoreIcon.innerHTML = V().toolbarScore(score, level);
            scoreIcon.title = tr("Result");
            pill.innerHTML = V().toolbarScore(score, level) + "<small>" + esc(tr(LEVEL_LABEL[level] || "High risk")) + "</small>";
        }
        else {
            pill.textContent = tr(view === "checking" ? "Checking…" : "Check this chat");
        }
    }
    // A click on WhatsApp closes the panel (like on a marketplace).
    document.addEventListener("click", (e) => {
        // The path is kept from the moment of the click: a button the panel
        // has already redrawn still counts as inside it.
        if (pressingSend)
            return;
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
    // ── Before the check: who it is, the company name to ask first, the
    // other questions with send / skip, and one Check button. ──
    const V = () => window.__safelyView;
    // The one answer a check needs (backend REQUIRED_FIELD).
    const REQUIRED_FIELD = "company_name";
    // Question rows shown before "Show more".
    const QUESTIONS_SHOWN = 5;
    function iconBtn(action, field, icon, title, dark) {
        return ('<button type="button" class="sfc-ib' +
            (dark ? " sfc-ib-send" : "") +
            '" data-sfc="' +
            action +
            '" data-field="' +
            esc(field) +
            '" title="' +
            esc(title) +
            '" aria-label="' +
            esc(title) +
            '">' +
            icon +
            "</button>");
    }
    // One question. Answered: the answer and ask again. Sent: waiting.
    // Not sent: skip and send. Skipped: ask it after all.
    function questionRow(q, extra) {
        const mark = q.state === "answered"
            ? '<span class="sfc-dot sfc-dot-ok">' + CHECK_ICON + "</span>"
            : q.state === "asked"
                ? '<span class="sfc-dot sfc-dot-wait"></span>'
                : '<span class="sfc-dot"></span>';
        const line = q.state === "answered"
            ? q.answer || ""
            : q.state === "asked"
                ? tr("Sent · waiting for the answer")
                : q.state === "skipped"
                    ? tr("Skipped")
                    : tr("Not sent yet");
        const side = q.state === "answered" || q.state === "skipped"
            ? iconBtn("ask-again", q.field, ICON_AGAIN, tr("Ask again"))
            : q.state === "asked"
                ? '<span class="sfc-sent">' + esc(tr("Sent")) + "</span>"
                : '<span class="sfc-ibs">' +
                    iconBtn("skip", q.field, ICON_SKIP, tr("Skip")) +
                    iconBtn("send", q.field, ICON_SEND, tr("Send in WhatsApp"), true) +
                    "</span>";
        return ('<div class="safely-row sfc-q sfc-q-' +
            q.state +
            (extra ? " safely-extra" : "") +
            '"><div class="safely-row-head">' +
            mark +
            '<span class="safely-row-title" title="' +
            esc(q.question) +
            '">' +
            esc(q.label) +
            '<span class="safely-row-value"' +
            (q.found_in ? ' title="' + esc(tr("From the chat: {quote}", { quote: q.found_in })) + '"' : "") +
            ">" +
            esc(line) +
            "</span></span>" +
            side +
            "</div></div>");
    }
    function questionsHtml(c) {
        const must = c.questions.find((q) => q.field === REQUIRED_FIELD);
        const pinned = must && must.state !== "answered" ? must : null;
        const rest = c.questions.filter((q) => q !== pinned);
        return (V().who(c.chat_name, kindWord(c.kind) + " \u00b7 WhatsApp") +
            (pinned
                ? '<div class="sfc-must"><div class="sfc-must-text"><div class="sfc-must-k">' +
                    esc(tr("Ask this first")) +
                    '</div><div class="sfc-must-q">' +
                    esc(pinned.question) +
                    "</div>" +
                    (pinned.state === "asked" ? '<div class="sfc-must-w">' + esc(tr("Sent · waiting for the answer")) + "</div>" : "") +
                    "</div>" +
                    (pinned.state === "asked"
                        ? iconBtn("ask-again", pinned.field, ICON_AGAIN, tr("Ask again"))
                        : iconBtn("send", pinned.field, ICON_SEND, tr("Send in WhatsApp"), true)) +
                    "</div>"
                : "") +
            '<div class="sfc-q-head"><span class="safely-kicker">' +
            esc(pinned ? tr("Other questions") : tr("Questions")) +
            "</span><span>" +
            esc(tr("{done} of {total} answered", { done: c.answered, total: c.total })) +
            "</span></div>" +
            (note ? '<div class="sfc-q-note">' + esc(note) + "</div>" : "") +
            '<div class="safely-rows sfc-list">' +
            rest.map((q, i) => questionRow(q, i >= QUESTIONS_SHOWN)).join("") +
            moreButton(rest.length - QUESTIONS_SHOWN) +
            "</div>" +
            '<button type="button" class="safely-btn safely-btn-dark safely-btn-full sfc-run" data-sfc="run"' +
            (c.can_run ? "" : " disabled") +
            ">" +
            esc(tr("Check")) +
            '</button><div class="safely-foot">' +
            esc(c.can_run ? tr("Uses 1 scan. You can check before every answer is in.") : tr("Needs the company name · uses 1 scan")) +
            "</div>");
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
    const FIRST_PLATFORMS = 3;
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
    // An outside record that was searched and found nothing ("Not in the
    // register") needs a look; "Not checked" stays a note. Shown only: the
    // score does not change. The same rule as the dashboard's merchant and
    // vendor page (vendors.ts) and the listing panel (tabs/intelligence.ts).
    const RECORD_NOTE_VALUES = ["not checked", "not rated", "not enough reviews"];
    function recordFoundNothing(c, x) {
        if (x.type !== "info" || !c.result || (c.result.records || []).indexOf(x) === -1)
            return false;
        const value = String(x.value || "").trim().toLowerCase();
        return !RECORD_NOTE_VALUES.some((note) => value.indexOf(note) === 0);
    }
    function needsLook(c, x) {
        return isFlagged(x.type) || recordFoundNothing(c, x);
    }
    // "needs a look" / "look fine", like the Details tab. On the Free
    // plan the server sends the counts (only 3 cards come with it).
    function countsOf(c) {
        const counts = c.result && c.result.counts;
        if (counts)
            return { flagged: counts.flagged, fine: counts.total - counts.flagged, total: counts.total };
        const checks = allChecks(c);
        const flagged = checks.filter((x) => needsLook(c, x)).length;
        // "Fine" is only checks that passed, like the dashboard's vendor and
        // merchant page: a note ("Not uploaded", "Not checked") is not a
        // good sign. Outside records count too, as on that page.
        const fine = checks.filter((x) => x.type === "good").length;
        return { flagged, fine, total: checks.length };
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
    function answerOf(c, field) {
        const q = c.questions.find((x) => x.field === field);
        return (q && q.answer) || "";
    }
    // Everything else about the business, folded: contact, owner, email,
    // phone (the reply-time chart is on the dashboard).
    function businessFold(c) {
        const facts = [[tr("Contact"), c.chat_name]];
        if (answerOf(c, "company_name"))
            facts.unshift([tr("Company"), answerOf(c, "company_name")]);
        if (c.kind === "merchant" && answerOf(c, "owner_name"))
            facts.push([tr("Owner"), answerOf(c, "owner_name")]);
        if (answerOf(c, "email"))
            facts.push([tr("Email"), answerOf(c, "email")]);
        if (answerOf(c, "phone"))
            facts.push([tr("Phone"), answerOf(c, "phone")]);
        const where = answerOf(c, "address") || answerOf(c, "country") || "";
        return V().fold(c.kind === "merchant" ? tr("About this merchant") : tr("About this vendor"), "info", where, '<div class="safely-supplier"><div class="safely-facts safely-facts-flat">' +
            facts.map(([label, value]) => '<div class="safely-fact"><small>' + esc(label) + "</small><div>" + esc(value) + "</div></div>").join("") +
            "</div></div>");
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
        return ('<div class="safely-outcome"><button type="button" class="safely-btn safely-btn-go" data-sfc="decide" data-decision="approve">' +
            esc(tr("I'll go ahead")) +
            '</button><button type="button" class="safely-btn safely-btn-line" data-sfc="decide" data-decision="reject">' +
            esc(tr("I'll walk away")) +
            "</button></div>");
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
                '<div class="safely-sheet-top">' +
                (NEW_LOOK && V().mascotSvg ? '<span class="safely-sheet-mascot">' + V().mascotSvg("angry") + "</span>" : "") +
                '<div class="safely-sheet-title">' +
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
    // The result, on one screen: the decision first (as on a marketplace,
    // core/view.ts), every detail folded below it.
    function sayOf(c, level, flagged) {
        const merchant = c.kind === "merchant";
        if (level === "caution" && flagged === 1)
            return merchant ? "Check 1 thing before you approve." : "Check 1 thing before you pay.";
        if (level === "caution" && flagged > 1)
            return merchant ? "Check {n} things before you approve." : "Check {n} things before you pay.";
        return levelSay(c.kind, level, flagged);
    }
    // The panel shows only what is needed to decide; every check, the
    // outside records, the full checklist and reply times are in the full
    // report on the dashboard. Switch: true puts them back under the
    // decision (detailsHtml below).
    const SHOW_DETAILS_IN_PANEL = false;
    function topHtml(c) {
        const level = c.risk_level || "high";
        const n = countsOf(c);
        const timed = c.questions.filter((q) => typeof q.reply_minutes === "number");
        const average = timed.length
            ? Math.round(timed.reduce((sum, q) => sum + q.reply_minutes, 0) / timed.length)
            : null;
        const checks = n.flagged === 0
            ? tr("All {total} checks look fine", { total: n.total })
            : n.flagged === 1
                ? tr("1 of {total} checks needs a look", { total: n.total })
                : tr("{n} of {total} checks need a look", { n: n.flagged, total: n.total });
        const sub = average === null ? checks : checks + " \u00b7 " + (average < 1 ? tr("replies in under 1 min") : tr("replies in ~{n} min", { n: average }));
        const list = allChecks(c).slice();
        const rank = (t) => (t === "bad" ? 0 : t === "caution" ? 1 : t === "good" ? 2 : 3);
        list.sort((a, b) => rank(a.type) - rank(b.type));
        const found = list.filter((x) => x.type !== "info").slice(0, 3);
        const full = !!c.result && c.result.full_result !== false;
        const merchant = c.kind === "merchant";
        const plan = (merchant ? APPROVE_STEPS : PAY_STEPS).map(([title]) => tr(title));
        return (V().who(c.chat_name, kindWord(c.kind) + " \u00b7 WhatsApp") +
            V().hero(level, c.risk_score || 0, tr(LEVEL_LABEL[level] || "High risk"), tr(sayOf(c, level, n.flagged), { n: n.flagged }), sub, tr("risk score")) +
            V().why(tr("Why"), found.map((card) => ({
                kind: card.type === "bad" ? "bad" : isFlagged(card.type) ? "flag" : "ok",
                title: tr(card.label),
                line: tr(card.value),
            }))) +
            // The precautions: three show, "Show all" opens the rest (the same
            // list is on the dashboard).
            (full
                ? V().steps(tr(merchant ? "Before you approve" : "Before you pay"), plan, 3, tr("Show all {n}", { n: plan.length }), tr("{n} steps", { n: plan.length })) +
                    outcomeHtml(c)
                : ""));
    }
    function endHtml(c) {
        const reported = reportedNote || (c.result && c.result.reported_by_you);
        const merchant = c.kind === "merchant";
        const full = !!c.result && c.result.full_result !== false;
        const took = !checkedSeconds ? "" : checkedSeconds === 1 ? tr("Checked in 1 second") : tr("Checked in {s} seconds", { s: checkedSeconds });
        const right = (reported
            ? '<span class="safely-foot-note">' + esc(tr(reportedNote || (merchant ? "You reported this merchant." : "You reported this vendor."))) + "</span>"
            : '<button type="button" class="safely-link" data-sfc="report-open">' + esc(tr("Report")) + "</button>") +
            '<button type="button" class="safely-link" data-sfc="more" title="' +
            esc(tr("More")) +
            '" aria-label="' +
            esc(tr("More")) +
            '">\u22ef</button>' +
            (menuOpen
                ? '<div class="safely-menu"><button type="button" class="safely-menu-item" data-sfc="again">' +
                    esc(tr("Check again")) +
                    "<small>" +
                    esc(tr("Keep the answers, change what's new")) +
                    '</small></button><button type="button" class="safely-menu-item" data-sfc="again" data-over="1">' +
                    esc(tr("Start over")) +
                    "<small>" +
                    esc(tr("Clear all answers")) +
                    "</small></button></div>"
                : "");
        return full ? V().foot(dashboardUrl(c), tr("Full report & PDF"), took, right) : V().foot("", "", took, right);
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
        return (V().heading(tr("Outside records")) +
            groups
                .filter(([, list]) => list.length)
                .map(([name, list]) => {
                const flagged = list.filter((x) => isFlagged(x.type)).length;
                const good = list.some((x) => x.type === "good");
                const value = flagged === 1
                    ? tr("1 needs a look")
                    : flagged > 1
                        ? tr("{n} need a look", { n: flagged })
                        : list.every((x) => x.type === "good")
                            ? list.length === 1
                                ? tr("Clear")
                                : tr("{n} clear", { n: list.length })
                            : list.length === 1
                                ? tr("1 checked")
                                : tr("{n} checked", { n: list.length });
                return V().fold(tr(name), flagged ? "flag" : good ? "ok" : "info", value, '<div class="safely-rows">' +
                    list
                        .slice()
                        .sort((a, b) => order(a) - order(b))
                        .map((x) => checkRow(c, x, false))
                        .join("") +
                    "</div>");
            })
                .join(""));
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
        return V().fold(tr("Online presence"), found.length ? "ok" : "info", found.length === 1 ? tr("1 site") : tr("{n} sites", { n: found.length }), '<div class="safely-rows">' +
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
        const links = found.reduce((sum, p) => sum + grouped[p].length, 0);
        return V().fold(tr("Scam warnings online"), found.length ? "flag" : "ok", found.length ? (links === 1 ? tr("1 link") : tr("{n} links", { n: links })) : tr("None"), '<div class="safely-rows">' +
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
    const FIRST_STEPS = 3;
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
    // Free plan: the rest is on the Team plan.
    function lockHtml() {
        return V().lock(tr("See what to do next"), tr("Next steps, the full report and the PDF are on Team."), '<button type="button" class="safely-btn safely-btn-dark" data-sfc="plans">' + esc(tr("See plans")) + "</button>");
    }
    // Under the decision, folded, in the order of a marketplace result:
    // Before you pay, all checks, outside records, online.
    function detailsHtml(c) {
        if (!c.result || c.result.full_result === false)
            return "";
        const cards = c.result.cards || [];
        const records = c.result.records || [];
        const flagged = cards.filter((x) => isFlagged(x.type));
        const fine = cards.filter((x) => x.type === "good");
        const other = cards.filter((x) => x.type !== "good" && !isFlagged(x.type));
        const rows = (list) => '<div class="safely-rows">' + list.map((x) => checkRow(c, x, false)).join("") + "</div>";
        const presence = presenceHtml(c);
        const warnings = scamWarningsHtml(c);
        return (businessFold(c) +
            beforeYouPayHtml(c) +
            V().heading(tr("All {total} checks", { total: cards.length + records.length })) +
            (flagged.length ? V().fold(tr("Needs a look"), "flag", String(flagged.length), rows(flagged), true) : "") +
            (fine.length ? V().fold(tr("Looks fine"), "ok", String(fine.length), rows(fine)) : "") +
            (other.length ? V().fold(tr("Not given or not checked"), "info", String(other.length), rows(other)) : "") +
            outsideHtml(c, records) +
            (presence || warnings ? V().heading(tr("Online")) + presence + warnings : ""));
    }
    function resultHtml(c) {
        const free = !c.result || c.result.full_result === false;
        return topHtml(c) + (free ? lockHtml() : "") + (SHOW_DETAILS_IN_PANEL ? detailsHtml(c) : "") + endHtml(c);
    }
    // ════════════════════════════════════════════════════════════════
    // The new look (31 Dec): like the website, and the questions flow up.
    // One question at a time in the middle; a sent one moves up and becomes
    // a small line ("Sent · waiting", then the answer in green); the next
    // one rises from below. Nothing is removed: every line can be asked
    // again, and older lines scroll into view with the mouse wheel. Switch: false brings
    // back the list and the earlier result screen (NEW_LOOK, at the top).
    // Sizes in px (css/chat.css .sfc-card heights match).
    const FLOW_ROW = 54; // a small line, with its gap
    const FLOW_CARD = 144; // the question to ask now
    const FLOW_GAP = 12;
    const FLOW_PEEK = 46; // how much of the next question shows
    const FLOW_SHOWN = 2; // small lines shown above the question
    const FLOW_WHEEL = 36; // wheel distance (px) for one line
    // Questions done, the newest first (kept while the panel redraws).
    let doneOrder = [];
    // Where the wheel has moved the questions (Dec 31: the "+N earlier"
    // button is gone; the wheel moves the lines instead). Above 0: that many
    // older lines brought down into view. Below 0: that many later
    // questions brought up, to read or send one before its turn.
    let flowScroll = 0;
    let wheelSum = 0;
    let flowShown = null; // the state the flow shows
    function flowCurrent(c) {
        const open = c.questions.filter((q) => q.state === "open");
        return open.find((q) => q.field === REQUIRED_FIELD) || open[0] || null;
    }
    function flowCard(q, i, total) {
        const required = q.field === REQUIRED_FIELD;
        const f = esc(q.field);
        return ('<div class="sfc-card" data-field="' +
            f +
            '"><div class="sfc-full"><div class="sfc-k"><span class="sfc-k-lead"></span><span class="sfc-k-n">' +
            esc(tr("{a} of {t}", { a: i + 1, t: total })) +
            '</span></div><div class="sfc-qt">' +
            esc(q.question) +
            '</div><div class="sfc-acts"><span class="sfc-why">' +
            esc(q.label) +
            "</span>" +
            (required
                ? ""
                : '<button type="button" class="sfc-skip" data-sfc="skip" data-field="' + f + '">' + ICON_SKIP + "<span>" + esc(tr("Skip")) + "</span></button>") +
            '<button type="button" class="sfc-send" data-sfc="send" data-field="' +
            f +
            '">' +
            ICON_SEND +
            "<span>" +
            esc(tr("Send")) +
            '</span></button></div></div><div class="sfc-mini"><span class="sfc-mdot">' +
            CHECK_ICON +
            '</span><div class="sfc-mt"><b>' +
            esc(q.label) +
            '</b><span class="sfc-mv"></span></div><span class="sfc-tag"></span><button type="button" class="sfc-again" data-sfc="ask-again" data-field="' +
            f +
            '" title="' +
            esc(tr("Ask again")) +
            '" aria-label="' +
            esc(tr("Ask again")) +
            '">' +
            ICON_AGAIN +
            "</button></div></div>");
    }
    // The questions' screen, drawn once per check; flowUpdate() then only
    // moves the cards, so they glide.
    function flowHtml(c) {
        const lang = window.__safelyI18n ? window.__safelyI18n.getLang() : "en";
        return ('<div class="sfc-flow" data-check="' +
            esc(c.id) +
            '" data-lang="' +
            esc(lang) +
            '">' +
            V().who(c.chat_name, kindWord(c.kind) + " \u00b7 WhatsApp") +
            '<div class="sfc-prog"><div class="sfc-big"><span class="sfc-big-n">0</span><small>/' +
            c.questions.length +
            '</small></div><p><span class="sfc-prog-k">' +
            esc(tr("answers in.")) +
            '</span><br><span class="sfc-prog-sub"></span></p></div><div class="sfc-segs">' +
            c.questions.map(() => "<i></i>").join("") +
            '</div><div class="sfc-stage">' +
            c.questions.map((q, i) => flowCard(q, i, c.questions.length)).join("") +
            '<div class="sfc-card sfc-card-end" data-field=""><div class="sfc-full"><div class="sfc-k"><span class="sfc-k-lead">' +
            esc(tr("All asked")) +
            '</span></div><div class="sfc-qt">' +
            esc(tr("Every question is asked. Check when you're ready.")) +
            '</div></div></div></div><div class="sfc-q-note"></div><button type="button" class="safely-btn safely-btn-dark safely-btn-full sfc-run" data-sfc="run">' +
            esc(tr("Check this business")) +
            '</button><div class="safely-foot sfc-run-foot"></div></div>');
    }
    // Moves every card to its place for the check's state.
    function flowUpdate(c, flow) {
        flowShown = c;
        const byField = {};
        c.questions.forEach((q) => (byField[q.field] = q));
        // Newly done questions go first; ones opened again leave the list.
        doneOrder = doneOrder.filter((f) => byField[f] && byField[f].state !== "open");
        c.questions.forEach((q) => {
            if (q.state !== "open" && doneOrder.indexOf(q.field) === -1) {
                doneOrder.unshift(q.field);
                // Something new happened: back to the question to ask.
                flowScroll = 0;
            }
        });
        const answered = c.questions.filter((q) => q.state === "answered").length;
        const must = byField[REQUIRED_FIELD];
        flow.querySelector(".sfc-big-n").textContent = String(answered);
        flow.querySelector(".sfc-prog-sub").textContent =
            must && must.state !== "answered" ? tr("The company name comes first.") : tr("You can check now, or ask more.");
        flow.querySelectorAll(".sfc-segs i").forEach((seg, i) => {
            const q = c.questions[i];
            seg.className = !q ? "" : q.state === "answered" ? "sfc-on" : q.state === "asked" ? "sfc-wt" : q.state === "skipped" ? "sfc-sk" : "";
        });
        const noteEl = flow.querySelector(".sfc-q-note");
        noteEl.textContent = note;
        noteEl.style.display = note ? "" : "none";
        const run = flow.querySelector(".sfc-run");
        run.disabled = !c.can_run;
        flow.querySelector(".sfc-run-foot").textContent = c.can_run
            ? tr("Uses 1 scan. You can check before every answer is in.")
            : tr("Needs the company name · uses 1 scan");
        const current = flowCurrent(c);
        const open = c.questions.filter((q) => q.state === "open" && q !== current);
        const done = doneOrder.filter((f) => byField[f]);
        const cards = flow.querySelectorAll(".sfc-card");
        const place = (el, cls, y, opacity, scale = 1, z = "") => {
            el.className = "sfc-card " + cls + (el.dataset.field ? "" : " sfc-card-end");
            el.style.transform = "translateY(" + y + "px)" + (scale !== 1 ? " scale(" + scale + ")" : "");
            el.style.opacity = String(opacity);
            el.style.zIndex = z;
        };
        const stage = flow.querySelector(".sfc-stage");
        // The newest FLOW_SHOWN lines sit above the question; older ones wait
        // above the stage and come down with the wheel (flowScroll lines).
        // Later questions wait below and come up with the wheel (flowScroll
        // below 0), one whole question per notch.
        const older = Math.max(0, done.length - FLOW_SHOWN);
        const later = current ? open.length : 0;
        flowScroll = Math.max(-later, Math.min(flowScroll, older));
        const down = Math.max(0, -flowScroll); // later questions brought up
        const step = FLOW_CARD + FLOW_GAP;
        const curY = Math.min(done.length, FLOW_SHOWN) * FLOW_ROW;
        // Browsing later questions: the one brought up sits at the top of the
        // stage, everything above it fades out.
        const shift = down ? -curY - down * step : Math.max(0, flowScroll) * FLOW_ROW;
        cards.forEach((el) => {
            const field = el.dataset.field || "";
            const q = byField[field];
            const at = done.indexOf(field);
            if (at !== -1) {
                // Line `at` (0 = the newest) sits `at + 1` rows above the question.
                const y = curY - (at + 1) * FLOW_ROW + shift;
                const above = y < -FLOW_ROW / 2 || down > 0;
                place(el, above ? "sfc-done sfc-above" : "sfc-done", y, above ? 0 : 1);
            }
            else if ((current && q === current) || (!current && !field)) {
                const y = curY + shift;
                const above = y < -FLOW_CARD / 2 || down > 0;
                place(el, above ? "sfc-cur sfc-above" : "sfc-cur", y, above ? 0 : 1);
            }
            else if (q && down) {
                // Browsing later questions: each one whole, one under the other.
                const n = open.indexOf(q);
                const y = curY + shift + (n + 1) * step;
                // The one brought to the middle can be sent; the next one peeks.
                const seen = n <= down && y >= 0;
                place(el, n === down - 1 ? "sfc-cur sfc-browse" : "sfc-next", y, seen ? 1 : 0);
            }
            else if (q) {
                const n = open.indexOf(q);
                const y = curY + shift + FLOW_CARD + FLOW_GAP + Math.min(n, 1) * 22;
                // The first next card covers the ones after it.
                place(el, "sfc-next", y, n === 0 ? 1 : n === 1 ? 0.55 : 0, n === 0 ? 1 : 0.96, String(Math.max(0, 2 - n)));
            }
            else {
                place(el, "sfc-hidden", curY + shift + FLOW_CARD + 60, 0);
            }
        });
        const height = curY + FLOW_CARD + (open.length ? FLOW_GAP + FLOW_PEEK : 0);
        // A soft fade at the top says there are more lines above.
        stage.classList.toggle("sfc-more-above", flowScroll < older || down > 0);
        stage.style.height = height + "px";
        // The words on each card for its state.
        cards.forEach((el) => {
            const q = byField[el.dataset.field || ""];
            if (!q)
                return;
            const lead = el.querySelector(".sfc-k-lead");
            lead.textContent =
                q === current
                    ? q.field === REQUIRED_FIELD
                        ? tr("Ask this first")
                        : tr("Ask next")
                    : tr("Next question");
            const mini = el.querySelector(".sfc-mini");
            const kind = q.state === "answered" ? "sfc-ok" : q.state === "asked" ? "sfc-wt" : q.state === "skipped" ? "sfc-sk" : "";
            mini.className = "sfc-mini " + kind;
            el.querySelector(".sfc-mv").textContent =
                q.state === "answered"
                    ? q.answer
                        ? "\u201c" + q.answer + "\u201d"
                        : ""
                    : q.state === "asked"
                        ? tr("Sent · waiting for the answer")
                        : q.state === "skipped"
                            ? tr("Skipped · tap \u21bb to ask later")
                            : tr("Not sent yet");
            el.querySelector(".sfc-tag").textContent =
                q.state === "answered" ? tr("Answered") : q.state === "asked" ? tr("Waiting") : q.state === "skipped" ? tr("Skipped") : "";
            if (q.found_in)
                mini.title = tr("From the chat: {quote}", { quote: q.found_in });
            const sendBtn = el.querySelector(".sfc-send");
            if (sendBtn && q.state === "open")
                sendBtn.classList.remove("sfc-sent-ok");
        });
    }
    // The wheel over the questions: up shows older lines, down goes back.
    // At either end the wheel scrolls the panel as usual.
    let wheelEnd = null;
    function onFlowWheel(e) {
        const c = flowShown;
        if (!c)
            return;
        const stage = e.currentTarget;
        const done = c.questions.filter((q) => q.state !== "open").length;
        const older = Math.max(0, done - FLOW_SHOWN);
        const openCount = c.questions.filter((q) => q.state === "open").length;
        const later = Math.max(0, openCount - 1);
        const up = e.deltaY < 0;
        if ((up && flowScroll >= older) || (!up && flowScroll <= -later)) {
            wheelSum = 0;
            return;
        }
        e.preventDefault();
        wheelSum += e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
        if (Math.abs(wheelSum) < FLOW_WHEEL)
            return;
        // One line per wheel notch, so the lines move one by one.
        const steps = 1;
        wheelSum = 0;
        flowScroll += up ? steps : -steps;
        // Quicker gliding while the wheel moves.
        stage.classList.add("sfc-wheel");
        if (wheelEnd)
            clearTimeout(wheelEnd);
        wheelEnd = setTimeout(() => stage.classList.remove("sfc-wheel"), 450);
        const flow = stage.closest(".sfc-flow");
        if (flow)
            flowUpdate(c, flow);
    }
    function drawFlow(c) {
        const lang = window.__safelyI18n ? window.__safelyI18n.getLang() : "en";
        let flow = body.querySelector(".sfc-flow");
        if (!flow || flow.dataset.check !== c.id || flow.dataset.lang !== lang || flow.querySelectorAll(".sfc-card").length !== c.questions.length + 1) {
            if (!flow || flow.dataset.check !== c.id) {
                doneOrder = c.questions.filter((q) => q.state !== "open").map((q) => q.field).reverse();
                flowScroll = 0;
            }
            body.innerHTML = flowHtml(c);
            flow = body.querySelector(".sfc-flow");
            flow.querySelector(".sfc-stage").addEventListener("wheel", onFlowWheel, { passive: false });
            // First draw: no gliding into place.
            flow.classList.add("sfc-still");
            flowUpdate(c, flow);
            void flow.offsetWidth;
            flow.classList.remove("sfc-still");
            return;
        }
        flowUpdate(c, flow);
    }
    // The result in the new look: the same facts, the same parts as a
    // marketplace scan (core/view.ts stage, sheet, whyCards, checklist).
    function resultHtml2(c) {
        const level = c.risk_level || "high";
        const n = countsOf(c);
        const checks = allChecks(c);
        const serious = checks.filter((x) => x.type === "bad").length;
        const warn = Math.max(0, n.flagged - serious);
        const merchant = c.kind === "merchant";
        let say = tr(sayOf(c, level, n.flagged), { n: n.flagged });
        if (level === "caution" && n.flagged >= 1)
            say = say.replace(new RegExp("(" + n.flagged + "\\s+\\S+)"), "*$1*");
        const list = checks.slice();
        const rank = (t) => (t === "bad" ? 0 : t === "caution" ? 1 : t === "good" ? 2 : 3);
        list.sort((a, b) => rank(a.type) - rank(b.type));
        // Only what needs a look (every warning and serious card, and a
        // record that found nothing); fine cards and notes are in the full
        // report on the dashboard.
        const found = list.filter((x) => needsLook(c, x));
        const top = V().stage({
            who: V().who(c.chat_name, kindWord(c.kind) + " \u00b7 WhatsApp"),
            level,
            score: c.risk_score || 0,
            label: tr(LEVEL_LABEL[level] || "High risk"),
            say,
            chips: [
                ["fine", tr("{n} fine", { n: n.fine })],
                ["warn", warn === 1 ? tr("1 warning") : tr("{n} warnings", { n: warn })],
                ["bad", tr("{n} serious", { n: serious })],
            ],
        });
        const why = V().whyCards(found.map((card) => ({
            kind: card.type === "bad" ? "bad" : "flag",
            title: tr(card.label),
            line: tr(card.value),
        })), 0, {
            warning: tr("Warning"),
            serious: tr("Serious"),
            more: (k) => (k === 1 ? tr("plus 1 more looks fine") : tr("plus {n} more look fine", { n: k })),
            none: tr("Nothing needs a look"),
            noneLine: tr("Every check looks fine. The full report has the details."),
        });
        const full = !!c.result && c.result.full_result !== false;
        if (!full)
            return top + V().sheet([{ id: "why", label: tr("Why"), html: why + lockHtml() }], endHtml(c));
        const plan = (merchant ? APPROVE_STEPS : PAY_STEPS).map(([title]) => tr(title));
        const stepsTitle = tr(merchant ? "Before you approve" : "Before you pay");
        return (top +
            V().sheet([
                { id: "why", label: tr("Why"), html: why },
                {
                    id: "pay",
                    label: stepsTitle,
                    html: V().checklist({
                        title: stepsTitle,
                        list: plan,
                        key: "chat:" + c.id,
                        shown: 3,
                        moreLabel: tr("Show all {n}", { n: plan.length }),
                        doneLabel: tr("{done} of {total} done \u00b7 tick as you go"),
                    }),
                },
                { id: "report", label: tr("Full report"), url: dashboardUrl(c) },
            ], outcomeHtml(c) + endHtml(c)));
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
        if (NEW_LOOK && V() && V().loading) {
            if (!checkingView.querySelector(".safely-load")) {
                checkingView.classList.add("safely-checking-new");
                checkingView.innerHTML = V().loading({
                    lead: tr("Checking"),
                    name: check && check.chat_name ? check.chat_name : tr("this business"),
                    sub: tr("Usually under a minute"),
                    steps: CHAT_STEPS.map((name) => tr(name)),
                    hint: tr("You can close this. The result waits on the button."),
                    of: tr("{a} of {t}"),
                });
            }
            V().loadingStep(checkingView, step);
            return;
        }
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
            checkingView.classList.remove("safely-visible", "safely-checking-new");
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
                if (NEW_LOOK && check) {
                    V().glow(panel, "run");
                    area.classList.remove("safely-area-new");
                    area.classList.add("sfc-area-flow");
                    drawFlow(check);
                    updateToolbar();
                    return;
                }
                html = check ? questionsHtml(check) : "";
                break;
            case "result":
                html = check ? (NEW_LOOK ? resultHtml2(check) : resultHtml(check)) : "";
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
        area.classList.remove("sfc-area-flow");
        if (NEW_LOOK) {
            const result = view === "result" && !!check;
            body.classList.toggle("safely-new-look", result);
            area.classList.toggle("safely-area-new", result);
            V().glow(panel, result && check ? check.risk_level || "high" : view === "checking" ? "run" : "");
            if (result)
                V().afterDraw(body);
        }
        updateToolbar();
    }
    // ── What to show for the chat that is open ──
    async function refresh() {
        const name = chatName();
        if (name !== shownChat) {
            stopWatching();
            check = null;
            note = "";
            menuOpen = false;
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
            if (view === "questions")
                render();
        }
        else {
            // Not saved: try these again soon, not only at the next new
            // message (Dec 31: an answer showed only after the next question).
            fresh.forEach((m) => sentIds.delete(m.id));
            if (retryTimer)
                clearTimeout(retryTimer);
            if (retries < SEND_RETRIES) {
                retries++;
                retryTimer = setTimeout(() => {
                    retryTimer = null;
                    if (check && chatName() === shownChat)
                        sendMessages(readMessages());
                }, SEND_RETRY_MS * retries);
            }
            return;
        }
        retries = 0;
    }
    let retryTimer = null;
    let retries = 0;
    const SEND_RETRIES = 4;
    const SEND_RETRY_MS = 4000;
    // While a question waits for its answer, the panel asks the server
    // again now and then: a slow read of the chat (Claude) can finish after
    // the panel's request has given up. No new scan, no new Claude call.
    const LOOK_AGAIN_MS = 15000;
    setInterval(async () => {
        if (!panelVisible || view !== "questions" || !check || check.status !== "opened")
            return;
        if (!check.questions.some((q) => q.state === "asked"))
            return;
        const id = check.id;
        const reply = await api("/chat-checks/" + encodeURIComponent(id));
        if (reply.status === 200 && reply.data && check && reply.data.id === id && view === "questions") {
            check = reply.data;
            render();
        }
    }, LOOK_AGAIN_MS);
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
                menuOpen = false;
                refresh();
                break;
            }
            case "more":
                menuOpen = !menuOpen;
                render();
                break;
            case "ask-again":
            case "send": {
                const q = check && check.questions.find((x) => x.field === field);
                if (!check || !q)
                    return;
                // "Ask again" first clears the answer (or the skip), so the reply
                // to this new question fills it.
                if (action === "ask-again") {
                    // Its line moves to the top, the newest.
                    doneOrder = [field].concat(doneOrder.filter((f) => f !== field));
                    const cleared = await api("/chat-checks/" + encodeURIComponent(check.id) + "/answer", "POST", {
                        field,
                        skip: false,
                        value: "",
                    });
                    if (!apply(cleared))
                        return;
                }
                // The new look: the button turns green ("Sent") before the card
                // moves up.
                if (NEW_LOOK && action === "send" && btn.classList.contains("sfc-send")) {
                    btn.classList.add("sfc-sent-ok");
                    const label = btn.querySelector("span");
                    if (label)
                        label.textContent = tr("Sent");
                }
                const how = await sendInChat(q.question);
                if (how === "sent") {
                    note = "";
                }
                else if (how === "typed") {
                    note = tr("Press Enter in WhatsApp to send it.");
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
            case "run": {
                if (!check || !check.can_run)
                    return;
                runStartedAt = Date.now();
                checkedSeconds = 0;
                menuOpen = false;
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
    window.__safelyWhatsApp = {
        chatName,
        readMessages,
        putInChat,
        sendInChat,
        questionsHtml,
        resultHtml,
        resultHtml2,
        drawFlow,
    };
})();
