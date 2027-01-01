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
    const CHIP_TICK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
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
    // ---- The new look (31 Dec): like the website's home page ----------
    // "Check *two things* before you pay": the part between * * is drawn
    // in the serif italic, in the level's colour.
    function emph(text) {
        return esc(text).replace(/\*([^*]+)\*/g, "<em>$1</em>");
    }
    // A half-circle dial with the score in the middle and the level word.
    function dial(level, score, label) {
        const lv = LEVEL_COLOR[level] ? level : "none";
        const s = Math.max(0, Math.min(100, score));
        const angle = Math.PI * (1 - s / 100);
        const x = (115 + 100 * Math.cos(angle)).toFixed(1);
        const y = (118 - 100 * Math.sin(angle)).toFixed(1);
        const big = 0;
        return ('<div class="safely-dial safely-dial-' +
            lv +
            '"><svg viewBox="0 0 230 126" aria-hidden="true">' +
            '<path class="safely-dial-track" d="M15 118 A100 100 0 0 1 215 118"/>' +
            (s > 0
                ? '<path class="safely-dial-fill" d="M15 118 A100 100 0 ' + big + " 1 " + x + " " + y + '"/>'
                : "") +
            '<circle class="safely-dial-dot" cx="' +
            x +
            '" cy="' +
            y +
            '" r="7"/></svg><div class="safely-dial-num"><b>' +
            esc(score) +
            "</b><span>" +
            esc(label) +
            "</span></div></div>");
    }
    // The top of the result, kept short so the score never scrolls away:
    // who it is, then a small dial beside the level and one sentence, then
    // the three counts ("17 fine · 2 warnings · 0 serious").
    function stage(o) {
        const lv = LEVEL_COLOR[o.level] ? o.level : "none";
        return ('<div class="safely-stage safely-stage-' +
            lv +
            '">' +
            o.who +
            '<div class="safely-vd">' +
            dial(o.level, o.score, o.label) +
            '<div class="safely-vd-text"><span class="safely-vd-level">' +
            esc(o.label) +
            '</span><div class="safely-stage-say">' +
            emph(o.say) +
            '</div></div></div><div class="safely-chips">' +
            o.chips
                .map((c) => '<span class="safely-chip safely-chip-' +
                esc(c[0]) +
                '"><i>' +
                (c[0] === "fine" ? CHIP_TICK : "!") +
                "</i>" +
                esc(c[1]) +
                "</span>")
                .join("") +
            "</div></div>");
    }
    // The sheet under the top: a switch with tabs. A tab with `url` is a
    // link (opens the dashboard); the others show their pane.
    function sheet(tabs, afterHtml) {
        const panes = tabs.filter((t) => !t.url);
        return ('<div class="safely-tabsheet">' +
            (tabs.length > 1
                ? '<div class="safely-seg" role="tablist">' +
                    tabs
                        .map((t, i) => t.url
                        ? '<button type="button" class="safely-seg-btn safely-seg-link" data-safely-url="' +
                            esc(t.url) +
                            '">' +
                            esc(t.label) +
                            ARROW +
                            "</button>"
                        : '<button type="button" role="tab" class="safely-seg-btn' +
                            (i === 0 ? " safely-on" : "") +
                            '" data-safely-pane="' +
                            esc(t.id) +
                            '">' +
                            esc(t.label) +
                            (t.count ? "<sup>" + t.count + "</sup>" : "") +
                            "</button>")
                        .join("") +
                    "</div>"
                : "") +
            panes
                .map((t, i) => '<div class="safely-pane' +
                (i === 0 ? " safely-on" : "") +
                '" data-safely-pane-id="' +
                esc(t.id) +
                '">' +
                (t.html || "") +
                "</div>")
                .join("") +
            afterHtml +
            "</div>");
    }
    // "Why" as small cards: problems side by side, the good ones together
    // in one wide card ("Business licence verified · plus 16 more look
    // fine").
    function whyCards(list, fineCount, words) {
        const problems = list.filter((r) => r.kind !== "ok");
        const good = list.filter((r) => r.kind === "ok");
        let html = '<div class="safely-cards">';
        problems.forEach((r) => {
            html +=
                '<div class="safely-card' +
                    (problems.length === 1 ? " safely-card-wide" : "") +
                    '"><span class="safely-tag safely-tag-' +
                    r.kind +
                    '">' +
                    esc(r.kind === "bad" ? words.serious : words.warning) +
                    "</span><b>" +
                    esc(r.title) +
                    "</b>" +
                    (r.line ? "<span>" + esc(r.line) + "</span>" : "") +
                    "</div>";
        });
        // Nothing to show at all: one calm card instead of an empty tab.
        if (!problems.length && !good.length && fineCount <= 0 && words.none) {
            html +=
                '<div class="safely-card safely-card-wide safely-card-ok"><span class="safely-card-ic">' +
                    SHIELD +
                    "</span><div><b>" +
                    esc(words.none) +
                    "</b>" +
                    (words.noneLine ? "<span>" + esc(words.noneLine) + "</span>" : "") +
                    "</div></div>";
        }
        if (good.length || fineCount > 0) {
            const first = good[0];
            const others = Math.max(0, fineCount - (first ? 1 : 0));
            html +=
                '<div class="safely-card safely-card-wide safely-card-ok"><span class="safely-card-ic">' +
                    SHIELD +
                    "</span><div><b>" +
                    esc(first ? first.title : words.more(others)) +
                    "</b><span>" +
                    esc([first && first.line ? first.line : "", first && others ? words.more(others) : ""].filter(Boolean).join(" \u00b7 ")) +
                    "</span></div></div>";
        }
        return html + "</div>";
    }
    // Ticks the buyer made on a checklist, kept per result (key) on this
    // computer only.
    const ticks = {};
    const TICKS_KEY = "safely_ticks";
    try {
        chrome.storage.local.get(TICKS_KEY, (r) => {
            const saved = r && r[TICKS_KEY];
            if (saved && typeof saved === "object")
                Object.assign(ticks, saved);
            document.querySelectorAll(".safely-check-list[data-safely-ticks]").forEach(paintTicks);
        });
    }
    catch (_) {
        /* no storage here (tests): ticks last until the page closes */
    }
    function ring(done, total) {
        const c = 2 * Math.PI * 15;
        const part = total ? (done / total) * c : 0;
        return ('<svg class="safely-tring" viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15" class="safely-tring-track"/><circle cx="18" cy="18" r="15" class="safely-tring-fill" stroke-dasharray="' +
            part.toFixed(1) +
            " " +
            c.toFixed(1) +
            '" transform="rotate(-90 18 18)"/></svg>');
    }
    // "Before you pay" as a checklist the buyer can tick. The first
    // `shown` rows show; "Show all" opens the rest (data-safely-more, the
    // same as before).
    function checklist(o) {
        if (!o.list.length)
            return "";
        return ('<div class="safely-check-list safely-rows" data-safely-ticks="' +
            esc(o.key) +
            '" data-safely-done-label="' +
            esc(o.doneLabel) +
            '"><div class="safely-check-head">' +
            ring(0, o.list.length) +
            '<div><b>' +
            esc(o.title) +
            '</b><small class="safely-check-count"></small></div></div>' +
            o.list
                .map((text, i) => '<button type="button" class="safely-check-row' +
                (i >= o.shown ? " safely-extra" : "") +
                '" data-safely-check="' +
                i +
                '"><span class="safely-box">' +
                TICK +
                "</span><span>" +
                esc(text) +
                "</span></button>")
                .join("") +
            (o.list.length > o.shown
                ? '<button type="button" class="safely-more-btn" data-safely-more="' +
                    esc(o.moreLabel) +
                    '"><span>' +
                    esc(o.moreLabel) +
                    "</span>" +
                    CHEVRON +
                    "</button>"
                : "") +
            "</div>");
    }
    function paintTicks(listEl) {
        const key = listEl.dataset.safelyTicks || "";
        const done = ticks[key] || [];
        const rows = listEl.querySelectorAll("[data-safely-check]");
        rows.forEach((row) => row.classList.toggle("safely-ticked", done.indexOf(Number(row.dataset.safelyCheck)) !== -1));
        const count = listEl.querySelector(".safely-check-count");
        const label = listEl.dataset.safelyDoneLabel || "{done} of {total} done";
        if (count)
            count.textContent = label.replace("{done}", String(done.length)).replace("{total}", String(rows.length));
        const old = listEl.querySelector(".safely-tring");
        if (old)
            old.outerHTML = ring(done.length, rows.length);
    }
    // Everything drawn later (a result) gets its saved ticks.
    function afterDraw(container) {
        container.querySelectorAll(".safely-check-list[data-safely-ticks]").forEach(paintTicks);
    }
    // The waiting screen, small (31 Dec): the logo in a ring with a moving
    // light, "Checking this supplier", the step being done now with "3 of
    // 7", and a bar in one part per step. The steps move on a timer (the
    // server answers once, at the end); the last one waits for the answer.
    function loading(o) {
        return ('<div class="safely-load"><div class="safely-load-top">' +
            (MASCOT
                ? '<div class="safely-load-mascot">' + mascotSvg("search") + "</div>"
                : '<div class="safely-orbit"><i class="safely-orbit-r1"></i><i class="safely-orbit-arc"></i><i class="safely-orbit-core"></i></div>') +
            '<div class="safely-load-head"><div class="safely-load-title">' +
            esc(o.lead) +
            " <em>" +
            esc(o.name) +
            '</em></div><div class="safely-load-sub">' +
            esc(o.sub) +
            '</div></div></div><div class="safely-load-now" data-safely-of="' +
            esc(o.of) +
            '"><span class="safely-load-pulse"></span><span class="safely-load-now-text"></span><span class="safely-load-count"></span></div>' +
            '<div class="safely-load-segs">' +
            o.steps
                .map((name, i) => '<i data-safely-load-step="' + i + '" data-safely-name="' + esc(name) + '"></i>')
                .join("") +
            '</div><div class="safely-load-hint">' +
            esc(o.hint) +
            "</div></div>");
    }
    // Moves the waiting screen to step `at`.
    function loadingStep(container, at) {
        const steps = container.querySelectorAll("[data-safely-load-step]");
        steps.forEach((el, i) => {
            el.classList.toggle("safely-done", i < at);
            el.classList.toggle("safely-now", i === at);
        });
        const now = container.querySelector(".safely-load-now");
        const text = container.querySelector(".safely-load-now-text");
        const count = container.querySelector(".safely-load-count");
        const current = steps[Math.min(at, steps.length - 1)];
        if (text && current) {
            const name = current.dataset.safelyName || "";
            if (text.textContent !== name) {
                // A short fade between two steps.
                text.classList.remove("safely-swap");
                void text.offsetWidth;
                text.classList.add("safely-swap");
                text.textContent = name;
            }
        }
        if (count && now && steps.length) {
            count.textContent = (now.dataset.safelyOf || "{a} of {t}")
                .replace("{a}", String(Math.min(at + 1, steps.length)))
                .replace("{t}", String(steps.length));
        }
    }
    // ── The mascot (31 Dec): the website's round blue character with big
    // eyes. It peeks over the top of the panel, its eyes follow the mouse;
    // it holds a magnifier while a check runs and frowns on the report
    // sheet. Switch: false brings back the ring on the waiting screen and
    // no character. ──
    const MASCOT = true;
    let mascotId = 0;
    function mascotSvg(mood) {
        const id = "safely-mg" + ++mascotId;
        const angry = mood === "angry";
        const from = angry ? "#ffb3a8" : "#b8beff";
        const to = angry ? "#e2473a" : "#4a55d6";
        return ('<svg class="safely-mascot safely-mascot-' +
            mood +
            '" viewBox="0 0 80 80" aria-hidden="true"><defs><radialGradient id="' +
            id +
            '" cx="35%" cy="28%" r="80%"><stop offset="0" stop-color="' +
            from +
            '"/><stop offset="1" stop-color="' +
            to +
            '"/></radialGradient></defs><circle cx="' +
            (mood === "search" ? 38 : 40) +
            '" cy="' +
            (mood === "search" ? 40 : 44) +
            '" r="' +
            (mood === "search" ? 32 : 34) +
            '" fill="url(#' +
            id +
            ')"/>' +
            (angry ? '<path d="M17 29 L32 33 M63 29 L48 33" stroke="#121316" stroke-width="4" stroke-linecap="round"/>' : "") +
            '<ellipse cx="28" cy="40" rx="10" ry="11" fill="#fff"/><ellipse cx="52" cy="40" rx="10" ry="11" fill="#fff"/>' +
            '<g class="safely-mascot-eyes"><circle cx="28" cy="42" r="5.5" fill="#121316"/><circle cx="52" cy="42" r="5.5" fill="#121316"/>' +
            '<circle cx="30" cy="40" r="1.8" fill="#fff"/><circle cx="54" cy="40" r="1.8" fill="#fff"/></g>' +
            (mood === "search"
                ? '<circle cx="62" cy="61" r="9" fill="rgba(255,255,255,.85)" stroke="#121316" stroke-width="3.5"/><path d="M68.5 67.5 L75 74" stroke="#121316" stroke-width="5" stroke-linecap="round"/>'
                : "") +
            "</svg>");
    }
    // Puts the peeking mascot behind the panel's top edge, and keeps it
    // there while the panel moves, grows or changes. Hidden while the panel
    // is closed or opens below its button, during a check (the waiting
    // screen has its own) and under the report sheet.
    function attachMascot(root, panel) {
        if (!MASCOT || !root || !panel || root.querySelector(".safely-peek"))
            return;
        const peek = document.createElement("div");
        peek.className = "safely-peek";
        peek.innerHTML = mascotSvg("look");
        root.insertBefore(peek, panel);
        const eyes = peek.querySelector(".safely-mascot-eyes");
        let queued = false;
        const place = () => {
            queued = false;
            const busy = !!panel.querySelector(".safely-checking.safely-visible") || !!panel.querySelector(".safely-sheet-wrap.safely-open");
            const show = panel.classList.contains("safely-visible") && !root.classList.contains("safely-panel-below") && !busy;
            peek.classList.toggle("safely-peek-on", show);
            if (!show)
                return;
            peek.style.top = panel.offsetTop - 44 + "px";
            peek.style.left = panel.offsetLeft + panel.offsetWidth - 100 + "px";
        };
        const later = () => {
            if (queued)
                return;
            queued = true;
            requestAnimationFrame(place);
        };
        try {
            new ResizeObserver(later).observe(panel);
        }
        catch (_) {
            /* old browser: the class changes below still place it */
        }
        new MutationObserver(later).observe(panel, { attributes: true, attributeFilter: ["class"], subtree: true, childList: true });
        new MutationObserver(later).observe(root, { attributes: true, attributeFilter: ["class", "style"] });
        window.addEventListener("resize", later);
        // The eyes follow the mouse a little (not with Reduce Motion).
        const still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)");
        let eyeQueued = false;
        document.addEventListener("mousemove", (e) => {
            if (!eyes || eyeQueued || (still && still.matches) || !peek.classList.contains("safely-peek-on"))
                return;
            eyeQueued = true;
            requestAnimationFrame(() => {
                eyeQueued = false;
                const box = peek.getBoundingClientRect();
                const dx = e.clientX - (box.left + box.width / 2);
                const dy = e.clientY - (box.top + box.height / 2);
                const len = Math.max(1, Math.hypot(dx, dy));
                const k = Math.min(1, len / 160) * 3;
                eyes.style.transform = "translate(" + ((dx / len) * k).toFixed(2) + "px," + ((dy / len) * k).toFixed(2) + "px)";
            });
        });
        later();
    }
    // The glow at the top of the panel takes the level's colour (or the
    // soft blue while checking / asking).
    function glow(panel, level) {
        if (!panel)
            return;
        panel.classList.remove("safely-glow-low", "safely-glow-caution", "safely-glow-high", "safely-glow-none", "safely-glow-run");
        if (level)
            panel.classList.add("safely-glow-" + level);
    }
    // Tabs on the sheet, and ticks on the checklist.
    document.addEventListener("click", (e) => {
        const target = e.target;
        const tab = target.closest("[data-safely-pane]");
        if (tab) {
            e.preventDefault();
            e.stopPropagation();
            const sheetEl = tab.closest(".safely-tabsheet");
            if (!sheetEl)
                return;
            sheetEl.querySelectorAll(".safely-seg-btn").forEach((b) => b.classList.toggle("safely-on", b === tab));
            sheetEl
                .querySelectorAll(".safely-pane")
                .forEach((p) => p.classList.toggle("safely-on", p.dataset.safelyPaneId === tab.dataset.safelyPane));
            return;
        }
        const row = target.closest("[data-safely-check]");
        if (row) {
            e.preventDefault();
            e.stopPropagation();
            const listEl = row.closest(".safely-check-list");
            if (!listEl)
                return;
            const key = listEl.dataset.safelyTicks || "";
            const i = Number(row.dataset.safelyCheck);
            const done = (ticks[key] || []).slice();
            const at = done.indexOf(i);
            if (at === -1)
                done.push(i);
            else
                done.splice(at, 1);
            ticks[key] = done;
            paintTicks(listEl);
            try {
                chrome.storage.local.set({ [TICKS_KEY]: ticks });
            }
            catch (_) {
                /* no storage: the tick still shows */
            }
        }
    });
    // Buttons with data-safely-url open Safely's page in a new tab. A
    // button, not a link: some sites (Alibaba) rewrite every link.
    document.addEventListener("click", (e) => {
        const btn = e.target.closest(".safely-report-link[data-safely-url], .safely-seg-link[data-safely-url]");
        if (!btn)
            return;
        e.preventDefault();
        e.stopPropagation();
        const url = btn.dataset.safelyUrl;
        if (url)
            window.open(url, "_blank", "noopener");
    });
    // ---- The folded details (tabs/intelligence.ts buildDetails) ----
    // Only drawn when SHOW_DETAILS_IN_PANEL is switched on in tabs/risk.ts
    // (off: the details are on the dashboard), and in the tests.
    // A section title ("All 7 checks", "Outside records", "Online").
    function heading(text) {
        return '<div class="safely-heading">' + esc(text) + "</div>";
    }
    // One group that opens and closes: "Needs a look · 2". kind = flag /
    // ok / info (the colour of its mark). The row-opening code in
    // core/panel.ts ([data-safely-open]) opens and closes it.
    function fold(title, kind, value, body, open = false) {
        return ('<div class="safely-row safely-fold safely-fold-' +
            esc(kind) +
            (open ? " safely-open" : "") +
            '"><button type="button" class="safely-fold-head" data-safely-open aria-expanded="' +
            (open ? "true" : "false") +
            '"><span class="safely-fold-title">' +
            esc(title) +
            '</span><span class="safely-fold-value">' +
            esc(value) +
            '</span></button><div class="safely-fold-body">' +
            body +
            "</div></div>");
    }
    window.__safelyView = {
        heading,
        fold,
        esc,
        levelOf,
        who,
        hero,
        why,
        steps,
        lock,
        foot,
        toolbarScore,
        TICK,
        emph,
        dial,
        stage,
        sheet,
        whyCards,
        checklist,
        afterDraw,
        loading,
        loadingStep,
        glow,
        mascotSvg,
        attachMascot,
    };
})();
