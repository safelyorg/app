import { describe, it, expect, beforeAll } from "vitest";
import { loadScripts, global, readText } from "./load-script";

// Settings > Write a review (ts/settings.ts): the intro line and the
// placeholders follow who the account checks, suppliers or merchants.

beforeAll(async () => {
  await loadScripts(["ts/i18n.ts", "ts/shared.ts", "ts/settings.ts"]);
});

function form(checksFor: string): void {
  document.body.innerHTML =
    '<div id="review-desc"></div><input id="review-role" /><textarea id="review-body"></textarea>';
  if (checksFor) document.body.dataset.checksFor = checksFor;
  else delete document.body.dataset.checksFor;
  global("setReviewPlaceholders")();
}

const body = () => (document.getElementById("review-body") as HTMLTextAreaElement).placeholder;
const role = () => (document.getElementById("review-role") as HTMLInputElement).placeholder;
const desc = () => document.getElementById("review-desc")!.textContent || "";

describe("review form", () => {
  it("suppliers (the default): buyer words", () => {
    form("");
    expect(body()).toContain("supplier");
    expect(role()).toContain("Buyer");
    expect(desc()).toContain("other buyers");
  });

  it("merchants: merchant words, never 'supplier'", () => {
    form("merchants");
    expect(body()).toContain("merchant");
    expect(body()).not.toContain("supplier");
    expect(role()).toContain("Risk team");
    expect(desc()).toContain("banks and payment companies");
  });

  it("follows a change back to suppliers", () => {
    form("merchants");
    form("suppliers");
    expect(body()).toContain("supplier");
  });

  it("every merchant text has a Portuguese version, using 'comerciante'", async () => {
    const pt = JSON.parse(await readText("locales/pt-br.json"));
    const get = (k: string) => k.split(".").reduce((o: any, p) => (o ? o[p] : undefined), pt) ?? pt[k];
    for (const key of ["dash.review.body_placeholder_merchant", "dash.review.role_placeholder_merchant", "dash.review.desc_merchant"]) {
      expect(get(key), key).toBeTruthy();
    }
    expect(get("dash.review.body_placeholder_merchant")).toContain("comerciante");
    expect(JSON.stringify(pt)).not.toContain("lojista");
  });
});
