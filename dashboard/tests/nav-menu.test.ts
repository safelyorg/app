import { describe, it, expect, beforeAll } from "vitest";
import { loadScript, global } from "./load-script";

// The side menu (ts/nav_fold.ts): the count next to Vendors / Merchants,
// and the button that folds the menu to icons, remembered on this computer.

const PAGE =
  '<div id="sidebar"><button id="nav-fold" type="button"></button><nav>' +
  '<label for="view-home"><span data-i18n="dash.nav.home">Home</span></label>' +
  '<label for="view-vendors"><span data-i18n="dash.nav.vendors">Vendors</span>' +
  '<b data-nav-badge="vendor" hidden></b></label>' +
  "</nav></div>";

beforeAll(async () => {
  localStorage.setItem("safely_nav_folded", "1");
  document.body.innerHTML = PAGE;
  await loadScript("ts/nav_fold.ts");
});

const badge = () => document.querySelector('[data-nav-badge="vendor"]') as HTMLElement;
const btn = () => document.getElementById("nav-fold") as HTMLButtonElement;
const labels = () => Array.from(document.querySelectorAll<HTMLLabelElement>("#sidebar nav > label"));

describe("menu count", () => {
  it("shows the number of forms ready to review", () => {
    global("setNavBadge")("vendor", 3);
    expect(badge().textContent).toBe("3");
    expect(badge().hidden).toBe(false);
  });

  it("0 hides it, and over 99 shows 99+", () => {
    global("setNavBadge")("vendor", 0);
    expect(badge().hidden).toBe(true);
    global("setNavBadge")("vendor", 150);
    expect(badge().textContent).toBe("99+");
  });

  it("only changes the count it names", () => {
    global("setNavBadge")("vendor", 2);
    global("setNavBadge")("merchant", 9);
    expect(badge().textContent).toBe("2");
  });
});

describe("folding the menu", () => {
  it("starts folded when that was remembered, with each item's name on hover", () => {
    expect(document.body.classList.contains("nav-folded")).toBe(true);
    expect(btn().getAttribute("aria-expanded")).toBe("false");
    expect(labels().map((l) => l.title)).toEqual(["Home", "Vendors"]);
  });

  it("the button opens it, drops the hover names and remembers it", () => {
    btn().click();
    expect(document.body.classList.contains("nav-folded")).toBe(false);
    expect(btn().getAttribute("aria-label")).toBe("Fold the menu");
    expect(labels().every((l) => !l.hasAttribute("title"))).toBe(true);
    expect(localStorage.getItem("safely_nav_folded")).toBe("0");
    btn().click();
    expect(localStorage.getItem("safely_nav_folded")).toBe("1");
  });
});
