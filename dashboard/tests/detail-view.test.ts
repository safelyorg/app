import { describe, it, expect, beforeAll } from "vitest";
import { loadScript, global, readText } from "./load-script";

// These tests load the real ts/shared.ts and ts/detail_view.ts and
// check the result page they draw (the same layout as the extension).

beforeAll(async () => {
  document.body.innerHTML = '<div id="detail-view"><div id="rows-host"></div></div>';
  await loadScript("ts/shared.ts");
  await loadScript("ts/detail_view.ts");
});

const buildScoreCard = (d: any) => global("buildScoreCard")(d);
const buildFindings = (d: any) => global("buildFindings")(d);
const buildFacts = (d: any) => global("buildFacts")(d);
const buildVisits = (m: any) => global("buildVisits")(m);
const buildDetailsTab = (d: any) => global("buildDetailsTab")(d);
const buildPresence = (r: any) => global("buildPresence")(r);
const listingLinkLabel = (p: any) => global("listingLinkLabel")(p);

function html(markup: string): HTMLElement {
  const div = document.createElement("div");
  div.innerHTML = markup;
  return div;
}

function signal(label: string, value: string, type: string, sub: string | null = null): any {
  return { label, value, type, sub };
}

function scan(overrides: Record<string, any> = {}): any {
  return {
    listing_title: "Industrial pigments",
    listing_url: "https://www.thomasnet.com/profile/palmer-holland",
    risk_score: 20,
    risk_level: "low",
    fraud_report_count: 0,
    platform: "thomasnet",
    signals: [],
    risk_factors: [],
    reports: [],
    social_candidates: [],
    ...overrides,
    seller: {
      name: "Palmer Holland",
      handle: null,
      phone: "Not found",
      account_age: "About 11 years",
      location: "Ohio, USA",
      last_active: "Unknown",
      verification: "unknown",
      monthly_activity: [],
      network_summary: null,
      ...(overrides.seller || {}),
    },
  };
}

describe("result page - score card", () => {
  it("shows the score and level", () => {
    const card = html(buildScoreCard(scan({ risk_score: 72, risk_level: "high" })));
    expect(card.querySelector(".verdict-number")?.textContent).toBe("72");
    expect(card.querySelector(".verdict-level")?.textContent).toBe("High risk");
    expect(card.textContent).toContain("Don't pay this supplier yet.");
  });

  it("says no warning signs only when every check looks fine", () => {
    const clean = html(
      buildScoreCard(scan({ signals: [signal("Account age", "About 11 years", "good")] })),
    );
    expect(clean.textContent).toContain("No warning signs found.");
    expect(clean.querySelector(".verdict-level")?.classList.contains("is-calm")).toBe(true);

    const flagged = html(buildScoreCard(scan({ signals: [signal("Phone", "Missing", "caution")] })));
    expect(flagged.textContent).toContain("No serious warning signs.");
    expect(flagged.textContent).toContain("1 of 1 checks needs a look.");
  });

  it("says 'Not enough information' when Safely could check too little", () => {
    const card = html(
      buildScoreCard(
        scan({
          risk_score: 34,
          risk_level: "caution",
          risk_factors: [{ name: "not_enough_information", severity: "soft", description: "", contributing_signals: [] }],
        }),
      ),
    );
    expect(card.querySelector(".verdict-level")?.textContent).toBe("Not enough information");
  });

  it("keeps the ring inside 0-100", () => {
    expect(html(buildScoreCard(scan({ risk_score: 140 }))).querySelector(".verdict-number")?.textContent).toBe("100");
  });
});

describe("result page - What we found", () => {
  it("shows up to 3 rows, the most serious problem first and open", () => {
    const list = html(
      buildFindings(
        scan({
          risk_factors: [
            { name: "thin_profile", severity: "soft", description: "Few details.", contributing_signals: [] },
            {
              name: "unsafe_payment",
              severity: "hard",
              description: "Wants Western Union.",
              contributing_signals: ["Advance payment request", "Account age"],
            },
          ],
          signals: [
            signal("Account age", "About 11 years", "good", "Old company."),
            signal("Certificates", "Found", "good", "ISO 9001."),
          ],
        }),
      ),
    );
    const rows = list.querySelectorAll(".d-row");
    expect(rows).toHaveLength(3);
    expect(rows[0].textContent).toContain("Advance payment request + Account age");
    expect(rows[0].textContent).toContain("Serious");
    expect(rows[0].classList.contains("is-open")).toBe(true);
    expect(rows[1].textContent).toContain("Worth noting");
    expect(rows[2].classList.contains("is-open")).toBe(false);
  });

  it("is empty when there is nothing to show", () => {
    expect(buildFindings(scan())).toBe("");
  });
});

describe("result page - supplier facts", () => {
  it("shows how long the supplier is on the platform and the report count", () => {
    const facts = html(buildFacts(scan({ fraud_report_count: 3, seller: { account_age: "3 years" } })));
    expect(facts.textContent).toContain("On ThomasNet for3 years");
    expect(facts.textContent).toContain("Reports on Safely3");
  });

  it("calls a founding-year age the company's age, not time on the platform", () => {
    const facts = html(buildFacts(scan()));
    expect(facts.textContent).toContain("Company ageAbout 11 years");
    expect(facts.textContent).not.toContain("On ThomasNet for");
  });

  it("hides rows Safely doesn't know", () => {
    const facts = html(buildFacts(scan()));
    expect(facts.textContent).not.toContain("Phone");
    expect(facts.textContent).not.toContain("Last active");
    expect(facts.textContent).not.toContain("Status");
  });

  it("shows a status only when the supplier is verified or reported", () => {
    expect(html(buildFacts(scan({ seller: { verification: "reported" } }))).textContent).toContain(
      "StatusReported",
    );
    expect(html(buildFacts(scan({ seller: { verification: "verified" } }))).textContent).toContain(
      "StatusVerified",
    );
  });

  it("hides the visits chart when there were no visits", () => {
    expect(buildVisits([0, 0, 0])).toBe("");
    expect(buildVisits(null)).toBe("");
    expect(html(buildVisits([2, 0, 1])).querySelectorAll(".d-bars i")).toHaveLength(3);
  });
});

describe("result page - Details tab", () => {
  it("counts the checks and hides fine ones after 2 under 'Show more'", () => {
    const tab = html(
      buildDetailsTab(
        scan({
          signals: [
            signal("Phone", "Missing", "caution"),
            ...["A", "B", "C", "D"].map((l) => signal(l, "ok", "good")),
          ],
        }),
      ),
    );
    expect(tab.querySelectorAll(".d-count b")[0].textContent).toBe("1");
    expect(tab.querySelectorAll(".d-count b")[1].textContent).toBe("4");
    // The "Looks fine" list ("Before you pay" below has its own "Show more").
    const fine = tab.querySelector("[data-more]")!.closest(".d-rows") as HTMLElement;
    expect(fine.querySelectorAll(".d-row.d-extra")).toHaveLength(2);
    expect(tab.querySelector("[data-more]")?.textContent).toBe("Show 2 more");
  });

  it("draws a tick for each detail given and a cross for each missing", () => {
    const tab = html(
      buildDetailsTab(
        scan({
          signals: [
            signal(
              "Company profile completeness",
              "Partial",
              "caution",
              "Some details are missing.###CHECKLIST###Employee count|true;Sales revenue|false",
            ),
          ],
        }),
      ),
    );
    const items = tab.querySelectorAll("li");
    expect(items).toHaveLength(2);
    expect(items[0].classList.contains("is-missing")).toBe(false);
    expect(items[1].classList.contains("is-missing")).toBe(true);
    expect(tab.textContent).not.toContain("###CHECKLIST###");
  });
});

describe("result page - outside records in the main lists", () => {
  it("has no 'Outside records' section any more", () => {
    const tab = html(buildDetailsTab(scan({ signals: [signal("Phone", "Missing", "caution"), signal("Canton Fair", "Not found", "info")] })));
    expect(tab.querySelector(".d-outside")).toBeNull();
    expect(tab.textContent).not.toContain("Outside records");
  });

  it("counts them and sorts them: found nothing = needs a look, passed = looks fine, not checked = note", () => {
    const tab = html(
      buildDetailsTab(
        scan({
          signals: [
            signal("Phone", "Missing", "caution"),
            signal("Canton Fair", "Canton Fair exhibitor", "good"),
            signal("Company register (GLEIF)", "Not in the register", "info"),
            signal("EU VAT number", "VAT number not active", "caution"),
            signal("Website history", "Not checked", "info"),
          ],
        }),
      ),
    );
    // Needs a look: Phone, EU VAT number, GLEIF (found nothing). Looks fine: Canton Fair.
    expect(tab.querySelectorAll(".d-count b")[0].textContent).toBe("3");
    expect(tab.querySelectorAll(".d-count b")[1].textContent).toBe("1");
    const section = (name: string) =>
      Array.from(tab.querySelectorAll(".d-heading")).find((h) => h.textContent === name)!.nextElementSibling as HTMLElement;
    const titles = (el: HTMLElement) => Array.from(el.querySelectorAll(".d-title")).map((t) => t.firstChild!.textContent);
    // The listing's own checks first, then the records.
    expect(titles(section("Needs a look"))).toEqual(["Phone", "EU VAT number", "Company register (GLEIF)"]);
    expect(titles(section("Looks fine"))).toEqual(["Canton Fair"]);
    expect(titles(section("Notes"))).toEqual(["Website history"]);
    // A record that found nothing gets the warning mark.
    const gleif = Array.from(section("Needs a look").querySelectorAll(".d-row")).find((r) => r.textContent!.includes("GLEIF"))!;
    expect(gleif.querySelector(".d-mark-flag")).not.toBeNull();
  });

  it("a serious check is red: a 'bad' check, or one in a serious pattern; a warning stays amber", () => {
    const tab = html(
      buildDetailsTab(
        scan({
          risk_factors: [{ name: "legitimacy", severity: "hard", description: "x", contributing_signals: ["Overall legitimacy check"] }],
          signals: [
            signal("Overall legitimacy check", "Not confirmed", "caution"),
            signal("Photos", "Copied", "bad"),
            signal("Phone", "Missing", "caution"),
          ],
        }),
      ),
    );
    const row = (name: string) => Array.from(tab.querySelectorAll(".d-row")).find((r) => r.querySelector(".d-title")!.firstChild!.textContent === name)!;
    expect(row("Overall legitimacy check").querySelector(".d-mark-bad")).not.toBeNull();
    expect(row("Photos").querySelector(".d-mark-bad")).not.toBeNull();
    expect(row("Phone").querySelector(".d-mark-bad")).toBeNull();
    expect(row("Phone").querySelector(".d-mark-flag")).not.toBeNull();
  });

  it("a record has a small label saying where it comes from", () => {
    const tab = html(buildDetailsTab(scan({ signals: [signal("Sanctions lists", "Not on the lists", "good"), signal("Canton Fair", "Not found", "info")] })));
    const tags = Array.from(tab.querySelectorAll(".d-src")).map((t) => t.textContent);
    expect(tags).toEqual(["Trade fair or chamber", "Official list"]);
  });

  it("the score card counts a record that found nothing as needing a look (the score is not changed)", () => {
    const card = html(buildScoreCard(scan({ risk_score: 30, risk_level: "caution", signals: [signal("Phone", "Fine", "good"), signal("Canton Fair", "Not found", "info")] })));
    expect(card.textContent).toContain("1 of 2 checks needs a look.");
    expect(card.textContent).toContain("30");
  });

  it("turns a link in the text into an 'Open on' button", () => {
    const tab = html(
      buildDetailsTab(
        scan({
          signals: [
            signal(
              "Canton Fair",
              "Canton Fair exhibitor",
              "good",
              "Listed at the Canton Fair. Exhibitor page: https://www.cantonfair.org.cn/en-US/shops/123",
            ),
          ],
        }),
      ),
    );
    const btn = tab.querySelector("a.d-source-btn") as HTMLAnchorElement;
    expect(btn.href).toBe("https://www.cantonfair.org.cn/en-US/shops/123");
    expect(btn.textContent).toBe("Open on cantonfair.org.cn");
    expect(btn.closest(".d-text")!.textContent).toBe("Listed at the Canton Fair.Open on cantonfair.org.cn");
  });
});

describe("result page - online presence", () => {
  const found = (platform: string, urls: string[]) => ({
    platform,
    variant_searched: "Palmer Holland",
    found: urls.length > 0,
    candidates: urls.map((url) => ({ platform, title: url, url })),
  });

  it("is hidden when nothing was searched", () => {
    expect(buildPresence([])).toBe("");
  });

  it("shows 3 platforms, the rest under 'Show more', and the not-found line", () => {
    const list = html(
      buildPresence([
        found("Instagram", ["https://instagram.com/a"]),
        found("Facebook", ["https://facebook.com/a", "https://facebook.com/b"]),
        found("TikTok", ["https://tiktok.com/a"]),
        found("LinkedIn", ["https://linkedin.com/a"]),
        found("Reddit", []),
      ]),
    );
    const rows = list.querySelectorAll(".d-row");
    expect(rows[0].textContent).toContain("Facebook");
    expect(rows[0].textContent).toContain("2 links");
    expect(list.querySelectorAll(".d-row.d-extra")).toHaveLength(1);
    expect(list.querySelector("[data-more]")?.textContent).toBe("Show 1 more");
    expect(list.textContent).toContain("Not found on Reddit");
  });

  it("counts the same link found twice only once", () => {
    const list = html(
      buildPresence([found("Facebook", ["https://facebook.com/a"]), found("Facebook", ["https://facebook.com/a"])]),
    );
    expect(list.querySelectorAll('a[href="https://facebook.com/a"]')).toHaveLength(1);
  });
});

describe("result page - what adds to the score", () => {
  const card = (parts: any, score = 15) =>
    html(
      global("buildScoreCard")({
        risk_score: score,
        risk_level: "low",
        signals: [{ label: "Domain check", value: "Verified", type: "good", sub: "" }],
        risk_factors: [],
        score_parts: parts,
      }),
    );

  it("shows each line with its points, the notes and the minimum scores", () => {
    const el = card(
      {
        items: [{ label: "Price analysis", value: "suspiciously low", points: 25 }],
        notes: { count: 3, points: 15, labels: ["Image authenticity", "Contact info", "Account age"] },
        reports: { count: 0, points: 0 },
        minimums: [{ kind: "pattern", score: 45, labels: [{ name: "x", signals: ["Account age", "Advance payment request"] }] }],
        total: 45,
      },
      45,
    );
    const lines = Array.from(el.querySelectorAll(".vd-point")).map((p) => p.textContent);
    expect(lines[0]).toBe("Price analysis+25");
    expect(lines[1]).toContain("3 not confirmed: Image authenticity");
    expect(lines[1]).toContain("+15");
    expect(lines[2]).toContain("Pattern match: Account age + Advance payment request");
    expect(lines[2]).toContain("at least 45");
    expect(el.textContent).toContain("Low 0–33");
  });

  it("Free plan: only the bar, and a note that the rest is on paid plans", () => {
    const parts = { items: [{ label: "Price analysis", value: "low", points: 25 }], notes: { count: 0, points: 0, labels: [] }, reports: { count: 0, points: 0 }, minimums: [], total: 30 };
    const free = html(global("buildScoreParts")({ full_result: false, score_parts: parts }, 30, "low"));
    expect(free.textContent).toContain("Low 0–33");
    expect(free.textContent).toContain("on the Team and Enterprise plans");
    expect(free.textContent).not.toContain("Price analysis");
    const paid = html(global("buildScoreParts")({ full_result: true, score_parts: parts }, 30, "low"));
    expect(paid.textContent).toContain("Price analysis");
  });

  it("says so when today's rules give another total", () => {
    const el = card({ items: [], notes: { count: 0, points: 0, labels: [] }, reports: { count: 0, points: 0 }, minimums: [], total: 0 });
    expect(el.textContent).toContain("Nothing added to the score.");
    expect(el.textContent).toContain("today these add up to 0");
  });
});

describe("result page - risk patterns in Needs a look", () => {
  it("puts the risk patterns first in Needs a look, with their reason", () => {
    const tab = html(
      buildDetailsTab(
        scan({
          signals: [signal("Phone", "Missing", "caution")],
          risk_factors: [
            {
              name: "new_company_no_contact",
              severity: "compound",
              description: "A new company with no contact details.",
              contributing_signals: ["Account age", "Contact info"],
            },
            { name: "not_enough_information", severity: "soft", description: "", contributing_signals: [] },
          ],
        }),
      ),
    );
    const titles = Array.from(tab.querySelectorAll(".d-rows")[0].querySelectorAll(".d-title")).map((t) => t.textContent);
    expect(titles[0]).toContain("Account age + Contact info");
    expect(titles[0]).toContain("Pattern match");
    expect(tab.textContent).toContain("A new company with no contact details.");
    expect(titles.length).toBe(2);
    // The count is of checks only, like the score card.
    expect(tab.querySelector(".d-count b")?.textContent).toBe("1");
  });

  it("does not repeat a check that a one-check factor is made from", () => {
    const tab = html(
      buildDetailsTab(
        scan({
          signals: [signal("Contact info", "Not confirmed", "caution")],
          risk_factors: [
            { name: "contact_info", severity: "soft", description: "No contact.", contributing_signals: ["Contact info"] },
          ],
        }),
      ),
    );
    const titles = Array.from(tab.querySelectorAll(".d-rows")[0].querySelectorAll(".d-title")).map((t) => t.textContent);
    expect(titles.length).toBe(1);
    expect(titles[0]).toContain("Not confirmed");
  });
});

describe("result page - report as scam", () => {
  it("has a Report as scam button next to PDF, and a box with the reasons", async () => {
    const page = await readText("index.html");
    expect(page.indexOf('id="detail-report"')).toBeLessThan(page.indexOf('id="detail-download-pdf"'));
    const host = document.createElement("div");
    host.innerHTML = '<button id="detail-report"></button><div id="detail-report-box" class="hidden"></div>';
    document.body.appendChild(host);
    global("renderReportButton")(false);
    const btn = document.getElementById("detail-report") as HTMLButtonElement;
    expect(btn.textContent).toBe("Report as scam");
    expect(btn.disabled).toBe(false);
    global("openReportBox")();
    expect(document.querySelectorAll('input[name="detail-report-reason"]').length).toBe(5);
    expect(document.querySelector("[data-detail-report-close]")?.textContent).toBe("Cancel");
    // Already reported: the button says so and can't be pressed.
    global("renderReportButton")(true);
    expect(btn.textContent).toBe("Reported by you");
    expect(btn.disabled).toBe(true);
    expect(document.getElementById("detail-report-box")?.classList.contains("hidden")).toBe(true);
    host.remove();
  });
});

describe("result page - one page, no tabs", () => {
  it("has no Risk / Details / Report tabs: the summary and the details are on one page", async () => {
    const page = await readText("index.html");
    expect(page).not.toContain("data-detail-tab");
    expect(page).not.toContain("detail-tab-content");
    expect(page).not.toContain("detail-report-filed");
    expect(page.indexOf('id="detail-summary"')).toBeLessThan(page.indexOf('id="detail-details"'));
  });
});

describe("result page - original listing", () => {
  it("names the platform on the button", () => {
    expect(listingLinkLabel("alibaba")).toBe("Open on Alibaba");
    expect(listingLinkLabel("wholesalecentral")).toBe("Open on Wholesale Central");
    expect(listingLinkLabel(null)).toBe("Open listing");
  });

  it("the page has the button next to the title", async () => {
    const page = await readText("index.html");
    expect(page).toContain('id="detail-listing-link"');
    expect(page).toContain('id="detail-listing-link-text"');
    expect(page).toContain('target="_blank"');
  });
});

describe("history table - platform column", () => {
  // The first column is "Seller" since the Checks redesign (was "Listing").
  it("has a Platform heading between Seller and Risk", async () => {
    const page = await readText("index.html");
    const listing = page.indexOf('data-i18n="dash.table.seller"');
    const platform = page.indexOf('data-i18n="dash.table.platform"');
    const risk = page.indexOf('data-i18n="dash.table.risk"');
    expect(listing).toBeGreaterThan(-1);
    expect(platform).toBeGreaterThan(listing);
    expect(risk).toBeGreaterThan(platform);
  });
});

describe("result page - rows that open and Show more", () => {
  it("opens a row and shows all rows, then back", () => {
    const host = document.getElementById("rows-host") as HTMLElement;
    host.innerHTML = buildDetailsTab(scan({ signals: ["A", "B", "C"].map((l) => signal(l, "ok", "good", "why")) }));

    const opener = host.querySelector("[data-open]") as HTMLElement;
    opener.click();
    expect(opener.closest(".d-row")?.classList.contains("is-open")).toBe(true);
    expect(opener.getAttribute("aria-expanded")).toBe("true");

    const more = host.querySelector("[data-more]") as HTMLElement;
    more.click();
    expect(more.closest(".d-rows")?.classList.contains("show-all")).toBe(true);
    expect(more.textContent).toBe("Show less");
    more.click();
    expect(more.textContent).toBe("Show 1 more");
  });
});

describe("result page - Scam warnings inside Online presence", () => {
  const search = (platform: string, links: Array<[string, string]>) => ({
    platform,
    variant_searched: "Acme",
    found: links.length > 0,
    candidates: links.map(([title, url]) => ({ platform, title, url })),
  });
  const presence = (tab: HTMLElement) =>
    Array.from(tab.querySelectorAll(".d-heading")).find((h) => h.textContent === "Online presence")!.nextElementSibling as HTMLElement;

  it("the Google and complaint-site links are a warning row at the top of Online presence, with no own section", () => {
    const tab = html(
      buildDetailsTab(
        scan({
          social_candidates: [
            search("LinkedIn", [["Acme | LinkedIn", "https://linkedin.com/company/acme"]]),
            search("Google search", [
              ["Acme scam", "https://forum.example/acme"],
              ["Acme scam", "https://forum.example/acme"],
            ]),
            search("Complaint sites", []),
          ],
        }),
      ),
    );
    const headings = Array.from(tab.querySelectorAll(".d-heading")).map((h) => h.textContent);
    expect(headings).not.toContain("Scam warnings online");
    const first = presence(tab).querySelector(".d-row")!;
    expect(first.querySelector(".d-mark-flag")).not.toBeNull();
    expect(first.textContent).toContain("Scam warnings · Google search");
    expect(first.textContent).toContain("1 link");
    expect(first.querySelectorAll("a")).toHaveLength(1);
    expect(presence(tab).textContent).not.toContain("Complaint sites");
  });

  it("says when nothing was found, and has no row when the searches did not run", () => {
    const none = html(buildDetailsTab(scan({ social_candidates: [search("Google search", [])] })));
    expect(presence(none).textContent).toContain("Scam warnings");
    expect(presence(none).textContent).toContain("None found for this name");
    const notRun = html(buildDetailsTab(scan({ social_candidates: [search("Facebook", [])] })));
    expect(notRun.textContent).not.toContain("Scam warnings");
  });
});

describe("result page - Before you pay", () => {
  const steps = (data: any) => global("payCheckIds")(data);

  it("a marketplace supplier gets the supplier steps, with special ones first", () => {
    expect(steps(scan())[0]).toBe("platform");
    // A call is never offered as proof: the old video-call steps are gone.
    expect(steps(scan())).not.toContain("video_call");
    expect(steps(scan())).not.toContain("confirm_bank");
    expect(steps(scan())).toContain("call_proves_nothing");
    expect(steps(scan({ signals: [signal("Advance payment request", "Full prepayment", "caution")] }))[0]).toBe(
      "full_prepayment",
    );
  });

  it("a shop's website gets the shop steps", () => {
    const ids = steps(scan({ platform: "website", signals: [signal("Prices", "normal", "good")] }));
    expect(ids[0]).toBe("site_card");
    expect(ids).not.toContain("sample");
  });

  it("a factory or supplier website (no prices, no way to pay) gets the supplier steps", () => {
    const ids = steps(
      scan({
        platform: "website",
        signals: [signal("Payment at checkout", "Not shown", "info"), signal("Prices", "Not shown", "info")],
      }),
    );
    // The supplier steps without "Keep everything on the platform".
    expect(ids).toEqual([
      "company_name_account",
      "bank_change",
      "invoice",
      "smallest_order",
      "new_photos",
      "company_age",
      "call_proves_nothing",
    ]);
  });

  it("shows 3 steps and the rest under 'Show more'", () => {
    const tab = html(global("buildBeforeYouPay")(scan()));
    expect(tab.querySelectorAll(".d-row")).toHaveLength(8);
    expect(tab.querySelectorAll(".d-row.d-extra")).toHaveLength(5);
    expect(tab.textContent).toContain("Keep everything on the platform");
    expect(tab.textContent).toContain("A video call proves nothing");
  });
});
