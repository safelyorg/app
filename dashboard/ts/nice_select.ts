/**
 * Our own dropdown, in the site's style, for every
 * <select class="vd-select"> (Vendors: Sort, Form language...).
 *
 * The browser draws a normal dropdown's open list itself and it can't
 * be styled, so a button and a list are shown in its place. The real
 * <select> stays in the page, hidden: picking a choice sets its value
 * and sends "change", so the code that reads it works as before.
 * Works for dropdowns added later too (the Vendors page redraws).
 */
(function () {
  "use strict";

  let openBox: HTMLElement | null = null;
  // Dropdowns that have their button working. A copy of the page's
  // HTML (the Vendors page keeps the open invite box when it redraws)
  // has the look but not the clicks, so it is set up again.
  const wired = new WeakSet<HTMLSelectElement>();

  // Takes a copied, dead button and list away, back to the plain select.
  function unwrap(select: HTMLSelectElement): void {
    const box = select.parentElement;
    if (!box || !box.classList.contains("ns")) return;
    box.parentNode?.insertBefore(select, box);
    box.remove();
    select.classList.remove("ns-native");
    select.removeAttribute("tabindex");
    select.removeAttribute("aria-hidden");
  }

  function close(focusButton = false): void {
    if (!openBox) return;
    const btn = openBox.querySelector<HTMLButtonElement>(".ns-btn");
    const menu = openBox.querySelector<HTMLElement>(".ns-menu");
    if (menu) menu.hidden = true;
    if (btn) {
      btn.setAttribute("aria-expanded", "false");
      if (focusButton) btn.focus();
    }
    openBox = null;
  }

  function options(box: HTMLElement): HTMLElement[] {
    return Array.from(box.querySelectorAll<HTMLElement>(".ns-option"));
  }

  function open(box: HTMLElement): void {
    if (openBox && openBox !== box) close();
    const btn = box.querySelector<HTMLButtonElement>(".ns-btn");
    const menu = box.querySelector<HTMLElement>(".ns-menu");
    if (!btn || !menu) return;
    menu.hidden = false;
    btn.setAttribute("aria-expanded", "true");
    // Near the right edge of the window: the list opens to the left.
    menu.classList.remove("is-right");
    if (menu.getBoundingClientRect().right > window.innerWidth - 8) menu.classList.add("is-right");
    openBox = box;
    const picked = options(box).find((o) => o.getAttribute("aria-selected") === "true") || options(box)[0];
    if (picked) picked.focus();
  }

  function pick(box: HTMLElement, option: HTMLElement): void {
    const select = box.querySelector<HTMLSelectElement>("select");
    const label = box.querySelector<HTMLElement>(".ns-label");
    if (!select) return;
    const value = option.dataset.value || "";
    options(box).forEach((o) => o.setAttribute("aria-selected", String(o === option)));
    if (label) label.textContent = option.textContent;
    close(true);
    if (select.value !== value) {
      select.value = value;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }

  function enhance(select: HTMLSelectElement): void {
    if (wired.has(select)) return;
    unwrap(select);
    wired.add(select);

    const box = document.createElement("span");
    box.className = "ns" + (select.classList.contains("w-full") ? " ns-block" : "");
    select.parentNode?.insertBefore(box, select);
    box.appendChild(select);
    select.classList.add("ns-native");
    select.tabIndex = -1;
    select.setAttribute("aria-hidden", "true");

    const btn = document.createElement("button");
    btn.type = "button";
    // The same look as the dropdown it stands for.
    btn.className = select.className.replace("ns-native", "").trim() + " ns-btn";
    btn.setAttribute("aria-haspopup", "listbox");
    btn.setAttribute("aria-expanded", "false");
    if (select.id) btn.id = select.id + "-btn";
    const label = document.createElement("span");
    label.className = "ns-label";
    const current = select.options[select.selectedIndex];
    label.textContent = current ? current.text : "";
    btn.appendChild(label);

    const menu = document.createElement("div");
    menu.className = "ns-menu";
    menu.setAttribute("role", "listbox");
    menu.hidden = true;
    Array.from(select.options).forEach((o) => {
      const item = document.createElement("div");
      item.className = "ns-option";
      item.setAttribute("role", "option");
      item.tabIndex = -1;
      item.dataset.value = o.value;
      item.setAttribute("aria-selected", String(o.selected));
      item.textContent = o.text;
      menu.appendChild(item);
    });

    box.appendChild(btn);
    box.appendChild(menu);

    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (openBox === box) close();
      else open(box);
    });
    btn.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        open(box);
      }
    });
    menu.addEventListener("click", (e) => {
      e.stopPropagation();
      const option = (e.target as HTMLElement).closest(".ns-option") as HTMLElement | null;
      if (option) pick(box, option);
    });
    menu.addEventListener("keydown", (e) => {
      const list = options(box);
      const at = list.indexOf(document.activeElement as HTMLElement);
      if (e.key === "ArrowDown") {
        e.preventDefault();
        list[Math.min(list.length - 1, at + 1)]?.focus();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        list[Math.max(0, at - 1)]?.focus();
      } else if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        if (list[at]) pick(box, list[at]);
      } else if (e.key === "Escape" || e.key === "Tab") {
        close(e.key === "Escape");
      }
    });
  }

  function enhanceAll(root: ParentNode = document): void {
    root.querySelectorAll<HTMLSelectElement>("select.vd-select").forEach(enhance);
  }

  function init(): void {
    enhanceAll();
    new MutationObserver(() => enhanceAll()).observe(document.body, { childList: true, subtree: true });
    document.addEventListener("click", () => close());
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") close(true);
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
