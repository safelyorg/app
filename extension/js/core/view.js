"use strict";
// The result, drawn the same way on every site: a marketplace listing,
// a shop's own website and a WhatsApp chat (and later other chats).
// Each panel (tabs/risk.ts, chat/whatsapp.ts) gives its own words; this
// file draws them, with css/result.css. Change the look here and it
// changes everywhere.
//
// The panel shows only what is needed to decide: who it is, the answer
// (score, level, one sentence), the three main reasons, the one most
// important step, and the decision. Everything else is in the full
// report on the dashboard.
//
// Loaded before the panels (manifest.json). Plain functions on
// window.__safelyView; no state.
(function () {
    "use strict";
    if (window.__safelyView)
        return;
    function esc(text) {
        return String(text == null ? "" : text)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }
    const TICK = '<svg class="safely-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
    const SHIELD = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l8 4v5c0 5-3.5 8.5-8 9.5C7.5 20.5 4 17 4 12V7z"/></svg>';
    const ARROW = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17L17 7"/><path d="M8 7h9v9"/></svg>';
    // Each level's colour, the same as the dashboard.
    const LEVEL_COLOR = {
        low: "#2ccf98",
        caution: "#f0a52a",
        high: "#ef5a4e",
        none: "#f0a52a",
    };
    function levelOf(score) {
        return score <= 33 ? "low" : score <= 66 ? "caution" : "high";
    }
    // Who is being checked: a listing's seller, a shop, a chat.
    function who(name, line) {
        const letter = (name.trim().charAt(0) || "?").toUpperCase();
        return ('<div class="safely-who"><span class="safely-who-av">' +
            esc(letter) +
            '</span><div class="safely-who-text"><div class="safely-who-name">' +
            esc(name) +
            '</div><div class="safely-who-line">' +
            esc(line) +
            "</div></div></div>");
    }
    // The answer: a box in the level's colour with the score, the level
    // and one plain sentence.
    function hero(level, score, label, say, sub, scoreWord) {
        const lv = LEVEL_COLOR[level] ? level : "none";
        const width = Math.max(2, Math.min(100, score));
        return ('<div class="safely-hero safely-hero-' +
            esc(lv) +
            '"><div class="safely-hero-top"><div class="safely-hero-main"><span class="safely-pill"><i></i>' +
            esc(label) +
            '</span><div class="safely-say">' +
            esc(say) +
            '</div></div><div class="safely-score"><b>' +
            esc(score) +
            "</b><small>" +
            esc(scoreWord) +
            '</small></div></div><div class="safely-meter"><i style="width:' +
            width +
            "%;background:" +
            LEVEL_COLOR[lv] +
            '"></i></div><div class="safely-hero-sub">' +
            esc(sub) +
            "</div></div>");
    }
    // "Why": at most three reasons, one line each.
    function why(title, list) {
        if (!list.length)
            return "";
        return ('<div class="safely-kicker">' +
            esc(title) +
            '</div><div class="safely-why">' +
            list
                .slice(0, 3)
                .map((r) => '<div class="safely-reason"><span class="safely-reason-ic safely-reason-' +
                r.kind +
                '">' +
                (r.kind === "ok" ? TICK : "!") +
                '</span><div><b>' +
                esc(r.title) +
                "</b>" +
                (r.line ? "<span>" + esc(r.line) + "</span>" : "") +
                "</div></div>")
                .join("") +
            "</div>");
    }
    const CHEVRON = '<svg class="safely-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>';
    // "Before you pay" / "Before you approve": the precautions. A white
    // card with a clear title and the number of steps; each step on its
    // own line. The first `shown` show; "Show all" opens the rest (the
    // panels' click handler, data-safely-more).
    function steps(kicker, list, shown, moreLabel, countLabel) {
        if (!list.length)
            return "";
        return ('<div class="safely-rows safely-plan"><div class="safely-plan-head"><span class="safely-step-ic">' +
            SHIELD +
            '</span><span class="safely-plan-title">' +
            esc(kicker) +
            "</span>" +
            (countLabel ? '<span class="safely-plan-count">' + esc(countLabel) + "</span>" : "") +
            "</div>" +
            list
                .map((text, i) => '<div class="safely-plan-item' +
                (i >= shown ? " safely-extra" : "") +
                '"><span class="safely-plan-num">' +
                (i + 1 < 10 ? "0" : "") +
                (i + 1) +
                "</span><span>" +
                esc(text) +
                "</span></div>")
                .join("") +
            (list.length > shown
                ? '<button type="button" class="safely-more-btn" data-safely-more="' +
                    esc(moreLabel) +
                    '"><span>' +
                    esc(moreLabel) +
                    "</span>" +
                    CHEVRON +
                    "</button>"
                : "") +
            "</div>");
    }
    // Free plan: what the paid plans add, and "See plans".
    function lock(title, text, buttonHtml) {
        return ('<div class="safely-lock"><div><b>' +
            esc(title) +
            "</b><span>" +
            esc(text) +
            "</span></div>" +
            buttonHtml +
            "</div>");
    }
    // The last line: the full report on the left (or how long it took),
    // Report and more on the right.
    function foot(url, linkText, left, rightHtml) {
        return ('<div class="safely-foot-row">' +
            (url
                ? '<button type="button" class="safely-report-link" data-safely-url="' +
                    esc(url) +
                    '">' +
                    esc(linkText) +
                    ARROW +
                    "</button>"
                : '<span class="safely-foot-left">' + esc(left) + "</span>") +
            '<span class="safely-foot-links">' +
            rightHtml +
            "</span></div>");
    }
    // The score on the round button, with a dot in the level's colour.
    function toolbarScore(score, level) {
        return ('<span class="safely-tb-score"><i style="background:' +
            (LEVEL_COLOR[level] || LEVEL_COLOR.none) +
            '"></i>' +
            score +
            "</span>");
    }
    // Buttons with data-safely-url open Safely's page in a new tab. A
    // button, not a link: some sites (Alibaba) rewrite every link.
    document.addEventListener("click", (e) => {
        const btn = e.target.closest(".safely-report-link[data-safely-url]");
        if (!btn)
            return;
        e.preventDefault();
        e.stopPropagation();
        const url = btn.dataset.safelyUrl;
        if (url)
            window.open(url, "_blank", "noopener");
    });
    window.__safelyView = { esc, levelOf, who, hero, why, steps, lock, foot, toolbarScore, TICK };
})();
