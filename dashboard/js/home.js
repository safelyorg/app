"use strict";
/**
 * Home: the first page after signing in (/dashboard).
 *
 * Only real data, from addresses the dashboard already uses:
 *   GET /api/v1/history                 your checks (counts, last 4 weeks, "Needs a look")
 *   GET /api/v1/watch?page=supplier|merchant   the first watched ones
 *   GET /api/v1/vendors?kind=vendor|merchant   the first vendor / merchant forms
 * What shows follows the account's setup (body[data-checks-for]):
 * suppliers, merchants, both (admin) or none (not chosen yet).
 *
 * Updates by itself while Home is open and the tab is in front:
 * every 5 seconds while a vendor / merchant check is still running
 * (up to 15 minutes, like the Vendors page), otherwise every 60
 * seconds. AUTO_REFRESH switches this off.
 */
(function () {
    "use strict";
    // Same names as platform_display_name on the server.
    const PLATFORM_NAMES = {
        b2brazil: "B2Brazil",
        alibaba: "Alibaba",
        tradewheel: "TradeWheel",
        exporthub: "ExportHub",
        b2bmap: "B2BMap",
        thomasnet: "ThomasNet",
        kompass: "Kompass",
        wholesalecentral: "Wholesale Central",
        madeinchina: "Made-in-China",
        globalsources: "Global Sources",
        website: "Website",
    };
    const RISKS = ["low", "caution", "high"];
    // The simple Home (31 Dec): one summary card, the sellers that need a
    // look and two small cards. False brings back the numbers, the 4-week
    // chart and the three lists (still in index.html, #hm-classic).
    const SIMPLE_HOME = true;
    // The summary card counts the checks of the last this-many days.
    const SUMMARY_DAYS = 30;
    // How many rows each list on Home shows.
    const ROWS = 3;
    // On / off switch for the updates by themselves.
    const AUTO_REFRESH = true;
    const FAST_MS = 5000; // while a check is running
    const SLOW_MS = 60000; // otherwise
    const FAST_MAX_MS = 15 * 60 * 1000;
    let checks = null;
    // The watched list and the vendor / merchant forms, kept from the last
    // load for the two small cards (null: not loaded or not on this setup).
    let watchData = null;
    let formData = null;
    let loading = false;
    let refreshTimer = null;
    // A vendor / merchant check is running, and since when.
    let checkingNow = false;
    let checkingSince = 0;
    function esc(text) {
        return String(text ?? "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;");
    }
    function mode() {
        return document.body.dataset.checksFor || "none";
    }
    function isMerchants() {
        return mode() === "merchants";
    }
    function authHeader() {
        const auth = window.safelyAuth;
        if (!auth || !auth.getToken())
            return null;
        return auth.authHeader();
    }
    async function getJson(path) {
        const headers = authHeader();
        if (!headers)
            throw new Error("signed out");
        const res = await fetch(API_BASE + path, { headers });
        if (res.status === 401) {
            window.safelyAuth.logout();
            throw new Error("signed out");
        }
        if (!res.ok)
            throw new Error("failed " + res.status);
        return res.json();
    }
    function riskWord(level) {
        if (level === "high")
            return t("dash.home.high", "High risk");
        if (level === "caution")
            return t("dash.home.caution", "Caution");
        return t("dash.home.low", "Low risk");
    }
    // Opens another page of the dashboard, as a click in the menu would.
    function openPage(viewId) {
        const radio = document.getElementById(viewId);
        if (!radio)
            return;
        radio.checked = true;
        radio.dispatchEvent(new Event("change", { bubbles: true }));
        window.scrollTo(0, 0);
    }
    // Opens an address inside the dashboard (/vendors/<id>), the way
    // Back / Forward would (shared.ts and vendors.ts follow it).
    function openAddress(address) {
        history.pushState(null, "", address);
        window.dispatchEvent(new PopStateEvent("popstate"));
    }
    /* ---------- top: title, buttons, numbers ---------- */
    function renderHead() {
        const merchants = isMerchants();
        const set = (id, key, fallback) => {
            const el = document.getElementById(id);
            if (!el)
                return;
            el.setAttribute("data-i18n", key);
            el.textContent = t(key, fallback);
        };
        if (merchants) {
            set("hm-title-a", "dash.home.title_a_merchant", "Who are you onboarding");
            set("hm-sub", "dash.home.sub_merchant", "Send a merchant form and Safely checks the business before you approve.");
            set("hm-hey-b", "dash.home.hey_line_merchant", "I check before you approve.");
        }
        else {
            set("hm-title-a", "dash.home.title_a", "Who are you paying");
            set("hm-sub", "dash.home.sub", "Open a supplier's page with the extension and the check starts by itself.");
            set("hm-hey-b", "dash.home.hey_line", "I check before you pay.");
        }
        const btn = document.getElementById("hm-form-btn");
        if (btn) {
            const m = mode();
            btn.textContent =
                m === "none"
                    ? t("dash.nav.choose_setup", "Choose your setup")
                    : merchants
                        ? t("dash.home.send_merchant", "Send a merchant form")
                        : t("dash.home.send_vendor", "Send a vendor form");
        }
    }
    function renderNumbers() {
        const total = checks ? checks.length : 0;
        RISKS.forEach((level) => {
            const n = checks ? checks.filter((c) => c.risk_level === level).length : 0;
            const el = document.getElementById("hm-n-" + level);
            if (el)
                el.textContent = checks ? String(n) : "–";
            // The short line under the number: the share of your checks.
            const ctx = document.getElementById("hm-c-" + level);
            if (ctx) {
                ctx.textContent = total
                    ? t("dash.stat.share", "{p}% of your checks").replace("{p}", String(Math.round((n / total) * 100)))
                    : t("dash.stat.none_yet", "No checks yet");
            }
        });
    }
    // "Good afternoon, Bilal · Thursday, 17 December" above the title.
    function renderGreeting() {
        const box = document.getElementById("hm-greet");
        if (!box)
            return;
        const hour = new Date().getHours();
        const hello = hour < 12
            ? t("dash.home.morning", "Good morning")
            : hour < 18
                ? t("dash.home.afternoon", "Good afternoon")
                : t("dash.home.evening", "Good evening");
        const nameEl = document.getElementById("sidebar-user-name");
        const raw = nameEl ? (nameEl.textContent || "").trim() : "";
        const first = raw && raw !== "User" ? raw.split(/\s+/)[0] : "";
        const lang = (localStorage.getItem("safely_lang") || "en") === "pt-br" ? "pt-BR" : "en-GB";
        const today = new Date().toLocaleDateString(lang, { weekday: "long", day: "numeric", month: "long" });
        box.innerHTML =
            "<b>" + esc(first ? hello + ", " + first : hello) + "</b><span>·</span><span>" + esc(today) + "</span>";
    }
    /* ---------- last 4 weeks ---------- */
    function dayStart(d) {
        return new Date(d.getFullYear(), d.getMonth(), d.getDate());
    }
    function renderWeeks() {
        const box = document.getElementById("hm-weeks");
        if (!box || !checks)
            return;
        const lang = (localStorage.getItem("safely_lang") || "en") === "pt-br" ? "pt-BR" : "en";
        const short = (d) => d.toLocaleDateString(lang, { month: "short", day: "numeric" });
        const today = dayStart(new Date());
        // Four weeks of 7 days, the last one ending today.
        const weeks = [3, 2, 1, 0].map((back) => {
            const end = new Date(today);
            end.setDate(end.getDate() - back * 7);
            const start = new Date(end);
            start.setDate(start.getDate() - 6);
            const stop = new Date(end);
            stop.setDate(stop.getDate() + 1);
            const counts = { low: 0, caution: 0, high: 0 };
            checks.forEach((c) => {
                const when = new Date(c.created_at);
                if (when >= start && when < stop && c.risk_level in counts)
                    counts[c.risk_level] += 1;
            });
            return { label: short(start) + " – " + short(end), counts, total: counts.low + counts.caution + counts.high };
        });
        const top = Math.max(1, ...weeks.map((w) => w.total));
        if (weeks.every((w) => w.total === 0)) {
            box.innerHTML =
                '<p class="hm-empty">' +
                    esc(t("dash.home.weeks_empty", "No checks in the last 4 weeks. Open a supplier page with the extension to start.")) +
                    "</p>";
            return;
        }
        box.innerHTML = weeks
            .map((w) => {
            const parts = RISKS.slice()
                .reverse()
                .map((level) => w.counts[level]
                ? '<i class="is-' + level + '" style="height:' + ((w.counts[level] / top) * 100).toFixed(1) + '%"></i>'
                : "")
                .join("");
            const title = RISKS.map((level) => riskWord(level) + ": " + w.counts[level]).join(" · ");
            return ('<div class="hm-week" title="' +
                esc(title) +
                '"><b>' +
                w.total +
                '</b><div class="hm-bar">' +
                parts +
                "</div><span>" +
                esc(w.label) +
                "</span></div>");
        })
            .join("");
    }
    function initials(name) {
        const words = name.trim().split(/\s+/).filter(Boolean);
        return ((words[0] || "?")[0] + (words[1] ? words[1][0] : "")).toUpperCase();
    }
    function column(opts) {
        const rows = opts.rows.length
            ? opts.rows
                .map((r) => '<button type="button" class="hm-row" ' +
                r.attrs +
                '><span class="hm-ring ' +
                r.ringClass +
                '">' +
                esc(r.ring) +
                '</span><span class="hm-row-text"><b>' +
                esc(r.name) +
                '</b><span class="hm-tags">' +
                r.tags.map((tg) => '<span class="hm-tag ' + tg.cls + '">' + esc(tg.text) + "</span>").join("") +
                "</span></span></button>")
                .join("")
            : '<p class="hm-empty">' + esc(opts.empty) + "</p>";
        return ('<section class="hm-col"><div class="hm-col-head"><h2>' +
            esc(opts.title) +
            "</h2>" +
            (opts.count === null ? "" : '<span class="hm-count">' + opts.count + "</span>") +
            "</div>" +
            rows +
            '<button type="button" class="hm-more" ' +
            opts.moreAttrs +
            ">" +
            esc(opts.more) +
            " →</button></section>");
    }
    function reviewColumn() {
        const risky = (checks || []).filter((c) => c.risk_level === "high" || c.risk_level === "caution");
        risky.sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
        const rows = risky.slice(0, ROWS).map((c) => {
            const platform = PLATFORM_NAMES[c.platform] || c.platform;
            return {
                ring: String(c.risk_score),
                ringClass: "is-" + c.risk_level,
                name: c.seller_name || c.listing_title || platform,
                tags: [
                    { text: riskWord(c.risk_level), cls: "is-" + c.risk_level },
                    { text: platform, cls: "" },
                ],
                attrs: 'data-hm-check="' + esc(c.id) + '"',
            };
        });
        return column({
            title: t("dash.home.col_review", "Needs a look"),
            count: risky.length,
            rows,
            empty: t("dash.home.col_review_empty", "No risky sellers in your checks."),
            more: t("dash.home.all_checks", "All checks"),
            moreAttrs: 'data-hm-page="view-history"',
        });
    }
    function lockedColumn(title, text, view, more) {
        return ('<section class="hm-col"><div class="hm-col-head"><h2>' +
            esc(title) +
            '</h2></div><p class="hm-empty">' +
            esc(text) +
            '</p><button type="button" class="hm-more" data-hm-page="' +
            view +
            '">' +
            esc(more) +
            " →</button></section>");
    }
    async function watchColumn() {
        const merchants = isMerchants();
        const page = merchants ? "merchant" : "supplier";
        const view = merchants ? "view-watch-merchants" : "view-watch";
        const title = merchants ? t("dash.nav.watch_merchants_long", "Watched merchants") : t("dash.nav.watch_long", "Watched suppliers");
        const more = merchants ? t("dash.home.all_watched_merchants", "All watched merchants") : t("dash.home.all_watched", "All watched suppliers");
        let list;
        try {
            list = await getJson("/watch?page=" + page);
            watchData = list;
        }
        catch (e) {
            return lockedColumn(title, t("dash.watch.load_failed", "Could not load the list. Please refresh the page."), view, more);
        }
        if (!list.paid) {
            return lockedColumn(title, t("dash.home.watch_locked", "On the Team plan, Safely checks them again by itself and emails you when something changes."), view, more);
        }
        const items = list.items || [];
        const rows = items.slice(0, ROWS).map((it) => {
            const name = it.name || it.website || "—";
            const changed = it.status === "changed" && it.changes && it.changes.length;
            const status = changed
                ? { text: it.changes[0].title + (it.changes.length > 1 ? " +" + (it.changes.length - 1) : ""), cls: "is-high" }
                : it.status === "pending"
                    ? { text: t("dash.watch.status_pending", "First check soon"), cls: "" }
                    : it.status === "paused"
                        ? { text: t("dash.watch.status_paused", "Paused"), cls: "" }
                        : { text: t("dash.watch.status_no_change", "No change"), cls: "is-low" };
            const tags = [status];
            const platform = it.platform_name || PLATFORM_NAMES[it.platform] || "";
            if (platform && !it.check_id)
                tags.push({ text: platform, cls: "" });
            return {
                ring: initials(name),
                ringClass: changed ? "is-high" : "is-none",
                name,
                tags,
                attrs: 'data-hm-page="' + view + '"',
            };
        });
        return column({
            title,
            count: typeof list.count === "number" ? list.count : items.length,
            rows,
            empty: merchants
                ? t("dash.home.watch_empty_merchant", "No merchants watched yet. Open a merchant and press Watch.")
                : t("dash.home.watch_empty", "No suppliers watched yet. Open a check and press Watch."),
            more,
            moreAttrs: 'data-hm-page="' + view + '"',
        });
    }
    function formStatus(status) {
        if (status === "ready")
            return { text: t("dash.home.form_ready", "Ready to review"), cls: "is-peri" };
        if (status === "checking")
            return { text: t("dash.home.form_checking", "Checking…"), cls: "" };
        if (status === "approved")
            return { text: t("dash.home.form_approved", "Approved"), cls: "is-low" };
        if (status === "rejected")
            return { text: t("dash.home.form_rejected", "Rejected"), cls: "is-high" };
        return { text: t("dash.home.form_waiting", "Waiting for answers"), cls: "" };
    }
    async function formsColumn() {
        const merchants = isMerchants();
        const kind = merchants ? "merchant" : "vendor";
        const view = merchants ? "view-merchants" : "view-vendors";
        const title = merchants ? t("dash.home.col_merchant_forms", "Merchant forms") : t("dash.home.col_vendor_forms", "Vendor forms");
        const more = merchants ? t("dash.home.all_merchants", "All merchants") : t("dash.home.all_vendors", "All vendors");
        let list;
        try {
            list = await getJson("/vendors?kind=" + kind);
            formData = list;
        }
        catch (e) {
            return lockedColumn(title, t("dash.watch.load_failed", "Could not load the list. Please refresh the page."), view, more);
        }
        if (!list.paid) {
            return lockedColumn(title, merchants
                ? t("dash.home.merchants_locked", "On the Team plan, send a form and Safely checks the merchant before you approve.")
                : t("dash.home.vendors_locked", "On the Team plan, send a form and Safely checks the vendor before you pay."), view, more);
        }
        // Open ones only (not closed or archived); ready to review first.
        const items = (list.items || []).filter((it) => !it.archived && it.status !== "canceled" && it.status !== "expired");
        items.sort((a, b) => {
            const ra = a.status === "ready" ? 0 : 1;
            const rb = b.status === "ready" ? 0 : 1;
            if (ra !== rb)
                return ra - rb;
            return String(a.sent_on || a.invited_on) < String(b.sent_on || b.invited_on) ? 1 : -1;
        });
        const rows = items.slice(0, ROWS).map((it) => {
            const name = it.vendor_name || it.vendor_email || "—";
            const tags = [formStatus(it.status)];
            if (it.risk_level)
                tags.unshift({ text: riskWord(it.risk_level), cls: "is-" + it.risk_level });
            const scored = typeof it.risk_score === "number" && it.risk_level;
            return {
                ring: scored ? String(it.risk_score) : initials(name),
                ringClass: scored ? "is-" + it.risk_level : "is-none",
                name,
                tags,
                attrs: 'data-hm-address="/' + (merchants ? "merchants" : "vendors") + "/" + esc(it.id) + '"',
            };
        });
        if ((list.items || []).some((it) => it.status === "checking"))
            checkingNow = true;
        const counts = list.counts || {};
        setNavBadge(kind, typeof counts.to_review === "number" ? counts.to_review : 0);
        return column({
            title,
            count: typeof counts.to_review === "number" ? counts.to_review : null,
            rows,
            empty: merchants
                ? t("dash.home.merchants_empty", "No merchant forms yet. Send one to a merchant to start.")
                : t("dash.home.vendors_empty", "No vendor forms yet. Send one to a new supplier to start."),
            more,
            moreAttrs: 'data-hm-page="' + view + '"',
        });
    }
    let colsRun = 0;
    async function renderColumns() {
        const box = document.getElementById("hm-cols");
        if (!box)
            return;
        const run = ++colsRun;
        const m = mode();
        checkingNow = false;
        watchData = null;
        formData = null;
        const parts = [Promise.resolve(reviewColumn())];
        if (m !== "none") {
            parts.push(watchColumn());
            parts.push(formsColumn());
        }
        const html = (await Promise.all(parts)).join("");
        // A newer render started while this one loaded.
        if (run !== colsRun)
            return;
        box.innerHTML = html;
    }
    /* ---------- the simple Home ---------- */
    function recentChecks() {
        const since = Date.now() - SUMMARY_DAYS * 86400000;
        return (checks || []).filter((c) => new Date(c.created_at).getTime() >= since);
    }
    // "19 checks. 2 need a look before you pay." with the counts as stickers.
    function renderSummary() {
        const line = document.getElementById("hm-sum-line");
        const stickers = document.getElementById("hm-stickers");
        if (!line || !stickers || !checks)
            return;
        const list = recentChecks();
        const count = (level) => list.filter((c) => c.risk_level === level).length;
        const look = count("high") + count("caution");
        const merchants = isMerchants();
        if (!list.length) {
            line.innerHTML =
                esc(t("dash.home.sum_empty", "No checks yet.")) +
                    " <em>" +
                    esc(t("dash.home.sum_empty_b", "Open a supplier page with the extension.")) +
                    "</em>";
            stickers.innerHTML = "";
            return;
        }
        const checksText = (list.length === 1 ? t("dash.home.sum_check_one", "1 check.") : t("dash.home.sum_checks", "{n} checks.")).replace("{n}", String(list.length));
        const lookText = look
            ? (look === 1 ? t("dash.home.sum_look_one", "1 needs a look") : t("dash.home.sum_look", "{n} need a look")).replace("{n}", String(look))
            : t("dash.home.sum_look_none", "Nothing needs a look");
        const end = look
            ? merchants
                ? t("dash.home.sum_end_approve", "before you approve.")
                : t("dash.home.sum_end_pay", "before you pay.")
            : ".";
        line.innerHTML =
            esc(checksText) + " <em" + (look ? "" : ' class="is-calm"') + ">" + esc(lookText) + "</em>" + (look ? " " : "") + esc(end);
        const sticker = (cls, mark, text) => '<span class="hm-sticker ' + cls + '"><i>' + mark + "</i>" + esc(text) + "</span>";
        const tick = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
        stickers.innerHTML =
            sticker("is-low", tick, t("dash.home.sum_safe", "{n} safe").replace("{n}", String(count("low")))) +
                sticker("is-caution", "!", t("dash.home.sum_caution", "{n} caution").replace("{n}", String(count("caution")))) +
                sticker("is-high", "!", t("dash.home.sum_high", "{n} high risk").replace("{n}", String(count("high"))));
    }
    // The sellers that need a look: high and caution, newest first, 3 rows.
    function renderReview() {
        const box = document.getElementById("hm-review");
        if (!box || !checks)
            return;
        const risky = checks.filter((c) => c.risk_level === "high" || c.risk_level === "caution");
        risky.sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
        const rows = risky
            .slice(0, ROWS)
            .map((c) => {
            const platform = PLATFORM_NAMES[c.platform] || c.platform;
            const name = c.seller_name || c.listing_title || platform;
            const under = [platform, c.seller_name && c.listing_title ? c.listing_title : ""].filter(Boolean).join(" · ");
            return ('<button type="button" class="hm-line" data-hm-check="' +
                esc(c.id) +
                '"><span class="hm-score is-' +
                esc(c.risk_level) +
                '">' +
                esc(c.risk_score) +
                '</span><span class="hm-line-text"><b>' +
                esc(name) +
                "</b><small>" +
                esc(under) +
                '</small></span><span class="hm-risk is-' +
                esc(c.risk_level) +
                '">' +
                esc(riskWord(c.risk_level)) +
                "</span></button>");
        })
            .join("");
        box.innerHTML =
            '<div class="hm-review-head"><h2>' +
                esc(t("dash.home.col_review", "Needs a look")) +
                "</h2><span>" +
                esc(t("dash.home.review_sub", "high and caution, newest first")) +
                '</span><button type="button" class="hm-link" data-hm-page="view-history">' +
                esc(t("dash.home.all_checks", "All checks")) +
                " →</button></div>" +
                (rows ||
                    '<div class="hm-calm"><img src="/images/mascot.svg" alt="" width="56" height="56" decoding="async" /><p>' +
                        esc(t("dash.home.col_review_empty", "No risky sellers in your checks.")) +
                        "</p></div>");
    }
    // Two small cards (Watching, Vendor / Merchant forms) and one line on
    // where Safely checks.
    function renderSide() {
        const box = document.getElementById("hm-side");
        if (!box)
            return;
        const merchants = isMerchants();
        const m = mode();
        const card = (view, cls, icon, title, sub) => '<button type="button" class="hm-mini" data-hm-page="' +
            view +
            '"><span class="hm-mini-ico ' +
            cls +
            '">' +
            icon +
            '</span><span class="hm-mini-text"><b>' +
            esc(title) +
            "</b><small>" +
            esc(sub) +
            '</small></span><span class="hm-mini-go" aria-hidden="true">→</span></button>';
        const eye = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
        const form = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 4h16v16H4z"/><path d="M8 9h8M8 13h5"/></svg>';
        let html = "";
        if (m !== "none") {
            // Watching
            const wView = merchants ? "view-watch-merchants" : "view-watch";
            let wTitle;
            let wSub;
            if (watchData && !watchData.paid) {
                wTitle = merchants ? t("dash.nav.watch_merchants_long", "Watched merchants") : t("dash.nav.watch_long", "Watched suppliers");
                wSub = t("dash.home.mini_watch_locked", "On the Team plan, Safely watches them for you.");
            }
            else {
                const items = (watchData && watchData.items) || [];
                const n = watchData && typeof watchData.count === "number" ? watchData.count : items.length;
                const changed = items.filter((i) => i.status === "changed").length;
                wTitle = (merchants ? t("dash.home.mini_watch_merchants", "Watching {n} merchants") : t("dash.home.mini_watch", "Watching {n} suppliers")).replace("{n}", String(n));
                wSub = !n
                    ? merchants
                        ? t("dash.home.watch_empty_merchant", "No merchants watched yet. Open a merchant and press Watch.")
                        : t("dash.home.watch_empty", "No suppliers watched yet. Open a check and press Watch.")
                    : changed
                        ? t("dash.home.mini_changed", "{n} changed").replace("{n}", String(changed))
                        : t("dash.watch.status_no_change", "No change");
            }
            html += card(wView, "is-peri", eye, wTitle, wSub);
            // Forms
            const fView = merchants ? "view-merchants" : "view-vendors";
            const fTitle = merchants ? t("dash.home.col_merchant_forms", "Merchant forms") : t("dash.home.col_vendor_forms", "Vendor forms");
            let fSub;
            if (formData && !formData.paid) {
                fSub = merchants
                    ? t("dash.home.mini_merchants_locked", "On the Team plan, Safely checks merchants before you approve.")
                    : t("dash.home.mini_vendors_locked", "On the Team plan, Safely checks vendors before you pay.");
            }
            else {
                const items = ((formData && formData.items) || []).filter((it) => !it.archived && it.status !== "canceled" && it.status !== "expired");
                const ready = items.filter((it) => it.status === "ready").length;
                const waiting = items.filter((it) => it.status === "waiting" || it.status === "sent" || it.status === "invited").length;
                fSub = !items.length
                    ? merchants
                        ? t("dash.home.merchants_empty", "No merchant forms yet. Send one to a merchant to start.")
                        : t("dash.home.vendors_empty", "No vendor forms yet. Send one to a new supplier to start.")
                    : [
                        ready ? t("dash.home.mini_ready", "{n} ready to review").replace("{n}", String(ready)) : "",
                        waiting ? t("dash.home.mini_waiting", "{n} waiting for answers").replace("{n}", String(waiting)) : "",
                    ]
                        .filter(Boolean)
                        .join(" · ") || t("dash.home.mini_open", "{n} open").replace("{n}", String(items.length));
            }
            html += card(fView, "is-sun", form, fTitle, fSub);
        }
        // The two biggest first, then how many more.
        const others = Object.keys(PLATFORM_NAMES).filter((k) => k !== "website" && k !== "alibaba" && k !== "madeinchina");
        html +=
            '<p class="hm-where">' +
                esc(t("dash.home.where_a", "Open a supplier page on")) +
                " <b>" +
                esc(PLATFORM_NAMES.alibaba + ", " + PLATFORM_NAMES.madeinchina) +
                "</b> " +
                esc(t("dash.home.where_more", "and {n} more. The check starts by itself.").replace("{n}", String(others.length))) +
                "</p>";
        box.innerHTML = html;
    }
    /* ---------- loading ---------- */
    async function renderAll() {
        renderHead();
        renderGreeting();
        renderNumbers();
        renderWeeks();
        if (SIMPLE_HOME) {
            renderSummary();
            renderReview();
        }
        await renderColumns();
        if (SIMPLE_HOME)
            renderSide();
    }
    function stopRefresh() {
        if (refreshTimer !== null)
            window.clearTimeout(refreshTimer);
        refreshTimer = null;
    }
    // Asks the server again later, only while Home is open and seen.
    function scheduleRefresh() {
        stopRefresh();
        if (!AUTO_REFRESH || !homeShown() || document.hidden)
            return;
        if (checkingNow) {
            if (!checkingSince)
                checkingSince = Date.now();
        }
        else {
            checkingSince = 0;
        }
        const fast = checkingNow && Date.now() - checkingSince < FAST_MAX_MS;
        refreshTimer = window.setTimeout(load, fast ? FAST_MS : SLOW_MS);
    }
    async function load() {
        if (loading || !authHeader())
            return;
        loading = true;
        try {
            const data = await getJson("/history");
            checks = (data && data.history) || [];
        }
        catch (e) {
            console.error("Safely: failed to load Home", e);
            checks = checks || [];
        }
        finally {
            loading = false;
        }
        await renderAll();
        scheduleRefresh();
    }
    function homeShown() {
        const radio = document.getElementById("view-home");
        return !!radio && radio.checked;
    }
    // Clicks on Home: a check, another page, a vendor's own page, the buttons.
    function onClick(e) {
        const target = e.target;
        const check = target.closest("[data-hm-check]");
        if (check) {
            openDetail(check.dataset.hmCheck);
            return;
        }
        const address = target.closest("[data-hm-address]");
        if (address) {
            // shared.ts turns on the Vendors / Merchants page for the address,
            // and vendors.ts opens the check itself.
            openAddress(address.dataset.hmAddress);
            window.scrollTo(0, 0);
            return;
        }
        const page = target.closest("[data-hm-page]");
        if (page) {
            openPage(page.dataset.hmPage);
            return;
        }
        if (target.closest("#hm-form-btn")) {
            if (mode() === "none") {
                openPage("view-settings");
                return;
            }
            openPage(isMerchants() ? "view-merchants" : "view-vendors");
            // Opens the form box once the list has loaded (paid plans only).
            let tries = 0;
            const timer = window.setInterval(() => {
                const invite = document.querySelector("[data-vendor-invite]");
                tries += 1;
                if (invite || tries > 30) {
                    window.clearInterval(timer);
                    if (invite)
                        invite.click();
                }
            }, 100);
        }
    }
    function init() {
        const panel = document.getElementById("panel-home");
        if (!panel)
            return;
        panel.addEventListener("click", onClick);
        // Which Home shows (SIMPLE_HOME switch).
        const simple = document.getElementById("hm-simple");
        const classic = document.getElementById("hm-classic");
        if (simple)
            simple.hidden = !SIMPLE_HOME;
        if (classic)
            classic.hidden = SIMPLE_HOME;
        panel.classList.toggle("is-simple", SIMPLE_HOME);
        renderHead();
        renderGreeting();
        // The name arrives from /me a moment later.
        const nameEl = document.getElementById("sidebar-user-name");
        if (nameEl)
            new MutationObserver(renderGreeting).observe(nameEl, { childList: true, characterData: true, subtree: true });
        const radio = document.getElementById("view-home");
        if (radio) {
            radio.addEventListener("change", () => {
                if (!radio.checked)
                    return;
                closeDetailPanel();
                load();
            });
        }
        if (homeShown())
            load();
        // Leaving Home stops the updates; coming back to the tab updates at once.
        document.addEventListener("change", (e) => {
            const target = e.target;
            if (target && target.name === "view" && target.id !== "view-home")
                stopRefresh();
        });
        document.addEventListener("visibilitychange", () => {
            if (document.hidden)
                stopRefresh();
            else if (homeShown())
                load();
        });
        // The setup (suppliers / merchants) arrives from /me after the page
        // starts, and can change in Settings: draw Home again for it.
        let lastMode = mode();
        new MutationObserver(() => {
            if (mode() === lastMode)
                return;
            lastMode = mode();
            renderHead();
            if (checks) {
                renderColumns().then(() => {
                    if (SIMPLE_HOME) {
                        renderSummary();
                        renderSide();
                    }
                });
            }
        }).observe(document.body, { attributes: true, attributeFilter: ["data-checks-for"] });
    }
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init);
    }
    else {
        init();
    }
})();
