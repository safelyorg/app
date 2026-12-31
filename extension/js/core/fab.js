"use strict";
// The round Safely button, the same on every site (core/panel.ts on
// marketplaces and shop websites, chat/whatsapp.ts on WhatsApp):
//
// - Drag it anywhere. It starts at the bottom right and stays where it
//   is left (saved for each website in chrome.storage.local).
// - A click opens the panel right where the button is: above or below
//   it, to the left of it on the right half of the page and to the
//   right of it on the left half. Only when there is no room for the
//   panel does the button glide to the bottom right first; it then
//   stays there.
// - Hover: the button grows into a pill (the text comes from the panel:
//   the score and level, or what the panel offers).
//
// The panel itself (what it shows, when it closes) stays in panel.ts /
// whatsapp.ts. Loaded before them (manifest.json).
(function () {
    "use strict";
    if (window.__safelyFab)
        return;
    const STORAGE_KEY = "safely_fab_position";
    const SIZE = 28; // the round button (css/toolbar.css, 31 Dec: was 40)
    const MARGIN = 8;
    const GAP = 8;
    // Where the button starts: the bottom right.
    const HOME = { side: "right", x: 19, bottom: 56 };
    // Movement before a press counts as a drag, not a click (px).
    const DRAG_AFTER = 5;
    const GLIDE_MS = 380;
    function siteKey() {
        return location.hostname || "page";
    }
    function init(opts) {
        const { root, toolbar, panel } = opts;
        let pos = { ...HOME };
        function clamp(p) {
            const maxX = Math.max(MARGIN, window.innerWidth - SIZE - MARGIN);
            const maxY = Math.max(MARGIN, window.innerHeight - SIZE - MARGIN);
            return {
                side: p.side,
                x: Math.min(Math.max(p.x, MARGIN), maxX),
                bottom: Math.min(Math.max(p.bottom, MARGIN), maxY),
            };
        }
        // The root is a 0×0 point at the button's bottom corner on its side;
        // the button, the pill and the panel are placed from it (toolbar.css,
        // panel_shell.css).
        function apply(p) {
            pos = clamp(p);
            root.style.top = "auto";
            root.style.bottom = pos.bottom + "px";
            if (pos.side === "right") {
                root.style.right = pos.x + "px";
                root.style.left = "auto";
            }
            else {
                root.style.left = pos.x + "px";
                root.style.right = "auto";
            }
            root.classList.toggle("safely-fab-left", pos.side === "left");
        }
        function save() {
            try {
                chrome.storage.local.get(STORAGE_KEY, (r) => {
                    const all = (r && r[STORAGE_KEY]) || {};
                    all[siteKey()] = pos;
                    chrome.storage.local.set({ [STORAGE_KEY]: all });
                });
            }
            catch (e) {
                // Storage not reachable (extension reloaded): the position is
                // only kept until the page reloads.
            }
        }
        apply(HOME);
        try {
            chrome.storage.local.get(STORAGE_KEY, (r) => {
                const saved = r && r[STORAGE_KEY] && r[STORAGE_KEY][siteKey()];
                if (saved && (saved.side === "left" || saved.side === "right"))
                    apply(saved);
            });
        }
        catch (e) {
            // Keeps the bottom right.
        }
        window.addEventListener("resize", () => apply(pos));
        // The button's place from a point on screen (its top-left corner):
        // measured from the nearer side, so it keeps its place when the
        // window is resized.
        function fromCorner(left, top) {
            const right = window.innerWidth - left - SIZE;
            const side = left + SIZE / 2 > window.innerWidth / 2 ? "right" : "left";
            return {
                side,
                x: side === "right" ? right : left,
                bottom: window.innerHeight - top - SIZE,
            };
        }
        // ── Drag ──
        let pressed = false;
        let dragging = false;
        let startX = 0;
        let startY = 0;
        let startLeft = 0;
        let startTop = 0;
        let swallowClick = false;
        toolbar.addEventListener("pointerdown", (e) => {
            if (e.button !== 0)
                return;
            pressed = true;
            dragging = false;
            startX = e.clientX;
            startY = e.clientY;
            // The collapsed button's corner (the pill may be open on hover).
            const r = toolbar.getBoundingClientRect();
            startLeft = pos.side === "right" ? r.right - SIZE : r.left;
            startTop = r.bottom - SIZE;
        });
        window.addEventListener("pointermove", (e) => {
            if (!pressed)
                return;
            const dx = e.clientX - startX;
            const dy = e.clientY - startY;
            if (!dragging) {
                if (Math.abs(dx) < DRAG_AFTER && Math.abs(dy) < DRAG_AFTER)
                    return;
                dragging = true;
                toolbar.classList.remove("safely-toolbar-expanded");
                root.classList.add("safely-fab-dragging");
                if (opts.onDragStart)
                    opts.onDragStart();
            }
            e.preventDefault();
            apply(fromCorner(startLeft + dx, startTop + dy));
        }, { passive: false });
        window.addEventListener("pointerup", () => {
            if (!pressed)
                return;
            pressed = false;
            if (dragging) {
                dragging = false;
                root.classList.remove("safely-fab-dragging");
                swallowClick = true;
                save();
            }
        });
        // A drag ends with a click on the button: that one is not a click.
        toolbar.addEventListener("click", (e) => {
            e.stopPropagation();
            if (swallowClick) {
                swallowClick = false;
                return;
            }
            opts.onClick();
        }, true);
        // ── Where the panel opens ──
        // Right where the button is when there is room; otherwise the
        // button glides to the bottom right first (and stays there).
        function place() {
            toolbar.classList.remove("safely-toolbar-expanded");
            const b = toolbar.getBoundingClientRect();
            const top = b.bottom - SIZE;
            const pw = panel.offsetWidth || 380;
            const ph = panel.offsetHeight || 520;
            const vw = window.innerWidth;
            const vh = window.innerHeight;
            const above = top - GAP - MARGIN >= ph;
            const below = vh - b.bottom - GAP - MARGIN >= ph;
            const leftX = pos.side === "right" ? b.right - SIZE : b.left;
            const across = pos.side === "right" ? leftX + SIZE - pw >= MARGIN : leftX + pw <= vw - MARGIN;
            if ((above || below) && across) {
                root.classList.toggle("safely-panel-below", !above);
                return Promise.resolve();
            }
            root.classList.remove("safely-panel-below");
            if (pos.side === HOME.side && pos.x === HOME.x && pos.bottom === HOME.bottom) {
                return Promise.resolve();
            }
            // Measured from the right first, so the glide is one smooth move.
            apply({ side: "right", x: vw - leftX - SIZE, bottom: vh - b.bottom });
            void root.offsetWidth;
            root.classList.add("safely-fab-gliding");
            apply(HOME);
            save();
            return new Promise((resolve) => {
                setTimeout(() => {
                    root.classList.remove("safely-fab-gliding");
                    resolve();
                }, GLIDE_MS);
            });
        }
        return { place };
    }
    // The Safely logo for the button, drawn in the text colour (white on
    // the ink button).
    const LOGO = '<span class="safely-fab-logo"><svg viewBox="-4 -4 108 108" aria-hidden="true"><mask id="safely-fab-mask"><rect width="100" height="100" fill="#fff"/><circle cx="41.5" cy="36" r="10.5" fill="#000"/></mask><circle cx="50" cy="50" r="36.5" fill="none" stroke="currentColor" stroke-width="9"/><circle cx="50" cy="50" r="21.5" fill="currentColor" mask="url(#safely-fab-mask)"/></svg></span>';
    window.__safelyFab = { init, LOGO };
})();
