import { describe, it, expect, vi, beforeAll } from "vitest";
import {
  installSharedGlobals,
  mountFakePanel,
  runScript,
  showResult,
  signal,
  supplierData,
  tab,
} from "./tab-helpers";

// The Free plan (backend services/features/results.rs): the result
// shows the score and the top reasons with a "See what to do next"
// card; no "Before you pay" steps and no details. Paid plans see the
// steps, and the details (tabs/intelligence.ts) can be drawn.

beforeAll(async () => {
  installSharedGlobals();
  mountFakePanel(["risk", "intelligence"]);
  (window as any).__safelyData = supplierData();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  await runScript("../ts/tabs/risk");
  await runScript("../ts/tabs/intelligence");
  await new Promise((resolve) => setTimeout(resolve, 0));
});

function result(fullResult: boolean) {
  return supplierData({
    riskScore: 72,
    fullResult,
    signals: [
      signal("Price analysis", "Suspiciously low", "bad"),
      signal("Account age", fullResult ? "About 23 years" : "", "good"),
      signal("Sanctions lists", fullResult ? "Not on the lists" : "", "good"),
    ],
  } as any);
}

const dialNumber = () => tab("risk").querySelector(".safely-dial-num b")?.textContent;
const details = () => ((window as any).__safelyDetailsHtml ? (window as any).__safelyDetailsHtml() : "");

describe("Free plan", () => {
  it("shows the score, the top reasons and a See what to do next card", () => {
    showResult(result(false));
    const risk = tab("risk");
    expect(dialNumber()).toBe("72");
    expect(risk.textContent).toContain("Price analysis");
    expect(risk.querySelector(".safely-lock")?.textContent).toContain("See what to do next");
    expect(risk.querySelector("[data-safely-unlock]")).not.toBeNull();
  });

  it("has no Before you pay steps and no details", () => {
    showResult(result(false));
    expect(tab("risk").querySelector('[data-safely-pane-id="pay"]')).toBeNull();
    expect(details()).toBe("");
  });

  it("See plans opens the plans once", () => {
    const open = vi.fn();
    (window as any).open = open;
    (window as any).__safelyAPI = { SITE_BASE: "https://safely.sh" };
    showResult(result(false));
    (tab("risk").querySelector("[data-safely-unlock]") as HTMLElement).click();
    expect(open).toHaveBeenCalledTimes(1);
    expect(open.mock.calls[0][0]).toBe("https://safely.sh/dashboard/?manage_billing=1");
  });
});

describe("Paid plans", () => {
  it("show everything, without the lock", () => {
    showResult(result(true));
    expect(tab("risk").querySelector(".safely-lock")).toBeNull();
    expect(tab("risk").querySelector('[data-safely-pane-id="pay"]')).not.toBeNull();
    expect(details()).toContain("Sanctions lists");
  });
});
