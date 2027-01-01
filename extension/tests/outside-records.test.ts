import { describe, it, expect, beforeAll } from "vitest";
import { detailsArea, installSharedGlobals, mountFakePanel, runScript, showResult, signal, supplierData, tab } from "./tab-helpers";

// The "Outside records" section of the Details tab (tabs/intelligence.ts).

beforeAll(async () => {
  installSharedGlobals();
  mountFakePanel(["intelligence"]);
  (window as any).__safelyData = supplierData();
  await runScript("../ts/tabs/intelligence");
});

const details = () => detailsArea();
// The "Outside records" heading and the groups that follow it, each one
// opening and closing ("Official lists · 1 needs a look").
function outsideGroups(): HTMLElement[] {
  const h = Array.from(details().querySelectorAll(".safely-heading")).find((el) => el.textContent === "Outside records");
  const groups: HTMLElement[] = [];
  let el = h ? h.nextElementSibling : null;
  while (el && el.classList.contains("safely-fold")) {
    groups.push(el as HTMLElement);
    el = el.nextElementSibling;
  }
  return groups;
}
const outsideText = () => outsideGroups().map((g) => g.textContent).join(" ");
const groupTitle = (g: Element) => g.querySelector(".safely-fold-title")?.textContent;

function withSub(label: string, value: string, type: string, sub: string) {
  return { ...signal(label, value, type), sub };
}

describe("Details tab - outside records", () => {
  it("tells the result screen which checks are outside records, so its counts match the dashboard", () => {
    const isRecord = (window as any).__safelyIsOutsideRecord;
    expect(typeof isRecord).toBe("function");
    expect(isRecord({ label: "Sanctions lists" })).toBe(true);
    expect(isRecord({ label: "Canton Fair" })).toBe(true);
    expect(isRecord({ label: "Website history" })).toBe(true);
    expect(isRecord({ label: "Price analysis" })).toBe(false);
  });

  it("tells the result screen what needs a look: a record that found nothing does, one not checked does not", () => {
    const needsLook = (window as any).__safelyNeedsLook;
    expect(needsLook({ label: "Company register (GLEIF)", value: "Not in the register", type: "info" })).toBe(true);
    expect(needsLook({ label: "Canton Fair", value: "Not found", type: "info" })).toBe(true);
    expect(needsLook({ label: "Website history", value: "Not checked", type: "info" })).toBe(false);
    expect(needsLook({ label: "Sanctions lists", value: "Not on the lists", type: "good" })).toBe(false);
    // The listing's own notes stay notes.
    expect(needsLook({ label: "Online reviews", value: "Not found", type: "info" })).toBe(false);
    expect(needsLook({ label: "Phone", value: "Missing", type: "caution" })).toBe(true);
  });

  it("is left out when there are no outside records", () => {
    showResult(supplierData({ signals: [signal("Phone", "Missing", "caution")] }));
    expect(outsideGroups()).toHaveLength(0);
    expect(details().textContent).not.toContain("Outside records");
  });

  it("keeps outside records out of the main lists and counts", () => {
    showResult(
      supplierData({
        signals: [
          signal("Phone", "Missing", "caution"),
          signal("Sanctions lists", "Not listed", "good"),
          signal("BBB rating", "F rating", "caution"),
        ],
      }),
    );
    // "All 1 checks": only the listing's own check; the records have their own groups.
    const area = details();
    expect(area.textContent).toContain("All 1 checks");
    const needs = Array.from(area.querySelectorAll(".safely-fold")).find((g) => groupTitle(g) === "Needs a look")!;
    expect(needs.querySelector(".safely-fold-value")?.textContent).toBe("1");
    expect(needs.textContent).not.toContain("BBB rating");
    expect(outsideText()).toContain("BBB rating");
  });

  it("puts records in groups, warnings first, notes last", () => {
    showResult(
      supplierData({
        signals: [
          signal("Canton Fair", "Canton Fair exhibitor", "good"),
          signal("Sanctions lists", "Not listed", "good"),
          signal("Company number", "Not found", "info"),
          signal("EU VAT number", "VAT number not active", "caution"),
        ],
      }),
    );
    const groups = outsideGroups();
    expect(groups.map(groupTitle)).toEqual(["Official lists", "Trade shows and chambers"]);
    // The closed line says how the group went.
    expect(groups[0].querySelector(".safely-fold-value")?.textContent).toBe("1 needs a look");
    expect(groups[1].querySelector(".safely-fold-value")?.textContent).toBe("Clear");
    const firstGroup = groups[0].querySelector(".safely-fold-body > .safely-rows")!;
    const titles = Array.from(firstGroup.querySelectorAll(".safely-row-title")).map(
      (el) => el.firstChild?.textContent,
    );
    expect(titles[0]).toBe("EU VAT number");
    expect(titles[titles.length - 1]).toBe("Company number");
    // A check that found nothing still shows, as a note at the end.
    const notFound = Array.from(firstGroup.querySelectorAll(".safely-row")).pop()!;
    expect(notFound.querySelector(".safely-mark-ok")?.textContent).toBe("i");
  });

  it("turns a link in the text into an 'Open on' button", () => {
    showResult(
      supplierData({
        signals: [
          withSub(
            "BBB rating",
            "A rating",
            "good",
            "Rated A by the Better Business Bureau. Profile: https://www.bbb.org/us/ny/acme-123",
          ),
        ],
      }),
    );
    const group = outsideGroups()[0];
    const btn = group.querySelector("a.safely-source-btn") as HTMLAnchorElement;
    expect(btn.href).toBe("https://www.bbb.org/us/ny/acme-123");
    expect(btn.textContent).toBe("Open on bbb.org");
    expect(group.textContent).not.toContain("https://");
    expect(group.textContent).not.toContain("Profile");
  });
});
