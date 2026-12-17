// Shared constants and helpers used across the dashboard's other
// script files.

const API_BASE = "/api/v1";

function showToast(message: string, durationMs: number = 3000): void {
  const toast = document.createElement("div");
  toast.textContent = message;
  toast.className = "safely-toast";
  document.body.appendChild(toast);

  setTimeout(() => {
    toast.classList.add("fade-out");
    setTimeout(() => toast.remove(), 300);
  }, durationMs);
}

function formatDate(isoString: string | null | undefined): string {
  return isoString ? isoString.slice(0, 10) : "";
}

function escapeAttr(str: unknown): string {
  return String(str).replace(/"/g, "&quot;");
}

function t(key: string, fallback: string): string {
  const fn = (window as any).safelyT;
  return typeof fn === "function" ? fn(key, fallback) : fallback;
}

// ── Each dashboard page has its own address ──
// /dashboard is Home, /checks is Checks (was History), /reports is
// Scam reports and /settings is Settings; one scan's result is
// /dashboard/<platform>/<scan id>
// (/dashboard/alibaba/0193..., /dashboard/website/0193...). A refresh
// or a shared link opens the same page, and the browser's Back button
// goes back to the page before. The pages are switched by the hidden
// "view" radio buttons in index.html; the server sends index.html for
// all these addresses (backend/src/main.rs). Runs here, before any
// page's own start-up code, because those check which radio is on.
const DASHBOARD_PAGES: [string, string][] = [
  ["view-home", "/dashboard/"],
  ["view-history", "/checks"],
  ["view-reports", "/reports"],
  ["view-watch", "/watch"],
  ["view-vendors", "/vendors"],
  ["view-merchants", "/merchants"],
  ["view-watch-merchants", "/watched-merchants"],
  ["view-settings", "/settings"],
];

// True while the dashboard follows Back / Forward: the address is
// already right, so nothing may add a new one (detail_view.ts
// closeDetailPanel reads it).
let dashboardFollowingAddress = false;

// "/settings" for "view-settings".
function dashboardAddressFor(viewId: string): string {
  const page = DASHBOARD_PAGES.find(([id]) => id === viewId);
  return page ? page[1] : "/dashboard/";
}

// The address of one scan's result.
function resultAddressFor(platform: string, analysisId: string): string {
  return (
    "/dashboard/" +
    encodeURIComponent((platform || "scan").toLowerCase()) +
    "/" +
    encodeURIComponent(analysisId)
  );
}

// The scan id in a result address, or null.
function resultIdFromAddress(path: string): string | null {
  const match = path.match(/^\/dashboard\/[^/]+\/([0-9a-fA-F-]{36})\/?$/);
  return match ? match[1] : null;
}

// The vendor id in a vendor's address (/vendors/<id>), or null.
function vendorIdFromAddress(path: string): string | null {
  const match = path.match(/^\/vendors\/([0-9a-fA-F-]{36})\/?$/);
  return match ? match[1] : null;
}

// The radio button of the page in the address ("view-settings"). A
// result belongs to Checks; /dashboard and any other address is Home.
function dashboardViewFromAddress(path: string): string {
  const clean = path.replace(/\/+$/, "").toLowerCase();
  if (clean === "/checks" || resultIdFromAddress(path)) return "view-history";
  if (clean === "/reports") return "view-reports";
  if (clean === "/settings") return "view-settings";
  if (clean === "/watch") return "view-watch";
  if (clean === "/watched-merchants") return "view-watch-merchants";
  if (clean === "/vendors" || vendorIdFromAddress(clean)) return "view-vendors";
  if (clean === "/merchants" || /^\/merchants\/[0-9a-f-]{36}$/.test(clean)) return "view-merchants";
  return "view-home";
}

(function () {
  // Turns on the page in the address. `announce`: also tell the pages'
  // own code (loads Settings, closes an open result), as a click would.
  function showPageFromAddress(announce: boolean): void {
    const radio = document.getElementById(
      dashboardViewFromAddress(window.location.pathname),
    ) as HTMLInputElement | null;
    if (!radio || radio.checked) return;
    radio.checked = true;
    if (announce) radio.dispatchEvent(new Event("change", { bubbles: true }));
  }

  showPageFromAddress(false);

  DASHBOARD_PAGES.forEach(([id]) => {
    const radio = document.getElementById(id) as HTMLInputElement | null;
    if (!radio) return;
    radio.addEventListener("change", () => {
      if (!radio.checked) return;
      const address = dashboardAddressFor(id);
      // Coming back here with Back already put the right address in.
      if (dashboardViewFromAddress(window.location.pathname) === id) return;
      history.pushState(null, "", address);
    });
  });

  // Back / Forward: show the page and the result of the new address.
  window.addEventListener("popstate", () => {
    dashboardFollowingAddress = true;
    try {
      showPageFromAddress(true);
      const resultId = resultIdFromAddress(window.location.pathname);
      if (resultId) {
        if (resultId !== currentAnalysisId) openDetail(resultId);
      } else {
        closeDetailPanel();
      }
      // Pages with their own addresses inside (Vendors: /vendors/<id>)
      // follow the new address too.
      document.dispatchEvent(new Event("safely:address-changed"));
    } finally {
      dashboardFollowingAddress = false;
    }
  });
})();

// The small icons on the number cards (Vendors, Watching; dashboard.css .stat-ico).
const STAT_ICONS: Record<string, string> = {
  clock:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  review:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h3"/></svg>',
  ok: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>',
  high: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9L1.8 18a2 2 0 001.7 3h17a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z"/></svg>',
  eye: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  bell: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8a6 6 0 0112 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10 21a2 2 0 004 0"/></svg>',
  calendar:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/></svg>',
};

// An empty page: the mascot, a short title, one line (dashboard.css .empty).
function emptyBlock(title: string, text: string): string {
  const esc = (x: string) =>
    String(x).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  return (
    '<div class="ck-card"><div class="empty"><img src="/images/mascot.svg" alt="" width="92" height="92" decoding="async" />' +
    '<div><div class="empty-title">' +
    esc(title) +
    '</div><p class="empty-text">' +
    esc(text) +
    "</p></div></div></div>"
  );
}
