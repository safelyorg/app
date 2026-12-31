import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { loadScripts, readText } from "./load-script";

// The simple Home (ts/home.ts, 31 Dec): one summary card, the sellers
// that need a look, and two small cards (Watching, forms). Runs on the
// real index.html with the server answers mocked.

const daysAgo = (n: number) => new Date(Date.now() - n * 86400000).toISOString();
const check = (id: string, risk: string, score: number, days: number, over: Record<string, unknown> = {}) => ({
  id,
  created_at: daysAgo(days),
  risk_level: risk,
  risk_score: score,
  listing_title: "Steel pipes",
  platform: "alibaba",
  seller_name: "Seller " + id,
  ...over,
});

// What the server answers, changed by each test.
let answers: Record<string, any> = {};
const fetchMock = vi.fn(async (url: string) => {
  const path = url.replace("/api/v1", "");
  const body = answers[path];
  if (body === undefined) return { ok: false, status: 500, json: async () => ({}) };
  return { ok: true, status: 200, json: async () => body };
});

const text = (id: string) => (document.getElementById(id)?.textContent || "").replace(/\s+/g, " ").trim();
const home = () => document.getElementById("view-home") as HTMLInputElement;

// Opens Home again (as a click in the menu would) and waits until it
// has drawn the side cards.
async function openHome(): Promise<void> {
  const side = document.getElementById("hm-side") as HTMLElement;
  side.innerHTML = "";
  home().checked = true;
  home().dispatchEvent(new Event("change", { bubbles: true }));
  for (let i = 0; i < 50 && !side.innerHTML; i++) await new Promise((r) => setTimeout(r, 5));
}

beforeAll(async () => {
  const page = await readText("index.html");
  const body = (page.match(/<body[^>]*>([\s\S]*)<\/body>/) || ["", ""])[1].replace(/<script[\s\S]*?<\/script>/g, "");
  document.body.innerHTML = body;
  (globalThis as any).fetch = fetchMock;
  (window as any).safelyAuth = { getToken: () => "t", authHeader: () => ({ Authorization: "Bearer t" }), logout: vi.fn() };
  (window as any).openDetail = vi.fn();
  (window as any).closeDetailPanel = vi.fn();
  (window as any).setNavBadge = vi.fn(); // init.ts: the number in the menu
  (window as any).scrollTo = vi.fn();
  // shared.ts gives API_BASE and t(); home.ts starts at once (the page
  // has loaded) and draws Home, which is the page shown.
  answers = { "/history": { history: [] } };
  await loadScripts(["ts/shared.ts", "ts/home.ts"]);
});

beforeEach(() => {
  document.body.dataset.checksFor = "suppliers";
  answers = {
    "/history": {
      history: [
        check("a", "high", 82, 1),
        check("b", "caution", 48, 2),
        check("c", "low", 10, 3),
        check("d", "low", 12, 4),
        check("old", "high", 90, 60), // older than 30 days: not in the summary
      ],
    },
    "/watch?page=supplier": { paid: true, count: 2, items: [{ status: "changed" }, { status: "same" }] },
    "/vendors?kind=vendor": { paid: true, items: [{ status: "ready" }, { status: "invited" }, { status: "canceled" }] },
  };
});

describe("simple Home", () => {
  it("shows the simple Home and hides the old one", async () => {
    await openHome();
    expect((document.getElementById("hm-simple") as HTMLElement).hidden).toBe(false);
    const classic = document.getElementById("hm-classic") as HTMLElement | null;
    if (classic) expect(classic.hidden).toBe(true);
  });

  it("the summary counts the last 30 days: checks, how many need a look, and the stickers", async () => {
    await openHome();
    expect(text("hm-sum-line")).toBe("4 checks. 2 need a look before you pay.");
    expect(text("hm-stickers")).toContain("2 safe");
    expect(text("hm-stickers")).toContain("1 caution");
    expect(text("hm-stickers")).toContain("1 high risk");
  });

  it("merchants: 'before you approve'", async () => {
    document.body.dataset.checksFor = "merchants";
    answers["/watch?page=merchant"] = { paid: true, count: 0, items: [] };
    answers["/vendors?kind=merchant"] = { paid: true, items: [] };
    await openHome();
    expect(text("hm-sum-line")).toContain("before you approve.");
  });

  it("says so when there are no checks, and when nothing needs a look", async () => {
    answers["/history"] = { history: [] };
    await openHome();
    expect(text("hm-sum-line")).toBe("No checks yet. Open a supplier page with the extension.");
    answers["/history"] = { history: [check("c", "low", 10, 1)] };
    await openHome();
    expect(text("hm-sum-line")).toBe("1 check. Nothing needs a look.");
  });

  it("Needs a look: high and caution only, newest first, at most 3, and a click opens the check", async () => {
    answers["/history"].history.push(check("e", "caution", 40, 0.5), check("f", "high", 70, 5));
    await openHome();
    const rows = Array.from(document.querySelectorAll<HTMLElement>("#hm-review [data-hm-check]"));
    expect(rows.map((r) => r.dataset.hmCheck)).toEqual(["e", "a", "b"]);
    expect(rows[1].textContent).toContain("Seller a");
    expect(rows[1].textContent).toContain("Alibaba");
    rows[1].click();
    expect((window as any).openDetail).toHaveBeenCalledWith("a");
  });

  it("Needs a look is calm when no seller is risky", async () => {
    answers["/history"] = { history: [check("c", "low", 10, 1)] };
    await openHome();
    expect(text("hm-review")).toContain("No risky sellers in your checks.");
  });

  it("a seller's name is escaped", async () => {
    answers["/history"] = { history: [check("x", "high", 80, 1, { seller_name: "<img src=x onerror=alert(1)>" })] };
    await openHome();
    expect(document.querySelector("#hm-review img[src='x']")).toBeNull();
    expect(text("hm-review")).toContain("<img src=x");
  });

  it("the small cards: how many are watched and changed, and the open forms", async () => {
    await openHome();
    const side = text("hm-side");
    expect(side).toContain("Watching 2 suppliers");
    expect(side).toContain("1 changed");
    expect(side).toContain("Vendor forms");
    expect(side).toContain("1 ready to review · 1 waiting for answers");
  });

  it("Free plan: the small cards say what the Team plan adds", async () => {
    answers["/watch?page=supplier"] = { paid: false };
    answers["/vendors?kind=vendor"] = { paid: false };
    await openHome();
    const side = text("hm-side");
    expect(side).toContain("On the Team plan, Safely watches them for you.");
    expect(side).toContain("On the Team plan, Safely checks vendors before you pay.");
  });

  it("no setup chosen yet: no small cards, only where Safely checks", async () => {
    document.body.dataset.checksFor = "none";
    await openHome();
    expect(document.querySelectorAll("#hm-side .hm-mini")).toHaveLength(0);
    expect(text("hm-side")).toContain("Alibaba, Made-in-China");
  });

  it("a small card opens its page", async () => {
    await openHome();
    const watch = document.getElementById("view-watch") as HTMLInputElement;
    (document.querySelector('#hm-side [data-hm-page="view-watch"]') as HTMLElement).click();
    expect(watch.checked).toBe(true);
  });

  it("when the setup changes to merchants, Home is drawn again for merchants", async () => {
    answers["/watch?page=merchant"] = { paid: true, count: 5, items: [] };
    answers["/vendors?kind=merchant"] = { paid: true, items: [] };
    await openHome();
    document.body.dataset.checksFor = "merchants";
    for (let i = 0; i < 50 && !text("hm-side").includes("merchants"); i++) await new Promise((r) => setTimeout(r, 5));
    expect(text("hm-side")).toContain("Watching 5 merchants");
    expect(text("hm-side")).toContain("Merchant forms");
  });
});
