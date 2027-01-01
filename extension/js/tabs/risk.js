"use strict";
(async function () {
    "use strict";
    // Translates through core/i18n.ts; plain English if it isn't loaded.
    function tr(en, vars) {
        const i18n = window.__safelyI18n;
        if (i18n)
            return i18n.t(en, vars);
        if (!vars)
            return en;
        return en.replace(/\{(\w+)\}/g, (whole, key) => Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key]) : whole);
    }
    let wasm;
    try {
        const wasmUrl = chrome.runtime.getURL("pkg/wasm.js");
        wasm = await import(wasmUrl);
        await wasm.default();
    }
    catch (e) {
        console.warn("Safely: WASM blocked, using JS fallback");
        console.error("Safely: real WASM loading error was:", e);
        wasm = {
            default: async () => { },
            risk_level: (s) => (s <= 33 ? "low" : s <= 66 ? "caution" : "high"),
        };
    }
    if (!window.__safelyAddTab)
        return;
    // The words in the score card, in English (the keys for the
    // Portuguese text). Low risk never says "safe": no check can promise
    // that, and the buyer should stay careful.
    const LEVEL_LABEL = {
        low: "Low risk",
        caution: "Caution",
        high: "High risk",
    };
    const LEVEL_SAY = {
        low: "No serious warning signs.",
        caution: "Check these points before you pay.",
        high: "Don't pay this supplier yet.",
    };
    // Set by the backend when Safely could check too little about the
    // supplier (most checks came back empty). The score is then at least
    // Moderate, and the card says why instead of a plain "Caution".
    const NOT_ENOUGH_INFORMATION = "not_enough_information";
    function hasTooLittleInformation(pageData) {
        return (pageData.riskFactors || []).some((f) => f && f.name === NOT_ENOUGH_INFORMATION);
    }
    // Values that mean "we don't know": rows with these are not shown.
    const EMPTY_VALUES = ["", "not found", "unknown", "none", "n/a"];
    function hasValue(value) {
        if (value === null || value === undefined)
            return false;
        return EMPTY_VALUES.indexOf(String(value).trim().toLowerCase()) === -1;
    }
    function capitalizeFirst(str) {
        return str ? str.charAt(0).toUpperCase() + str.slice(1) : str;
    }
    function isFlagged(type) {
        return type !== "good" && type !== "info";
    }
    // Text before the ###CHECKLIST### marker some reasons carry.
    function plainText(text) {
        const marker = text.indexOf("###CHECKLIST###");
        return marker === -1 ? text : text.slice(0, marker);
    }
    // ---- Score card ------------------------------------------------
    // Drawn by core/view.ts, the same box as on WhatsApp and the dashboard.
    const V = () => window.__safelyView;
    function isWebsite(pageData) {
        return !!pageData.seller && pageData.seller.platform === "Website";
    }
    function buildScoreCard(pageData) {
        const score = pageData.riskScore || 0;
        const level = wasm.risk_level(score);
        const tooLittle = hasTooLittleInformation(pageData);
        const signals = pageData.signals || [];
        const flags = signals.filter((s) => isFlagged(s.type)).length;
        const label = tooLittle ? tr("Not enough information") : tr(LEVEL_LABEL[level] || LEVEL_LABEL.high);
        // One plain sentence: what to do. Never "no warning signs" while a
        // check needs a look.
        const say = tooLittle
            ? tr("Check this supplier carefully yourself")
            : level === "low" && flags === 0
                ? tr("No warning signs found.")
                : level === "caution" && flags === 1
                    ? tr("Check 1 thing before you pay.")
                    : level === "caution" && flags > 1
                        ? tr("Check {n} things before you pay.", { n: flags })
                        : tr(LEVEL_SAY[level] || LEVEL_SAY.high);
        const sub = flags === 0
            ? tr("All {total} checks look fine", { total: signals.length })
            : flags === 1
                ? tr("1 of {total} checks needs a look", { total: signals.length })
                : tr("{n} of {total} checks need a look", { n: flags, total: signals.length });
        return V().hero(tooLittle ? "none" : level, score, label, say, sub, tr("risk score"));
    }
    const SEVERITY_ORDER = ["hard", "compound", "soft"];
    const SEVERITY_LABELS = {
        hard: "Serious",
        compound: "Pattern match",
        soft: "Worth noting",
    };
    const MAX_FINDINGS = 3;
    // Always up to three rows, problems first: the risk factors (most
    // serious first) or, without them, the flagged checks; then checks
    // that passed fill the rest. Every row has a title and a value line.
    function findings(pageData) {
        const signals = pageData.signals || [];
        const factors = (pageData.riskFactors || [])
            .filter((f) => f && f.name !== NOT_ENOUGH_INFORMATION)
            .slice()
            .sort((a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity));
        const fromSignal = (s) => ({
            flag: isFlagged(s.type),
            title: tr(capitalizeFirst(s.label)),
            value: tr(capitalizeFirst(s.value)),
            text: capitalizeFirst(plainText(s.sub || "")),
        });
        const problems = factors.length > 0
            ? factors.map((f) => ({
                flag: true,
                title: f.contributing_signals && f.contributing_signals.length > 0
                    ? f.contributing_signals.map((label) => tr(label)).join(" + ")
                    : tr(capitalizeFirst(String(f.name || "").replace(/_/g, " "))),
                value: tr(SEVERITY_LABELS[f.severity] || "Worth noting"),
                text: capitalizeFirst(plainText(f.description || "")),
            }))
            : signals.filter((s) => isFlagged(s.type)).map(fromSignal);
        const passed = signals.filter((s) => s.type === "good").map(fromSignal);
        return problems.concat(passed).slice(0, MAX_FINDINGS);
    }
    // Switch: false = the Why tab lists only what needs a look (every
    // warning and serious check, risk patterns first). Fine checks and
    // notes stay for the full report on the dashboard. true brings back
    // the old mix: 3 reasons plus a "looks fine" card.
    const SHOW_FINE_IN_PANEL = false;
    // Everything that needs a look, none left out: the risk patterns
    // first (most serious first), then each flagged check that is not
    // already part of a pattern, serious before warning. Fine checks and
    // notes ("info") are not here.
    function needsALook(pageData) {
        const signals = pageData.signals || [];
        const serious = seriousChecks(pageData);
        const flaggedLabels = signals.filter((s) => needsLook(s)).map((s) => String(s.label || "").toLowerCase());
        // A pattern made from one check that is already in the list (a
        // "Serious" Overall legitimacy check...) would show the same problem
        // twice: only the check's own row is kept, marked serious when the
        // pattern is - the same as the dashboard.
        const factors = (pageData.riskFactors || [])
            .filter((f) => f && f.name !== NOT_ENOUGH_INFORMATION)
            .filter((f) => !((f.contributing_signals || []).length === 1 && flaggedLabels.indexOf(String(f.contributing_signals[0]).toLowerCase()) !== -1))
            .slice()
            .sort((a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity));
        const inPattern = new Set();
        const list = factors.map((f) => {
            const parts = f.contributing_signals || [];
            parts.forEach((label) => inPattern.add(String(label).toLowerCase()));
            return {
                kind: f.severity === "hard" ? "bad" : "flag",
                title: parts.length > 0 ? parts.map((label) => tr(label)).join(" + ") : tr(capitalizeFirst(String(f.name || "").replace(/_/g, " "))),
                line: tr(SEVERITY_LABELS[f.severity] || "Worth noting"),
            };
        });
        const isSerious = (s) => serious.indexOf(s) !== -1;
        // Serious first, then warnings; a record that only found nothing
        // comes last.
        const order = (s) => (isSerious(s) ? 0 : isFlagged(s.type) ? 1 : 2);
        signals
            .filter((s) => needsLook(s) && !inPattern.has(String(s.label || "").toLowerCase()))
            .slice()
            .sort((a, b) => order(a) - order(b))
            .forEach((s) => list.push({
            kind: isSerious(s) ? "bad" : "flag",
            title: tr(capitalizeFirst(s.label)),
            line: tr(capitalizeFirst(s.value)),
        }));
        return list;
    }
    // The panel shows only what is needed to decide; every check, the
    // outside records and the full checklist are in the full report on the
    // dashboard. Switch: true puts them back under the decision
    // (tabs/intelligence.ts draws them).
    const SHOW_DETAILS_IN_PANEL = false;
    // Switch: the new look (dial at the top, a sheet with tabs). false
    // brings back the earlier result screen.
    const NEW_LOOK = true;
    // The line shown instead of the Report link once this person has
    // reported the supplier (null: show the link).
    let reportedNote = null;
    // "Why": the three main reasons, problems first (the same three as
    // before), one line each.
    function buildWhy(pageData) {
        return V().why(tr("Why"), findings(pageData).map((f) => ({ kind: f.flag ? "flag" : "ok", title: f.title, line: f.value })));
    }
    // "Before you pay": the precautions, the ones for this supplier's
    // problems first (tabs/intelligence.ts). Three show; "Show all" opens
    // the rest. The same list is on the dashboard.
    function buildStep(pageData) {
        if (isFreeResult(pageData))
            return "";
        const steps = window.__safelyPaySteps ? window.__safelyPaySteps() : [];
        return V().steps(tr("Before you pay"), steps.map((t) => tr(t)), 3, tr("Show all {n}", { n: steps.length }), tr("{n} steps", { n: steps.length }));
    }
    function sellerName(pageData) {
        const seller = pageData.seller || {};
        const platform = hasValue(seller.platform) ? String(seller.platform) : "";
        return hasValue(seller.name) ? String(seller.name) : platform || tr("Supplier");
    }
    // Who is being checked.
    function buildWho(pageData) {
        const seller = pageData.seller || {};
        const platform = hasValue(seller.platform) ? String(seller.platform) : "";
        const kind = isWebsite(pageData) ? tr("Shop check") : tr("Supplier check");
        const where = isWebsite(pageData) ? tr("Website") : platform;
        return V().who(sellerName(pageData), [kind, where].filter(Boolean).join(" \u00b7 "));
    }
    // On a high-risk supplier "I'll walk away" is the strong (dark)
    // button; otherwise "I'll go ahead" is.
    function buildActions(pageData) {
        const high = !hasTooLittleInformation(pageData) && wasm.risk_level(pageData.riskScore || 0) === "high";
        return ('<div class="safely-outcome" id="safely-outcome-buttons">' +
            '<button type="button" class="safely-btn ' +
            (high ? "safely-btn-line" : "safely-btn-go") +
            '" id="safely-outcome-proceed">' +
            escapeHtml(tr("I'll go ahead")) +
            "</button>" +
            '<button type="button" class="safely-btn ' +
            (high ? "safely-btn-go" : "safely-btn-line") +
            '" id="safely-outcome-abort">' +
            escapeHtml(tr("I'll walk away")) +
            "</button></div>" +
            '<div class="safely-outcome-done" id="safely-outcome-confirmed">' +
            escapeHtml(tr("Thanks - your response has been recorded.")) +
            "</div>");
    }
    // This scan's own page on the dashboard (/dashboard/<platform>/<id>),
    // the same address the dashboard gives a result (dashboard
    // resultAddressFor). Without a scan id: the dashboard's home.
    function reportAddress(base, pageData) {
        const id = String(pageData.analysisId || "");
        if (!/^[0-9a-fA-F-]{36}$/.test(id))
            return base + "/dashboard/";
        const platform = pageData.seller && pageData.seller.platform ? String(pageData.seller.platform) : "scan";
        return base + "/dashboard/" + encodeURIComponent(platform.toLowerCase()) + "/" + encodeURIComponent(id);
    }
    // The last line: the full report and PDF on the dashboard (paid
    // plans), Report.
    function buildEnd(pageData) {
        const api = window.__safelyAPI;
        const base = api && api.SITE_BASE ? api.SITE_BASE : "https://safely.sh";
        const report = reportedNote
            ? '<span class="safely-foot-note">' + escapeHtml(tr(reportedNote)) + "</span>"
            : '<button type="button" class="safely-link" id="safely-report-open">' + escapeHtml(tr("Report")) + "</button>";
        const took = !pageData.scanSeconds
            ? ""
            : pageData.scanSeconds === 1
                ? tr("Checked in 1 second")
                : tr("Checked in {s} seconds", { s: pageData.scanSeconds });
        return isFreeResult(pageData)
            ? V().foot("", "", took, report)
            : V().foot(reportAddress(base, pageData), tr("Full report & PDF"), took, report);
    }
    // ---- Free plan: the rest is in the full report ------------------
    // The server sends a Free plan only the score and the top reasons
    // (backend services/features/results.rs). "See plans" opens the
    // plans in the dashboard.
    function isFreeResult(pageData) {
        return !!pageData && pageData.fullResult === false;
    }
    if (!window.__safelyUnlockBound) {
        window.__safelyUnlockBound = true;
        document.addEventListener("click", (e) => {
            const btn = e.target.closest("[data-safely-unlock]");
            if (!btn)
                return;
            e.preventDefault();
            e.stopPropagation();
            const api = window.__safelyAPI;
            const base = api && api.SITE_BASE ? api.SITE_BASE : "https://safely.sh";
            window.open(base + "/dashboard/?manage_billing=1", "_blank", "noopener");
        });
    }
    function buildLock() {
        return V().lock(tr("See what to do next"), tr("Next steps, the full report and the PDF are on Team."), '<button type="button" class="safely-btn safely-btn-dark" data-safely-unlock>' + escapeHtml(tr("See plans")) + "</button>");
    }
    // ---- The new look (31 Dec): white top with the dial, a sheet with
    // tabs below. Same facts as before, drawn by core/view.ts.
    // The sentence, with the number of things in the serif italic
    // ("Check *2 things* before you pay.").
    // Every check, the outside records too, like the dashboard. A record
    // that found nothing ("Not in the register") needs a look
    // (tabs/intelligence.ts decides); a warning or serious check always
    // does.
    function needsLook(s) {
        const rule = window.__safelyNeedsLook;
        return typeof rule === "function" ? rule(s) : isFlagged(s.type);
    }
    // The serious checks: a "bad" check, or one that is part of a serious
    // risk pattern ("hard", e.g. the Overall legitimacy check). The chips
    // and the Why cards use the same list, so "0 serious" never sits next
    // to a Serious card.
    function seriousChecks(pageData) {
        const hard = [];
        (pageData.riskFactors || [])
            .filter((f) => f && f.severity === "hard")
            .forEach((f) => (f.contributing_signals || []).forEach((l) => hard.push(String(l).toLowerCase())));
        return (pageData.signals || []).filter((s) => s.type === "bad" || (isFlagged(s.type) && hard.indexOf(String(s.label || "").toLowerCase()) !== -1));
    }
    function stageSay(pageData) {
        const score = pageData.riskScore || 0;
        const level = wasm.risk_level(score);
        const flags = (pageData.signals || []).filter(needsLook).length;
        if (hasTooLittleInformation(pageData))
            return tr("Check this supplier carefully yourself");
        if (level === "low" && flags === 0)
            return tr("No warning signs found.");
        if (level === "caution" && flags >= 1) {
            const text = flags === 1 ? tr("Check 1 thing before you pay.") : tr("Check {n} things before you pay.", { n: flags });
            // The number and the word after it ("2 things", "2 coisas").
            return text.replace(new RegExp("(" + flags + "\\s+\\S+)"), "*$1*");
        }
        return tr(LEVEL_SAY[level] || LEVEL_SAY.high);
    }
    function buildStage(pageData) {
        const score = pageData.riskScore || 0;
        const level = wasm.risk_level(score);
        const tooLittle = hasTooLittleInformation(pageData);
        const signals = pageData.signals || [];
        const fine = signals.filter((s) => s.type === "good").length;
        const seriousList = seriousChecks(pageData);
        const serious = seriousList.length;
        // Warnings: every other check that needs a look (records that found
        // nothing too).
        const warn = signals.filter((s) => needsLook(s) && seriousList.indexOf(s) === -1).length;
        const seller = pageData.seller || {};
        const platform = hasValue(seller.platform) ? String(seller.platform) : "";
        const kind = isWebsite(pageData) ? tr("Shop check") : platform ? tr("{p} supplier", { p: platform }) : tr("Supplier check");
        return V().stage({
            who: V().who(sellerName(pageData), kind),
            level: tooLittle ? "none" : level,
            score,
            label: tooLittle ? tr("Not enough information") : tr(LEVEL_LABEL[level] || LEVEL_LABEL.high),
            say: stageSay(pageData),
            chips: [
                ["fine", tr("{n} fine", { n: fine })],
                ["warn", warn === 1 ? tr("1 warning") : tr("{n} warnings", { n: warn })],
                ["bad", tr("{n} serious", { n: serious })],
            ],
        });
    }
    function buildSheet2(pageData) {
        const fine = (pageData.signals || []).filter((s) => s.type === "good").length;
        const whyHtml = V().whyCards(SHOW_FINE_IN_PANEL
            ? findings(pageData).map((f) => ({ kind: f.flag ? "flag" : "ok", title: f.title, line: f.value }))
            : needsALook(pageData), SHOW_FINE_IN_PANEL ? fine : 0, {
            warning: tr("Warning"),
            serious: tr("Serious"),
            more: (n) => (n === 1 ? tr("plus 1 more looks fine") : tr("plus {n} more look fine", { n })),
            none: tr("Nothing needs a look"),
            noneLine: tr("Every check looks fine. The full report has the details."),
        });
        const end = buildActions(pageData) + buildEnd(pageData);
        if (isFreeResult(pageData))
            return V().sheet([{ id: "why", label: tr("Why"), html: whyHtml + buildLock() }], end);
        const steps = window.__safelyPaySteps ? window.__safelyPaySteps() : [];
        const api = window.__safelyAPI;
        const base = api && api.SITE_BASE ? api.SITE_BASE : "https://safely.sh";
        const key = String(pageData.analysisId || location.href);
        return V().sheet([
            { id: "why", label: tr("Why"), html: whyHtml },
            {
                id: "pay",
                label: tr("Before you pay"),
                html: V().checklist({
                    title: tr("Before you pay"),
                    list: steps.map((t) => tr(t)),
                    key,
                    shown: 3,
                    moreLabel: tr("Show all {n}", { n: steps.length }),
                    doneLabel: tr("{done} of {total} done \u00b7 tick as you go"),
                }),
            },
            { id: "report", label: tr("Full report"), url: reportAddress(base, pageData) },
        ], end);
    }
    // One screen: who it is, the answer, why, one step, the decision.
    function buildRiskTab() {
        const pageData = window.__safelyData;
        if (!pageData || !pageData.signals)
            return "";
        if (NEW_LOOK)
            return buildStage(pageData) + buildSheet2(pageData);
        const details = SHOW_DETAILS_IN_PANEL && !isFreeResult(pageData) && window.__safelyDetailsHtml
            ? window.__safelyDetailsHtml()
            : "";
        return (buildWho(pageData) +
            buildScoreCard(pageData) +
            buildWhy(pageData) +
            buildStep(pageData) +
            buildActions(pageData) +
            (isFreeResult(pageData) ? buildLock() : "") +
            details +
            buildEnd(pageData));
    }
    // ---- Report sheet ----------------------------------------------
    // [value the server expects, words shown]. The values are the same
    // five the backend has always accepted.
    const REPORT_REASONS = [
        ["no_delivery", "Took payment and never shipped"],
        ["fake_item", "Goods were fake or not as described"],
        ["wrong_item", "Sent the wrong goods"],
        ["non_responsive", "Stopped replying after payment"],
        ["scam", "Something else looked like a scam"],
    ];
    // The sheet sits on the panel itself, so it covers the whole panel
    // and is not moved by the tab's scroll.
    function buildSheet() {
        const panel = document.getElementById("safely-panel");
        if (!panel)
            return;
        const old = document.getElementById("safely-report-sheet");
        if (old)
            old.remove();
        const wrap = document.createElement("div");
        wrap.className = "safely-sheet-wrap";
        wrap.id = "safely-report-sheet";
        wrap.innerHTML =
            '<div class="safely-sheet-dim" data-safely-close></div>' +
                '<div class="safely-sheet" role="dialog" aria-modal="true">' +
                '<div class="safely-sheet-grab"></div>' +
                '<div id="safely-report-form">' +
                '<div class="safely-sheet-top">' +
                (NEW_LOOK && V().mascotSvg ? '<span class="safely-sheet-mascot">' + V().mascotSvg("angry") + "</span>" : "") +
                '<div class="safely-sheet-title">' +
                escapeHtml(tr("Report this supplier")) +
                '</div><div class="safely-close-btn" data-safely-close title="' +
                escapeHtml(tr("Close")) +
                '"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></div></div>' +
                '<div class="safely-sheet-lead">' +
                escapeHtml(tr("Your report warns other buyers who check this supplier.")) +
                "</div>" +
                REPORT_REASONS.map(([value, words]) => '<label class="safely-option"><input type="radio" name="safely-report-reason" value="' +
                    value +
                    '"><span class="safely-option-dot"></span>' +
                    escapeHtml(tr(words)) +
                    "</label>").join("") +
                '<button type="button" class="safely-btn safely-btn-dark safely-btn-full" id="safely-report-submit" style="margin-top:12px" disabled>' +
                escapeHtml(tr("Send report")) +
                "</button></div>" +
                '<div class="safely-sheet-done" id="safely-report-done"><b>' +
                escapeHtml(tr("Report sent")) +
                "</b>" +
                escapeHtml(tr("Thank you for warning other buyers.")) +
                "</div></div>";
        panel.appendChild(wrap);
        wrap.querySelectorAll("[data-safely-close]").forEach((el) => el.addEventListener("click", (e) => {
            e.stopPropagation();
            closeSheet();
        }));
        const submitBtn = wrap.querySelector("#safely-report-submit");
        wrap.querySelectorAll('input[name="safely-report-reason"]').forEach((input) => input.addEventListener("change", () => {
            submitBtn.disabled = false;
        }));
        submitBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            sendReport(wrap, submitBtn);
        });
        if (window.__safelyPreventInputBubbling) {
            window.__safelyPreventInputBubbling();
        }
    }
    function openSheet() {
        buildSheet();
        const wrap = document.getElementById("safely-report-sheet");
        if (!wrap)
            return;
        void wrap.offsetWidth;
        wrap.classList.add("safely-open");
    }
    function closeSheet() {
        const wrap = document.getElementById("safely-report-sheet");
        if (wrap)
            wrap.classList.remove("safely-open");
    }
    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape")
            closeSheet();
    }, true);
    // Points a supplier's reports add to the score - the same rule as
    // the backend (report_points in services/fraud_reports.rs): 5 per
    // report, 20 at most. Only used when the server didn't send the new
    // score back.
    function reportPoints(count) {
        return Math.min(Math.max(count, 0), 4) * 5;
    }
    // The lowest score a supplier with this many reports can have - the
    // backend's report_floor: 2 reports 35, 3 reports 67, then +10 each,
    // 95 at most.
    function reportFloor(count) {
        if (count <= 1)
            return 0;
        if (count === 2)
            return 35;
        if (count === 3)
            return 67;
        if (count === 4)
            return 77;
        if (count === 5)
            return 87;
        return 95;
    }
    async function sendReport(wrap, submitBtn) {
        const selected = wrap.querySelector('input[name="safely-report-reason"]:checked');
        if (!selected)
            return;
        const pageData = window.__safelyData;
        submitBtn.textContent = tr("Sending…");
        submitBtn.disabled = true;
        const reportData = {
            platform: pageData.seller.platform || "",
            platform_id: pageData.seller.platformId || null,
            report_type: selected.value,
            description: null,
            listing_url: window.location.href,
        };
        const result = await window.__safelyAPI.submitReport(reportData);
        if (result && result.error === "already_reported") {
            // This person reported the supplier before: nothing changes.
            reportedNote = "You already reported this supplier.";
            pageData.reportedByYou = true;
            closeSheet();
            redrawRiskTab();
            return;
        }
        if (!result || result.error) {
            submitBtn.textContent = tr("Send report");
            submitBtn.disabled = false;
            alert(result && result.error === "unauthorized"
                ? tr("Please sign in again to submit a report.")
                : tr("Failed to submit report. Please try again."));
            return;
        }
        const form = wrap.querySelector("#safely-report-form");
        const done = wrap.querySelector("#safely-report-done");
        if (form)
            form.style.display = "none";
        if (done)
            done.style.display = "block";
        // Show the report right away without another /analyze call - that
        // would quietly count this visit twice. The server saves the new
        // score on this scan and sends it back, so the panel and the
        // dashboard show the same number.
        const oldCount = pageData.fraudReportCount || 0;
        const newCount = oldCount + 1;
        pageData.fraudReportCount = newCount;
        pageData.seller.verification = "reported";
        if (typeof result.risk_score === "number") {
            pageData.riskScore = result.risk_score;
        }
        else {
            const raised = (pageData.riskScore || 0) + reportPoints(newCount) - reportPoints(oldCount);
            pageData.riskScore = Math.min(100, Math.max(raised, reportFloor(newCount)));
        }
        pageData.reportedByYou = true;
        reportedNote = "You reported this supplier.";
        setTimeout(() => {
            closeSheet();
            redrawRiskTab();
        }, 1600);
    }
    // ---- Listeners -------------------------------------------------
    function attachRiskTabListeners() {
        const tab = document.getElementById("safely-tab-risk");
        if (!tab)
            return;
        const openBtn = tab.querySelector("#safely-report-open");
        if (openBtn) {
            openBtn.addEventListener("click", (e) => {
                e.stopPropagation();
                openSheet();
            });
        }
        attachOutcomeListeners(tab);
    }
    // "I'll go ahead" / "I'll walk away". A failed save says so, instead
    // of the click doing nothing.
    function attachOutcomeListeners(container) {
        const buttons = container.querySelector("#safely-outcome-buttons");
        const proceedBtn = container.querySelector("#safely-outcome-proceed");
        const abortBtn = container.querySelector("#safely-outcome-abort");
        const confirmed = container.querySelector("#safely-outcome-confirmed");
        async function handleOutcomeClick(action) {
            const pageData = window.__safelyData;
            if (!pageData || !pageData.analysisId) {
                console.error("Safely: no scan id for this result - the response can't be saved");
                alert(tr("Could not save your response. Please try again."));
                return;
            }
            if (proceedBtn)
                proceedBtn.disabled = true;
            if (abortBtn)
                abortBtn.disabled = true;
            const result = await window.__safelyAPI.submitOutcome(pageData.analysisId, action);
            if (result === true) {
                if (buttons)
                    buttons.style.display = "none";
                if (confirmed)
                    confirmed.style.display = "block";
                return;
            }
            if (proceedBtn)
                proceedBtn.disabled = false;
            if (abortBtn)
                abortBtn.disabled = false;
            alert(result === "unauthorized"
                ? tr("Please sign in again to save your response.")
                : tr("Could not save your response. Please try again."));
        }
        if (proceedBtn)
            proceedBtn.addEventListener("click", () => handleOutcomeClick("proceeded"));
        if (abortBtn)
            abortBtn.addEventListener("click", () => handleOutcomeClick("aborted"));
    }
    // The panel's glow takes the result's level.
    function paintGlow() {
        const pageData = window.__safelyData;
        const panel = document.getElementById("safely-panel");
        if (!NEW_LOOK || !pageData || !pageData.signals)
            return;
        V().glow(panel, hasTooLittleInformation(pageData) ? "none" : wasm.risk_level(pageData.riskScore || 0));
    }
    function redrawRiskTab() {
        const tabEl = document.getElementById("safely-tab-risk");
        if (tabEl) {
            tabEl.innerHTML = buildRiskTab();
            tabEl.classList.toggle("safely-new-look", NEW_LOOK);
            // Only the open tab scrolls in the new look (css/result.css).
            const area = document.getElementById("safely-tabs-area");
            if (area)
                area.classList.toggle("safely-area-new", NEW_LOOK && !!buildRiskTab());
            if (NEW_LOOK)
                V().afterDraw(tabEl);
            paintGlow();
            attachRiskTabListeners();
        }
    }
    // A new scan starts fresh: no report from the last page carries over,
    // but a supplier you reported before says so instead of offering the
    // Report link again.
    window.addEventListener("safely-data-ready", () => {
        const data = window.__safelyData;
        reportedNote = data && data.reportedByYou ? "You already reported this supplier." : null;
        if (window.__safelyClearTicks)
            window.__safelyClearTicks();
        closeSheet();
        redrawRiskTab();
    });
    window.addEventListener("safely-lang-changed", () => {
        closeSheet();
        redrawRiskTab();
    });
    window.addEventListener("safely-result-text-changed", redrawRiskTab);
    window.__safelyAddTab("risk", "Risk", buildRiskTab(), '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><polyline points="9 12 11 14 15 10"/></svg>', () => attachRiskTabListeners());
})();
