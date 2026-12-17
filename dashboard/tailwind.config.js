/**
 * Tailwind for the dashboard, built ahead of time into css/tailwind.css
 * (npm run build:css). Before, the page loaded Tailwind's browser
 * script and built the styles on every visit, which was slow.
 *
 * `content` lists every file that uses Tailwind classes. After adding
 * classes in any of them, run `npm run build:css` again.
 */
module.exports = {
  content: [
    "./index.html",
    "./ts/**/*.ts",
    // Rows drawn by the server into the Checks and Scam reports tables.
    "../backend/templates/history_rows.html",
    "../backend/templates/report_rows.html",
  ],
  theme: {
    extend: {
      // Every colour comes from a CSS variable in css/dashboard.css, so
      // Light and Dark switch the whole page at once.
      colors: {
        bg: "rgb(var(--c-bg) / <alpha-value>)",
        surface: "rgb(var(--c-surface) / <alpha-value>)",
        surface2: "rgb(var(--c-surface2) / <alpha-value>)",
        surface3: "rgb(var(--c-surface3) / <alpha-value>)",
        line: "rgb(var(--c-line) / <alpha-value>)",
        ink: "rgb(var(--c-ink) / <alpha-value>)",
        muted: "rgb(var(--c-muted) / <alpha-value>)",
        brand: "rgb(var(--c-brand) / <alpha-value>)",
        mint: "rgb(var(--c-mint) / <alpha-value>)",
        amber: "rgb(var(--c-amber) / <alpha-value>)",
        coral: "rgb(var(--c-coral) / <alpha-value>)",
      },
      fontFamily: {
        sans: ["Inter", "system-ui", "sans-serif"],
        display: ["Inter Tight", "Inter", "sans-serif"],
      },
    },
  },
};
