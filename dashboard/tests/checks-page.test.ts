import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { loadScripts, global } from "./load-script";

// The Checks page (ts/history.ts, 31 Dec): tick boxes on each row, the
// black bar to archive or delete, the All / Archived tabs, the sort,
// the counts in the filter pills and the round refresh button.

const PAGE =
  '<button type="button" class="ref-btn" data-page-refresh="checks" title="Refresh"></button>' +
  '<span id="ck-n-all"></span><span id="ck-n-high"></span><span id="ck-n-caution"></span><span id="ck-n-low"></span>' +
  '<div class="vd-tabs-row ck-tabs-row"><div class="vd-tabs">' +
  '<button type="button" class="vd-tab is-on" data-check-tab="active">All <span id="ck-tab-n"></span></button>' +
  '<button type="button" class="vd-tab" data-check-tab="archived">Archived</button></div>' +
  '<select id="check-sort"><option value="newest">Newest first</option><option value="risk">Highest risk first</option></select></div>' +
  '<div id="check-bulk" hidden><span id="check-bulk-count"></span>' +
  '<button type="button" id="check-archive">Archive</button><button type="button" id="check-delete">Delete</button>' +
  '<button type="button" id="check-unpick">Cancel</button>' +
  '<div id="check-delete-confirm" hidden><button type="button" id="check-delete-yes">Delete for good</button>' +
  '<button type="button" id="check-delete-no">Cancel</button></div></div>' +
  '<table><colgroup id="history-cols"><col id="col-pick" /><col id="col-seller" /></colgroup>' +
  '<thead><tr><th class="ck-pick"><input type="checkbox" id="check-pick-all" /></th><th>Seller</th></tr></thead>' +
  '<tbody id="history-rows"></tbody></table>';

// Rows as the server draws them (backend templates/history_rows.html),
// newest first.
const row = (id: string, risk: string, score: number) =>
  '<tr class="history-row" data-id="' + id + '" data-risk="' + risk + '"><td><span class="ck-ring">' + score + "</span></td></tr>";
const ROWS = row("a", "low", 12) + row("b", "high", 80) + row("c", "caution", 45);

let fetchMock: ReturnType<typeof vi.fn>;
let serverRows = ROWS;

function drawRows(html: string): void {
  (document.getElementById("history-rows") as HTMLElement).innerHTML = html;
  global("addCheckPicks")();
  global("renderStats")();
}

const ids = () => Array.from(document.querySelectorAll<HTMLElement>("#history-rows tr[data-id]")).map((r) => r.dataset.id);
const box = (id: string) => document.querySelector('input[data-check-pick="' + id + '"]') as HTMLInputElement;
const tick = (id: string) => {
  box(id).checked = true;
  box(id).dispatchEvent(new Event("change", { bubbles: true }));
};
const click = (sel: string) => (document.querySelector(sel) as HTMLElement).click();
const settle = async () => {
  for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0));
};
const toasts = () => Array.from(document.querySelectorAll(".safely-toast")).map((el) => el.textContent);

beforeAll(async () => {
  await loadScripts(["ts/i18n.ts", "ts/shared.ts", "ts/history.ts"]);
  document.body.innerHTML = PAGE;
  // The page's own start-up (history.ts listens for it).
  document.dispatchEvent(new Event("DOMContentLoaded"));
  // jsdom draws nothing, so nothing has a size; a row counts as shown
  // unless it is hidden by its style (search / risk filter).
  Element.prototype.getClientRects = function (this: HTMLElement) {
    return (this.style && this.style.display === "none" ? [] : [{}]) as any;
  };
});

beforeEach(() => {
  document.querySelectorAll(".safely-toast").forEach((el) => el.remove());
  // A refresh stays "busy" for a moment after it ends.
  document.querySelectorAll(".ref-btn").forEach((el) => el.classList.remove("is-busy"));
  (window as any).safelyHistoryWho = "me";
  (window as any).safelyAuth = { authHeader: () => ({ Authorization: "Bearer t" }) };
  fetchMock = vi.fn().mockResolvedValue({ ok: true });
  (globalThis as any).fetch = fetchMock;
  serverRows = ROWS;
  (window as any).htmx = {
    ajax: vi.fn(async (_m: string, _url: string, _o: unknown) => drawRows(serverRows)),
  };
  // Back to the first tab with nothing ticked.
  const active = document.querySelector('[data-check-tab="active"]') as HTMLElement;
  if (!active.classList.contains("is-on")) active.click();
  drawRows(ROWS);
});

describe("tick boxes", () => {
  it("each row gets a tick box; a message row is widened by one column", () => {
    drawRows(ROWS + '<tr><td colspan="6">No more checks</td></tr>');
    expect(document.querySelectorAll("#history-rows input[data-check-pick]")).toHaveLength(3);
    expect((document.querySelector("#history-rows td[colspan]") as HTMLTableCellElement).colSpan).toBe(7);
    expect((document.getElementById("col-pick") as HTMLElement).style.width).toBe("52px");
  });

  it("a teammate's checks have no tick boxes: they are theirs", () => {
    (window as any).safelyHistoryWho = "team";
    drawRows(ROWS);
    // The cells stay (the columns line up); the table class hides them.
    expect(document.querySelector("table")!.classList.contains("ck-no-pick")).toBe(true);
    expect((document.getElementById("col-pick") as HTMLElement).style.width).toBe("0px");
    expect(document.querySelector(".ck-tabs-row")!.classList.contains("ck-no-archive")).toBe(true);
  });

  it("ticking shows the black bar with the count; Cancel clears it", () => {
    const bar = document.getElementById("check-bulk") as HTMLElement;
    expect(bar.hidden).toBe(true);
    tick("a");
    tick("b");
    expect(bar.hidden).toBe(false);
    expect(document.getElementById("check-bulk-count")!.textContent).toBe("2 selected");
    expect(document.querySelector('tr[data-id="a"]')!.classList.contains("is-picked")).toBe(true);
    click("#check-unpick");
    expect(bar.hidden).toBe(true);
    expect(box("a").checked).toBe(false);
  });

  it("Select all ticks only the rows shown now", () => {
    (document.querySelector('tr[data-id="c"]') as HTMLElement).style.display = "none";
    const all = document.getElementById("check-pick-all") as HTMLInputElement;
    all.checked = true;
    all.dispatchEvent(new Event("change"));
    expect(box("a").checked).toBe(true);
    expect(box("b").checked).toBe(true);
    expect(box("c").checked).toBe(false);
    expect(document.getElementById("check-bulk-count")!.textContent).toBe("2 selected");
  });
});

describe("counts and sort", () => {
  it("the filter pills and the All tab show how many checks there are", () => {
    expect(document.getElementById("ck-n-all")!.textContent).toBe("3");
    expect(document.getElementById("ck-n-high")!.textContent).toBe("1");
    expect(document.getElementById("ck-n-caution")!.textContent).toBe("1");
    expect(document.getElementById("ck-n-low")!.textContent).toBe("1");
    expect(document.getElementById("ck-tab-n")!.textContent).toBe("3");
  });

  it("Highest risk first, then back to newest first (the server's order)", () => {
    const sort = document.getElementById("check-sort") as HTMLSelectElement;
    sort.value = "risk";
    sort.dispatchEvent(new Event("change"));
    expect(ids()).toEqual(["b", "c", "a"]);
    sort.value = "newest";
    sort.dispatchEvent(new Event("change"));
    expect(ids()).toEqual(["a", "b", "c"]);
  });
});

describe("delete", () => {
  it("asks first, then deletes each ticked check on the server and takes its row away", async () => {
    tick("a");
    tick("c");
    click("#check-delete");
    expect((document.getElementById("check-delete-confirm") as HTMLElement).hidden).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
    click("#check-delete-yes");
    await settle();
    expect(fetchMock.mock.calls.map((c) => [c[0], c[1].method])).toEqual([
      ["/api/v1/history/a", "DELETE"],
      ["/api/v1/history/c", "DELETE"],
    ]);
    expect(ids()).toEqual(["b"]);
    expect(toasts()).toContain("Deleted.");
    expect((document.getElementById("check-bulk") as HTMLElement).hidden).toBe(true);
  });

  it("keeps a row the server refused and says so", async () => {
    fetchMock.mockImplementation(async (url: string) => ({ ok: !url.endsWith("/b") }));
    tick("a");
    tick("b");
    click("#check-delete");
    click("#check-delete-yes");
    await settle();
    expect(ids()).toEqual(["b", "c"]);
    expect(toasts()).toContain("Some could not be deleted. Please try again.");
  });
});

describe("archive", () => {
  it("archives the ticked checks in one call and takes them out of the list", async () => {
    tick("b");
    click("#check-archive");
    await settle();
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/v1/history/archive");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({ ids: ["b"], archive: true });
    expect(ids()).toEqual(["a", "c"]);
    expect(toasts()).toContain("Archived.");
  });

  it("the Archived tab asks for the archived checks, and brings them back", async () => {
    click('[data-check-tab="archived"]');
    await settle();
    expect((window as any).htmx.ajax.mock.calls[0][1]).toBe("/api/v1/history/html?archived=1");
    expect(document.getElementById("check-archive")!.textContent).toBe("Bring back to the list");
    tick("a");
    click("#check-archive");
    await settle();
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ ids: ["a"], archive: false });
    expect(toasts()).toContain("Back in the list.");
  });
});

describe("refresh", () => {
  it("asks for the rows again, and says so when nothing is new", async () => {
    click('[data-page-refresh="checks"]');
    await settle();
    expect((window as any).htmx.ajax).toHaveBeenCalledWith("GET", "/api/v1/history/html", expect.anything());
    expect(toasts()).toContain("Nothing new yet.");
  });

  it("shows a new check without a message", async () => {
    serverRows = row("new", "high", 90) + ROWS;
    click('[data-page-refresh="checks"]');
    await settle();
    expect(ids()[0]).toBe("new");
    expect(toasts()).not.toContain("Nothing new yet.");
  });
});

describe("the page itself (index.html)", () => {
  it("Checks, Scam reports and both Watching pages have the round refresh button", async () => {
    const { readText } = await import("./load-script");
    const page = await readText("index.html");
    for (const p of ["checks", "reports", "watch", "watch-merchants"]) {
      expect(page, p).toMatch(new RegExp('class="[^"]*ref-btn[^"]*"[^>]*data-page-refresh="' + p + '"|data-page-refresh="' + p + '"[^>]*class="[^"]*ref-btn'));
    }
  });

  it("every dashboard script and style has the same ?v= tag, so a change is never stuck in the cache", async () => {
    const { readText } = await import("./load-script");
    const page = await readText("index.html");
    const tags = new Set(
      [...page.matchAll(/\/dashboard\/(?:css\/[\w-]+\.css|js\/(?!htmx)[\w-]+\.js)\?v=([\w.]+)/g)].map((m) => m[1]),
    );
    expect(tags.size).toBe(1);
  });
});
