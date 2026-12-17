"use strict";
async function loadDashboardData() {
    const headers = window.safelyAuth.authHeader();
    try {
        const meRes = await fetch(API_BASE + "/me", { headers });
        if (meRes.ok) {
            const meData = await meRes.json();
            updateSidebarUserName(meData.name);
            updateAvatar(meData.has_avatar);
        }
    }
    catch (e) {
        console.error("Safely: failed to load account name", e);
    }
}
// Rows drawn by the server (history_rows.html, report_rows.html) carry
// data-i18n on their words; they are put in the page's language here.
function translateRows() {
    document.querySelectorAll("#history-rows [data-i18n], #report-rows [data-i18n]").forEach((el) => {
        const key = el.dataset.i18n || "";
        if (key)
            el.textContent = t(key, el.textContent || "");
    });
}
function renderStats() {
    translateRows();
    const checked = document.getElementById("stat-checked-num");
    const high = document.getElementById("stat-high-num");
    const reported = document.getElementById("stat-reported-num");
    // Low and caution (Checks page cards).
    ["low", "caution"].forEach((level) => {
        const el = document.getElementById("stat-" + level + "-num");
        if (el) {
            el.textContent = document
                .querySelectorAll('#history-rows tr[data-id][data-risk="' + level + '"]')
                .length.toString();
        }
    });
    // The short line under each Checks number: checks this week, and
    // each risk level's share of all checks (from the rows themselves).
    const rows = Array.from(document.querySelectorAll("#history-rows tr[data-id]"));
    const setCtx = (id, html) => {
        const el = document.getElementById(id);
        if (el)
            el.innerHTML = html;
    };
    const weekAgo = new Date();
    weekAgo.setDate(weekAgo.getDate() - 7);
    const weekStart = weekAgo.toISOString().slice(0, 10);
    const thisWeek = rows.filter((r) => (r.dataset.date || "") >= weekStart).length;
    setCtx("stat-checked-ctx", rows.length
        ? thisWeek
            ? "<b>+" + thisWeek + "</b> " + t("dash.stat.this_week", "this week")
            : t("dash.stat.none_this_week", "None this week")
        : "");
    ["low", "caution", "high"].forEach((level) => {
        const n = rows.filter((r) => r.dataset.risk === level).length;
        setCtx("stat-" + level + "-ctx", rows.length
            ? t("dash.stat.share", "{p}% of your checks").replace("{p}", String(Math.round((n / rows.length) * 100)))
            : "");
    });
    // Scam reports page: all your reports, and by kind; the latest date.
    if (high) {
        high.textContent = document
            .querySelectorAll('#history-rows tr[data-id][data-risk="high"]')
            .length.toString();
    }
    if (checked) {
        checked.textContent = document
            .querySelectorAll("#history-rows tr[data-id]")
            .length.toString();
    }
    const reportRows = document.querySelectorAll("#report-rows tr[data-report]");
    const setNum = (id, n) => {
        const el = document.getElementById(id);
        if (el)
            el.textContent = String(n);
    };
    setNum("rep-n-all", reportRows.length);
    ["marketplace", "website", "vendor"].forEach((kind) => {
        setNum("rep-n-" + kind, document.querySelectorAll('#report-rows [data-report-kind="' + kind + '"]').length);
    });
    const dates = Array.from(reportRows)
        .map((r) => r.dataset.date || "")
        .filter(Boolean)
        .sort();
    setCtx("rep-c-all", dates.length ? t("dash.reports.latest", "Latest {date}").replace("{date}", dates[dates.length - 1]) : "");
    if (reported) {
        // A team list (team_history.ts) counts its own rows marked reported;
        // "My scans" counts your reports.
        const who = window.safelyHistoryWho || "me";
        reported.textContent = (who === "me"
            ? document.querySelectorAll("#report-rows tr[data-report]")
            : document.querySelectorAll('#history-rows tr[data-id][data-reported="true"]')).length.toString();
    }
}
