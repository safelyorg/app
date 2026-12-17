"use strict";
// The top menu's two dropdowns (Resources and Company).
// They are <details class="dd"> boxes, so they open and close without
// this file. This file only adds three small things:
// - opening one dropdown closes the other,
// - a click anywhere outside closes them,
// - Escape closes them, and so does following a link inside one.
// It also draws the language picker (see below).
(function () {
    "use strict";
    function dropdowns() {
        return Array.prototype.slice.call(document.querySelectorAll("details.dd"));
    }
    function closeAll(except) {
        dropdowns().forEach((dd) => {
            if (dd !== except)
                dd.open = false;
        });
    }
    function setup() {
        dropdowns().forEach((dd) => {
            dd.addEventListener("toggle", () => {
                if (dd.open)
                    closeAll(dd);
            });
            dd.querySelectorAll("a").forEach((link) => {
                link.addEventListener("click", () => {
                    dd.open = false;
                });
            });
        });
        document.addEventListener("click", (e) => {
            const target = e.target;
            const inside = dropdowns().some((dd) => target !== null && dd.contains(target));
            if (!inside)
                closeAll();
        });
        document.addEventListener("keydown", (e) => {
            if (e.key === "Escape")
                closeAll();
        });
        // A link in the phone menu closes the phone menu.
        const navToggle = document.getElementById("nav-toggle");
        document.querySelectorAll(".drawer a").forEach((link) => {
            link.addEventListener("click", () => {
                if (navToggle)
                    navToggle.checked = false;
            });
        });
    }
    // ---------- language picker ----------
    // i18n.js fills a plain <select data-safely-lang-select> and listens
    // to it. A plain select looks like the browser's own box, so this
    // hides it and shows a nicer button and list on top of it. Picking a
    // language sets the hidden select and tells i18n.js about it.
    const LANG_NAMES = {
        en: "English",
        "pt-br": "Português (Brasil)",
    };
    const CHEV = '<svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
    const TICK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5" aria-hidden="true"><path d="M20 6L9 17l-5-5"/></svg>';
    const langBoxes = [];
    function closeLangs(except) {
        langBoxes.forEach((box) => {
            if (box === except)
                return;
            box.classList.remove("open");
            box.querySelector(".lang-btn")?.setAttribute("aria-expanded", "false");
        });
    }
    function buildLangPicker(select) {
        const box = document.createElement("div");
        box.className = "lang-dd";
        const button = document.createElement("button");
        button.type = "button";
        button.className = "lang-btn";
        button.setAttribute("aria-haspopup", "listbox");
        button.setAttribute("aria-expanded", "false");
        button.setAttribute("aria-label", select.getAttribute("aria-label") || "Choose language");
        const menu = document.createElement("ul");
        menu.className = "lang-menu";
        menu.setAttribute("role", "listbox");
        box.appendChild(button);
        box.appendChild(menu);
        select.classList.add("lang-native");
        select.insertAdjacentElement("afterend", box);
        langBoxes.push(box);
        const draw = () => {
            const current = select.options[select.selectedIndex];
            button.innerHTML = "<span>" + (current ? current.text : "EN") + "</span>" + CHEV;
            menu.innerHTML = "";
            Array.prototype.forEach.call(select.options, (opt) => {
                const li = document.createElement("li");
                const item = document.createElement("button");
                item.type = "button";
                item.className = "lang-opt";
                item.setAttribute("role", "option");
                item.setAttribute("aria-selected", String(opt.value === select.value));
                const code = document.createElement("span");
                code.className = "code";
                code.textContent = opt.text;
                const name = document.createElement("span");
                // Home page options hold the language code; the tools and blog
                // pages hold a page address and the code in data-lang.
                name.textContent = LANG_NAMES[opt.dataset.lang || opt.value] || opt.text;
                const tick = document.createElement("span");
                tick.className = "tick";
                tick.innerHTML = TICK;
                item.appendChild(code);
                item.appendChild(name);
                item.appendChild(tick);
                item.addEventListener("click", () => {
                    closeLangs();
                    if (select.value !== opt.value) {
                        select.value = opt.value;
                        select.dispatchEvent(new Event("change"));
                    }
                    draw();
                });
                li.appendChild(item);
                menu.appendChild(li);
            });
        };
        button.addEventListener("click", (e) => {
            e.stopPropagation();
            const opening = !box.classList.contains("open");
            closeLangs();
            closeAll();
            if (opening) {
                draw();
                box.classList.add("open");
                button.setAttribute("aria-expanded", "true");
            }
        });
        box.addEventListener("click", (e) => e.stopPropagation());
        draw();
        // i18n.js changes the select by itself (saved language, another
        // tab), so redraw when the page language changes.
        new MutationObserver(draw).observe(document.documentElement, {
            attributes: true,
            attributeFilter: ["lang"],
        });
    }
    function setupLanguage() {
        document
            .querySelectorAll("select[data-safely-lang-select], select[data-tools-lang]")
            .forEach(buildLangPicker);
        document.addEventListener("click", () => closeLangs());
        document.addEventListener("keydown", (e) => {
            if (e.key === "Escape")
                closeLangs();
        });
    }
    function start() {
        setup();
        setupLanguage();
    }
    // i18n.js runs first (its script tag comes first), so the select
    // already has its options when this runs.
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", start);
    }
    else {
        start();
    }
})();
