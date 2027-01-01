import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import {
  installSharedGlobals,
  mountFakePanel,
  runScript,
  showResult,
  signal,
  supplierData,
  tab,
} from "./tab-helpers";

// These tests load the real tabs/risk.ts and check what it draws.

beforeAll(async () => {
  installSharedGlobals();
  mountFakePanel(["risk"]);
  // state.ts sets this before the tabs load.
  (window as any).__safelyData = supplierData();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  await runScript("../ts/tabs/risk");
  await new Promise((resolve) => setTimeout(resolve, 0));
});

beforeEach(() => {
  (window as any).__safelyAPI = {
    submitReport: vi.fn(),
    submitOutcome: vi.fn(),
  };
  (window as any).alert = vi.fn();
  document.getElementById("safely-report-sheet")?.remove();
});

afterEach(() => {
  vi.useRealTimers();
});

const risk = () => tab("risk");
const text = () => risk().textContent || "";
// The result screen (core/view.ts stage): the score in the dial, the
// level next to it, the sentence, and chips "1 fine · 1 warning".
const ringNumber = () => risk().querySelector(".safely-dial-num b")?.textContent;
const level = () => risk().querySelector(".safely-vd-level")?.textContent;
// The chip's words, without its small icon ("!").
const chips = () =>
  Array.from(risk().querySelectorAll(".safely-chip")).map((el) => {
    const copy = el.cloneNode(true) as HTMLElement;
    copy.querySelector("i")?.remove();
    return copy.textContent;
  });
// The reason cards under "Why" (everything that needs a look).
const cards = () => Array.from(risk().querySelectorAll(".safely-cards .safely-card")) as HTMLElement[];

describe("Risk tab - score card", () => {
  it("shows the score and Low risk with no warning signs", () => {
    showResult(
      supplierData({ riskScore: 12, signals: [signal("Account age", "About 11 years", "good")] }),
    );
    expect(ringNumber()).toBe("12");
    expect(level()).toBe("Low risk");
    expect(text()).toContain("No warning signs found.");
    expect(chips()).toEqual(["1 fine", "0 warnings", "0 serious"]);
  });

  it("counts and lists the outside records like the dashboard: found nothing = warning, not checked = note", () => {
    // tabs/intelligence.ts gives this rule in the extension.
    const records = ["Sanctions lists", "Canton Fair", "Company register (GLEIF)", "Website history"];
    (window as any).__safelyNeedsLook = (s: any) =>
      (s.type !== "good" && s.type !== "info") ||
      (s.type === "info" && records.indexOf(s.label) !== -1 && !/^not checked/i.test(s.value));
    try {
      showResult(
        supplierData({
          riskScore: 20,
          signals: [
            signal("Company register (GLEIF)", "Not in the register", "info"),
            signal("Phone", "Missing", "caution"),
            signal("Account age", "10 years", "good"),
            signal("Sanctions lists", "Not on the lists", "good"),
            signal("Canton Fair", "Claim not found", "caution"),
            signal("Website history", "Not checked", "info"),
          ],
        }),
      );
      // fine: Account age + Sanctions lists; warnings: Phone, Canton Fair, GLEIF.
      expect(chips()).toEqual(["2 fine", "3 warnings", "0 serious"]);
      const titles = cards().map((c) => c.querySelector("b")!.textContent);
      // real warnings first, then the record that only found nothing; no note.
      expect(titles).toEqual(["Phone", "Canton Fair", "Company register (GLEIF)"]);
      expect(text()).not.toContain("Website history");
    } finally {
      delete (window as any).__safelyNeedsLook;
    }
  });

  it("never says 'no warning signs' while a check needs a look", () => {
    showResult(
      supplierData({
        riskScore: 20,
        signals: [signal("Phone", "Missing", "caution"), signal("Account age", "10 years", "good")],
      }),
    );
    expect(text()).not.toContain("No warning signs found.");
    expect(text()).toContain("No serious warning signs.");
    expect(chips()).toEqual(["1 fine", "1 warning", "0 serious"]);
  });

  it("shows High risk and tells the buyer not to pay yet", () => {
    showResult(supplierData({ riskScore: 80 }));
    expect(level()).toBe("High risk");
    expect(text()).toContain("Don't pay this supplier yet.");
  });

  it("says 'Not enough information' when Safely could check too little", () => {
    showResult(
      supplierData({
        riskScore: 34,
        riskFactors: [{ name: "not_enough_information", severity: "soft", description: "x" }],
      }),
    );
    expect(level()).toBe("Not enough information");
    expect(text()).toContain("Check this supplier carefully yourself");
  });
});

describe("Risk tab - What we found", () => {
  it("lists every pattern and check that needs a look, the most serious first, and no fine checks", () => {
    showResult(
      supplierData({
        riskScore: 70,
        riskFactors: [
          { name: "thin_profile", severity: "soft", description: "Few details.", contributing_signals: [] },
          {
            name: "unsafe_payment",
            severity: "hard",
            description: "Wants Western Union.",
            contributing_signals: ["Advance payment request"],
          },
        ],
        signals: [
          signal("Account age", "10 years", "good", "Old company."),
          signal("Website", "Found", "good", "Has a site."),
          signal("Advance payment request", "Western Union", "bad", "Wants cash first."),
          signal("Phone", "Missing", "caution", "No phone given."),
          signal("Email", "Free email", "caution", "Gmail."),
          signal("Photos", "Copied", "bad", "Found elsewhere."),
        ],
      }),
    );
    const list = cards();
    const titles = list.map((c) => c.querySelector("b")!.textContent);
    // Patterns first. A pattern made from one check that is already listed
    // ("Advance payment request") is not shown twice: the check's own row
    // stays, marked Serious because the pattern is - like the dashboard.
    // Then the checks, serious before warning.
    expect(titles).toEqual(["Thin profile", "Advance payment request", "Photos", "Phone", "Email"]);
    expect(list[1].querySelector(".safely-tag-bad")).not.toBeNull();
    expect(list[2].querySelector(".safely-tag-bad")).not.toBeNull();
    expect(list[3].querySelector(".safely-tag-flag")).not.toBeNull();
    // The chips count the same serious checks.
    expect(chips()).toEqual(["2 fine", "2 warnings", "2 serious"]);
    // Fine checks are for the full report.
    expect(risk().querySelector(".safely-card-ok")).toBeNull();
    expect(text()).not.toContain("Account age");
    expect(text()).not.toContain("looks fine");
  });

  it("uses the flagged checks when there are no risk factors, and leaves out notes", () => {
    showResult(
      supplierData({
        signals: [
          signal("Account age", "10 years", "good"),
          signal("Phone", "Missing", "caution", "No phone given."),
          signal("Trade fair", "Not listed", "info", "Not on the list."),
        ],
      }),
    );
    const list = cards();
    expect(list).toHaveLength(1);
    expect(list[0].textContent).toContain("Phone");
    expect(list[0].querySelector(".safely-tag-flag")).not.toBeNull();
    expect(text()).not.toContain("Trade fair");
  });

  it("a check in a serious pattern is Serious in the card and in the count, shown once", () => {
    showResult(
      supplierData({
        riskScore: 100,
        riskFactors: [
          { name: "legitimacy", severity: "hard", description: "Not confirmed.", contributing_signals: ["Overall legitimacy check"] },
        ],
        signals: [signal("Overall legitimacy check", "Not confirmed", "caution"), signal("Price analysis", "Suspiciously low", "caution")],
      }),
    );
    const list = cards();
    expect(list.map((c) => c.querySelector("b")!.textContent)).toEqual(["Overall legitimacy check", "Price analysis"]);
    expect(list[0].querySelector(".safely-tag-bad")).not.toBeNull();
    expect(list[0].textContent).toContain("Not confirmed");
    expect(chips()).toEqual(["0 fine", "1 warning", "1 serious"]);
  });

  it("says nothing needs a look when every check is fine", () => {
    showResult(supplierData({ riskScore: 5, signals: [signal("Account age", "10 years", "good"), signal("Website", "Found", "good")] }));
    const list = cards();
    expect(list).toHaveLength(1);
    expect(list[0].classList.contains("safely-card-ok")).toBe(true);
    expect(list[0].textContent).toContain("Nothing needs a look");
    expect(text()).not.toContain("Account age");
  });

  it("does not list 'not enough information' as a finding", () => {
    showResult(
      supplierData({
        riskFactors: [{ name: "not_enough_information", severity: "soft", description: "x" }],
      }),
    );
    expect(text()).not.toContain("What we found");
  });

  it("escapes HTML in the reasons", () => {
    showResult(supplierData({ signals: [signal("<img src=x onerror=alert(1)>", "v", "caution")] }));
    expect(risk().querySelector("img")).toBeNull();
  });
});

// The supplier card (company age, reports, visits chart) left the panel
// in the new design (30 Dec): it is on the dashboard's result page now.
describe("Risk tab - only what is needed to decide", () => {
  it("leaves the supplier facts and the visits chart to the dashboard", () => {
    showResult(supplierData({ fraudReportCount: 2, seller: { monthlyActivity: [1, 0, 3] } }));
    expect(risk().querySelector(".safely-facts")).toBeNull();
    expect(risk().querySelector(".safely-bars")).toBeNull();
    expect(risk().querySelector("[data-safely-url]")).not.toBeNull();
  });

  it("hides rows Safely doesn't know", () => {
    showResult(supplierData());
    expect(text()).not.toContain("Phone");
    expect(text()).not.toContain("Last active");
    expect(text()).not.toContain("Status");
  });
});

// ---- Reporting -----------------------------------------------------

async function report(reason = "no_delivery"): Promise<void> {
  (risk().querySelector("#safely-report-open") as HTMLButtonElement).click();
  const sheet = document.getElementById("safely-report-sheet") as HTMLElement;
  const option = sheet.querySelector('input[value="' + reason + '"]') as HTMLInputElement;
  option.checked = true;
  option.dispatchEvent(new Event("change"));
  (sheet.querySelector("#safely-report-submit") as HTMLButtonElement).click();
  await vi.advanceTimersByTimeAsync(1700);
}

describe("Risk tab - reporting", () => {
  it("shows the Report link when you haven't reported the supplier", () => {
    showResult(supplierData());
    expect(risk().querySelector("#safely-report-open")).not.toBeNull();
  });

  it("hides the Report link for a supplier you already reported", () => {
    showResult(supplierData({ reportedByYou: true }));
    expect(risk().querySelector("#safely-report-open")).toBeNull();
    expect(text()).toContain("You already reported this supplier.");
  });

  it("opens the report sheet on the panel, with Send disabled until a reason is picked", () => {
    showResult(supplierData());
    (risk().querySelector("#safely-report-open") as HTMLButtonElement).click();
    const sheet = document.getElementById("safely-report-sheet") as HTMLElement;
    expect(sheet.parentElement?.id).toBe("safely-panel");
    expect(sheet.classList.contains("safely-open")).toBe(true);
    expect(sheet.querySelectorAll('input[name="safely-report-reason"]')).toHaveLength(5);
    const send = sheet.querySelector("#safely-report-submit") as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    const option = sheet.querySelector('input[value="scam"]') as HTMLInputElement;
    option.dispatchEvent(new Event("change"));
    expect(send.disabled).toBe(false);
  });

  it("sends the supplier and the reason, then shows the server's new score", async () => {
    vi.useFakeTimers();
    (window as any).__safelyAPI.submitReport.mockResolvedValue({
      success: true,
      risk_score: 35,
      risk_level: "caution",
    });
    showResult(supplierData({ riskScore: 20, fraudReportCount: 1 }));

    await report("fake_item");

    const sent = (window as any).__safelyAPI.submitReport.mock.calls[0][0];
    expect(sent.platform).toBe("ThomasNet");
    expect(sent.platform_id).toBe("palmer-holland");
    expect(sent.report_type).toBe("fake_item");
    expect(ringNumber()).toBe("35");
    expect(text()).toContain("You reported this supplier.");
    expect(risk().querySelector("#safely-report-open")).toBeNull();
    expect((window as any).__safelyData.fraudReportCount).toBe(2);
    expect((window as any).__safelyData.reportedByYou).toBe(true);
  });

  it("says you already reported it when the server refuses a second report", async () => {
    vi.useFakeTimers();
    (window as any).__safelyAPI.submitReport.mockResolvedValue({ error: "already_reported" });
    showResult(supplierData({ riskScore: 20, fraudReportCount: 1 }));

    await report();

    expect((window as any).alert).not.toHaveBeenCalled();
    expect(ringNumber()).toBe("20");
    expect((window as any).__safelyData.fraudReportCount).toBe(1);
    expect(text()).toContain("You already reported this supplier.");
    expect(risk().querySelector("#safely-report-open")).toBeNull();
  });

  it("asks you to sign in again when the session ended", async () => {
    vi.useFakeTimers();
    (window as any).__safelyAPI.submitReport.mockResolvedValue({ error: "unauthorized" });
    showResult(supplierData());

    await report();

    expect((window as any).alert).toHaveBeenCalledWith("Please sign in again to submit a report.");
    const send = document.getElementById("safely-report-submit") as HTMLButtonElement;
    expect(send.disabled).toBe(false);
    expect(send.textContent).toBe("Send report");
  });

  it("works out the supplier score itself when the server sends none", async () => {
    vi.useFakeTimers();
    (window as any).__safelyAPI.submitReport.mockResolvedValue({ success: true, risk_score: null });
    // 1 report already, so this is the 2nd: at least 35.
    showResult(supplierData({ riskScore: 20, fraudReportCount: 1 }));

    await report();

    expect(ringNumber()).toBe("35");
  });

  it("adds 5 for the first report when the server sends no score", async () => {
    vi.useFakeTimers();
    (window as any).__safelyAPI.submitReport.mockResolvedValue({ success: true, risk_score: null });
    showResult(supplierData({ riskScore: 30, fraudReportCount: 0 }));

    await report();

    expect(ringNumber()).toBe("35");
  });

  it("brings the Report link back for the next supplier", async () => {
    vi.useFakeTimers();
    (window as any).__safelyAPI.submitReport.mockResolvedValue({ success: true, risk_score: 25 });
    showResult(supplierData());
    await report();
    expect(risk().querySelector("#safely-report-open")).toBeNull();

    showResult(supplierData({ analysisId: "analysis-2" }));
    expect(risk().querySelector("#safely-report-open")).not.toBeNull();
  });
});

describe("Risk tab - go ahead / walk away", () => {
  it("hides the buttons and says thanks once the answer is saved", async () => {
    (window as any).__safelyAPI.submitOutcome.mockResolvedValue(true);
    showResult(supplierData());
    (risk().querySelector("#safely-outcome-abort") as HTMLButtonElement).click();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect((window as any).__safelyAPI.submitOutcome).toHaveBeenCalledWith("analysis-1", "aborted");
    expect((risk().querySelector("#safely-outcome-buttons") as HTMLElement).style.display).toBe(
      "none",
    );
    expect((risk().querySelector("#safely-outcome-confirmed") as HTMLElement).style.display).toBe(
      "block",
    );
  });

  it("keeps the buttons and says so when saving failed", async () => {
    (window as any).__safelyAPI.submitOutcome.mockResolvedValue(false);
    showResult(supplierData());
    const proceed = risk().querySelector("#safely-outcome-proceed") as HTMLButtonElement;
    proceed.click();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(proceed.disabled).toBe(false);
    expect((window as any).alert).toHaveBeenCalledWith(
      "Could not save your response. Please try again.",
    );
  });

  it("makes 'I'll walk away' the strong button on a high-risk supplier", () => {
    showResult(supplierData({ riskScore: 90 }));
    const strong = (id: string) => risk().querySelector(id)?.classList.contains("safely-btn-go");
    expect(strong("#safely-outcome-abort")).toBe(true);
    expect(strong("#safely-outcome-proceed")).toBe(false);
    showResult(supplierData({ riskScore: 10 }));
    expect(strong("#safely-outcome-abort")).toBe(false);
    expect(strong("#safely-outcome-proceed")).toBe(true);
  });
});
