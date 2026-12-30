import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import { fakeChrome } from "./setup-chrome";

// Safely on WhatsApp Web (ts/chat/whatsapp.ts), on a small copy of
// WhatsApp's page: the open chat (#main), its header and messages, and
// the message box in the footer.

function whatsappPage(): void {
  document.body.innerHTML =
    '<div id="app"><div id="main">' +
    '<header><div title="Contact info" role="button"><img alt="" /></div><span dir="auto" title="Sunrise Cafe">Sunrise Cafe</span><div title="Search"></div></header>' +
    '<div class="list">' +
    '<div data-id="true_111@c.us_A1" class="message-out"><div class="copyable-text" data-pre-plain-text="[10:31, 12/17/2026] Me: ">' +
    '<span class="selectable-text">What is your EIN?</span></div></div>' +
    '<div data-id="false_111@c.us_B2" class="message-in"><div class="copyable-text" data-pre-plain-text="[10:33, 12/17/2026] Sunrise: ">' +
    '<span class="selectable-text">Our EIN is 12-3456789</span></div>' +
    // a quoted message inside a reply is not read again
    '<div data-id="true_111@c.us_A1"><span class="selectable-text">What is your EIN?</span></div></div>' +
    '<div data-id="false_111@c.us_C3" class="message-in"><img alt="sticker" /></div>' +
    "</div>" +
    '<footer><div contenteditable="true" role="textbox"></div></footer>' +
    "</div></div>";
}

type Reply = { status: number; text: string };
let replies: Record<string, Reply> = {};
const sent: any[] = [];

beforeAll(async () => {
  whatsappPage();
  (fakeChrome.runtime as any).getURL = vi.fn((p: string) => "chrome-extension://test/" + p);
  (fakeChrome.storage as any).onChanged = { addListener: vi.fn() };
  (fakeChrome.runtime as any).sendMessage = vi.fn((message: any, cb: (r: unknown) => void) => {
    sent.push(message);
    const key = message.method + " " + message.url.replace(/^http:\/\/localhost:3000\/api\/v1/, "");
    cb(replies[key] || { status: 404, text: "{}" });
  });
  // A plain browser script, not a module (like the other content
  // scripts): loaded by its path so TypeScript does not ask for exports.
  const script = "../ts/chat/whatsapp.ts";
  await import(/* @vite-ignore */ script);
});

beforeEach(() => {
  replies = {};
  sent.length = 0;
});

const wa = () => (window as any).__safelyWhatsApp;

const state = (over: Record<string, unknown> = {}) => ({
  id: "c1",
  kind: "merchant",
  chat_name: "Sunrise Cafe",
  status: "opened",
  next: "ein",
  answered: 1,
  skipped: 1,
  total: 3,
  can_run: true,
  risk_score: null,
  risk_level: null,
  questions: [
    { field: "company_name", label: "Company name", question: "What is your business's legal name?", answer: "<b>Sunrise</b> Cafe LLC", found_in: "We are Sunrise Cafe LLC", state: "answered" },
    { field: "ein", label: "EIN", question: "What is your business's EIN?", answer: null, found_in: null, state: "asked" },
    { field: "website", label: "Website", question: "Website?", answer: null, found_in: null, state: "skipped" },
  ],
  ...over,
});

describe("reading WhatsApp Web", () => {
  it("reads the open chat's name, not the header buttons' titles", () => {
    expect(wa().chatName()).toBe("Sunrise Cafe");
  });

  it("reads messages with who wrote them and the time, once each", () => {
    const list = wa().readMessages();
    expect(list).toEqual([
      { id: "true_111@c.us_A1", me: true, text: "What is your EIN?", at: "10:31, 12/17/2026" },
      { id: "false_111@c.us_B2", me: false, text: "Our EIN is 12-3456789", at: "10:33, 12/17/2026" },
    ]);
  });

  it("writes a question in the message box but never sends it", () => {
    const box = document.querySelector("footer [contenteditable]") as HTMLElement;
    const pasted: string[] = [];
    box.addEventListener("paste", (e: any) => pasted.push(e.clipboardData.getData("text/plain")));
    const keys = vi.fn();
    box.addEventListener("keydown", keys);
    // Chrome's insertText (jsdom has none): writes into the focused box.
    (document as any).execCommand = vi.fn((_cmd: string, _ui: boolean, text: string) => {
      box.textContent = (box.textContent || "") + text;
      return true;
    });
    expect(wa().putInChat("What is your EIN?")).toBe(true);
    expect(pasted.concat(box.textContent || "").join("")).toContain("What is your EIN?");
    expect(keys).not.toHaveBeenCalled();
  });
});

describe("the panel", () => {
  it("before the check: the chat, every question with its answer or Put in chat, and Check", () => {
    const html = wa().questionsHtml(state());
    document.getElementById("sfc-body")!.innerHTML = html;
    const body = document.getElementById("sfc-body")!;
    const text = body.textContent || "";
    expect(text).toContain("Sunrise Cafe");
    expect(text).toContain("Merchant check");
    expect(text).toContain("1 of 3 answered");
    expect(body.querySelectorAll(".sfc-q").length).toBe(3);
    // answered: the answer and Change
    expect(body.querySelector('[data-sfc="type"][data-field="company_name"]')!.textContent).toBe("Change");
    // not answered: the question, Put in chat, Type answer, Skip
    expect(text).toContain("What is your business's EIN?");
    expect(body.querySelector('[data-sfc="put"][data-field="ein"]')).not.toBeNull();
    expect(body.querySelector('[data-sfc="skip"][data-field="ein"]')).not.toBeNull();
    expect(text).toContain("Asked · waiting for the answer");
    // skipped: Ask
    expect(body.querySelector('[data-sfc="unskip"][data-field="website"]')).not.toBeNull();
    expect(body.querySelector('[data-sfc="run"]')!.textContent).toBe("Check");
    // answers from the chat are shown as text, never as HTML
    expect(body.innerHTML).not.toContain("<b>Sunrise</b>");
    expect(text).toContain("<b>Sunrise</b> Cafe LLC");
  });

  it("Check now waits for the company name", () => {
    document.getElementById("sfc-body")!.innerHTML = wa().questionsHtml(state({ can_run: false }));
    expect((document.querySelector('[data-sfc="run"]') as HTMLButtonElement).disabled).toBe(true);
  });

  const done = (over: Record<string, unknown> = {}) =>
    state({
      unanswered: 2,
      questions: state().questions.map((q: any) =>
        q.field === "company_name" ? { ...q, reply_minutes: 2 } : q.field === "ein" ? { ...q, reply_minutes: 10 } : q,
      ),
      status: "ready",
      risk_score: 100,
      risk_level: "high",
      result: {
        cards: [
          { key: "bank_name", label: "Bank account name", value: "Different name", type: "bad", detail: "The account is in another name." },
          { key: "email_fraud", label: "Email fraud history", value: "Recent fraud", type: "bad", detail: "Used for fraud." },
          { key: "ein", label: "EIN", value: "Matches the SEC", type: "good", detail: "Same EIN." },
          { key: "license", label: "Driver's license", value: "Not uploaded", type: "info", detail: "No license." },
        ],
        records: [{ label: "Sanctions lists", sub: "Not on any list.", value: "Not on the lists", type: "good" }],
        counts: null,
        card_info: { ein: { points: 0, badge: "verified" }, license: { points: 0, badge: "ai_read" } },
        full_result: true,
      },
      ...over,
    });

  it("Risk: the score card (100 stays inside the ring), the business and what needs a look", () => {
    const html = wa().riskHtml(done());
    document.getElementById("sfc-body")!.innerHTML = html;
    const text = document.getElementById("sfc-body")!.textContent || "";
    expect(document.querySelector(".safely-verdict .safely-ring-number")!.textContent).toBe("100");
    expect(document.querySelector(".safely-ring.sfc-ring-wide")).not.toBeNull();
    expect(text).toContain("High risk");
    expect(text).toContain("2 of 5 checks need a look.");
    expect(text).toContain("Don't approve this merchant yet.");
    // the same order as a scan's Risk tab
    const headings = Array.from(document.querySelectorAll("#sfc-body .safely-heading")).map((h) => h.textContent);
    expect(headings).toEqual(["What we found", "Merchant"]);
    expect(text).toContain("Bank account name");
    expect(text).toContain("Reports on Safely");
    expect(document.querySelector('[data-sfc="decide"][data-decision="approve"]')!.textContent).toBe("I'll go ahead");
    expect(document.querySelector('[data-sfc="decide"][data-decision="reject"]')!.textContent).toBe("I'll walk away");
    expect(text).toContain("Had a problem with this merchant?");
    // reply times instead of "Safely visits by month"
    expect(document.querySelectorAll(".sfc-chart .safely-bars i").length).toBe(2);
    expect(text).toContain("Average reply: 6 min");
    expect(text).toContain("1 answered · 1 skipped · 2 not answered");
    expect(html).toContain("/merchants/c1");
  });

  it("Details: counts, every check in groups with why, badges and outside records", () => {
    document.getElementById("sfc-body")!.innerHTML = wa().detailsHtml(done());
    const body = document.getElementById("sfc-body")!;
    const text = body.textContent || "";
    expect(text).toContain("2need a look");
    expect(text).toContain("3look fine");
    const headings = Array.from(body.querySelectorAll(".safely-heading")).map((h) => h.textContent);
    // a merchant: "Before you approve", a bank's own steps
    expect(headings).toEqual(["Needs a look", "Looks fine", "Not checked", "Outside records", "Before you approve"]);
    expect(body.querySelectorAll("[data-safely-tick]").length).toBe(8);
    expect(text).toContain("Check the owner's ID on a live video call");
    expect(body.querySelector(".safely-subheading")!.textContent).toBe("Official lists");
    expect(text).toContain("The account is in another name.");
    expect(text).toContain("Not on any list.");
    // Verified on a passed check, no badge on "Not uploaded"
    expect(body.querySelectorAll(".sfc-badge").length).toBe(1);
    expect(body.querySelector(".sfc-badge")!.textContent).toBe("Verified");
  });

  it("with no reply times the card says why", () => {
    document.getElementById("sfc-body")!.innerHTML = wa().riskHtml(done({ questions: state().questions }));
    expect(document.querySelector(".sfc-chart .safely-bars")).toBeNull();
    expect(document.querySelector(".sfc-chart-note")!.textContent).toContain("Put in chat");
  });

  it("a vendor gets Before you pay, online presence and scam warnings", () => {
    const html = wa().detailsHtml(
      done({
        kind: "vendor",
        result: {
          ...(done() as any).result,
          social_candidates: [
            { platform: "Facebook", found: true, candidates: [{ title: "Sunrise", url: "https://facebook.com/sunrise" }] },
            { platform: "LinkedIn", found: false, candidates: [] },
            { platform: "Google search", found: false, candidates: [] },
          ],
        },
      }),
    );
    document.getElementById("sfc-body")!.innerHTML = html;
    const headings = Array.from(document.querySelectorAll("#sfc-body .safely-heading")).map((h) => h.textContent);
    expect(headings.slice(-3)).toEqual(["Online presence", "Scam warnings online", "Before you pay"]);
    expect(document.querySelectorAll("#sfc-body [data-safely-tick]").length).toBe(7);
    expect(document.getElementById("sfc-body")!.textContent).not.toContain("Keep everything on the platform");
  });

  it("Free plan: Risk shows the score and top reasons; Details is locked", () => {
    const free = done({ result: { cards: [{ label: "Bank account name", value: "Different name", type: "bad" }], records: [], counts: { total: 30, flagged: 9 }, full_result: false } });
    document.getElementById("sfc-body")!.innerHTML = wa().riskHtml(free);
    let text = document.getElementById("sfc-body")!.textContent || "";
    expect(text).toContain("9 of 30 checks need a look.");
    expect(text).toContain("Free plan");
    expect(document.querySelector('[data-sfc="decide"]')).toBeNull();
    document.getElementById("sfc-body")!.innerHTML = wa().detailsHtml(free);
    text = document.getElementById("sfc-body")!.textContent || "";
    expect(text).toContain("Details are on the Team and Enterprise plans");
    expect(text).toContain("30 checks");
  });
});

describe("the flow", () => {
  const click = (sel: string) => (document.querySelector(sel) as HTMLElement).click();
  const settle = () => new Promise((r) => setTimeout(r, 0));

  it("opens like the listing panel and asks to sign in when signed out", async () => {
    (fakeChrome.storage.local as any).get = vi.fn().mockResolvedValue({});
    // the round button, the toolbar and the panel of the listing panel
    expect(document.querySelector("#safely-root #safely-toolbar .safely-toolbar-letter")).not.toBeNull();
    expect(document.querySelector("#safely-panel .safely-panel-header .safely-lang-btn")).not.toBeNull();
    click("#sfc-open");
    await settle();
    expect(document.getElementById("safely-panel")!.classList.contains("safely-visible")).toBe(true);
    expect(document.getElementById("sfc-body")!.textContent).toContain("Sign in to check chats");
    // a click on WhatsApp closes it
    document.getElementById("main")!.click();
    expect(document.getElementById("safely-panel")!.classList.contains("safely-visible")).toBe(false);
  });

  it("opening the panel on a chat opens its check: no Check this chat button, no Risk/Details yet", async () => {
    (fakeChrome.storage.local as any).get = vi.fn().mockResolvedValue({ safely_session_token: "tok" });
    replies["GET /me"] = { status: 200, text: JSON.stringify({ checks_for: "merchants", sees_both: false }) };
    replies["POST /chat-checks"] = { status: 200, text: JSON.stringify(state({ questions: state().questions })) };
    replies["POST /chat-checks/c1/messages"] = { status: 200, text: JSON.stringify(state()) };
    // nothing is read before the panel is opened
    expect(sent.some((m) => m.url.endsWith("/messages"))).toBe(false);
    click("#sfc-open");
    for (let i = 0; i < 8; i++) await settle();
    expect(document.querySelector('[data-sfc="start"]')).toBeNull();
    const start = sent.find((m) => m.method === "POST" && m.url.endsWith("/chat-checks"));
    expect(JSON.parse(start.body)).toMatchObject({ kind: "merchant", chat_name: "Sunrise Cafe" });
    expect(start.headers.Authorization).toBe("Bearer tok");
    const read = sent.find((m) => m.url.endsWith("/chat-checks/c1/messages"));
    expect(JSON.parse(read.body).messages).toHaveLength(2);
    expect(document.getElementById("sfc-body")!.textContent).toContain("What is your business's EIN?");
    // no Risk / Details before the result: the chat icon stays
    expect((document.getElementById("sfc-open") as HTMLElement).style.display).toBe("flex");
    expect((document.querySelector('[data-open="risk"]') as HTMLElement).style.display).toBe("none");
    expect((document.getElementById("sfc-tabs") as HTMLElement).style.display).toBe("none");
  });

  it("Report it opens the report sheet in the panel and sends the report", async () => {
    const ready = {
      ...state(),
      status: "ready",
      risk_score: 40,
      risk_level: "caution",
      result: { cards: [], records: [], counts: null, full_result: true, reported_by_you: false },
    };
    replies["GET /chat-checks/c1"] = { status: 200, text: JSON.stringify(ready) };
    replies["POST /chat-checks/c1/messages"] = { status: 200, text: JSON.stringify(ready) };
    replies["POST /chat-checks/c1/report"] = {
      status: 200,
      text: JSON.stringify({ ...ready, risk_score: 45, result: { ...ready.result, reported_by_you: true } }),
    };
    // this chat's check (started in the test above) is checked
    replies["POST /chat-checks/c1/run"] = { status: 200, text: JSON.stringify(ready) };
    click('[data-sfc="run"]');
    for (let i = 0; i < 6; i++) await settle();
    // the result: now Risk / Details and their icons
    expect((document.getElementById("sfc-tabs") as HTMLElement).style.display).toBe("flex");
    expect((document.querySelector('[data-open="risk"]') as HTMLElement).style.display).toBe("flex");
    expect(document.querySelector('[data-sfc="again"]:not([data-over])')!.textContent).toBe("Check again");
    expect(document.querySelector('[data-sfc="again"][data-over="1"]')!.textContent).toBe("Start over");
    click('[data-sfc="report-open"]');
    const sheet = document.getElementById("safely-report-sheet")!;
    expect(sheet.classList.contains("safely-open")).toBe(true);
    expect(sheet.textContent).toContain("Report this merchant");
    expect(sheet.textContent).toContain("Documents or details looked fake");
    const submit = sheet.querySelector("#safely-report-submit") as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    const radio = sheet.querySelector('input[value="fake_item"]') as HTMLInputElement;
    radio.checked = true;
    radio.dispatchEvent(new Event("change"));
    expect(submit.disabled).toBe(false);
    submit.click();
    for (let i = 0; i < 5; i++) await settle();
    const sentReport = sent.find((m) => m.url.endsWith("/chat-checks/c1/report"));
    expect(JSON.parse(sentReport.body)).toEqual({ report_type: "fake_item", description: null });
    expect((sheet.querySelector("#safely-report-done") as HTMLElement).style.display).toBe("block");
  });

  it("Check again opens the same chat's questions with the answers kept", async () => {
    replies["POST /chat-checks/c1/again"] = { status: 200, text: JSON.stringify({ ...state(), id: "c2" }) };
    replies["POST /chat-checks/c2/messages"] = { status: 200, text: JSON.stringify({ ...state(), id: "c2" }) };
    click('[data-sfc="again"]:not([data-over])');
    for (let i = 0; i < 6; i++) await settle();
    const again = sent.find((m) => m.url.endsWith("/chat-checks/c1/again"));
    expect(JSON.parse(again.body)).toEqual({ start_over: false });
    // The chat so far is sent as old, so its answers do not come back.
    const old = sent.find((m) => m.url.endsWith("/chat-checks/c2/messages"));
    if (old) expect(JSON.parse(old.body).earlier).toBe(true);
    expect(document.getElementById("sfc-body")!.textContent).toContain("Cafe LLC");
    expect(document.querySelector('[data-sfc="run"]')!.textContent).toBe("Check");
    expect((document.getElementById("sfc-tabs") as HTMLElement).style.display).toBe("none");
  });

  it("asks to choose a setup when none is chosen", async () => {
    // Signing in again forgets the setup that was read (storage change).
    replies["GET /me"] = { status: 200, text: JSON.stringify({ checks_for: null, sees_both: false }) };
    document.querySelector("#main header span")!.setAttribute("title", "Other Shop");
    const onChanged = (fakeChrome.storage as any).onChanged.addListener.mock.calls.map((c: any[]) => c[0]);
    onChanged.forEach((fn: any) => fn({ safely_session_token: { newValue: "tok3" } }, "local"));
    for (let i = 0; i < 5; i++) await settle();
    expect(document.getElementById("sfc-body")!.textContent).toContain("Choose your setup first");
    expect(document.querySelector('[data-sfc="settings"]')).not.toBeNull();
  });

  it("is not on WhatsApp's chat list or other chats: only #main is read", () => {
    const outside = document.createElement("div");
    outside.innerHTML = '<div data-id="false_x"><span class="selectable-text">secret from another chat</span></div>';
    document.body.appendChild(outside);
    expect(wa().readMessages().map((m: any) => m.text)).not.toContain("secret from another chat");
    outside.remove();
  });
});
