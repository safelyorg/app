import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { fakeChrome } from "./setup-chrome";
import { installSharedGlobals, mountFakePanel, runScript, showResult, signal, supplierData, tab } from "./tab-helpers";

// The one result screen (30–31 Dec design, core/view.ts + tabs/risk.ts):
// the sheet's tabs, the "Before you pay" checklist the buyer can tick,
// the Full report link, the score on the button, and the mascot.

const SCAN_ID = "123e4567-e89b-42d3-a456-426614174000";
let stored: Record<string, any> = {};

beforeAll(async () => {
  installSharedGlobals();
  (fakeChrome.storage.local as any).set = vi.fn((obj: Record<string, any>) => Object.assign(stored, obj));
  mountFakePanel(["risk"]);
  (window as any).__safelyData = supplierData();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  await runScript("../ts/tabs/risk");
  await runScript("../ts/tabs/intelligence");
  await new Promise((resolve) => setTimeout(resolve, 0));
});

beforeEach(() => {
  stored = {};
  (window as any).__safelyAPI = { SITE_BASE: "https://safely.sh", submitReport: vi.fn(), submitOutcome: vi.fn() };
});

const risk = () => tab("risk");
const pane = (id: string) => risk().querySelector('[data-safely-pane-id="' + id + '"]') as HTMLElement;
const B2B = signal("Company profile completeness", "Complete", "good");

describe("the sheet under the answer", () => {
  it("has Why, Before you pay and Full report; Why is open first", () => {
    showResult(supplierData({ analysisId: SCAN_ID, signals: [B2B] }));
    const tabs = Array.from(risk().querySelectorAll(".safely-seg-btn")).map((b) => b.textContent);
    expect(tabs).toEqual(["Why", "Before you pay", "Full report"]);
    expect(pane("why").classList.contains("safely-on")).toBe(true);
    expect(pane("pay").classList.contains("safely-on")).toBe(false);
  });

  it("a tab click shows its part and hides the other", () => {
    showResult(supplierData({ analysisId: SCAN_ID, signals: [B2B] }));
    (risk().querySelector('[data-safely-pane="pay"]') as HTMLElement).click();
    expect(pane("pay").classList.contains("safely-on")).toBe(true);
    expect(pane("why").classList.contains("safely-on")).toBe(false);
    expect(risk().querySelector('[data-safely-pane="pay"]')!.classList.contains("safely-on")).toBe(true);
  });

  it("Full report opens this scan's own page on the dashboard", () => {
    const open = vi.fn();
    (window as any).open = open;
    showResult(supplierData({ analysisId: SCAN_ID, signals: [B2B] }));
    (risk().querySelector(".safely-seg-link") as HTMLElement).click();
    expect(open).toHaveBeenCalledWith("https://safely.sh/dashboard/thomasnet/" + SCAN_ID, "_blank", "noopener");
  });

  it("without a real scan id the link goes to the dashboard", () => {
    showResult(supplierData({ analysisId: "not-a-scan", signals: [B2B] }));
    expect(risk().querySelector(".safely-seg-link")!.getAttribute("data-safely-url")).toBe("https://safely.sh/dashboard/");
  });
});

describe("Before you pay: a checklist to tick", () => {
  const rows = () => Array.from(pane("pay").querySelectorAll<HTMLElement>("[data-safely-check]"));
  const count = () => pane("pay").querySelector(".safely-check-count")?.textContent;

  it("lists the supplier steps, 3 first and the rest under Show all", () => {
    showResult(supplierData({ analysisId: SCAN_ID, signals: [B2B] }));
    const steps = (window as any).__safelyPaySteps() as string[];
    expect(rows().map((r) => r.textContent)).toEqual(steps);
    expect(rows()[0].textContent).toBe("Keep everything on the platform");
    expect(rows().filter((r) => r.classList.contains("safely-extra"))).toHaveLength(steps.length - 3);
    expect(pane("pay").querySelector("[data-safely-more]")?.textContent).toBe("Show all " + steps.length);
  });

  it("a tick is shown, counted and kept on this computer for this result", () => {
    showResult(supplierData({ analysisId: SCAN_ID, signals: [B2B] }));
    const total = rows().length;
    rows()[1].click();
    expect(rows()[1].classList.contains("safely-ticked")).toBe(true);
    expect(count()).toBe("1 of " + total + " done · tick as you go");
    expect(stored.safely_ticks[SCAN_ID]).toEqual([1]);
    // drawn again (a language change): still ticked
    window.dispatchEvent(new CustomEvent("safely-lang-changed"));
    expect(rows()[1].classList.contains("safely-ticked")).toBe(true);
    // a second click takes it off
    rows()[1].click();
    expect(rows()[1].classList.contains("safely-ticked")).toBe(false);
    expect(count()).toBe("0 of " + total + " done · tick as you go");
  });

  it("another result starts with no ticks", () => {
    showResult(supplierData({ analysisId: SCAN_ID, signals: [B2B] }));
    rows()[0].click();
    showResult(supplierData({ analysisId: "223e4567-e89b-42d3-a456-426614174000", signals: [B2B] }));
    expect(rows().some((r) => r.classList.contains("safely-ticked"))).toBe(false);
  });
});

describe("small parts of the new look", () => {
  it("the score on the button has the level's colour", () => {
    const view = (window as any).__safelyView;
    const html = view.toolbarScore(72, "high");
    const el = document.createElement("div");
    el.innerHTML = html;
    expect(el.textContent).toBe("72");
    expect((el.querySelector("i") as HTMLElement).style.background).not.toBe("");
    expect(view.toolbarScore(10, "low")).not.toBe(html.replace("72", "10"));
  });

  it("the mascot peeks over the panel once, however often it is attached", () => {
    document.body.insertAdjacentHTML("beforeend", '<div id="mroot"><div id="mpanel"></div></div>');
    const root = document.getElementById("mroot") as HTMLElement;
    const panel = document.getElementById("mpanel") as HTMLElement;
    const view = (window as any).__safelyView;
    view.attachMascot(root, panel);
    view.attachMascot(root, panel);
    expect(root.querySelectorAll(".safely-peek")).toHaveLength(1);
    expect(root.querySelector(".safely-peek svg")).not.toBeNull();
    root.remove();
  });

  it("the report sheet shows the angry mascot", () => {
    showResult(supplierData({ analysisId: SCAN_ID, signals: [B2B] }));
    (risk().querySelector("#safely-report-open") as HTMLElement).click();
    const sheet = document.getElementById("safely-report-sheet") as HTMLElement;
    expect(sheet.querySelector(".safely-sheet-mascot svg")).not.toBeNull();
    sheet.remove();
  });

  it("the waiting screen has the mascot and one part per step", () => {
    const view = (window as any).__safelyView;
    const el = document.createElement("div");
    el.innerHTML = view.loading({ lead: "Checking", name: "this supplier", sub: "", steps: ["A", "B", "C"], hint: "", of: "{a} of {t}" });
    expect(el.querySelector(".safely-load-mascot svg")).not.toBeNull();
    expect(el.querySelectorAll("[data-safely-load-step]")).toHaveLength(3);
    view.loadingStep(el, 2);
    expect(el.querySelector(".safely-load-now-text")?.textContent).toBe("C");
    expect(el.querySelectorAll(".safely-done")).toHaveLength(2);
  });
});
