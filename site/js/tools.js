"use strict";
/**
 * Safely "Free Tools" and "Blog" pages: the /tools list, the /blog list,
 * each /tools/<tool> and each /blog/<blog>, in every language
 * (/pt-br/tools, /pt-br/blog, /pt-br/blog/...).
 *
 * 1. Old links: the blogs used to be behind a "Blogs" switch on the
 *    tools page (/tools#blogs). They have their own page now, so
 *    /tools#blogs opens /blog (and /pt-br/tools#blogs opens /pt-br/blog).
 * 2. Language menu: each option is the address of this page in that
 *    language (the server writes it). Picking one saves the choice with
 *    the same key as i18n.ts, so the rest of the site follows, then
 *    opens that page.
 * 3. A visitor who already chose a language on another page is taken
 *    to the same page in that language, when it exists.
 * 4. "Show more": each list shows 6 cards, then 3 more (one row) per
 *    click. The button goes away when all are shown.
 *
 * Each tool's own box (the form and the result) has its own script,
 * loaded by the box itself. This file only runs the page around it.
 */
(function () {
    "use strict";
    const STORAGE_KEY = "safely_lang"; // same key as i18n.ts
    const STEP = 3;
    const BLOGS_HASH = "#blogs"; // old address of the blogs, see openOldBlogsLink
    function readChoice() {
        const fromLink = new URLSearchParams(window.location.search)
            .get("lang")
            ?.toLowerCase();
        if (fromLink)
            return fromLink === "pt" ? "pt-br" : fromLink;
        try {
            return localStorage.getItem(STORAGE_KEY);
        }
        catch {
            return null;
        }
    }
    function saveChoice(code) {
        try {
            localStorage.setItem(STORAGE_KEY, code);
        }
        catch {
            // private window: the menu still works, the choice is just not kept
        }
    }
    /** /tools#blogs (an old link) -> /blog. Returns true when it moves. */
    function openOldBlogsLink() {
        if (window.location.hash !== BLOGS_HASH)
            return false;
        const m = window.location.pathname.match(/^(\/[a-z-]+)?\/tools\/?$/);
        if (!m)
            return false;
        window.location.replace((m[1] ?? "") + "/blog" + window.location.search);
        return true;
    }
    function setupLanguage() {
        const pageLang = document.documentElement.dataset.toolsLang ?? "en";
        const selects = document.querySelectorAll("select[data-tools-lang]");
        selects.forEach((sel) => {
            sel.setAttribute("autocomplete", "off");
            const current = sel.querySelector(`option[data-lang="${pageLang}"]`);
            if (current)
                sel.value = current.value;
            sel.addEventListener("change", () => {
                const picked = sel.selectedOptions[0];
                if (!picked)
                    return;
                saveChoice(picked.dataset.lang ?? "en");
                window.location.href = picked.value;
            });
        });
        const choice = readChoice();
        if (!choice || choice === pageLang || !selects[0])
            return;
        // Only move to the same page in the chosen language. If this tool or
        // blog is not translated yet, the visitor stays on it.
        const match = selects[0].querySelector(`option[data-lang="${choice}"][data-exact="true"]`);
        if (match) {
            saveChoice(choice);
            window.location.replace(match.value);
        }
    }
    function setupShowMore() {
        document.querySelectorAll("[data-more]").forEach((btn) => {
            const list = btn.closest("[data-list]")?.querySelector("ul.tool-cards");
            if (!list)
                return;
            btn.hidden = false;
            btn.addEventListener("click", () => {
                const next = Array.from(list.querySelectorAll("li[hidden]")).slice(0, STEP);
                next.forEach((li) => {
                    li.hidden = false;
                });
                // Keyboard users land on the first new card.
                next[0]?.querySelector("a")?.focus();
                if (!list.querySelector("li[hidden]"))
                    btn.hidden = true;
            });
        });
    }
    function init() {
        if (openOldBlogsLink())
            return;
        setupLanguage();
        setupShowMore();
    }
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init);
    }
    else {
        init();
    }
})();
