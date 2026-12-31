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
    // The counts in the filter pills (All 19 · High 2 · Caution 3 · Low 14),
    // which take the place of the number cards in the new look (31 Dec).
    const allRows = document.querySelectorAll("#history-rows tr[data-id]");
    const setN = (id, n) => {
        const el = document.getElementById(id);
        if (el)
            el.textContent = String(n);
    };
    setN("ck-n-all", allRows.length);
    ["low", "caution", "high"].forEach((level) => {
        setN("ck-n-" + level, document.querySelectorAll('#history-rows tr[data-id][data-risk="' + level + '"]').length);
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
/* ---------- Select, archive and delete checks (31 Dec) ----------
   A tick box on each row, like Vendors. Ticked rows can be archived
   (kept, out of the list) or deleted after a warning. Only on "My
   scans": a teammate's checks are theirs. The server answers
   POST /history/archive {ids, archive} and DELETE /history/{id}, and
   GET /history/html?archived=1 gives the Archived tab.
   CHECKS_DELETE / CHECKS_ARCHIVE = false hide them again. */
const CHECKS_DELETE = true;
const CHECKS_ARCHIVE = true;
const checkPicked = new Set();
let checkTab = "active";
let checkSort = "newest";
function checksCanPick() {
    const who = window.safelyHistoryWho || "me";
    return (CHECKS_DELETE || CHECKS_ARCHIVE) && who === "me";
}
// The address of the Checks rows: whose checks (team_history.ts) and
// which tab.
function historyRowsUrl() {
    const who = window.safelyHistoryWho || "me";
    const q = [];
    if (who !== "me")
        q.push("who=" + encodeURIComponent(who));
    if (checkTab === "archived")
        q.push("archived=1");
    return API_BASE + "/history/html" + (q.length ? "?" + q.join("&") : "");
}
// Asks the server for the rows again. Resolves when they are in.
function reloadHistoryRows() {
    const htmx = window.htmx;
    const url = historyRowsUrl();
    if (htmx && typeof htmx.ajax === "function") {
        return Promise.resolve(htmx.ajax("GET", url, { target: "#history-rows", swap: "innerHTML" })).then(() => undefined);
    }
    const auth = window.safelyAuth;
    const body = document.getElementById("history-rows");
    if (!body || !auth)
        return Promise.resolve();
    return fetch(url, { headers: auth.authHeader() })
        .then((res) => (res.ok ? res.text() : Promise.reject(new Error("status " + res.status))))
        .then((html) => {
        body.innerHTML = html;
        addCheckPicks();
        renderStats();
    });
}
// Puts a tick box in front of each row the server drew, and widens the
// "no checks" / message rows by one column.
function addCheckPicks() {
    const body = document.getElementById("history-rows");
    if (!body)
        return;
    checkPicked.clear();
    const on = checksCanPick();
    const table = body.closest("table");
    if (table)
        table.classList.toggle("ck-no-pick", !on);
    const col = document.getElementById("col-pick");
    if (col)
        col.style.width = on ? "52px" : "0px";
    let order = 0;
    body.querySelectorAll("tr").forEach((tr) => {
        if (tr.querySelector(".ck-pick"))
            return;
        const id = tr.dataset.id;
        if (!id) {
            const wide = tr.querySelector("td[colspan]");
            if (wide)
                wide.colSpan = wide.colSpan + 1;
            return;
        }
        // The server sends newest first; remembered for "Newest first".
        tr.dataset.order = String(order++);
        const td = document.createElement("td");
        td.className = "ck-pick";
        const box = document.createElement("input");
        box.type = "checkbox";
        box.dataset.checkPick = id;
        box.setAttribute("aria-label", t("dash.history.pick_one", "Select this check"));
        td.appendChild(box);
        tr.insertBefore(td, tr.firstChild);
    });
    const all = document.getElementById("check-pick-all");
    if (all)
        all.checked = false;
    sortCheckRows();
    updateCheckTabs();
    updateCheckBulk();
}
// "Newest first" (the server's order) or "Highest risk first".
function rowScore(tr) {
    const n = parseInt((tr.querySelector(".ck-ring")?.textContent || "").trim(), 10);
    return isNaN(n) ? -1 : n;
}
function sortCheckRows() {
    const body = document.getElementById("history-rows");
    if (!body)
        return;
    const rows = Array.from(body.querySelectorAll("tr[data-id]"));
    rows.sort((a, b) => checkSort === "risk"
        ? rowScore(b) - rowScore(a) || Number(a.dataset.order) - Number(b.dataset.order)
        : Number(a.dataset.order) - Number(b.dataset.order));
    rows.forEach((tr) => body.appendChild(tr));
}
function updateCheckTabs() {
    const row = document.querySelector(".ck-tabs-row");
    if (row)
        row.classList.toggle("ck-no-archive", !CHECKS_ARCHIVE || !checksCanPick());
    document.querySelectorAll("[data-check-tab]").forEach((b) => {
        b.classList.toggle("is-on", b.dataset.checkTab === checkTab);
    });
    const n = document.getElementById("ck-tab-n");
    if (n)
        n.textContent = checkTab === "active" ? String(document.querySelectorAll("#history-rows tr[data-id]").length) : "";
    const archive = document.getElementById("check-archive");
    if (archive) {
        archive.hidden = !CHECKS_ARCHIVE;
        archive.textContent =
            checkTab === "archived"
                ? t("dash.vendors.unarchive", "Bring back to the list")
                : t("dash.vendors.archive", "Archive");
    }
    const del = document.getElementById("check-delete");
    if (del)
        del.hidden = !CHECKS_DELETE;
}
// A row hidden by the search or the risk filter is not "shown".
function checkRowShown(tr) {
    return tr.getClientRects().length > 0;
}
function updateCheckBulk() {
    const bar = document.getElementById("check-bulk");
    if (!bar)
        return;
    bar.hidden = checkPicked.size === 0;
    const count = document.getElementById("check-bulk-count");
    if (count)
        count.textContent = t("dash.vendors.picked", "{n} selected").replace("{n}", String(checkPicked.size));
    if (checkPicked.size === 0) {
        const confirm = document.getElementById("check-delete-confirm");
        if (confirm)
            confirm.hidden = true;
    }
    document.querySelectorAll("#history-rows tr[data-id]").forEach((tr) => {
        tr.classList.toggle("is-picked", checkPicked.has(tr.dataset.id || ""));
    });
}
function clearCheckPicks() {
    checkPicked.clear();
    document.querySelectorAll("#history-rows input[data-check-pick], #check-pick-all").forEach((b) => (b.checked = false));
    updateCheckBulk();
}
async function deleteCheckedChecks() {
    const auth = window.safelyAuth;
    const yes = document.getElementById("check-delete-yes");
    if (yes)
        yes.disabled = true;
    let failed = 0;
    for (const id of Array.from(checkPicked)) {
        try {
            const res = await fetch(API_BASE + "/history/" + encodeURIComponent(id), {
                method: "DELETE",
                headers: auth.authHeader(),
            });
            if (res.ok) {
                document.querySelector('#history-rows tr[data-id="' + id + '"]')?.remove();
                checkPicked.delete(id);
            }
            else {
                failed++;
            }
        }
        catch (e) {
            failed++;
        }
    }
    if (yes)
        yes.disabled = false;
    showToast(failed
        ? t("dash.vendors.delete_some_failed", "Some could not be deleted. Please try again.")
        : t("dash.vendors.deleted", "Deleted."));
    clearCheckPicks();
    updateCheckTabs();
    renderStats();
}
// Archive the ticked checks, or bring them back (Archived tab).
async function archiveCheckedChecks() {
    const auth = window.safelyAuth;
    const back = checkTab === "archived";
    const ids = Array.from(checkPicked);
    try {
        const res = await fetch(API_BASE + "/history/archive", {
            method: "POST",
            headers: { ...auth.authHeader(), "Content-Type": "application/json" },
            body: JSON.stringify({ ids, archive: !back }),
        });
        if (!res.ok)
            throw new Error("status " + res.status);
        ids.forEach((id) => document.querySelector('#history-rows tr[data-id="' + id + '"]')?.remove());
        showToast(back ? t("dash.vendors.unarchived", "Back in the list.") : t("dash.vendors.archived", "Archived."));
    }
    catch (e) {
        showToast(t("dash.watch.failed", "Could not change this right now. Please try again."));
    }
    clearCheckPicks();
    updateCheckTabs();
    renderStats();
}
// The round refresh buttons next to each page title.
async function refreshPage(btn) {
    if (btn.classList.contains("is-busy"))
        return;
    btn.classList.add("is-busy");
    const page = btn.dataset.pageRefresh || "";
    const started = Date.now();
    try {
        if (page === "checks") {
            const before = Array.from(document.querySelectorAll("#history-rows tr[data-id]"))
                .map((r) => r.dataset.id)
                .join(",");
            await reloadHistoryRows();
            const after = Array.from(document.querySelectorAll("#history-rows tr[data-id]"))
                .map((r) => r.dataset.id)
                .sort()
                .join(",");
            const same = before.split(",").sort().join(",") === after;
            if (same)
                showToast(t("dash.vendors.up_to_date", "Nothing new yet."), 2500);
        }
        else if (page === "reports") {
            const htmx = window.htmx;
            if (htmx && typeof htmx.ajax === "function") {
                await Promise.resolve(htmx.ajax("GET", API_BASE + "/reports/html", { target: "#report-rows", swap: "innerHTML" }));
            }
        }
        else if (page === "watch" || page === "watch-merchants") {
            await loadWatchList(page === "watch" ? "supplier" : "merchant");
        }
    }
    catch (e) {
        console.error("Safely: refresh failed", e);
    }
    finally {
        // At least one full turn, so the click is seen.
        const wait = Math.max(0, 600 - (Date.now() - started));
        window.setTimeout(() => btn.classList.remove("is-busy"), wait);
    }
}
document.addEventListener("DOMContentLoaded", () => {
    document.querySelectorAll("[data-page-refresh]").forEach((b) => {
        b.addEventListener("click", () => refreshPage(b));
    });
    const body = document.getElementById("history-rows");
    if (body) {
        body.addEventListener("change", (e) => {
            const box = e.target;
            if (!box.dataset || !box.dataset.checkPick)
                return;
            if (box.checked)
                checkPicked.add(box.dataset.checkPick);
            else
                checkPicked.delete(box.dataset.checkPick);
            updateCheckBulk();
        });
    }
    const all = document.getElementById("check-pick-all");
    if (all) {
        all.addEventListener("change", () => {
            document.querySelectorAll("#history-rows input[data-check-pick]").forEach((b) => {
                const tr = b.closest("tr");
                if (!tr || !checkRowShown(tr))
                    return;
                b.checked = all.checked;
                if (all.checked)
                    checkPicked.add(b.dataset.checkPick);
                else
                    checkPicked.delete(b.dataset.checkPick);
            });
            updateCheckBulk();
        });
    }
    const sort = document.getElementById("check-sort");
    if (sort) {
        sort.addEventListener("change", () => {
            checkSort = sort.value === "risk" ? "risk" : "newest";
            sortCheckRows();
        });
    }
    document.querySelectorAll("[data-check-tab]").forEach((b) => {
        b.addEventListener("click", () => {
            const tab = b.dataset.checkTab === "archived" ? "archived" : "active";
            if (tab === checkTab)
                return;
            checkTab = tab;
            clearCheckPicks();
            updateCheckTabs();
            reloadHistoryRows();
        });
    });
    const click = (id, fn) => document.getElementById(id)?.addEventListener("click", fn);
    click("check-unpick", clearCheckPicks);
    click("check-archive", () => {
        archiveCheckedChecks();
    });
    click("check-delete", () => {
        const confirm = document.getElementById("check-delete-confirm");
        if (confirm)
            confirm.hidden = false;
    });
    click("check-delete-no", () => {
        const confirm = document.getElementById("check-delete-confirm");
        if (confirm)
            confirm.hidden = true;
    });
    click("check-delete-yes", () => {
        deleteCheckedChecks();
    });
    updateCheckTabs();
});
