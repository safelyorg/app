interface DetailSeller {
  id?: string;
  name: string | null;
  handle: string | null;
  phone: string | null;
  account_age: string | null;
  location: string | null;
  last_active: string | null;
  verification: string;
  monthly_activity: number[] | null;
  network_summary: string | null;
}

interface DetailSignal {
  type: string;
  label: string;
  value: string;
  sub: string | null;
}

interface DetailReport {
  report_type: string;
  reported_at: string;
  /** In a team: who in the team made the report (backend team_history.rs). */
  by_email?: string;
  by_name?: string | null;
  by_you?: boolean;
}

interface DetailRiskFactor {
  severity: string;
  name: string;
  description: string;
  contributing_signals: string[];
}

interface SocialCandidateLink {
  platform: string;
  title: string;
  url: string;
}

interface PlatformCheckResult {
  platform: string;
  variant_searched: string;
  found: boolean;
  candidates: SocialCandidateLink[];
}

interface DetailResponse {
  listing_title: string | null;
  listing_url: string | null;
  risk_score: number;
  risk_level: string;
  fraud_report_count: number;
  platform: string;
  seller: DetailSeller;
  signals: DetailSignal[] | null;
  risk_factors: DetailRiskFactor[] | null;
  reports: DetailReport[] | null;
  social_candidates: PlatformCheckResult[] | null;
  /** False on the Free plan: only the score and the top reasons were
   * sent (backend services/features/results.rs). */
  full_result?: boolean;
  created_at?: string;
  seller_id?: string;
  /** The server marks when the reports are the whole team's (team_history.rs; not shown on the page now). */
  team_reports?: boolean;
  /** The supplier is on the team's watch list (backend watch.rs). */
  watching?: boolean;
  /** A teammate's scan: their email (backend team_history.rs). */
  scanned_by?: string | null;
  /** This person already reported this seller (backend dashboard.rs). */
  reported?: boolean;
  /** What adds to the score (backend analysis.rs score_parts). */
  score_parts?: ScoreParts | null;
}

// The Portuguese words here are the same as the extension's
// (extension/ts/core/i18n.ts), so a result reads the same in both -
// change both together.
//
// Only fixed words are translated here: check names, results and
// field names. The reason under each check and the risk factor
// explanations come already translated from the backend (the
// ?language= on the detail request).

const SIGNAL_LABEL_TRANSLATIONS: Record<string, string> = {
  "Domain check": "dash.label.domain_check",
  "Price analysis": "dash.label.price_analysis",
  "Urgency language": "dash.label.urgency_language",
  "Deal off the platform": "dash.label.off_platform",
  "Online reviews": "dash.label.online_reviews",
  "Company age vs size": "dash.label.age_vs_size",
  "Safe-browsing lists": "dash.label.safe_browsing",
  "Advance payment request": "dash.label.advance_payment",
  "Account age": "dash.label.account_age",
  "Duplicate listing": "dash.label.duplicate_listing",
  "Listing detail": "dash.label.listing_detail",
  "Regulated product": "dash.label.regulated_product",
  "Image authenticity": "dash.label.image_authenticity",
  "Overall legitimacy check": "dash.label.overall_legitimacy",
  "Safely history": "dash.label.safely_history",
  "Seller website check": "dash.label.seller_website_check",
  "Platform verification": "dash.label.platform_verification",
  "Contact info": "dash.label.contact_info",
  "Registration consistency": "dash.label.registration_consistency",
  "Company profile completeness": "dash.label.company_profile_completeness",
  "Listing completeness": "dash.label.listing_completeness",
  "Seller track record": "dash.label.seller_track_record",
  "Store page check": "dash.label.store_page_check",
  "Company details": "dash.label.company_details",
  "Product range": "dash.label.product_range",
  Certificates: "dash.label.certificates",
  "Social presence check": "dash.detail.social_presence",
  // Outside records about a website (Wayback Machine, Tranco, crt.sh).
  "Website history": "dash.label.website_history",
  "Website traffic": "dash.label.website_traffic",
  "Security certificate": "dash.label.security_certificate",
  "EU VAT number": "dash.label.eu_vat_number",
  "US stock market (SEC)": "dash.label.us_stock_market",
  "US government register (SAM.gov)": "dash.label.us_government_register",
  "Chamber of commerce": "dash.label.chamber_of_commerce",
  "Canton Fair": "dash.label.canton_fair",
  "HKTDC fair": "dash.label.hktdc_fair",
  "US trade show": "dash.label.us_trade_show",
  "Brazil trade show": "dash.label.brazil_trade_show",
  "France trade show": "dash.label.france_trade_show",
  "Trade shows": "dash.label.trade_shows",
  "Reclame Aqui": "dash.label.reclame_aqui",
  "BBB rating": "dash.label.bbb_rating",
  "China Customs AEO": "dash.label.china_customs_aeo",
  // Title of the risk factor shown when Safely could check too little.
  "Not enough information": "dash.label.not_enough_information",
};

function translateSignalLabel(label: string): string {
  const key = SIGNAL_LABEL_TRANSLATIONS[label];
  return key ? t(key, label) : label;
}

// Exact-match lookups, so anything genuinely novel (an AI-written
// value we haven't seen) safely falls through to the original English
// text rather than showing blank or wrong.
const SIGNAL_VALUE_TRANSLATIONS: Record<string, string> = {
  Verified: "dash.value.verified",
  Unverified: "dash.value.unverified",
  "Not verified": "dash.value.not_verified",
  "not verified": "dash.value.not_verified",
  "Not found": "dash.value.not_found",
  "None found": "dash.value.none_found",
  Detected: "dash.value.detected",
  Confirmed: "dash.value.confirmed",
  "Not confirmed": "dash.value.not_confirmed",
  Suspicious: "dash.value.suspicious",
  Unverifiable: "dash.value.unverifiable",
  Unknown: "dash.value.unknown",
  unknown: "dash.value.unknown",
  Normal: "dash.value.normal",
  normal: "dash.value.normal",
  Original: "dash.value.original",
  original: "dash.value.original",
  "Candidates found": "dash.value.candidates_found",
  "Scam mentions found": "dash.value.scam_mentions_found",
  "No presence found": "dash.value.no_presence_found",
  "Checked by Alibaba": "dash.value.checked_by_alibaba",
  "Checked by Made-in-China": "dash.value.checked_by_madeinchina",
  "Licence checked": "dash.value.licence_checked",
  "Checked by Global Sources": "dash.value.checked_by_globalsources",
  "Trade show exhibitor": "dash.value.trade_show_exhibitor",
  "Open a product to check this": "dash.value.open_a_product",
  "Paid membership": "dash.value.paid_membership",
  "No recent orders": "dash.value.no_recent_orders",
  "Risky option listed": "dash.value.risky_option_listed",
  "Commodity scam pattern": "dash.value.commodity_scam_pattern",
  "Often used in scams": "dash.value.often_used_in_scams",
  "Look copied": "dash.value.look_copied",
  "Out of date": "dash.value.out_of_date",
  "Not listed": "dash.value.not_listed",
  "Not checked": "dash.value.not_checked",
  Unregistered: "dash.value.unregistered",
  Registered: "dash.value.registered",
  "Fully confirmed": "dash.value.fully_confirmed",
  "Name confirmed only": "dash.value.name_confirmed_only",
  Unconfirmed: "dash.value.unconfirmed",
  "Not offered": "dash.value.not_offered",
  "No badge": "dash.value.no_badge",
  "Not provided": "dash.value.not_provided",
  "Invalid date": "dash.value.invalid_date",
  "Not shown on this platform": "dash.value.not_shown",
  Specific: "dash.value.specific",
  Vague: "dash.value.vague",
  "Licence needed": "dash.value.licence_needed",
  "Asks to leave the platform": "dash.value.asks_to_leave_platform",
  "Poor rating": "dash.value.poor_rating",
  "Mixed rating": "dash.value.mixed_rating",
  "Good rating": "dash.value.good_rating",
  "Few reviews": "dash.value.few_reviews",
  "Fits": "dash.value.age_size_fits",
  "New but very large": "dash.value.new_but_large",
  "Old but very small": "dash.value.old_but_small",
  "Not enough details": "dash.value.not_enough_details",
  "Listed as dangerous": "dash.value.listed_as_dangerous",
  "Too new to tell": "dash.value.too_new_to_tell",
  "Not on the lists": "dash.value.not_on_lists",
  "Licence needed, not the maker": "dash.value.licence_needed_not_maker",
  "Untraceable payment": "dash.value.untraceable_payment",
  "Full prepayment": "dash.value.full_prepayment",
  "Website found": "dash.value.website_found",
  "No website found": "dash.value.no_website_found",
  "Possible website found": "dash.value.possible_website_found",
  "No store page found": "dash.value.no_store_page_found",
  "Couldn't be loaded": "dash.value.couldnt_be_loaded",
  "New to Safely": "dash.value.new_to_safely",
  "Checked once before": "dash.value.checked_once",
  "Online for years": "dash.value.online_for_years",
  "Online for over a year": "dash.value.online_over_a_year",
  "New online": "dash.value.new_online",
  "Not in the archive": "dash.value.not_in_archive",
  "Top 1 million site": "dash.value.top_million_site",
  "Not in the top 1 million": "dash.value.not_in_top_million",
  "Certificate for years": "dash.value.certificate_for_years",
  "Certificate for over a year": "dash.value.certificate_over_a_year",
  "First certificate recent": "dash.value.first_certificate_recent",
  "No certificate found": "dash.value.no_certificate_found",
  "Active VAT number": "dash.value.active_vat_number",
  "VAT number of another company": "dash.value.vat_of_another_company",
  "VAT number not active": "dash.value.vat_not_active",
  "Listed company": "dash.value.listed_company",
  "Not on the stock market": "dash.value.not_on_stock_market",
  "Registered with the US government": "dash.value.registered_us_government",
  "Excluded by the US government": "dash.value.excluded_us_government",
  "Registration expired": "dash.value.registration_expired",
  "Not registered": "dash.value.not_registered",
  "Chamber member": "dash.value.chamber_member",
  "Same name, other website": "dash.value.same_name_other_website",
  "Canton Fair exhibitor": "dash.value.canton_fair_exhibitor",
  "Claim not confirmed": "dash.value.claim_not_confirmed",
  "HKTDC exhibitor": "dash.value.hktdc_exhibitor",
  "Not recommended": "dash.value.ra_not_recommended",
  "Bad reputation": "dash.value.ra_bad",
  "Regular reputation": "dash.value.ra_regular",
  "Good reputation": "dash.value.ra_good",
  "Great reputation": "dash.value.ra_great",
  "RA1000 reputation": "dash.value.ra_ra1000",
  "Not enough reviews": "dash.value.ra_no_grade",
  "A rating": "dash.value.bbb_a",
  "B rating": "dash.value.bbb_b",
  "C rating": "dash.value.bbb_c",
  "D rating": "dash.value.bbb_d",
  "F rating": "dash.value.bbb_f",
  "Not rated": "dash.value.bbb_not_rated",
  "AEO certified": "dash.value.aeo_certified",
};

// Results that carry a number ("3/9 fields provided", "Checked 4 times
// before", "Gold member").
function translatePatternValue(value: string): string {
  const fields = value.match(/^(\d+)\/(\d+) fields provided$/);
  if (fields) {
    return t("dash.value.fields_provided", "{filled}/{total} fields provided")
      .replace("{filled}", fields[1])
      .replace("{total}", fields[2]);
  }
  const checked = value.match(/^Checked (\d+) times before$/);
  if (checked) {
    return t("dash.value.checked_times", "Checked {n} times before").replace("{n}", checked[1]);
  }
  const prior = value.match(/^(\d+) prior checks?$/);
  if (prior) {
    return t("dash.value.prior_checks", "{n} prior checks").replace("{n}", prior[1]);
  }
  const rating = value.match(/^([\d.]+) rating, (\d+) listings$/);
  if (rating) {
    return t("dash.value.rating_listings", "{rating} rating, {count} listings")
      .replace("{rating}", rating[1])
      .replace("{count}", rating[2]);
  }
  const ordersRating = value.match(/^(\d+) orders?, ([\d.]+) rating$/);
  if (ordersRating) {
    return t("dash.value.orders_rating", "{n} orders, {rating} rating")
      .replace("{n}", ordersRating[1])
      .replace("{rating}", ordersRating[2]);
  }
  const orders = value.match(/^(\d+) orders?$/);
  if (orders) {
    return t("dash.value.orders", "{n} orders").replace("{n}", orders[1]);
  }
  const member = value.match(/^(.+) member$/);
  if (member) {
    return t("dash.value.member", "{tier} member").replace("{tier}", member[1]);
  }
  return value;
}

function translateSignalValue(value: string): string {
  const key = SIGNAL_VALUE_TRANSLATIONS[value];
  if (key) return t(key, value);
  const ageTranslated = translateAccountAge(value);
  if (ageTranslated !== value) return ageTranslated;
  return translatePatternValue(value);
}

// Real, fixed field-name checklist, confirmed straight from
// services/signals.rs's own hardcoded field arrays - not AI-generated,
// genuinely translatable the same way signal labels are.
const CHECKLIST_FIELD_TRANSLATIONS: Record<string, string> = {
  "Employee count": "dash.field.employee_count",
  "Sales revenue": "dash.field.sales_revenue",
  "Export percentage": "dash.field.export_percentage",
  "Unit price": "dash.field.unit_price",
  "FOB price": "dash.field.fob_price",
  "Minimum order quantity": "dash.field.moq",
  "Payment type": "dash.field.payment_type",
  "Preferred port": "dash.field.preferred_port",
  "Production capacity": "dash.field.production_capacity",
  "Delivery timeframe": "dash.field.delivery_timeframe",
  Incoterms: "dash.field.incoterms",
  "Packaging details": "dash.field.packaging_details",
};

function translateChecklistField(name: string): string {
  const key = CHECKLIST_FIELD_TRANSLATIONS[name];
  return key ? t(key, name) : name;
}

function ageYears(y: string): string {
  return y === "1"
    ? t("dash.age.one_year", "1 year")
    : t("dash.age.years", "{y} years").replace("{y}", y);
}

function ageMonths(m: string): string {
  return m === "1"
    ? t("dash.age.one_month", "1 month")
    : t("dash.age.months", "{m} months").replace("{m}", m);
}

// "About 11 years", "2 years 3 months", "This month"... Anything else
// is returned unchanged.
function translateAccountAge(value: string): string {
  if (value === "Unknown") {
    return t("dash.common.unknown", "Unknown");
  }
  if (value === "This month") {
    return t("dash.age.this_month", "This month");
  }
  if (value === "Founded this year") {
    return t("dash.age.founded_this_year", "Founded this year");
  }
  const about = value.match(/^About (\d+) years?$/);
  if (about) {
    return about[1] === "1"
      ? t("dash.age.about_one_year", "About 1 year")
      : t("dash.age.about_years", "About {y} years").replace("{y}", about[1]);
  }
  const both = value.match(/^(\d+) years? (?:and )?(\d+) months?$/);
  if (both) {
    return ageYears(both[1]) + t("dash.age.joiner", " ") + ageMonths(both[2]);
  }
  const yearsOnly = value.match(/^(\d+) years?$/);
  if (yearsOnly) return ageYears(yearsOnly[1]);
  const monthsOnly = value.match(/^(\d+) months?$/);
  if (monthsOnly) return ageMonths(monthsOnly[1]);
  return value;
}

const REPORT_REASON_TRANSLATIONS: Record<string, [string, string]> = {
  no_delivery: ["dash.report.no_delivery", "Took payment and never shipped"],
  fake_item: ["dash.report.fake_item", "Goods were fake or not as described"],
  wrong_item: ["dash.report.wrong_item", "Sent the wrong goods"],
  non_responsive: ["dash.report.non_responsive", "Stopped replying after payment"],
  scam: ["dash.report.scam", "Something else looked like a scam"],
};

function translateReportReason(reason: string): string {
  const entry = REPORT_REASON_TRANSLATIONS[reason];
  return entry ? t(entry[0], entry[1]) : reason;
}

const SOCIAL_PLATFORM_TRANSLATIONS: Record<string, string> = {
  Reviews: "dash.social.reviews",
  "Contact (Facebook)": "dash.social.contact_facebook",
  "Contact (LinkedIn)": "dash.social.contact_linkedin",
  "Contact (Web)": "dash.social.contact_web",
  "Google search": "dash.social.google_search",
  "Complaint sites": "dash.social.complaint_sites",
};

function translateSocialPlatform(platform: string): string {
  const key = SOCIAL_PLATFORM_TRANSLATIONS[platform];
  return key ? t(key, platform) : platform;
}

async function openDetail(analysisId: string): Promise<void> {
  currentAnalysisId = analysisId;
  const panel = document.getElementById("detail-view");
  const loading = document.getElementById("detail-loading") as HTMLElement;
  const body = document.getElementById("detail-body") as HTMLElement;
  if (!panel) return;

  panel.classList.remove("hidden");
  loading.classList.remove("hidden");
  // Grey shapes while the result loads (dashboard.css .skel).
  loading.innerHTML =
    '<div class="st-card skel-list" aria-label="Loading">' +
    '<div class="skel-line"><span class="skel skel-round" style="width:96px;height:96px"></span><div><span class="skel" style="height:14px;width:40%"></span><span class="skel" style="height:22px;width:70%"></span><span class="skel" style="height:12px;width:30%"></span></div></div>' +
    '<span class="skel" style="height:12px;width:90%"></span><span class="skel" style="height:12px;width:75%"></span></div>';
  body.classList.add("hidden");
  (document.getElementById("detail-title") as HTMLElement).textContent = "";

  try {
    const lang = localStorage.getItem("safely_lang") || "en";
    const res = await fetch(
      API_BASE + "/history/" + analysisId + "?language=" + encodeURIComponent(lang),
      {
        headers: (window as any).safelyAuth.authHeader(),
      },
    );
    if (res.status === 401) {
      (window as any).safelyAuth.logout();
      return;
    }
    if (!res.ok) {
      loading.textContent = t("dash.detail.load_failed", "Could not load this listing.");
      return;
    }
    const data: DetailResponse = await res.json();
    // Another result was opened while this one loaded.
    if (currentAnalysisId !== analysisId) return;
    renderDetailBody(data);
    // The result's own address (/dashboard/alibaba/<id>), so a refresh
    // or a shared link opens it again (shared.ts).
    const address = resultAddressFor(data.platform, analysisId);
    if (window.location.pathname !== address) {
      if (resultIdFromAddress(window.location.pathname) === analysisId) {
        history.replaceState(null, "", address);
      } else {
        history.pushState(null, "", address);
      }
    }
    loading.classList.add("hidden");
    body.classList.remove("hidden");
  } catch (e) {
    console.error("Safely: failed to load detail", e);
    loading.textContent = t("dash.detail.load_failed", "Could not load this listing.");
  }
}

// ---- Result page -------------------------------------------------
// Same layout and words as the extension's panel (extension/ts/tabs/
// risk.ts and intelligence.ts): a dark score card, "What we found",
// the supplier, and a Details tab with the checks - change both
// together.

const CHECK_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const CROSS_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17"/></svg>';
const CHEVRON =
  '<svg class="d-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';

// Rows shown before "Show more".
const FIRST_FINE = 2;
const FIRST_PLATFORMS = 3;
const FIRST_STEPS = 3;
const MAX_FINDINGS = 3;

const NOT_ENOUGH_INFORMATION = "not_enough_information";

const PLATFORM_NAMES: Record<string, string> = {
  b2brazil: "B2Brazil",
  alibaba: "Alibaba",
  tradewheel: "TradeWheel",
  exporthub: "ExportHub",
  b2bmap: "B2BMap",
  thomasnet: "ThomasNet",
  kompass: "Kompass",
  wholesalecentral: "Wholesale Central",
  madeinchina: "Made-in-China",
  globalsources: "Global Sources",
};

function platformName(platform: string | null | undefined): string {
  if (!platform) return "";
  return PLATFORM_NAMES[platform.toLowerCase()] || platform;
}

// The button that opens the original listing: "Open on Alibaba", or
// "Open listing" when the platform is not known.
function listingLinkLabel(platform: string | null | undefined): string {
  const name = platformName(platform);
  return name
    ? t("dash.detail.open_on", "Open on {platform}").replace("{platform}", name)
    : t("dash.detail.open_listing", "Open listing");
}

function capitalizeFirst(str: string): string {
  return str ? str.charAt(0).toUpperCase() + str.slice(1) : str;
}

function isFlagged(type: string): boolean {
  return type !== "good" && type !== "info";
}

// Values that mean "we don't know": rows with these are not shown.
function hasValue(value: string | null | undefined): value is string {
  if (!value) return false;
  return ["", "not found", "unknown", "none", "n/a"].indexOf(value.trim().toLowerCase()) === -1;
}

// One row. With extra text it opens on click; extra rows stay hidden
// until "Show more".
function detailRow(opts: {
  mark: string;
  title: string;
  value?: string;
  moreHTML?: string;
  extra?: boolean;
  open?: boolean;
  quiet?: boolean;
  // A small grey label after the title ("Official list").
  tag?: string;
}): string {
  const canOpen = !!opts.moreHTML;
  return (
    '<div class="d-row' +
    (opts.extra ? " d-extra" : "") +
    (canOpen && opts.open ? " is-open" : "") +
    '">' +
    (canOpen
      ? '<button type="button" class="d-row-head" data-open aria-expanded="' +
        (opts.open ? "true" : "false") +
        '">'
      : '<div class="d-row-head">') +
    opts.mark +
    '<span class="d-title' +
    (opts.quiet ? " is-quiet" : "") +
    '">' +
    escapeHtml(opts.title) +
    (opts.tag ? '<span class="d-src">' + escapeHtml(opts.tag) + "</span>" : "") +
    (opts.value ? "<small>" + escapeHtml(opts.value) + "</small>" : "") +
    "</span>" +
    (canOpen ? CHEVRON + "</button>" : "</div>") +
    (canOpen
      ? '<div class="d-more-wrap"><div><div class="d-text">' + opts.moreHTML + "</div></div></div>"
      : "") +
    "</div>"
  );
}

function moreButton(hidden: number): string {
  if (hidden <= 0) return "";
  const label = t("dash.detail.show_more", "Show {n} more").replace("{n}", String(hidden));
  return (
    '<button type="button" class="d-more" data-more="' +
    escapeAttr(label) +
    '"><span>' +
    escapeHtml(label) +
    "</span>" +
    CHEVRON +
    "</button>"
  );
}

function mark(kind: "bad" | "flag" | "ok" | "info" | "none"): string {
  // "bad": serious (red), the same as the extension's "Serious" card.
  if (kind === "bad") return '<span class="d-mark d-mark-flag d-mark-bad">!</span>';
  if (kind === "flag") return '<span class="d-mark d-mark-flag">!</span>';
  if (kind === "info") return '<span class="d-mark d-mark-info">i</span>';
  if (kind === "none") return '<span class="d-mark d-mark-none">' + CROSS_ICON + "</span>";
  return '<span class="d-mark d-mark-ok">' + CHECK_ICON + "</span>";
}

// ✓ for what the supplier gave, ✕ for what is missing.
function checklistHTML(checklist: [string, boolean][]): string {
  if (checklist.length === 0) return "";
  return (
    "<ul>" +
    checklist
      .map(
        ([name, present]) =>
          "<li" +
          (present ? "" : ' class="is-missing"') +
          ">" +
          (present ? CHECK_ICON : CROSS_ICON) +
          escapeHtml(translateChecklistField(name)) +
          "</li>",
      )
      .join("") +
    "</ul>"
  );
}

// ---- Score card ----------------------------------------------------

function buildScoreCard(data: DetailResponse): string {
  const signals = data.signals || [];
  const flags = signals.filter(needsLook).length;
  const level = data.risk_level;
  const tooLittle = (data.risk_factors || []).some((f) => f && f.name === NOT_ENOUGH_INFORMATION);

  const labels: Record<string, string> = {
    low: t("dash.risk.low", "Low risk"),
    caution: t("dash.risk.caution", "Caution"),
    high: t("dash.risk.high", "High risk"),
  };
  const label = tooLittle
    ? t("dash.label.not_enough_information", "Not enough information")
    : labels[level] || labels.high;

  // Never "no warning signs" while a check needs a look.
  const say = tooLittle
    ? t("dash.detail.say_too_little", "Check this supplier carefully yourself")
    : level === "low"
      ? flags === 0
        ? t("dash.detail.say_low_clean", "No warning signs found.")
        : t("dash.detail.say_low", "No serious warning signs.")
      : level === "caution"
        ? t("dash.detail.say_caution", "Check these points before you pay.")
        : t("dash.detail.say_high", "Don't pay this supplier yet.");

  const sub =
    flags === 0
      ? t("dash.detail.sub_all_fine", "All {total} checks look fine.").replace(
          "{total}",
          String(signals.length),
        )
      : flags === 1
        ? t("dash.detail.sub_one", "1 of {total} checks needs a look.").replace(
            "{total}",
            String(signals.length),
          )
        : t("dash.detail.sub_many", "{n} of {total} checks need a look.")
            .replace("{n}", String(flags))
            .replace("{total}", String(signals.length));

  const score = Math.max(0, Math.min(100, data.risk_score || 0));
  const r = 42;
  const c = 2 * Math.PI * r;
  // The ring in the risk colour (the same as Home and Checks).
  const shown = tooLittle ? "caution" : level;
  const ringColor = shown === "high" ? "#ff6656" : shown === "caution" ? "#ffb937" : "#3ed9a6";
  return (
    '<div class="verdict-card vd-verdict"><div class="vd-verdict-top"><div class="verdict-ring"><svg viewBox="0 0 100 100">' +
    '<circle cx="50" cy="50" r="' +
    r +
    '" fill="none" stroke="var(--card-track)" stroke-width="8"/>' +
    '<circle class="verdict-ring-arc" cx="50" cy="50" r="' +
    r +
    '" fill="none" stroke="' +
    ringColor +
    '" stroke-width="8" stroke-linecap="round" stroke-dasharray="' +
    ((c * score) / 100).toFixed(1) +
    " " +
    c.toFixed(1) +
    '"/></svg><div class="verdict-number">' +
    score +
    '</div></div><div><div class="verdict-level' +
    (shown === "low" ? " is-calm" : shown === "high" ? " is-high" : "") +
    '">' +
    escapeHtml(label) +
    '</div><div class="verdict-say">' +
    escapeHtml(say) +
    '</div><div class="verdict-sub">' +
    escapeHtml(sub) +
    "</div></div></div>" +
    buildScoreParts(data, score, tooLittle ? "caution" : level) +
    "</div>"
  );
}

// ---- What adds to the score ----------------------------------------
// The server works out each check's points with the same rules as the
// scan (analysis.rs score_parts): warnings, notes, scam reports, and
// the minimum scores from risk patterns, reports or too little
// information.

interface ScoreParts {
  items: { label: string; value: string; points: number }[];
  notes: { count: number; points: number; labels: string[] };
  reports: { count: number; points: number };
  minimums: { kind: string; score: number; labels: { name: string; signals: string[] }[] }[];
  total: number;
}

const SCORE_LINES_SHOWN = 5;

function scoreLine(dot: string, text: string, points: string): string {
  return (
    '<div class="vd-point"><i class="vd-dot ' +
    dot +
    '"></i><span>' +
    escapeHtml(text) +
    "</span><b>" +
    escapeHtml(points) +
    "</b></div>"
  );
}

function patternTitle(p: { name: string; signals: string[] }): string {
  return riskFactorTitle({ severity: "", name: p.name, description: "", contributing_signals: p.signals || [] });
}

function buildScoreParts(data: DetailResponse, score: number, level: string): string {
  // Low 0-33, Caution 34-66, High 67-100 (handlers/analyze.rs).
  const zone = (cls: string, text: string, on: boolean) =>
    '<span class="vd-zone vd-zone-' + cls + (on ? " is-on" : "") + '">' + escapeHtml(text) + "</span>";
  const scale =
    '<div class="vd-scale"><div class="vd-scale-track is-scan"><i class="vd-z-low"></i><i class="vd-z-caution"></i><i class="vd-z-high"></i>' +
    '<b style="left:' +
    score +
    '%"></b></div><div class="vd-scale-labels is-scan">' +
    zone("low", t("dash.detail.scale_low", "Low 0–33"), level === "low") +
    zone("caution", t("dash.detail.scale_caution", "Caution 34–66"), level === "caution") +
    zone("high", t("dash.detail.scale_high", "High 67+"), level === "high") +
    "</div></div>";

  const parts = data.score_parts;
  // Free plan: the bar only; what added to the score is on paid plans.
  if (data.full_result === false) {
    return (
      scale +
      '<div class="vd-points"><div class="vd-point is-none"><span>' +
      escapeHtml(t("dash.detail.score_locked", "See what adds to the score on the Team and Enterprise plans.")) +
      "</span></div></div>"
    );
  }
  if (!parts) return scale;
  const lines: string[] = [];
  (parts.items || []).forEach((i) =>
    lines.push(scoreLine(i.points >= 20 ? "is-bad" : "is-caution", translateSignalLabel(i.label), "+" + i.points)),
  );
  if (parts.notes && parts.notes.points > 0) {
    lines.push(
      scoreLine(
        "is-note",
        t("dash.detail.score_notes", "{n} not confirmed: {list}")
          .replace("{n}", String(parts.notes.count))
          .replace("{list}", parts.notes.labels.map(translateSignalLabel).join(", ")),
        "+" + parts.notes.points,
      ),
    );
  }
  if (parts.reports && parts.reports.points > 0) {
    lines.push(
      scoreLine(
        "is-bad",
        t("dash.detail.score_reports", "Scam reports on Safely: {n}").replace("{n}", String(parts.reports.count)),
        "+" + parts.reports.points,
      ),
    );
  }
  const shown = lines.slice(0, SCORE_LINES_SHOWN);
  if (lines.length > SCORE_LINES_SHOWN) {
    shown.push(
      '<div class="vd-point is-none"><span>' +
        escapeHtml(
          t("dash.detail.score_more", "+{n} more in the list below").replace("{n}", String(lines.length - SCORE_LINES_SHOWN)),
        ) +
        "</span></div>",
    );
  }

  // Minimum scores: the score is at least this, whatever the points.
  const minimum = t("dash.detail.score_min", "at least {n}");
  const mins = (parts.minimums || []).map((m) => {
    const text =
      m.kind === "serious"
        ? t("dash.detail.score_serious", "Serious: {list}").replace("{list}", m.labels.map(patternTitle).join("; "))
        : m.kind === "pattern"
          ? t("dash.detail.score_pattern", "Pattern match: {list}").replace("{list}", m.labels.map(patternTitle).join("; "))
          : m.kind === "reports"
            ? t("dash.detail.score_reports_min", "Reported by several Safely users")
            : t("dash.detail.score_not_enough", "Too little information to check");
    return scoreLine(m.kind === "not_enough" ? "is-note" : "is-bad", text, minimum.replace("{n}", String(m.score)));
  });

  let html =
    '<div class="vd-points"><div class="vd-points-title">' + escapeHtml(t("dash.detail.score_adds", "What adds to the score")) + "</div>";
  if (!shown.length && !mins.length) {
    html +=
      '<div class="vd-point is-none"><span>' + escapeHtml(t("dash.detail.score_nothing", "Nothing added to the score.")) + "</span></div>";
  }
  html += shown.join("");
  if (mins.length) {
    html +=
      '<div class="vd-points-title vd-points-sub">' + escapeHtml(t("dash.detail.score_minimums", "Minimum score")) + "</div>" + mins.join("");
  }
  // Saved with an older scan or rules changed since: say so, so the
  // numbers never look wrong.
  if (typeof parts.total === "number" && parts.total !== score) {
    html +=
      '<div class="vd-point is-none"><span>' +
      escapeHtml(
        t(
          "dash.detail.score_changed",
          "Safely's rules changed since this scan: today these add up to {n}. Scan again for the current score.",
        ).replace("{n}", String(parts.total)),
      ) +
      "</span></div>";
  }
  return scale + html + "</div>";
}

// ---- What we found ---------------------------------------------------

const SEVERITY_ORDER = ["hard", "compound", "soft"];

function severityLabel(severity: string): string {
  // Not "Confirmed": the same check's row can read "Not confirmed", and
  // the two looked like they contradicted each other.
  const labels: Record<string, string> = {
    hard: t("dash.detail.severity_serious", "Serious"),
    compound: t("dash.detail.severity_pattern_match", "Pattern match"),
    soft: t("dash.detail.severity_worth_noting", "Worth noting"),
  };
  return labels[severity] || labels.soft;
}

// The title is the checks the factor comes from ("Advance payment
// request + Account age"), exactly like the extension.
function riskFactorTitle(f: DetailRiskFactor): string {
  if (f.contributing_signals && f.contributing_signals.length > 0) {
    return f.contributing_signals.map((label) => translateSignalLabel(label)).join(" + ");
  }
  return translateSignalLabel(capitalizeFirst(f.name.replace(/_/g, " ")));
}

// Always up to three rows, problems first: the risk factors (most
// serious first) or, without them, the flagged checks; then checks
// that passed fill the rest.
function buildFindings(data: DetailResponse): string {
  const signals = data.signals || [];
  const factors = (data.risk_factors || [])
    .filter((f) => f && f.name !== NOT_ENOUGH_INFORMATION)
    .slice()
    .sort((a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity));

  interface Finding {
    flag: boolean;
    title: string;
    value: string;
    text: string;
    checklist: [string, boolean][];
  }
  const fromSignal = (s: DetailSignal): Finding => {
    const { realSub, checklist } = parseChecklistSignal(s.sub);
    return {
      flag: isFlagged(s.type),
      title: translateSignalLabel(s.label),
      value: translateSignalValue(s.value),
      text: capitalizeFirst(realSub.trim()),
      checklist,
    };
  };
  const problems: Finding[] =
    factors.length > 0
      ? factors.map((f) => {
          const { realSub, checklist } = parseChecklistSignal(f.description);
          return {
            flag: true,
            title: riskFactorTitle(f),
            value: severityLabel(f.severity),
            text: capitalizeFirst(realSub.trim()),
            checklist,
          };
        })
      : signals.filter((s) => isFlagged(s.type)).map(fromSignal);
  const passed = signals.filter((s) => s.type === "good").map(fromSignal);
  const list = problems.concat(passed).slice(0, MAX_FINDINGS);
  if (list.length === 0) return "";

  return (
    '<div class="d-heading">' +
    escapeHtml(t("dash.detail.what_we_found", "What we found")) +
    '</div><div class="d-rows">' +
    list
      .map((f, i) =>
        detailRow({
          mark: mark(f.flag ? "flag" : "ok"),
          title: f.title,
          value: f.value,
          moreHTML: f.text || f.checklist.length ? escapeHtml(f.text) + checklistHTML(f.checklist) : "",
          open: i === 0 && f.flag,
        }),
      )
      .join("") +
    "</div>"
  );
}

// ---- Supplier --------------------------------------------------------

function fact(label: string, value: string): string {
  return (
    '<div class="d-fact"><small>' +
    escapeHtml(label) +
    "</small><div>" +
    escapeHtml(value) +
    "</div></div>"
  );
}

// B2B suppliers show the company's age ("About 21 years", from the
// founding year), not how long they have been on the platform, so the
// label says which - "On Global Sources for: About 21 years" was wrong.
// Same rule as the extension (extension/ts/tabs/risk.ts) - change both
// together.
function isCompanyAge(value: string): boolean {
  return value === "Founded this year" || /^About \d+ years?$/.test(value);
}

function buildFacts(data: DetailResponse): string {
  const seller = data.seller;
  const platform = platformName(data.platform);
  const facts: string[] = [];
  if (hasValue(seller.account_age)) {
    facts.push(
      fact(
        isCompanyAge(seller.account_age)
          ? t("dash.detail.company_age", "Company age")
          : platform
            ? t("dash.detail.on_platform_for", "On {platform} for").replace("{platform}", platform)
            : t("dash.detail.account_age", "Account age"),
        translateAccountAge(seller.account_age),
      ),
    );
  }
  facts.push(
    fact(t("dash.detail.reports_on_safely", "Reports on Safely"), String(data.fraud_report_count || 0)),
  );
  if (hasValue(seller.phone)) facts.push(fact(t("dash.detail.phone", "Phone"), seller.phone));
  if (seller.verification === "verified" || seller.verification === "reported") {
    facts.push(
      fact(
        t("dash.detail.status", "Status"),
        seller.verification === "verified"
          ? t("dash.detail.verified", "Verified")
          : t("dash.detail.reported", "Reported"),
      ),
    );
  }
  if (hasValue(seller.handle)) facts.push(fact(t("dash.detail.contact", "Contact"), seller.handle));
  if (hasValue(seller.last_active)) {
    facts.push(fact(t("dash.detail.last_active", "Last active"), seller.last_active));
  }
  return facts.join("");
}

// Visits by month, January to December. This month is dark, the rest
// grey. Hidden when there were no visits at all.
function buildVisits(months: number[] | null): string {
  const values = (months || []).slice(0, 12).map((v) => Math.max(0, Number(v) || 0));
  const total = values.reduce((sum, v) => sum + v, 0);
  if (total === 0) return "";
  const max = Math.max.apply(null, values);
  const thisMonth = new Date().getMonth();
  return (
    '<div class="d-bars">' +
    values
      .map(
        (v, i) =>
          "<i" +
          (i === thisMonth ? ' class="is-now"' : "") +
          ' style="height:' +
          (v === 0 ? 2 : Math.max(4, Math.round((v / max) * 42))) +
          'px"></i>',
      )
      .join("") +
    '</div><div class="d-bars-label"><span>' +
    escapeHtml(t("dash.detail.visits_by_month", "Safely visits by month")) +
    "</span><span>" +
    total +
    "</span></div>"
  );
}

// ---- Details tab -----------------------------------------------------

// The checks that make a serious risk pattern ("hard", e.g. the Overall
// legitimacy check), set by buildDetailsTab: their rows are red.
let seriousLabels: string[] = [];

function signalRow(s: DetailSignal, extra: boolean): string {
  const type =
    s.type === "bad" || (isFlagged(s.type) && seriousLabels.indexOf(s.label) !== -1)
      ? "bad"
      : isFlagged(s.type)
        ? "flag"
        : s.type === "info"
          ? "info"
          : "ok";
  const { realSub, checklist } = parseChecklistSignal(s.sub);
  const text = capitalizeFirst(realSub.trim());
  return detailRow({
    mark: mark(type),
    title: translateSignalLabel(s.label),
    value: translateSignalValue(s.value),
    moreHTML: text || checklist.length ? escapeHtml(text) + checklistHTML(checklist) : "",
    extra,
  });
}

// ---- Outside records ---------------------------------------------------
// What official lists, trade fairs and review sites say about the seller
// (backend services/sources/databases/). Their own section, in groups,
// instead of sitting between the listing's own checks. The same groups
// and order as the extension (extension/ts/tabs/intelligence.ts) -
// change both together.
const OUTSIDE_GROUPS: [string, string, string[]][] = [
  [
    "dash.outside.official_lists",
    "Official lists",
    [
      "Sanctions lists",
      "Company register (GLEIF)",
      "Company number",
      "Official register",
      "EU VAT number",
      "US stock market (SEC)",
      "US government register (SAM.gov)",
      "China Customs AEO",
    ],
  ],
  ["dash.outside.reputation", "Reputation", ["Reclame Aqui", "BBB rating"]],
  [
    "dash.outside.trade_shows",
    "Trade shows and chambers",
    [
      "Canton Fair",
      "HKTDC fair",
      "US trade show",
      "Brazil trade show",
      "France trade show",
      "Trade shows",
      "Chamber of commerce",
    ],
  ],
  [
    "dash.outside.website_history",
    "Website history",
    ["Website history", "Website traffic", "Security certificate"],
  ],
];

function isOutsideRecord(s: DetailSignal): boolean {
  return OUTSIDE_GROUPS.some(([, , labels]) => labels.indexOf(s.label) !== -1);
}

// Warnings first, then good signs, then notes.
function outsideOrder(s: DetailSignal): number {
  return isFlagged(s.type) ? 0 : s.type === "good" ? 1 : 2;
}

// Switch (1 Jan 2027): true = the outside records sit in the same lists
// as the listing's own checks (Needs a look / Looks fine / Notes), with
// a small label saying where they come from, and count with them. false
// brings back their own "Outside records" section.
const MERGE_OUTSIDE_RECORDS = true;

// A record that was searched and found nothing ("Not in the register",
// "Canton Fair: Not found") needs a look. One that was not searched
// ("Not checked": no list for that country, or the check is off) or
// found the company without a rating stays a note. Shown only: the score
// does not change (the backend still gives these 0 points). The same
// rule in the vendor page (vendors.ts), the extension
// (tabs/intelligence.ts) and the PDF (pdf_report.rs) - change all
// together.
const RECORD_NOTE_VALUES = ["not checked", "not rated", "not enough reviews"];

// For a list that holds only outside records (a vendor's or merchant's
// records): no label check.
function recordFoundNothing(s: { type: string; value: string | null }): boolean {
  if (!MERGE_OUTSIDE_RECORDS || s.type !== "info") return false;
  const value = (s.value || "").trim().toLowerCase();
  return !RECORD_NOTE_VALUES.some((note) => value.indexOf(note) === 0);
}

function recordNotFound(s: DetailSignal): boolean {
  return isOutsideRecord(s) && recordFoundNothing(s);
}

// Needs a look: a warning or serious check, or a record that found
// nothing.
function needsLook(s: DetailSignal): boolean {
  return isFlagged(s.type) || recordNotFound(s);
}

// The group a record comes from ("Official list", "Trade fair"...), shown
// as a small label on its row.
function recordSource(s: DetailSignal): string {
  const group = OUTSIDE_GROUPS.find(([, , labels]) => labels.indexOf(s.label) !== -1);
  if (!group) return "";
  const [key, name] = group;
  return t(key + "_tag", RECORD_TAGS[name] || name);
}

const RECORD_TAGS: Record<string, string> = {
  "Official lists": "Official list",
  Reputation: "Reputation",
  "Trade shows and chambers": "Trade fair or chamber",
  "Website history": "Website history",
};

// The web addresses in a check's text, and the text without them
// ("... Exhibitor page: https://..." -> "..."): each address becomes a
// button instead.
function splitLinks(text: string): { text: string; links: string[] } {
  const links = (text.match(/https?:\/\/[^\s)]+/g) || []).map((u) => u.replace(/[.,;]+$/, ""));
  let rest = text.replace(/:?\s*https?:\/\/[^\s)]+/g, "").trim();
  // A label left alone at the end ("... own. Exhibitor page").
  rest = rest.replace(/([.!?])\s+[^.!?]{1,40}$/, "$1");
  return { text: rest, links: links.filter((u, i) => links.indexOf(u) === i) };
}

function siteName(url: string): string {
  return url
    .replace(/^https?:\/\//, "")
    .split(/[/?#]/)[0]
    .replace(/^www\./, "");
}

const OUT_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17L17 7"/><path d="M8 7h9v9"/></svg>';

function sourceButtons(links: string[]): string {
  if (links.length === 0) return "";
  return (
    '<span class="d-sources">' +
    links
      .map(
        (url) =>
          '<a class="d-source-btn" href="' +
          escapeHtml(url) +
          '" target="_blank" rel="noopener noreferrer">' +
          escapeHtml(t("dash.outside.open_on", "Open on {site}").replace("{site}", siteName(url))) +
          OUT_ICON +
          "</a>",
      )
      .join("") +
    "</span>"
  );
}

function outsideRow(s: DetailSignal, extra = false): string {
  const type =
    s.type === "bad" ? "bad" : isFlagged(s.type) || recordFoundNothing(s) ? "flag" : s.type === "info" ? "info" : "ok";
  const { text, links } = splitLinks(capitalizeFirst((s.sub || "").trim()));
  return detailRow({
    mark: mark(type),
    title: translateSignalLabel(s.label),
    tag: MERGE_OUTSIDE_RECORDS ? recordSource(s) : "",
    value: translateSignalValue(s.value),
    moreHTML: text || links.length ? escapeHtml(text) + sourceButtons(links) : "",
    extra,
  });
}

// A check's row: an outside record keeps its source label and its
// "Open on" buttons.
function anyRow(s: DetailSignal, extra: boolean): string {
  return isOutsideRecord(s) ? outsideRow(s, extra) : signalRow(s, extra);
}

function buildOutsideRecords(signals: DetailSignal[]): string {
  if (MERGE_OUTSIDE_RECORDS) return "";
  const records = signals.filter(isOutsideRecord);
  if (records.length === 0) return "";
  const groups = OUTSIDE_GROUPS.map(([key, name, labels]) => {
    const inGroup = records
      .filter((s) => labels.indexOf(s.label) !== -1)
      .sort((a, b) => outsideOrder(a) - outsideOrder(b));
    if (inGroup.length === 0) return "";
    return (
      '<div class="d-subheading">' +
      escapeHtml(t(key, name)) +
      '</div><div class="d-rows">' +
      inGroup.map((s) => outsideRow(s)).join("") +
      "</div>"
    );
  }).join("");
  return (
    '<div class="d-outside">' +
    '<div class="d-heading">' +
    escapeHtml(t("dash.outside.title", "Outside records")) +
    '</div><div class="d-section-note">' +
    escapeHtml(
      t(
        "dash.outside.note",
        "What official lists, trade fairs and review sites say about this seller.",
      ),
    ) +
    "</div>" +
    groups +
    "</div>"
  );
}

function buildDetailsTab(data: DetailResponse): string {
  const all = data.signals || [];
  // Every check, the outside records too (after the listing's own
  // checks in each list). With the switch off, the records have their
  // own section instead.
  const own = all.filter((s) => !isOutsideRecord(s));
  // Records: a real warning before one that only found nothing.
  const records = all.filter(isOutsideRecord).sort((a, b) => Number(!isFlagged(a.type)) - Number(!isFlagged(b.type)));
  const signals = MERGE_OUTSIDE_RECORDS ? own.concat(records) : own;
  const flagged = signals.filter(needsLook);
  // "Looks fine" only for checks that passed; notes ("i") have their own
  // group, so a check that found nothing is not shown as a good sign.
  const fine = signals.filter((s) => s.type === "good");
  const notes = signals.filter((s) => !needsLook(s) && s.type !== "good");
  // Risk patterns (several checks together, e.g. "Advance payment
  // request + Account age"), most serious first. They lead "Needs a
  // look", with their explanation and checklist ("What we found" used
  // to show them; it is gone on paid plans).
  // A factor made from one check that is already in the list (a
  // "Worth noting" Price analysis, Contact info...) would show the same
  // problem twice, so only that check's own row is kept.
  const shownLabels = flagged.map((s) => s.label);
  // A check in a serious pattern is serious too (red), like the
  // extension.
  seriousLabels = (data.risk_factors || [])
    .filter((f) => f && f.severity === "hard")
    .reduce((all: string[], f) => all.concat(f.contributing_signals || []), []);
  const patterns = (data.risk_factors || [])
    .filter((f) => f && f.name !== NOT_ENOUGH_INFORMATION)
    .filter((f) => !((f.contributing_signals || []).length === 1 && shownLabels.indexOf(f.contributing_signals[0]) !== -1))
    .slice()
    .sort((a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity));
  const patternRows = patterns.map((f) => {
    const { realSub, checklist } = parseChecklistSignal(f.description);
    const text = capitalizeFirst(realSub.trim());
    return detailRow({
      mark: mark(f.severity === "hard" ? "bad" : "flag"),
      title: riskFactorTitle(f),
      value: severityLabel(f.severity),
      moreHTML: text || checklist.length ? escapeHtml(text) + checklistHTML(checklist) : "",
    });
  });
  // Serious checks first, like the extension (the order is otherwise
  // kept).
  const isSerious = (s: DetailSignal) => s.type === "bad" || seriousLabels.indexOf(s.label) !== -1;
  flagged.sort((a, b) => Number(!isSerious(a)) - Number(!isSerious(b)));
  const needCount = flagged.length + patternRows.length;

  // The count is of checks, like the score card's "2 of 25 checks
  // need a look" (a risk pattern is several checks together).
  let html =
    '<div class="d-counts"><div class="d-count' +
    (needCount > 0 ? " stat-hot" : "") +
    '"><b>' +
    flagged.length +
    "</b><small>" +
    escapeHtml(
      flagged.length === 1
        ? t("dash.detail.needs_a_look_count", "needs a look")
        : t("dash.detail.need_a_look_count", "need a look"),
    ) +
    '</small></div><div class="d-count"><b>' +
    fine.length +
    "</b><small>" +
    escapeHtml(
      fine.length === 1
        ? t("dash.detail.looks_fine_count", "looks fine")
        : t("dash.detail.look_fine_count", "look fine"),
    ) +
    "</small></div></div>";

  if (needCount > 0) {
    html +=
      '<div class="d-heading">' +
      escapeHtml(t("dash.detail.needs_a_look", "Needs a look")) +
      '</div><div class="d-rows">' +
      patternRows.join("") +
      flagged.map((s) => anyRow(s, false)).join("") +
      "</div>";
  }
  if (fine.length > 0) {
    html +=
      '<div class="d-heading">' +
      escapeHtml(t("dash.detail.looks_fine", "Looks fine")) +
      '</div><div class="d-rows">' +
      fine.map((s, i) => anyRow(s, i >= FIRST_FINE)).join("") +
      moreButton(fine.length - FIRST_FINE) +
      "</div>";
  }
  if (notes.length > 0) {
    html +=
      '<div class="d-heading">' +
      escapeHtml(t("dash.detail.notes", "Notes")) +
      '</div><div class="d-rows">' +
      notes.map((s, i) => anyRow(s, i >= FIRST_FINE)).join("") +
      moreButton(notes.length - FIRST_FINE) +
      "</div>";
  }
  const results = data.social_candidates || [];
  return (
    html +
    buildOutsideRecords(all) +
    (MERGE_OUTSIDE_RECORDS
      ? buildPresence(
          results.filter((r) => WEB_SCAM_ROWS.indexOf(r.platform) === -1),
          results.filter((r) => WEB_SCAM_ROWS.indexOf(r.platform) !== -1),
        )
      : buildPresence(results.filter((r) => WEB_SCAM_ROWS.indexOf(r.platform) === -1)) +
        buildScamWarnings(results.filter((r) => WEB_SCAM_ROWS.indexOf(r.platform) !== -1))) +
    buildBeforeYouPay(data)
  );
}

// ---- Before you pay ---------------------------------------------------
// The same steps and rules as the extension's Details tab (extension/
// ts/tabs/intelligence.ts) and the PDF (backend pdf_report.rs): a
// marketplace supplier gets the supplier steps, a shop's own website
// ("Check this website") the consumer ones - change all three together.
// Each step: [title key, English title, text key, English text].
type PayCheck = [string, string, string, string];
const PAY_CHECKS: Record<string, PayCheck> = {
  buyer_protection: ["dash.before.buyer_protection", "Use buyer protection if the platform offers it", "dash.before.buyer_protection_text", "If the platform has protected payment (e.g. Trade Assurance on Alibaba), pay through it so the order is covered. If it has none, pay only by bank transfer to an account in the company's own name."],
  licence_bank: ["dash.before.licence_bank", "Match the business licence to the bank account", "dash.before.licence_bank_text", "Ask for the business licence and check that the company name on it matches the listing and the name on the bank account exactly."],
  confirm_bank: ["dash.before.confirm_bank", "Confirm bank details by phone or video", "dash.before.confirm_bank_text", "Before the first payment, and whenever bank details change, confirm them live with a contact you already know. Never act on changed details sent only by email."],
  sample: ["dash.before.sample", "Order a sample first", "dash.before.sample_text", "Pay for a sample and check its quality before placing a bulk order."],
  video_call: ["dash.before.video_call", "Ask for a live video call", "dash.before.video_call_text", "Ask the supplier to show where they work and your goods live: the production line if they are a factory, the warehouse or office if they are a trader or shipping company. This confirms they really operate where they say."],
  risky_payment: ["dash.before.risky_payment", "Do not pay by Western Union, MoneyGram or crypto", "dash.before.risky_payment_text", "This supplier lists payment methods that cannot be reversed or traced to a company. Pay only by bank transfer to an account in the company's own name, or through the platform's protected payment."],
  full_prepayment: ["dash.before.full_prepayment", "Don't pay everything before shipment", "dash.before.full_prepayment_text", "This supplier asks for the full price before the goods are shipped. Try to pay the balance only against a copy of the Bill of Lading, or use a Letter of Credit, and pay only to a bank account in the company's own name."],
  regulated: ["dash.before.regulated", "Buy only from the brand owner or an authorised distributor", "dash.before.regulated_text", "This product needs a licence or prescription, and fakes of it can be dangerous. Ask the supplier for a letter from the brand owner showing they are an authorised distributor, and check it with the brand owner directly. You may also need your own import licence."],
  licence: ["dash.before.licence", "Check the licences before you order", "dash.before.licence_text", "This product needs a licence to sell or import. Make sure you are allowed to import it into your country, and ask the supplier for its export licence and any end-user certificate the sale needs before you pay."],
  commodity: ["dash.before.commodity", "Don't pay fees before an inspection", "dash.before.commodity_text", "Fake commodity sellers ask for fees, a deposit or document costs before anything ships. Pay nothing until the goods are inspected by a company you choose (such as SGS), and pay only by Letter of Credit."],
  site_card: ["dash.before.site_card", "Pay by card or PayPal", "dash.before.site_card_text", "Card and PayPal payments can be disputed if the order never arrives or is not as described. Money sent by bank transfer, Pix, crypto or gift card cannot be got back."],
  site_returns: ["dash.before.site_returns", "Read the return policy first", "dash.before.site_returns_text", "Check how returns and refunds work before you buy, and save a copy. If the shop has no clear return policy, ask before paying."],
  site_small_order: ["dash.before.site_small_order", "Start with a small order", "dash.before.site_small_order_text", "Buy one item first and wait until it arrives as described before placing a bigger order."],
  site_proof: ["dash.before.site_proof", "Keep proof of your order", "dash.before.site_proof_text", "Save screenshots of the product page, the price and your order confirmation. You will need them for a refund or a dispute."],
  site_contact: ["dash.before.site_contact", "Contact the shop before a big order", "dash.before.site_contact_text", "Write to the email or phone number the shop gives and see if a real person answers. A shop that never replies is a warning sign."],
  company_account: ["dash.before.company_account", "Pay only to the company's own bank account", "dash.before.company_account_text", "Pay by bank transfer only to an account in the company's own name, never to a person. Ask for the bank details in writing and check that the name matches the company."],
  site_lookalike: ["dash.before.site_lookalike", "Buy only on the brand's real website", "dash.before.site_lookalike_text", "This address copies a famous brand's name, but it is not the brand's own website. Type the brand's real address yourself and buy there instead."],
  platform: ["dash.before.platform", "Keep everything on the platform", "dash.before.platform_text", "Ask the supplier to list the exact product on the platform, and keep the chat and the payment there (for example Trade Assurance on Alibaba). WhatsApp or email leaves you with no record and no protection, and moving the deal off the platform is a common scam step. If the product isn't listed, ask why."],
  company_name_account: ["dash.before.company_name_account", "Pay only to an account in the company's name", "dash.before.company_name_account_text", "The account must be in the company's legal name, never a person's. Call your bank to confirm who holds the account before you send money. Never pay by crypto, Western Union, MoneyGram or gift cards."],
  bank_change: ["dash.before.bank_change", "Stop if the bank details change", "dash.before.bank_change_text", "If the account changes between payments, stop and check before paying. Changed bank details are a classic scam move. Check by calling a phone number you found yourself, not one in the message."],
  invoice: ["dash.before.invoice", "Get a proper invoice", "dash.before.invoice_text", "Ask for an invoice in the company's legal name, with its phone number and full address. The name must match the business licence and the bank account exactly."],
  smallest_order: ["dash.before.smallest_order", "Start with the smallest order", "dash.before.smallest_order_text", "Order one unit or a sample first, not a batch. Check it carefully before you order more."],
  new_photos: ["dash.before.new_photos", "Ask for new photos and a video of the real item", "dash.before.new_photos_text", "Ask for photos and a short video of the exact unit you're buying, taken today, for example with today's date written on paper next to it."],
  company_age: ["dash.before.company_age", "Check the company's age yourself", "dash.before.company_age_text", "Look up when the website was registered (free at safely.sh/tools), then ask the supplier what year they registered it. A wrong answer is a warning. Also compare years in business with staff: 10 years with only 2-3 staff doesn't add up."],
  call_proves_nothing: ["dash.before.call_proves_nothing", "A video call proves nothing", "dash.before.call_proves_nothing_text", "A phone or video call doesn't prove the company is real: scammers talk to buyers too. Trust records you can check, not how convincing someone sounds."],
  site_risky_payment: ["dash.before.site_risky_payment", "Don't pay by bank transfer, Pix or crypto", "dash.before.site_risky_payment_text", "This shop only shows ways to pay that cannot be reversed. Pay only by card or PayPal. If the shop does not accept them, do not buy."],
};
// A call or video call is never treated as proof: scammers talk to
// buyers too.
const B2B_CHECK_IDS = ["platform", "company_name_account", "bank_change", "invoice", "smallest_order", "new_photos", "company_age", "call_proves_nothing"];
const WEBSITE_CHECK_IDS = ["site_card", "site_returns", "site_small_order", "site_proof", "site_contact"];
// A factory or supplier's own website: it sells by quote, so no prices
// and no way to pay are shown. Its buyers pay by bank transfer, like a
// marketplace supplier, so it gets supplier steps, not shop ones - all
// but "Keep everything on the platform" (it has no platform).
const SUPPLIER_WEBSITE_CHECK_IDS = B2B_CHECK_IDS.slice(1);

function hasSignal(signals: DetailSignal[], label: string, test: (s: DetailSignal) => boolean): boolean {
  return signals.some((s) => s.label === label && test(s));
}

// The steps for this scan: the special ones its checks call for first,
// then the usual ones.
function payCheckIds(data: DetailResponse): string[] {
  const signals = data.signals || [];
  if (data.platform === "website") {
    const first: string[] = [];
    if (
      hasSignal(signals, "Domain check", (s) => s.type === "caution" && s.value.indexOf("Looks like") === 0)
    ) {
      first.push("site_lookalike");
    }
    if (hasSignal(signals, "Payment at checkout", (s) => s.value === "Risky methods only")) {
      first.push("site_risky_payment");
    }
    const supplier =
      hasSignal(signals, "Payment at checkout", (s) => s.value === "Not shown") &&
      hasSignal(signals, "Prices", (s) => s.value === "Not shown");
    return first.concat(supplier ? SUPPLIER_WEBSITE_CHECK_IDS : WEBSITE_CHECK_IDS);
  }
  const first: string[] = [];
  if (hasSignal(signals, "Product range", (s) => s.value === "Commodity scam pattern")) {
    first.push("commodity");
  }
  const regulated = signals.find((s) => s.label === "Regulated product" && s.type === "caution");
  if (regulated) {
    first.push(regulated.value === "Licence needed, not the maker" ? "regulated" : "licence");
  }
  const payment = signals.find((s) => s.label === "Advance payment request" && s.type === "caution");
  if (payment) first.push(payment.value === "Full prepayment" ? "full_prepayment" : "risky_payment");
  return first.concat(B2B_CHECK_IDS);
}

function buildBeforeYouPay(data: DetailResponse): string {
  const ids = payCheckIds(data);
  return (
    '<div class="d-heading">' +
    escapeHtml(t("dash.detail.before_you_pay", "Before you pay")) +
    '</div><div class="d-rows">' +
    ids
      .map((id, i) => {
        const [titleKey, title, textKey, text] = PAY_CHECKS[id];
        return detailRow({
          mark: '<span class="d-mark d-mark-none"></span>',
          title: t(titleKey, title),
          moreHTML: escapeHtml(t(textKey, text)),
          extra: i >= FIRST_STEPS,
        });
      })
      .join("") +
    moreButton(ids.length - FIRST_STEPS) +
    "</div>"
  );
}


// The whole-web scam searches (backend osint.rs WEB_SCAM_SEARCH and
// COMPLAINT_SITES), shown in their own "Scam warnings online" section -
// the same as the extension (tabs/intelligence.ts).
const WEB_SCAM_ROWS = ["Google search", "Complaint sites"];

// Each search's links, one list per row name, without repeats.
function groupLinks(results: PlatformCheckResult[]): Record<string, SocialCandidateLink[]> {
  const grouped: Record<string, SocialCandidateLink[]> = {};
  results.forEach((entry) => {
    if (!(entry.platform in grouped)) grouped[entry.platform] = [];
    entry.candidates.forEach((c) => {
      if (!grouped[entry.platform].some((existing) => existing.url === c.url)) {
        grouped[entry.platform].push(c);
      }
    });
  });
  return grouped;
}

function linksHTML(links: SocialCandidateLink[]): string {
  return links
    .map(
      (link) =>
        '<a href="' +
        escapeAttr(link.url) +
        '" target="_blank" rel="noopener noreferrer">' +
        escapeHtml(link.title || link.url) +
        "</a>",
    )
    .join("");
}

// Hidden when these searches did not run (older scans, or web search
// switched off).
function buildScamWarnings(results: PlatformCheckResult[]): string {
  if (results.length === 0) return "";
  const grouped = groupLinks(results);
  const found = WEB_SCAM_ROWS.filter((p) => grouped[p] && grouped[p].length > 0);
  const rows =
    found.length === 0
      ? detailRow({
          mark: mark("ok"),
          title: t("dash.detail.no_scam_warnings", "No scam warnings found for this name"),
          quiet: true,
        })
      : found
          .map((platform) =>
            detailRow({
              mark: mark("flag"),
              title: translateSocialPlatform(platform),
              value:
                grouped[platform].length === 1
                  ? t("dash.detail.one_link", "1 link")
                  : t("dash.detail.links", "{n} links").replace(
                      "{n}",
                      String(grouped[platform].length),
                    ),
              moreHTML:
                escapeHtml(
                  t(
                    "dash.detail.scam_warnings_note",
                    "Read these before you pay. Some may be about something else.",
                  ),
                ) + linksHTML(grouped[platform]),
            }),
          )
          .join("");
  return (
    '<div class="d-heading">' +
    escapeHtml(t("dash.detail.scam_warnings", "Scam warnings online")) +
    '</div><div class="d-rows">' +
    rows +
    "</div>"
  );
}

const PLATFORM_ORDER = [
  "Facebook", "LinkedIn", "TikTok", "Instagram", "Reddit", "Trustpilot",
  "Reviews", "Contact (Facebook)", "Contact (LinkedIn)", "Contact (Web)",
];

// One row per platform where something was found; it opens to show
// every link. The first 3 show, the rest sit under "Show more".
// Platforms with nothing found share one line at the end.
// The scam searches' rows, for the top of "Online presence": one row per
// search that found links (warning), or one "None found" row.
function scamRows(results: PlatformCheckResult[]): string {
  if (results.length === 0) return "";
  const grouped = groupLinks(results);
  const found = WEB_SCAM_ROWS.filter((p) => grouped[p] && grouped[p].length > 0);
  if (found.length === 0) {
    return detailRow({
      mark: mark("ok"),
      title: t("dash.detail.scam_warnings_row", "Scam warnings"),
      value: t("dash.detail.scam_warnings_none", "None found for this name"),
    });
  }
  return found
    .map((platform) =>
      detailRow({
        mark: mark("flag"),
        title: t("dash.detail.scam_warnings_row", "Scam warnings") + " · " + translateSocialPlatform(platform),
        value:
          grouped[platform].length === 1
            ? t("dash.detail.one_link", "1 link")
            : t("dash.detail.links", "{n} links").replace("{n}", String(grouped[platform].length)),
        moreHTML:
          escapeHtml(t("dash.detail.scam_warnings_note", "Read these before you pay. Some may be about something else.")) +
          linksHTML(grouped[platform]),
      }),
    )
    .join("");
}

function buildPresence(results: PlatformCheckResult[], scams: PlatformCheckResult[] = []): string {
  const scam = scamRows(scams);
  if ((!results || results.length === 0) && !scam) return "";
  results = results || [];

  const grouped = groupLinks(results);
  const order = PLATFORM_ORDER.filter((p) => p in grouped).concat(
    Object.keys(grouped).filter((p) => PLATFORM_ORDER.indexOf(p) === -1),
  );
  const found = order.filter((p) => grouped[p].length > 0);
  const missing = order.filter((p) => grouped[p].length === 0);

  const rows = found
    .map((platform, i) => {
      const links = grouped[platform];
      return detailRow({
        mark: mark("ok"),
        title: translateSocialPlatform(platform),
        value:
          links.length === 1
            ? t("dash.detail.one_link", "1 link")
            : t("dash.detail.links", "{n} links").replace("{n}", String(links.length)),
        moreHTML: linksHTML(links),
        extra: i >= FIRST_PLATFORMS,
      });
    })
    .join("");
  const none =
    missing.length === 0
      ? ""
      : detailRow({
          mark: mark("none"),
          title: t("dash.detail.not_found_on", "Not found on {list}").replace(
            "{list}",
            missing.map((p) => translateSocialPlatform(p)).join(", "),
          ),
          quiet: true,
        });

  return (
    '<div class="d-heading">' +
    escapeHtml(t("dash.detail.online_presence", "Online presence")) +
    '</div><div class="d-rows">' +
    scam +
    rows +
    moreButton(found.length - FIRST_PLATFORMS) +
    none +
    "</div>"
  );
}

// ---- Free plan: the rest is on paid plans -------------------------
// The server sends a Free plan only the score and the top reasons. The
// details and the PDF are for Team and Enterprise. "See plans"
// opens the plans in Settings.

let currentFullResult = true;

function detailUnlockCard(title: string, text: string): string {
  return (
    '<div class="d-unlock rounded-2xl border border-dashed border-line p-5 text-center">' +
    '<div class="mx-auto mb-2.5 w-9 h-9 rounded-xl bg-[#ffb938] text-[#161616] flex items-center justify-center">' +
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4.5" y="10.5" width="15" height="10" rx="2.5"/><path d="M8 10.5V7.5a4 4 0 018 0v3"/></svg>' +
    "</div>" +
    '<div class="text-[14px] font-bold text-ink">' +
    escapeHtml(title) +
    "</div>" +
    '<div class="text-[12.5px] text-muted mt-1.5 leading-relaxed">' +
    escapeHtml(text) +
    "</div>" +
    '<button type="button" data-detail-unlock class="mt-3.5 px-4 py-2 rounded-lg bg-ink text-bg text-[12.5px] font-bold hover:opacity-90 transition">' +
    escapeHtml(t("dash.detail.see_plans", "See plans")) +
    "</button></div>"
  );
}

function openPlans(): void {
  window.location.href = "/dashboard/?manage_billing=1";
}

function renderDetailBody(data: DetailResponse): void {
  currentFullResult = data.full_result !== false;
  const total = (data.signals || []).length;
  (document.getElementById("detail-title") as HTMLElement).textContent =
    data.listing_title || t("dash.detail.untitled_listing", "Untitled listing");

  renderWatchButton(data);
  renderReportButton(!!data.reported);

  // A teammate's scan: "Scanned by ali@company.com · 2026-11-12".
  const byEl = document.getElementById("detail-scanned-by");
  if (byEl) {
    if (data.scanned_by) {
      byEl.innerHTML =
        '<span class="inline-flex items-center gap-2 bg-surface2 border border-line rounded-full pl-1 pr-3 py-1 text-[12px]">' +
        '<span class="w-5 h-5 rounded-full bg-amber/20 text-ink text-[10px] font-bold flex items-center justify-center">' +
        escapeHtml(data.scanned_by.charAt(0).toUpperCase()) +
        "</span>" +
        escapeHtml(
          t("dash.detail.scanned_by", "Scanned by {email}").replace("{email}", data.scanned_by),
        ) +
        (data.created_at ? '<span class="text-muted num"> · ' + escapeHtml(formatDate(data.created_at)) + "</span>" : "") +
        "</span>";
      byEl.classList.remove("hidden");
    } else {
      byEl.innerHTML = "";
      byEl.classList.add("hidden");
    }
  }

  const linkEl = document.getElementById("detail-listing-link") as HTMLAnchorElement | null;
  if (linkEl) {
    if (data.listing_url) {
      const label = listingLinkLabel(data.platform);
      linkEl.href = data.listing_url;
      linkEl.title = label;
      linkEl.setAttribute("aria-label", label);
      const textEl = document.getElementById("detail-listing-link-text");
      if (textEl) textEl.textContent = label;
      linkEl.classList.remove("hidden");
    } else {
      linkEl.classList.add("hidden");
    }
  }

  (document.getElementById("detail-verdict") as HTMLElement).innerHTML = buildScoreCard(data);
  // Paid plans: no "What we found" - every problem, risk patterns
  // first, is in "Needs a look" further down. Free plans only get
  // their top 3 reasons, so they see them here.
  (document.getElementById("detail-findings") as HTMLElement).innerHTML =
    (currentFullResult ? "" : buildFindings(data)) +
    (currentFullResult
      ? ""
      : detailUnlockCard(
          t("dash.detail.full_report_title", "See the full report"),
          t(
            "dash.detail.full_report_text",
            "All {total} checks with their reasons, outside records, online presence and the PDF report are on the Team and Enterprise plans.",
          ).replace("{total}", String(total)),
        ));

  const seller = data.seller;
  (document.getElementById("detail-seller-name") as HTMLElement).textContent = hasValue(seller.name)
    ? seller.name
    : platformName(data.platform) || t("dash.detail.supplier", "Supplier");
  const locationEl = document.getElementById("detail-seller-location") as HTMLElement;
  locationEl.textContent = hasValue(seller.location) ? seller.location : "";
  locationEl.classList.toggle("hidden", !hasValue(seller.location));
  (document.getElementById("detail-facts") as HTMLElement).innerHTML = buildFacts(data);
  (document.getElementById("detail-visits") as HTMLElement).innerHTML = buildVisits(
    seller.monthly_activity,
  );

  // Everything on one page under the score and the supplier (no
  // tabs: the dashboard has room). Free: only the "See the full
  // report" card under the findings.
  (document.getElementById("detail-details") as HTMLElement).innerHTML = currentFullResult
    ? buildDetailsTab(data)
    : "";
}

// Rows that open and "Show more" / "Show less", for every list on the
// result page.
document.getElementById("detail-view")?.addEventListener("click", (e: MouseEvent) => {
  const target = e.target as HTMLElement;
  if (target.closest("[data-detail-unlock]")) {
    openPlans();
    return;
  }
  const opener = target.closest("[data-open]");
  if (opener) {
    const row = opener.closest(".d-row");
    if (row) {
      const open = row.classList.toggle("is-open");
      opener.setAttribute("aria-expanded", open ? "true" : "false");
    }
    return;
  }
  const more = target.closest("[data-more]") as HTMLElement | null;
  if (more) {
    const list = more.closest(".d-rows");
    if (!list) return;
    const all = list.classList.toggle("show-all");
    const label = more.querySelector("span");
    if (label) {
      label.textContent = all ? t("dash.detail.show_less", "Show less") : more.dataset.more || "";
    }
  }
});

let currentAnalysisId: string | null = null;

// ---- Watch this supplier (backend watch.rs) -----------------------
// Paid plans: "Watch this supplier" / "Watching". Free: a lock that
// opens the plans.

let currentWatchSellerId: string | null = null;
let currentWatching = false;

const WATCH_EYE =
  '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
const WATCH_CHECK =
  '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6L9 17l-5-5"/></svg>';
const WATCH_LOCK =
  '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4.5" y="10.5" width="15" height="10" rx="2.5"/><path d="M8 10.5V7.5a4 4 0 018 0v3"/></svg>';

function paintWatchButton(): void {
  const btn = document.getElementById("detail-watch");
  if (!btn) return;
  const dark = "bg-ink text-bg border-ink";
  const light = "bg-surface2 text-ink border-line";
  btn.classList.remove(...dark.split(" "), ...light.split(" "));
  if (!currentFullResult) {
    btn.classList.add(...light.split(" "));
    btn.innerHTML =
      WATCH_LOCK +
      '<span class="hidden sm:inline">' +
      escapeHtml(t("dash.watch.watch_btn", "Watch this supplier")) +
      "</span>";
  } else if (currentWatching) {
    btn.classList.add(...light.split(" "));
    btn.innerHTML =
      WATCH_CHECK +
      '<span class="hidden sm:inline">' +
      escapeHtml(t("dash.watch.watching_btn", "Watching")) +
      "</span>";
  } else {
    btn.classList.add(...dark.split(" "));
    btn.innerHTML =
      WATCH_EYE +
      '<span class="hidden sm:inline">' +
      escapeHtml(t("dash.watch.watch_btn", "Watch this supplier")) +
      "</span>";
  }
  btn.title = currentWatching
    ? t("dash.watch.stop_hint", "Click to stop watching")
    : t("dash.watch.watch_hint", "Safely checks this supplier again and emails you when something changes.");
}

function renderWatchButton(data: DetailResponse): void {
  const btn = document.getElementById("detail-watch");
  if (!btn) return;
  currentWatchSellerId = (data.seller && data.seller.id) || data.seller_id || null;
  currentWatching = !!data.watching;
  btn.classList.remove("hidden");
  btn.classList.add("inline-flex");
  paintWatchButton();
}

async function toggleWatch(): Promise<void> {
  if (!currentFullResult) {
    openPlans();
    return;
  }
  if (!currentAnalysisId) return;
  const headers = { ...(window as any).safelyAuth.authHeader(), "Content-Type": "application/json" };
  const stopping = currentWatching;
  try {
    const res = await fetch(API_BASE + (stopping ? "/watch/stop" : "/watch"), {
      method: "POST",
      headers,
      body: JSON.stringify(stopping ? { seller_id: currentWatchSellerId } : { analysis_id: currentAnalysisId }),
    });
    if (res.status === 403) {
      showToast(t("dash.watch.needs_paid", "Watching suppliers is on the Team and Enterprise plans."));
      return;
    }
    if (res.status === 409) {
      showToast(
        t("dash.watch.limit", "Your plan can watch up to 25 suppliers. Stop watching one, or move to Enterprise."),
      );
      return;
    }
    if (!res.ok && res.status !== 404) throw new Error("failed");
    currentWatching = !stopping;
    paintWatchButton();
    showToast(
      stopping
        ? t("dash.watch.stopped", "Stopped watching this supplier.")
        : t("dash.watch.started", "Watching. Safely will email you when something changes."),
    );
  } catch (e) {
    console.error("Safely: could not change the watch", e);
    showToast(t("dash.watch.failed", "Could not change this right now. Please try again."));
  }
}

document.getElementById("detail-watch")?.addEventListener("click", toggleWatch);

async function downloadEvidencePdf(): Promise<void> {
  if (!currentAnalysisId) return;
  // The PDF is the full report: Team and Enterprise only.
  if (!currentFullResult) {
    showToast(t("dash.detail.pdf_paid", "The PDF report is on the Team and Enterprise plans."));
    return;
  }
  const btn = document.getElementById("detail-download-pdf") as HTMLButtonElement | null;
  if (btn) {
    btn.disabled = true;
    btn.style.opacity = "0.5";
  }
  try {
    const res = await fetch(API_BASE + "/history/" + currentAnalysisId + "/pdf", {
      headers: (window as any).safelyAuth.authHeader(),
    });
    if (res.status === 403) {
      showToast(t("dash.detail.pdf_paid", "The PDF report is on the Team and Enterprise plans."));
      return;
    }
    if (!res.ok) {
      console.error("Safely: failed to download the real PDF report");
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "safely-evidence-" + currentAnalysisId + ".pdf";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  } catch (e) {
    console.error("Safely: PDF download failed", e);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.style.opacity = "1";
    }
  }
}

document.getElementById("detail-download-pdf")?.addEventListener("click", downloadEvidencePdf);

// ---- Report as scam (backend handlers/fraud_reports.rs) -------------
// For a person who forgot to report the seller from the extension. The
// same report as the extension's: one per person per seller, shown in
// My Reports, and every saved scan of the seller gets its new score.
// Free plans can report too.

const REPORT_FLAG =
  '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 22V4"/><path d="M4 4h12l-2 4 2 4H4"/></svg>';

function renderReportButton(reported: boolean): void {
  const btn = document.getElementById("detail-report") as HTMLButtonElement | null;
  if (!btn) return;
  const open = "bg-surface border-coral/40 text-coral hover:bg-coral/10";
  const done = "bg-coral/10 border-coral/20 text-coral cursor-default";
  btn.classList.remove("hidden", ...open.split(" "), ...done.split(" "));
  btn.classList.add("inline-flex", ...(reported ? done : open).split(" "));
  btn.disabled = reported;
  const text = reported
    ? t("dash.detail.reported_btn", "Reported by you")
    : t("dash.detail.report_btn", "Report as scam");
  btn.title = text;
  btn.innerHTML = REPORT_FLAG + '<span class="hidden sm:inline">' + escapeHtml(text) + "</span>";
  closeReportBox();
}

function closeReportBox(): void {
  const box = document.getElementById("detail-report-box");
  if (!box) return;
  box.classList.add("hidden");
  box.innerHTML = "";
}

function openReportBox(): void {
  const box = document.getElementById("detail-report-box");
  if (!box) return;
  if (!box.classList.contains("hidden")) {
    closeReportBox();
    return;
  }
  box.innerHTML =
    '<div class="bg-surface border border-coral/30 rounded-2xl p-4">' +
    '<div class="text-[13.5px] font-bold mb-1">' +
    escapeHtml(t("dash.detail.report_title", "Report this seller as a scam")) +
    '</div><div class="text-[12px] text-muted mb-3">' +
    escapeHtml(
      t(
        "dash.detail.report_text",
        "Your report warns other Safely users about this seller. Your team sees it's you; others only see the number of reports.",
      ),
    ) +
    '</div><div class="flex flex-col gap-2">' +
    Object.keys(REPORT_REASON_TRANSLATIONS)
      .map(
        (reason, i) =>
          '<label class="flex items-center gap-2 text-[13px]"><input type="radio" name="detail-report-reason" value="' +
          reason +
          '"' +
          (i === 0 ? " checked" : "") +
          " /> " +
          escapeHtml(translateReportReason(reason)) +
          "</label>",
      )
      .join("") +
    '</div><textarea id="detail-report-note" rows="3" maxlength="2000" class="mt-3 w-full p-3 rounded-lg border border-line bg-surface text-[13px] outline-none focus:border-ink" placeholder="' +
    escapeHtml(t("dash.detail.report_note", "What happened? (optional)")) +
    '"></textarea><div class="flex gap-2 mt-3"><button type="button" data-detail-report-send class="px-3.5 py-2 rounded-lg bg-coral text-white text-[12.5px] font-bold hover:opacity-90 transition">' +
    escapeHtml(t("dash.detail.report_send", "Send report")) +
    '</button><button type="button" data-detail-report-close class="px-3.5 py-2 rounded-lg bg-surface2 border border-line text-[12.5px] font-bold hover:bg-surface3 transition">' +
    escapeHtml(t("dash.common.cancel", "Cancel")) +
    "</button></div></div>";
  box.classList.remove("hidden");
}

async function sendReport(button: HTMLButtonElement): Promise<void> {
  if (!currentAnalysisId) return;
  const picked = document.querySelector('input[name="detail-report-reason"]:checked') as HTMLInputElement | null;
  const note = (document.getElementById("detail-report-note") as HTMLTextAreaElement | null)?.value || "";
  button.disabled = true;
  try {
    const res = await fetch(API_BASE + "/history/" + currentAnalysisId + "/report", {
      method: "POST",
      headers: { ...(window as any).safelyAuth.authHeader(), "Content-Type": "application/json" },
      body: JSON.stringify({ report_type: picked ? picked.value : "scam", description: note }),
    });
    if (res.status === 409) {
      // Already reported this seller (from the extension or another listing).
      renderReportButton(true);
      showToast(t("dash.detail.report_already", "You have already reported this seller."));
      return;
    }
    if (!res.ok) throw new Error("failed");
    renderReportButton(true);
    showToast(t("dash.detail.report_done", "Report sent. It's in My Reports."));
    // The score changes with a report: show the new one, and the new row
    // in My Reports.
    const id = currentAnalysisId;
    if (id) openDetail(id);
    const htmx = (window as any).htmx;
    if (htmx && typeof htmx.ajax === "function" && document.getElementById("report-rows")) {
      htmx.ajax("GET", API_BASE + "/reports/html", { target: "#report-rows", swap: "innerHTML" });
    }
  } catch (e) {
    showToast(t("dash.detail.report_failed", "Could not send the report. Please try again."));
  } finally {
    button.disabled = false;
  }
}

document.getElementById("detail-report")?.addEventListener("click", openReportBox);
document.getElementById("detail-report-box")?.addEventListener("click", (e: MouseEvent) => {
  const target = e.target as HTMLElement;
  const send = target.closest("[data-detail-report-send]") as HTMLButtonElement | null;
  if (send) {
    sendReport(send);
    return;
  }
  if (target.closest("[data-detail-report-close]")) closeReportBox();
});

function escapeHtml(str: string): string {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

function parseChecklistSignal(sub: string | null): { realSub: string; checklist: [string, boolean][] } {
  if (!sub) return { realSub: "", checklist: [] };
  const marker = "###CHECKLIST###";
  const idx = sub.indexOf(marker);
  if (idx === -1) return { realSub: sub, checklist: [] };
  const realSub = sub.slice(0, idx);
  const checklistRaw = sub.slice(idx + marker.length);
  const checklist: [string, boolean][] = checklistRaw
    .split(";")
    .filter(Boolean)
    .map((entry) => {
      const [name, present] = entry.split("|");
      return [name, present === "true"];
    });
  return { realSub, checklist };
}

function closeDetailPanel(): void {
  const panel = document.getElementById("detail-view");
  if (panel) panel.classList.add("hidden");
  // Leaving a result goes back to the address of the page that is
  // showing (Checks, or Home when opened from there), not while
  // following Back / Forward, which already set the address.
  if (dashboardFollowingAddress) {
    currentAnalysisId = null;
    return;
  }
  currentAnalysisId = null;
  if (resultIdFromAddress(window.location.pathname)) {
    const showing = document.querySelector<HTMLInputElement>('input[name="view"]:checked');
    history.pushState(null, "", dashboardAddressFor(showing ? showing.id : "view-history"));
  }
}
