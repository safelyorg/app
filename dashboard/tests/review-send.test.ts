import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { loadScripts, global, readText } from "./load-script";

// Settings > Your review (ts/reviews.ts): loading your review, the
// stars, the counter, the checks before sending, and sending it.
// Runs on the real index.html with the server mocked.

let reviewMine: any = { review: null };
let saveAnswer: { status: number; body: any } = { status: 200, body: {} };
const fetchMock = vi.fn(async (url: string, init?: any) => {
  if (url.endsWith("/reviews/mine")) return { ok: true, status: 200, json: async () => reviewMine };
  if (url.endsWith("/reviews") && init?.method === "POST") {
    return { ok: saveAnswer.status < 400, status: saveAnswer.status, json: async () => saveAnswer.body };
  }
  return { ok: false, status: 404, json: async () => ({}) };
});

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const settle = async () => {
  for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0));
};
const star = (n: number) => (document.querySelector('.review-star[data-value="' + n + '"]') as HTMLButtonElement).click();
const type = (id: string, value: string) => {
  const input = el<HTMLInputElement>(id);
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
};
const error = () => (el("review-error").classList.contains("hidden") ? "" : el("review-error").textContent);
const posts = () => fetchMock.mock.calls.filter((c) => c[1]?.method === "POST");

// A form that passes every check.
function fillGood(): void {
  global("updateAvatar")(true);
  star(4);
  type("review-name", "Ana");
  type("review-body", "Safely showed the bank account did not match the company.");
  el<HTMLInputElement>("review-consent").checked = true;
}

beforeAll(async () => {
  const page = await readText("index.html");
  const body = (page.match(/<body[^>]*>([\s\S]*)<\/body>/) || ["", ""])[1].replace(/<script[\s\S]*?<\/script>/g, "");
  document.body.innerHTML = body;
  (globalThis as any).fetch = fetchMock;
  // updateAvatar(true) also asks for the photo itself; the test has none.
  vi.spyOn(console, "error").mockImplementation(() => {});
  (window as any).safelyAuth = { getToken: () => "t", authHeader: () => ({ Authorization: "Bearer t" }), logout: vi.fn() };
  el("settings-name").textContent = "Ana Souza";
  // profile.ts holds accountHasAvatar, which reviews.ts reads.
  await loadScripts(["ts/shared.ts", "ts/profile.ts", "ts/reviews.ts"]);
  document.dispatchEvent(new Event("DOMContentLoaded"));
});

beforeEach(() => {
  fetchMock.mockClear();
  saveAnswer = { status: 200, body: {} };
  el("review-error").classList.add("hidden");
});

describe("loading", () => {
  it("opening Settings loads your review once and fills the form", async () => {
    reviewMine = {
      review: { id: 1, display_name: "Ana", role: "Buyer", rating: 5, body: "Very useful tool for checks.", status: "pending", has_photo: true },
    };
    const radio = el<HTMLInputElement>("view-settings");
    radio.checked = true;
    radio.dispatchEvent(new Event("change"));
    await settle();
    radio.dispatchEvent(new Event("change"));
    await settle();
    expect(fetchMock.mock.calls.filter((c) => String(c[0]).endsWith("/reviews/mine"))).toHaveLength(1);
    expect(el<HTMLInputElement>("review-name").value).toBe("Ana");
    expect(el<HTMLTextAreaElement>("review-body").value).toBe("Very useful tool for checks.");
    expect(el<HTMLInputElement>("review-consent").checked).toBe(true);
    expect(el("review-status").textContent).toBe("Going live soon");
    expect(el("review-submit").textContent).toBe("Update review");
    expect(document.querySelectorAll('.review-star[aria-pressed="true"]')).toHaveLength(5);
  });
});

describe("the form", () => {
  it("a star click lights that many stars", () => {
    star(3);
    expect(document.querySelectorAll('.review-star[aria-pressed="true"]')).toHaveLength(3);
    expect(document.querySelector('.review-star[data-value="3"]')!.classList.contains("text-amber")).toBe(true);
    expect(document.querySelector('.review-star[data-value="4"]')!.classList.contains("text-amber")).toBe(false);
  });

  it("the counter shows the length and turns red past 600", () => {
    type("review-body", "  twelve chars  ");
    expect(el("review-counter").textContent).toBe("12/600");
    type("review-body", "x".repeat(601));
    expect(el("review-counter").textContent).toBe("601/600");
    expect(el("review-counter").classList.contains("text-coral")).toBe(true);
  });
});

describe("checks before sending", () => {
  const cases: [string, () => void, string][] = [
    ["no account photo", () => global("updateAvatar")(false), "add your account photo"],
    ["no name", () => type("review-name", "  "), "enter your name"],
    ["too short", () => type("review-body", "Too short"), "at least 20 characters"],
    ["too long", () => type("review-body", "x".repeat(601)), "at most 600 characters"],
    ["no consent", () => (el<HTMLInputElement>("review-consent").checked = false), "allow Safely to show"],
  ];
  for (const [name, spoil, words] of cases) {
    it(name + ": says why and sends nothing", () => {
      fillGood();
      spoil();
      el("review-submit").click();
      expect(error()).toContain(words);
      expect(posts()).toHaveLength(0);
    });
  }
});

describe("sending", () => {
  it("sends the review and says thank you", async () => {
    fillGood();
    type("review-role", "  ");
    saveAnswer = {
      status: 200,
      body: { id: 1, display_name: "Ana", role: null, rating: 4, body: "Safely showed the bank account did not match the company.", status: "approved", has_photo: true },
    };
    el("review-submit").click();
    await settle();
    expect(posts()).toHaveLength(1);
    expect(JSON.parse(posts()[0][1].body)).toEqual({
      display_name: "Ana",
      role: null,
      rating: 4,
      body: "Safely showed the bank account did not match the company.",
      consent: true,
    });
    expect(el("review-success").classList.contains("hidden")).toBe(false);
    expect(el("review-status").textContent).toBe("Live on safely.sh");
    expect(el<HTMLButtonElement>("review-submit").disabled).toBe(false);
  });

  it("shows the server's reason when it refuses", async () => {
    fillGood();
    saveAnswer = { status: 400, body: { error: "Please add a photo." } };
    el("review-submit").click();
    await settle();
    expect(error()).toBe("Please add a photo.");
    expect(el("review-submit").textContent).not.toBe("Saving...");
  });
});
