import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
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
    '<footer><div contenteditable="true" role="textbox"></div><button aria-label="Send"><span data-icon="send"></span></button></footer>' +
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
  // The shared result parts first (core/view.ts), as in manifest.json.
  const view = "../ts/core/view.ts";
  await import(/* @vite-ignore */ view);
  const fab = "../ts/core/fab.ts";
  await import(/* @vite-ignore */ fab);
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
      // A reply carries the message it quotes, so Claude knows what it answers.
      { id: "false_111@c.us_B2", me: false, text: '[replying to: "What is your EIN?"] Our EIN is 12-3456789', at: "10:33, 12/17/2026" },
    ]);
  });

  it("Put in chat alone only writes the question (no key press)", () => {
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

  it("one tap sends: the question is written, then WhatsApp's own send button is pressed", async () => {
    const box = document.querySelector("footer [contenteditable]") as HTMLElement;
    box.textContent = "";
    const pressed = vi.fn();
    const sendBtn = document.querySelector('footer button[aria-label="Send"]') as HTMLElement;
    sendBtn.addEventListener("click", pressed);
    expect(await wa().sendInChat("What is your EIN?")).toBe("sent");
    expect(box.textContent).toContain("What is your EIN?");
    expect(pressed).toHaveBeenCalledTimes(1);
    sendBtn.removeEventListener("click", pressed);
  });
});

describe("the panel", () => {
  it("before the check: the chat, the company name to ask first, icons to send / skip / ask again, and Check", () => {
    const open = state({
      answered: 1,
      can_run: false,
      questions: [
        { field: "company_name", label: "Company name", question: "What is your business's legal name?", answer: null, found_in: null, state: "open" },
        { field: "ein", label: "EIN", question: "What is your business's EIN?", answer: null, found_in: null, state: "asked" },
        { field: "email", label: "Email", question: "Email?", answer: "<b>a</b>@cafe.example", found_in: "a@cafe.example", state: "answered" },
        { field: "website", label: "Website", question: "Website?", answer: null, found_in: null, state: "skipped" },
        { field: "phone", label: "Phone", question: "Phone?", answer: null, found_in: null, state: "open" },
      ],
    });
    document.getElementById("sfc-body")!.innerHTML = wa().questionsHtml(open);
    const body = document.getElementById("sfc-body")!;
    const text = body.textContent || "";
    expect(text).toContain("Sunrise Cafe");
    expect(text).toContain("Merchant check");
    // the company name is pinned on top, with one send button
    expect(text).toContain("Ask this first");
    expect(body.querySelector('.sfc-must [data-sfc="send"][data-field="company_name"]')).not.toBeNull();
    expect(body.querySelectorAll(".sfc-q").length).toBe(4);
    // not sent: skip and send icons; sent: waiting; answered / skipped: ask again
    expect(body.querySelector('[data-sfc="send"][data-field="phone"]')).not.toBeNull();
    expect(body.querySelector('[data-sfc="skip"][data-field="phone"]')).not.toBeNull();
    expect(text).toContain("Sent · waiting for the answer");
    expect(body.querySelector('[data-sfc="ask-again"][data-field="email"]')).not.toBeNull();
    expect(body.querySelector('[data-sfc="ask-again"][data-field="website"]')).not.toBeNull();
    // nobody types an answer
    expect(body.querySelector('[data-sfc="type"], [data-sfc="put"], #sfc-input')).toBeNull();
    expect(body.querySelector('[data-sfc="run"]')!.textContent).toBe("Check");
    expect((body.querySelector('[data-sfc="run"]') as HTMLButtonElement).disabled).toBe(true);
    expect(text).toContain("Needs the company name");
    // answers from the chat are shown as text, never as HTML
    expect(body.innerHTML).not.toContain("<b>a</b>");
    expect(text).toContain("<b>a</b>@cafe.example");
  });

  it("once the company name is in, it is a normal row and Check works", () => {
    document.getElementById("sfc-body")!.innerHTML = wa().questionsHtml(state());
    expect(document.querySelector(".sfc-must")).toBeNull();
    expect((document.querySelector('[data-sfc="run"]') as HTMLButtonElement).disabled).toBe(false);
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

  it("the result is one screen: who, the answer, why, one step, the decision; the rest is on the dashboard", () => {
    const html = wa().resultHtml(done());
    document.getElementById("sfc-body")!.innerHTML = html;
    const body = document.getElementById("sfc-body")!;
    const text = body.textContent || "";
    expect(body.querySelector(".safely-who")!.textContent).toContain("Sunrise Cafe");
    expect(body.querySelector(".safely-hero-high")).not.toBeNull();
    expect(body.querySelector(".safely-score b")!.textContent).toBe("100");
    expect(text).toContain("High risk");
    expect(text).toContain("2 of 5 checks need a look");
    expect(text).toContain("replies in ~6 min");
    expect(text).toContain("Don't approve this merchant yet.");
    // three reasons, problems first
    expect(body.querySelectorAll(".safely-reason").length).toBe(3);
    expect(body.querySelectorAll(".safely-reason-bad").length).toBe(2);
    // one step
    expect(body.querySelector(".safely-plan")!.textContent).toContain("Before you approve");
    expect(document.querySelector('[data-sfc="decide"][data-decision="approve"]')!.textContent).toBe("I'll go ahead");
    expect(document.querySelector('[data-sfc="decide"][data-decision="reject"]')!.textContent).toBe("I'll walk away");
    // no details on the panel: they are in the full report
    expect(body.querySelector(".safely-fold, [data-safely-tick], .sfc-chart")).toBeNull();
    expect(text).not.toContain("Outside records");
    expect(body.querySelector(".safely-report-link")!.getAttribute("data-safely-url")).toContain("/merchants/c1");
    expect(body.querySelector('[data-sfc="report-open"]')).not.toBeNull();
    expect(body.querySelector('[data-sfc="more"]')).not.toBeNull();
    expect(document.getElementById("sfc-tabs")).toBeNull();
  });

  it("a vendor's step is Before you pay", () => {
    document.getElementById("sfc-body")!.innerHTML = wa().resultHtml(done({ kind: "vendor" }));
    expect(document.querySelector(".safely-plan")!.textContent).toContain("Before you pay");
    expect(document.getElementById("sfc-body")!.textContent).toContain("Don't pay this vendor yet.");
  });

  it("Free plan: the answer and top reasons; next steps and the full report are locked", () => {
    const free = done({ result: { cards: [{ label: "Bank account name", value: "Different name", type: "bad" }], records: [], counts: { total: 30, flagged: 9 }, full_result: false } });
    document.getElementById("sfc-body")!.innerHTML = wa().resultHtml(free);
    const text = document.getElementById("sfc-body")!.textContent || "";
    expect(text).toContain("9 of 30 checks need a look");
    expect(text).toContain("See what to do next");
    expect(document.querySelector('[data-sfc="plans"]')).not.toBeNull();
    expect(document.querySelector('[data-sfc="decide"]')).toBeNull();
    expect(document.querySelector(".safely-plan")).toBeNull();
    expect(document.querySelector(".safely-report-link")).toBeNull();
  });
});

describe("whose message it is (31 Dec)", () => {
  // Only the chat's messages change; the page (and the panel) stays.
  let saved = "";
  let savedRect: any = null;
  const pane = (html: string) => {
    const main = document.getElementById("main")!;
    saved = main.innerHTML;
    savedRect = main.getBoundingClientRect;
    main.innerHTML = '<div class="copyable-area">' + html + "</div>";
  };
  afterEach(() => {
    const main = document.getElementById("main");
    if (main && saved) {
      main.innerHTML = saved;
      main.getBoundingClientRect = savedRect;
      saved = "";
    }
  });
  it("reads the bubble class, the ticks, the id, and at last the place", () => {
    pane(
      '<div data-id="A1"><div class="message-out"><span class="selectable-text">class out</span></div></div>' +
        '<div data-id="A2"><div class="message-in"><span class="selectable-text">class in</span></div></div>' +
        '<div data-id="A3"><span class="selectable-text">ticks</span><span data-icon="msg-dblcheck-v2"></span></div>' +
        '<div data-id="A4"><span class="selectable-text">read label</span><span aria-label=" Read "></span></div>' +
        '<div data-id="false_9@c.us_A5"><span class="selectable-text">their id</span></div>' +
        '<div data-id="A6"><span class="selectable-text">on the right</span></div>' +
        '<div data-id="A7"><span class="selectable-text">on the left</span></div>',
    );
    const at = (id: string, left: number, right: number) => {
      const el = document.querySelector<HTMLElement>('[data-id="' + id + '"] .selectable-text')!;
      el.getBoundingClientRect = () => ({ left, right, width: right - left, top: 0, bottom: 10, height: 10, x: left, y: 0, toJSON() {} }) as DOMRect;
    };
    const main = document.getElementById("main")!;
    main.getBoundingClientRect = () => ({ left: 0, right: 600, width: 600, top: 0, bottom: 800, height: 800, x: 0, y: 0, toJSON() {} }) as DOMRect;
    at("A6", 300, 580);
    at("A7", 40, 420);
    const mine = Object.fromEntries(wa().readMessages().map((m: any) => [m.text, m.me]));
    expect(mine).toEqual({
      "class out": true,
      "class in": false,
      ticks: true,
      "read label": true,
      "their id": false,
      "on the right": true,
      "on the left": false,
    });
  });
});

describe("a reply that quotes a question (31 Dec)", () => {
  it("reads the reply's own words, with the quoted question beside them", () => {
    const main = document.getElementById("main")!;
    const saved = main.innerHTML;
    main.innerHTML =
      '<div class="copyable-area">' +
      '<div data-id="R1"><div class="message-in"><div class="copyable-text" data-pre-plain-text="[11:20, 12/31/2026] Malaika: ">' +
      '<div role="button"><span>You</span><span class="quoted-mention selectable-text">what\'s your company name</span></div>' +
      '<span class="selectable-text copyable-text"><span>Lala land</span></span></div></div></div>' +
      '<div data-id="R2"><div class="message-in"><span class="selectable-text copyable-text">no quote here</span></div></div>' +
      "</div>";
    try {
      const list = wa().readMessages();
      expect(list[0].text).toBe('[replying to: "what\'s your company name"] Lala land');
      expect(list[0].me).toBe(false);
      expect(list[1].text).toBe("no quote here");
    } finally {
      main.innerHTML = saved;
    }
  });
});

describe("the new look (31 Dec)", () => {
  const open = (): any =>
    state({
      answered: 0,
      can_run: false,
      questions: [
        { field: "company_name", label: "Company name", question: "What is your business's legal name?", answer: null, found_in: null, state: "open" },
        { field: "ein", label: "EIN", question: "What is your business's EIN?", answer: null, found_in: null, state: "open" },
        { field: "email", label: "Email", question: "Email?", answer: null, found_in: null, state: "open" },
        { field: "phone", label: "Phone", question: "Phone?", answer: null, found_in: null, state: "open" },
      ],
    });
  const body = () => document.getElementById("sfc-body")!;
  const card = (field: string) => body().querySelector<HTMLElement>('.sfc-card[data-field="' + field + '"]')!;

  it("questions: one in the middle (the company name first), the next one below, Check off", () => {
    body().innerHTML = "";
    wa().drawFlow(open());
    expect(card("company_name").classList.contains("sfc-cur")).toBe(true);
    expect(card("company_name").textContent).toContain("Ask this first");
    // the company name cannot be skipped
    expect(card("company_name").querySelector('[data-sfc="skip"]')).toBeNull();
    expect(card("company_name").querySelector('[data-sfc="send"][data-field="company_name"]')).not.toBeNull();
    expect(card("ein").classList.contains("sfc-next")).toBe(true);
    expect((body().querySelector('[data-sfc="run"]') as HTMLButtonElement).disabled).toBe(true);
    expect(body().textContent).toContain("Needs the company name");
  });

  it("a sent question moves up as a line; the next one takes the middle; answers turn green", () => {
    body().innerHTML = "";
    wa().drawFlow(open());
    const sameEl = card("ein");
    const asked = open();
    asked.questions[0] = { ...asked.questions[0], state: "answered", answer: "Sunrise Cafe LLC" };
    asked.questions[1] = { ...asked.questions[1], state: "asked" };
    asked.answered = 1;
    asked.can_run = true;
    wa().drawFlow(asked);
    // the same card element moves (so it glides), it is not drawn again
    expect(card("ein")).toBe(sameEl);
    expect(card("ein").classList.contains("sfc-done")).toBe(true);
    expect(card("ein").textContent).toContain("Sent · waiting for the answer");
    expect(card("company_name").querySelector(".sfc-mini")!.classList.contains("sfc-ok")).toBe(true);
    expect(card("company_name").textContent).toContain("Sunrise Cafe LLC");
    expect(card("email").classList.contains("sfc-cur")).toBe(true);
    expect(card("email").textContent).toContain("Ask next");
    expect(card("email").querySelector('[data-sfc="skip"]')).not.toBeNull();
    // every line can be asked again
    expect(card("ein").querySelector('[data-sfc="ask-again"]')).not.toBeNull();
    expect(body().querySelector(".sfc-big-n")!.textContent).toBe("1");
    expect((body().querySelector('[data-sfc="run"]') as HTMLButtonElement).disabled).toBe(false);
  });

  it("older lines wait above and come down with the mouse wheel", () => {
    body().innerHTML = "";
    const all = open();
    all.questions = all.questions.map((q: any) => ({ ...q, state: "asked" }));
    all.questions[3] = { ...all.questions[3], state: "open" };
    wa().drawFlow(all);
    // No "+N earlier" button any more.
    expect(body().querySelector(".sfc-earlier")).toBeNull();
    const stage = body().querySelector<HTMLElement>(".sfc-stage")!;
    // 3 done: the 2 newest show, the oldest (company_name) waits above.
    expect(card("company_name").classList.contains("sfc-above")).toBe(true);
    expect(stage.classList.contains("sfc-more-above")).toBe(true);
    const wheel = (deltaY: number) => {
      const e = new WheelEvent("wheel", { deltaY, cancelable: true, bubbles: true });
      stage.dispatchEvent(e);
      return e.defaultPrevented;
    };
    // Up: the oldest line comes down into view.
    expect(wheel(-100)).toBe(true);
    expect(card("company_name").classList.contains("sfc-above")).toBe(false);
    expect(stage.classList.contains("sfc-more-above")).toBe(false);
    // Up again at the top: the panel scrolls as usual.
    expect(wheel(-100)).toBe(false);
    // Down: back to the question to ask.
    expect(wheel(100)).toBe(true);
    expect(card("company_name").classList.contains("sfc-above")).toBe(true);
  });

  it("the wheel down brings later questions up, one at a time, to send early", () => {
    body().innerHTML = "";
    wa().drawFlow(open());
    const stage = body().querySelector<HTMLElement>(".sfc-stage")!;
    const wheel = (deltaY: number) => {
      const e = new WheelEvent("wheel", { deltaY, cancelable: true, bubbles: true });
      stage.dispatchEvent(e);
      return e.defaultPrevented;
    };
    // company_name is the question to ask; ein, email, phone come later.
    expect(wheel(100)).toBe(true);
    expect(card("ein").classList.contains("sfc-browse")).toBe(true);
    expect(card("ein").textContent).toContain("Next question");
    expect(card("company_name").classList.contains("sfc-above")).toBe(true);
    expect(wheel(100)).toBe(true);
    expect(card("email").classList.contains("sfc-browse")).toBe(true);
    expect(wheel(100)).toBe(true);
    expect(card("phone").classList.contains("sfc-browse")).toBe(true);
    // The last one: the panel scrolls as usual.
    expect(wheel(100)).toBe(false);
    // Up goes back to the question to ask.
    wheel(-100);
    wheel(-100);
    wheel(-100);
    expect(card("company_name").classList.contains("sfc-cur")).toBe(true);
    expect(card("company_name").classList.contains("sfc-above")).toBe(false);
    expect(card("company_name").textContent).toContain("Ask this first");
  });

  it("result: the dial, one sentence, three counts and tabs; the email not confirmed by a code is a note", () => {
    const r = wa().resultHtml2({
      ...state(),
      status: "ready",
      risk_score: 45,
      risk_level: "caution",
      result: {
        cards: [
          { key: "email_code", label: "Email confirmed", value: "Not confirmed by a code", type: "info" },
          { key: "free_email", label: "Email address", value: "Free email", type: "caution" },
          { key: "bank_name", label: "Bank account name", value: "Different name", type: "caution" },
          { key: "x", label: "Scam reports", value: "None", type: "good" },
        ],
        records: [],
        counts: null,
        full_result: true,
      },
    });
    body().innerHTML = r;
    expect(body().querySelector(".safely-dial-num b")!.textContent).toBe("45");
    expect(body().querySelector(".safely-stage-say em")!.textContent).toBe("2 things");
    expect(body().textContent).toContain("2 warnings");
    expect(body().querySelector('[data-safely-pane="pay"]')!.textContent).toBe("Before you approve");
    expect(body().querySelectorAll(".safely-check-row").length).toBe(8);
    expect(body().querySelector(".safely-seg-link")!.getAttribute("data-safely-url")).toContain("/merchants/c1");
    expect(document.querySelector('[data-sfc="decide"][data-decision="approve"]')).not.toBeNull();
    // a note is not a warning card
    expect(body().querySelectorAll(".safely-tag-flag").length).toBe(2);
  });

  it("result: Why lists every card that needs a look, and no fine cards or notes", () => {
    const r = wa().resultHtml2({
      ...state(),
      status: "ready",
      risk_score: 80,
      risk_level: "high",
      result: {
        cards: [
          { key: "a", label: "Email address", value: "Free email", type: "caution" },
          { key: "b", label: "Bank account name", value: "Different name", type: "bad" },
          { key: "c", label: "Website", value: "New domain", type: "caution" },
          { key: "d", label: "Phone type", value: "Internet number", type: "caution" },
          { key: "e", label: "Scam reports", value: "None", type: "good" },
          { key: "f", label: "Email confirmed", value: "Not confirmed by a code", type: "info" },
        ],
        records: [],
        counts: null,
        full_result: true,
      },
    });
    body().innerHTML = r;
    const titles = Array.from(body().querySelectorAll(".safely-cards .safely-card b")).map((b) => b.textContent);
    // all four, serious first (more than the old three)
    expect(titles).toEqual(["Bank account name", "Email address", "Website", "Phone type"]);
    expect(body().querySelector(".safely-cards .safely-card-ok")).toBeNull();
    expect(body().querySelector(".safely-cards")!.textContent).not.toContain("Scam reports");
  });

  it("result: the counts match the dashboard page: notes are not fine, outside records count", () => {
    const r = wa().resultHtml2({
      ...state(),
      status: "ready",
      risk_score: 40,
      risk_level: "caution",
      result: {
        cards: [
          { key: "a", label: "Email address", value: "Free email", type: "caution" },
          { key: "b", label: "EIN", value: "Matches the SEC", type: "good" },
          { key: "c", label: "Driver's license", value: "Not uploaded", type: "info" },
        ],
        records: [{ label: "Sanctions lists", value: "Not on the lists", type: "good" }],
        counts: null,
        full_result: true,
      },
    });
    body().innerHTML = r;
    // 2 fine (EIN + Sanctions lists), not 3: the note is left out.
    expect(body().textContent).toContain("2 fine");
    expect(body().textContent).toContain("1 warning");
  });

  it("result: an outside record that found nothing needs a look; one not checked does not", () => {
    const r = wa().resultHtml2({
      ...state(),
      status: "ready",
      risk_score: 30,
      risk_level: "caution",
      result: {
        cards: [{ key: "a", label: "Email address", value: "Free email", type: "caution" }],
        records: [
          { label: "US stock market (SEC)", value: "Not found", type: "info" },
          { label: "Website history", value: "Not checked", type: "info" },
          { label: "Sanctions lists", value: "Not on the lists", type: "good" },
        ],
        counts: null,
        full_result: true,
      },
    });
    body().innerHTML = r;
    const titles = Array.from(body().querySelectorAll(".safely-cards .safely-card b")).map((b) => b.textContent);
    expect(titles).toEqual(["Email address", "US stock market (SEC)"]);
    expect(body().textContent).toContain("1 fine");
    expect(body().textContent).toContain("2 warnings");
  });

  it("result: says nothing needs a look when every card is fine", () => {
    const r = wa().resultHtml2({
      ...state(),
      status: "ready",
      risk_score: 5,
      risk_level: "low",
      result: { cards: [{ key: "e", label: "Scam reports", value: "None", type: "good" }], records: [], counts: null, full_result: true },
    });
    body().innerHTML = r;
    expect(body().querySelector(".safely-cards")!.textContent).toContain("Nothing needs a look");
  });
});

describe("the flow", () => {
  const click = (sel: string) => (document.querySelector(sel) as HTMLElement).click();
  const settle = () => new Promise((r) => setTimeout(r, 0));

  it("opens like the listing panel and asks to sign in when signed out", async () => {
    (fakeChrome.storage.local as any).get = vi.fn().mockResolvedValue({});
    // the round button, the toolbar and the panel of the listing panel
    expect(document.querySelector("#safely-root #safely-toolbar .safely-fab-logo")).not.toBeNull();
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
    expect(document.getElementById("sfc-body")!.textContent).toContain("EIN");
    expect(document.getElementById("sfc-body")!.textContent).toContain("Sent · waiting for the answer");
    // no Risk / Details before the result: the chat icon stays
    expect((document.getElementById("sfc-open") as HTMLElement).style.display).toBe("flex");
    expect((document.getElementById("sfc-score") as HTMLElement).style.display).toBe("none");
  });

  it("send: one tap writes and sends the question, marks it asked, and the panel stays open", async () => {
    replies["POST /chat-checks/c1/asked"] = { status: 200, text: JSON.stringify(state()) };
    const pressed = vi.fn();
    const sendBtn = document.querySelector('footer button[aria-label="Send"]') as HTMLElement;
    sendBtn.addEventListener("click", pressed);
    document.getElementById("sfc-body")!.innerHTML = wa().questionsHtml(
      state({ questions: [{ field: "ein", label: "EIN", question: "What is your business's EIN?", answer: null, found_in: null, state: "open" }] }),
    );
    click('[data-sfc="send"][data-field="ein"]');
    await new Promise((r) => setTimeout(r, 250));
    for (let i = 0; i < 4; i++) await settle();
    expect(pressed).toHaveBeenCalledTimes(1);
    const asked = sent.find((m) => m.url.endsWith("/chat-checks/c1/asked"));
    expect(JSON.parse(asked.body)).toEqual({ field: "ein" });
    expect(document.getElementById("safely-panel")!.classList.contains("safely-visible")).toBe(true);
    sendBtn.removeEventListener("click", pressed);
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
    // the result: the score on the round button, Check again / Start over under More
    expect((document.getElementById("sfc-score") as HTMLElement).style.display).toBe("flex");
    expect(document.getElementById("sfc-score")!.textContent).toContain("40");
    click('[data-sfc="more"]');
    await settle();
    expect(document.querySelector('[data-sfc="again"]:not([data-over])')!.textContent).toContain("Check again");
    expect(document.querySelector('[data-sfc="again"][data-over="1"]')!.textContent).toContain("Start over");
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
    expect(document.querySelector('[data-sfc="run"]')!.textContent).toBe("Check this business");
    expect((document.getElementById("sfc-score") as HTMLElement).style.display).toBe("none");
  });

  it("a new message the server did not save is sent again a little later", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      // The server fails once (a slow read, a dropped connection).
      replies["POST /chat-checks/c2/messages"] = { status: 500, text: "{}" };
      const list = document.querySelector("#main .list") as HTMLElement;
      list.insertAdjacentHTML(
        "beforeend",
        '<div data-id="false_111@c.us_D4" class="message-in"><div class="copyable-text" data-pre-plain-text="[10:40, 12/17/2026] Sunrise: ">' +
          '<span class="selectable-text">Our site is sunrise.example</span></div></div>',
      );
      const posts = () =>
        sent.filter((m) => m.url.endsWith("/chat-checks/c2/messages") && JSON.parse(m.body).messages.some((x: any) => x.id.endsWith("_D4")));
      await vi.advanceTimersByTimeAsync(3000);
      expect(posts()).toHaveLength(1);
      // Then it works: the same message goes again, on its own, after 4 s.
      replies["POST /chat-checks/c2/messages"] = { status: 200, text: JSON.stringify({ ...state(), id: "c2" }) };
      await vi.advanceTimersByTimeAsync(4100);
      expect(posts()).toHaveLength(2);
      // Saved now: not sent a third time.
      await vi.advanceTimersByTimeAsync(20000);
      expect(posts()).toHaveLength(2);
    } finally {
      document.querySelector('[data-id="false_111@c.us_D4"]')?.remove();
      vi.useRealTimers();
    }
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
