"use strict";
/**
 * The count next to Vendors / Merchants in the menu: forms ready to
 * review. vendors.ts and home.ts call it when they load the list.
 * 0 hides it.
 */
function setNavBadge(kind, count) {
    document.querySelectorAll('[data-nav-badge="' + kind + '"]').forEach((el) => {
        el.textContent = count > 99 ? "99+" : String(count);
        el.hidden = !(count > 0);
    });
}
/**
 * Side menu: the button next to the logo folds the menu to icons
 * only. When folded, only the logo shows; pointing at it turns it
 * into the button that opens the menu again. The choice is
 * remembered on this computer. When folded, each icon shows its
 * name on hover (title).
 * On phones the menu is a slide-in drawer and this button is hidden
 * (dashboard.css).
 */
(function () {
    "use strict";
    const KEY = "safely_nav_folded";
    function setFolded(folded) {
        document.body.classList.toggle("nav-folded", folded);
        const btn = document.getElementById("nav-fold");
        if (btn) {
            btn.setAttribute("aria-expanded", String(!folded));
            btn.setAttribute("aria-label", folded ? "Open the menu" : "Fold the menu");
        }
        // Each menu item gets its name as a tooltip, in the page's language.
        document
            .querySelectorAll("#sidebar nav > label")
            .forEach((label) => {
            // With both setups, the two "Watching" items use their long names.
            const both = document.body.dataset.checksFor === "both";
            const span = (both && label.querySelector(".nav-long")) || label.querySelector("span[data-i18n]");
            const name = span?.textContent?.trim() ?? "";
            if (folded && name)
                label.title = name;
            else
                label.removeAttribute("title");
        });
    }
    function init() {
        const btn = document.getElementById("nav-fold");
        if (!btn)
            return;
        let folded = false;
        try {
            folded = localStorage.getItem(KEY) === "1";
        }
        catch {
            // private window: the menu starts open
        }
        setFolded(folded);
        btn.addEventListener("click", () => {
            folded = !document.body.classList.contains("nav-folded");
            setFolded(folded);
            try {
                localStorage.setItem(KEY, folded ? "1" : "0");
            }
            catch {
                // not remembered, still works
            }
        });
    }
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init);
    }
    else {
        init();
    }
})();
