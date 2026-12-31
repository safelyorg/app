import { describe, it, expect, beforeAll } from "vitest";
import {
  installSharedGlobals,
  mountFakePanel,
  runScript,
  showResult,
  signal,
  supplierData,
  tab,
  detailsArea,
} from "./tab-helpers";

// These tests load the real tabs/intelligence.ts (the "Details" tab)
// and check what it draws.

beforeAll(async () => {
  installSharedGlobals();
  mountFakePanel(["intelligence"]);
  (window as any).__safelyData = supplierData();
  await runScript("../ts/tabs/intelligence");
});

const details = () => detailsArea();
const text = () => details().textContent || "";

// A section's list: under a heading ("Before you pay"), or inside a
// group that opens and closes ("Needs a look", "Online presence").
function section(heading: string): HTMLElement {
  const h = Array.from(details().querySelectorAll(".safely-heading")).find(
    (el) => el.textContent === heading,
  );
  if (h) return h.nextElementSibling as HTMLElement;
  const f = group(heading);
  if (!f) throw new Error("no section " + heading);
  return f.querySelector(".safely-fold-body > .safely-rows") as HTMLElement;
}

// The group itself, and the number or words on its closed line.
function group(title: string): HTMLElement | null {
  const t = Array.from(details().querySelectorAll(".safely-fold-title")).find((el) => el.textContent === title);
  return t ? (t.closest(".safely-fold") as HTMLElement) : null;
}
const groupValue = (title: string) => group(title)?.querySelector(".safely-fold-value")?.textContent;

// A B2B scan: these labels only come from the supplier checks.
const B2B = signal("Company profile completeness", "Complete", "good");

describe("Details tab - counts and lists", () => {
  it("counts what needs a look and what looks fine", () => {
    showResult(
      supplierData({
        signals: [
          signal("Phone", "Missing", "caution"),
          signal("Website", "Not found", "bad"),
          signal("Account age", "10 years", "good"),
        ],
      }),
    );
    // "All 3 checks", then "Needs a look · 2" (open) and "Looks fine · 1".
    expect(text()).toContain("All 3 checks");
    expect(groupValue("Needs a look")).toBe("2");
    expect(group("Needs a look")?.classList.contains("safely-open")).toBe(true);
    expect(groupValue("Looks fine")).toBe("1");
    expect(group("Looks fine")?.classList.contains("safely-open")).toBe(false);
  });

  it("puts problems under 'Needs a look' with a ! mark", () => {
    showResult(supplierData({ signals: [signal("Phone", "Missing", "caution")] }));
    const rows = section("Needs a look").querySelectorAll(".safely-row");
    expect(rows).toHaveLength(1);
    expect(rows[0].querySelector(".safely-mark-flag")?.textContent).toBe("!");
  });

  it("keeps the fine checks in their own closed group", () => {
    showResult(
      supplierData({
        signals: ["A", "B", "C", "D", "E"].map((l) => signal(l, "ok", "good")),
      }),
    );
    const list = section("Looks fine");
    expect(list.querySelectorAll(".safely-row")).toHaveLength(5);
    expect(groupValue("Looks fine")).toBe("5");
    // The whole group opens at once: no "Show more" inside it.
    expect(list.querySelector("[data-safely-more]")).toBeNull();
    expect(group("Looks fine")?.classList.contains("safely-open")).toBe(false);
  });

  it("puts notes in their own group, with an 'i' mark, not under 'Looks fine'", () => {
    showResult(supplierData({ signals: [signal("Founded", "Not provided", "info")] }));
    expect(group("Looks fine")).toBeNull();
    const row = section("Notes").querySelector(".safely-row") as HTMLElement;
    expect(row.querySelector(".safely-mark-ok")?.textContent).toBe("i");
  });

  it("draws the supplier's checklist with a tick for each detail given and a cross for each missing", () => {
    showResult(
      supplierData({
        signals: [
          signal(
            "Company profile completeness",
            "Partial",
            "caution",
            "Some details are missing.###CHECKLIST###Founded|true;Employees|false",
          ),
        ],
      }),
    );
    const items = details().querySelectorAll("li");
    expect(items).toHaveLength(2);
    expect(items[0].className).toBe("safely-has");
    expect(items[0].querySelector("svg")).not.toBeNull();
    expect(items[1].className).toBe("safely-missing");
    expect(text()).toContain("Some details are missing.");
    expect(text()).not.toContain("###CHECKLIST###");
  });

  it("escapes HTML in check names and reasons", () => {
    showResult(
      supplierData({ signals: [signal("<img src=x onerror=alert(1)>", "v", "good", "<b>x</b>")] }),
    );
    expect(details().querySelector("img")).toBeNull();
    expect(details().querySelector("b:not(.safely-count b)")).toBeNull();
  });
});

describe("Details tab - online presence", () => {
  const found = (platform: string, urls: string[]) => ({
    platform,
    variant_searched: "Palmer Holland",
    found: urls.length > 0,
    candidates: urls.map((url) => ({ platform, title: url, url })),
  });

  // The details are drawn when the scan has checks (a B2B check here).
  it("is hidden when nothing was searched", () => {
    showResult(supplierData());
    expect(text()).not.toContain("Online presence");
  });

  it("shows one row per platform with its link count, in a fixed order", () => {
    showResult(
      supplierData({
        signals: [B2B],
        socialCandidates: [
          found("LinkedIn", ["https://linkedin.com/a"]),
          found("Facebook", ["https://facebook.com/a", "https://facebook.com/b"]),
        ],
      }),
    );
    const rows = section("Online presence").querySelectorAll(".safely-row");
    expect(rows[0].textContent).toContain("Facebook");
    expect(rows[0].textContent).toContain("2 links");
    expect(rows[1].textContent).toContain("LinkedIn");
    expect(rows[1].textContent).toContain("1 link");
  });

  it("counts the same link found under two names only once", () => {
    showResult(
      supplierData({
        signals: [B2B],
        socialCandidates: [
          found("Facebook", ["https://facebook.com/a"]),
          found("Facebook", ["https://facebook.com/a"]),
        ],
      }),
    );
    expect(details().querySelectorAll('a[href="https://facebook.com/a"]')).toHaveLength(1);
    expect(text()).toContain("1 link");
  });

  it("opens links in a new tab", () => {
    showResult(supplierData({ signals: [B2B], socialCandidates: [found("Facebook", ["https://facebook.com/a"])] }));
    const link = details().querySelector("a.safely-link-out") as HTMLAnchorElement;
    expect(link.target).toBe("_blank");
    expect(link.rel).toContain("noopener");
  });

  it("shows 3 platforms and hides the rest under 'Show more'", () => {
    showResult(
      supplierData({
        signals: [B2B],
        socialCandidates: ["Facebook", "LinkedIn", "TikTok", "Instagram"].map((p) =>
          found(p, ["https://" + p.toLowerCase() + ".com/a"]),
        ),
      }),
    );
    const list = section("Online presence");
    expect(list.querySelectorAll(".safely-row.safely-extra")).toHaveLength(1);
    expect(list.querySelector("[data-safely-more]")?.textContent).toBe("Show 1 more");
  });

  it("lists every platform with nothing found on one line, always shown", () => {
    showResult(
      supplierData({
        signals: [B2B],
        socialCandidates: [
          found("Facebook", ["https://facebook.com/a"]),
          found("Reddit", []),
          found("Trustpilot", []),
        ],
      }),
    );
    const list = section("Online presence");
    const none = list.querySelector(".safely-mark-none")?.closest(".safely-row") as HTMLElement;
    expect(none.textContent).toBe("Not found on Reddit, Trustpilot");
    expect(none.classList.contains("safely-extra")).toBe(false);
  });
});

describe("Details tab - Before you pay", () => {
  const steps = () =>
    Array.from(section("Before you pay").querySelectorAll(".safely-row-title")).map(
      (el) => el.textContent,
    );

  it("shows the supplier steps on every scan, even without a supplier-only card", () => {
    showResult(supplierData({ signals: [signal("Phone", "Found", "good")] }));
    expect(steps()[0]).toBe("Keep everything on the platform");
    expect(steps()).not.toContain("Check IMEI on delivery");
  });

  it("shows the supplier steps on a B2B scan, 3 first and the rest under 'Show more'", () => {
    showResult(supplierData({ signals: [B2B] }));
    expect(steps()).toHaveLength(8);
    expect(steps()[0]).toBe("Keep everything on the platform");
    expect(section("Before you pay").querySelector("[data-safely-more]")?.textContent).toBe(
      "Show 5 more",
    );
    // A call is never offered as proof.
    expect(steps()).not.toContain("Ask for a live video call");
    expect(steps()).toContain("A video call proves nothing");
  });

  it("puts the payment warning first when the supplier wants full payment up front", () => {
    showResult(
      supplierData({
        signals: [B2B, signal("Advance payment request", "Full prepayment", "caution")],
      }),
    );
    expect(steps()[0]).toBe("Don't pay everything before shipment");
  });

  it("warns about Western Union first for an untraceable payment method", () => {
    showResult(
      supplierData({
        signals: [B2B, signal("Advance payment request", "Untraceable payment", "caution")],
      }),
    );
    expect(steps()[0]).toBe("Do not pay by Western Union, MoneyGram or crypto");
  });

  it("puts the inspection step first for a commodity scam pattern", () => {
    showResult(
      supplierData({
        signals: [
          B2B,
          signal("Product range", "Commodity scam pattern", "caution"),
          signal("Advance payment request", "Full prepayment", "caution"),
        ],
      }),
    );
    expect(steps()[0]).toBe("Don't pay fees before an inspection");
    expect(steps()[1]).toBe("Don't pay everything before shipment");
  });

  it("keeps a ticked step ticked when the tab redraws, and clears it on a new scan", () => {
    showResult(supplierData({ signals: [B2B] }));
    const first = () => section("Before you pay").querySelector(".safely-row") as HTMLElement;

    // panel.ts flips the row first; the details only remember it.
    const row = first();
    row.classList.add("safely-ticked");
    (row.querySelector("[data-safely-tick]") as HTMLElement).click();

    // first() draws the details again, as a redraw does.
    window.dispatchEvent(new CustomEvent("safely-lang-changed"));
    expect(first().classList.contains("safely-ticked")).toBe(true);
    expect(first().querySelector("[data-safely-tick]")?.getAttribute("aria-checked")).toBe("true");

    // A new scan: tabs/risk.ts clears the ticks (__safelyClearTicks).
    (window as any).__safelyClearTicks();
    showResult(supplierData({ analysisId: "analysis-2", signals: [B2B] }));
    expect(first().classList.contains("safely-ticked")).toBe(false);
  });
});
