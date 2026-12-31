import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import { loadScript } from "./load-script";

// Our own dropdown (ts/nice_select.ts): every <select class="vd-select">
// gets a button and a list in the site's style. The real select stays,
// hidden, and gets the value and a "change" when a choice is picked.

const SELECT =
  '<select id="sort" class="vd-select"><option value="newest">Newest first</option>' +
  '<option value="risk">Highest risk first</option><option value="name">Name</option></select>';

// The script watches the page for new dropdowns. When the test file ends,
// the page is closed, and that change would wake the watcher after the
// page is gone ("document is not defined"). So each watcher is kept here
// and switched off at the end.
const watchers: MutationObserver[] = [];

beforeAll(async () => {
  const Real = window.MutationObserver;
  (window as any).MutationObserver = class extends Real {
    constructor(cb: MutationCallback) {
      super(cb);
      watchers.push(this);
    }
  };
  document.body.innerHTML = '<div id="area">' + SELECT + '</div><select id="plain"><option>Plain</option></select>';
  await loadScript("ts/nice_select.ts");
  (window as any).MutationObserver = Real;
});

afterAll(() => {
  watchers.forEach((w) => w.disconnect());
});

const box = () => document.querySelector("#area .ns") as HTMLElement;
const btn = () => box().querySelector(".ns-btn") as HTMLButtonElement;
const menu = () => box().querySelector(".ns-menu") as HTMLElement;
const opts = () => Array.from(box().querySelectorAll<HTMLElement>(".ns-option"));
const select = () => document.getElementById("sort") as HTMLSelectElement;
const key = (target: Element, k: string) => target.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));
const waitDom = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  document.body.click(); // closes any open list
});

describe("nice dropdown", () => {
  it("wraps only vd-select dropdowns: a button with the chosen text, the real select hidden", () => {
    expect(box()).not.toBeNull();
    expect(select().parentElement).toBe(box());
    expect(select().classList.contains("ns-native")).toBe(true);
    expect(select().getAttribute("aria-hidden")).toBe("true");
    expect(btn().id).toBe("sort-btn");
    expect(btn().textContent).toBe("Newest first");
    expect(opts().map((o) => o.textContent)).toEqual(["Newest first", "Highest risk first", "Name"]);
    expect(document.getElementById("plain")!.parentElement!.classList.contains("ns")).toBe(false);
  });

  it("the button opens the list; a click outside closes it", () => {
    btn().click();
    expect(menu().hidden).toBe(false);
    expect(btn().getAttribute("aria-expanded")).toBe("true");
    document.body.click();
    expect(menu().hidden).toBe(true);
    expect(btn().getAttribute("aria-expanded")).toBe("false");
  });

  it("picking a choice sets the real select and sends change once", () => {
    const changed = vi.fn();
    select().addEventListener("change", changed);
    btn().click();
    opts()[1].click();
    expect(select().value).toBe("risk");
    expect(btn().textContent).toBe("Highest risk first");
    expect(opts()[1].getAttribute("aria-selected")).toBe("true");
    expect(menu().hidden).toBe(true);
    expect(changed).toHaveBeenCalledTimes(1);
    // The same choice again: no second change.
    btn().click();
    opts()[1].click();
    expect(changed).toHaveBeenCalledTimes(1);
    select().removeEventListener("change", changed);
  });

  it("works with the keyboard: arrows move, Enter picks, Escape closes", () => {
    key(btn(), "ArrowDown");
    expect(menu().hidden).toBe(false);
    expect(document.activeElement).toBe(opts()[1]); // the chosen one
    key(menu(), "ArrowDown");
    expect(document.activeElement).toBe(opts()[2]);
    key(menu(), "Enter");
    expect(select().value).toBe("name");
    expect(document.activeElement).toBe(btn());
    key(btn(), "ArrowUp");
    key(menu(), "Escape");
    expect(menu().hidden).toBe(true);
  });

  it("only one list is open at a time", async () => {
    const second = document.createElement("div");
    second.id = "area2";
    second.innerHTML = SELECT.replace('id="sort"', 'id="lang"');
    document.body.appendChild(second);
    await waitDom();
    const btn2 = document.querySelector("#area2 .ns-btn") as HTMLButtonElement;
    btn().click();
    btn2.click();
    expect(menu().hidden).toBe(true);
    expect((document.querySelector("#area2 .ns-menu") as HTMLElement).hidden).toBe(false);
    second.remove();
    await waitDom();
  });

  it("a dropdown added later is set up too, and a copied dead one is set up again", async () => {
    const later = document.createElement("div");
    later.id = "later";
    // A copy of the page's HTML: it already has the look, but no clicks.
    later.innerHTML = box().outerHTML.replace('id="sort"', 'id="copy"').replace('id="sort-btn"', 'id="old-btn"');
    document.body.appendChild(later);
    await waitDom();
    const copies = later.querySelectorAll(".ns");
    expect(copies).toHaveLength(1);
    const b = later.querySelector(".ns-btn") as HTMLButtonElement;
    expect(b.id).toBe("copy-btn");
    b.click();
    expect((later.querySelector(".ns-menu") as HTMLElement).hidden).toBe(false);
    later.remove();
    // Lets the page's watcher see the removal before the test ends, so it
    // never runs after the page is gone ("document is not defined").
    await waitDom();
  });
});
