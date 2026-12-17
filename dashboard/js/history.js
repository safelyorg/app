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
function renderStats() {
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
    // Scam reports page: all your reports, and by kind.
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
    if (reported) {
        // A team list (team_history.ts) counts its own rows marked reported;
        // "My scans" counts your reports.
        const who = window.safelyHistoryWho || "me";
        reported.textContent = (who === "me"
            ? document.querySelectorAll("#report-rows tr[data-report]")
            : document.querySelectorAll('#history-rows tr[data-id][data-reported="true"]')).length.toString();
    }
}
