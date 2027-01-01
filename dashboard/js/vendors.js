"use strict";
// The "Vendors" page (/vendors). The buyer invites vendors to fill in a
// short form (safely.sh/v/<link>); Safely checks the answers and only
// the team sees the result (backend services/features/vendors.rs).
//
// GET /api/v1/vendors gives: paid, buyer_company, counts, items.
// GET /api/v1/vendors/<id> gives one vendor's answers and result.
// Free: a locked card. /vendors/<id> is one vendor's page (the link in
// the "check ready" email).
// The answers' names, in the form's order.
const VENDOR_FIELDS = [
    ["company_name", "dash.vendors.field.company_name", "Company name"],
    ["ein", "dash.vendors.field.ein", "EIN"],
    ["owner_name", "dash.vendors.field.owner_name", "Owner's name"],
    ["country", "dash.vendors.field.country", "Country"],
    ["company_number", "dash.vendors.field.company_number", "Company number"],
    ["founded_year", "dash.vendors.field.founded_year", "Year founded"],
    ["employees", "dash.vendors.field.employees", "Number of employees"],
    ["email", "dash.vendors.field.email", "Work email"],
    ["phone", "dash.vendors.field.phone", "Phone"],
    ["website", "dash.vendors.field.website", "Website"],
    ["address", "dash.vendors.field.address", "Company address"],
    ["bank_holder", "dash.vendors.field.bank_holder", "Bank account name"],
    ["bank_account", "dash.vendors.field.bank_account", "Bank account number (IBAN)"],
    ["bank_code", "dash.vendors.field.bank_code", "Bank code (SWIFT/BIC or routing)"],
];
// The checks' titles, translated (the details stay in English, like
// the outside records).
const VENDOR_CARD_TITLES = {
    email_code: ["dash.vendors.card.email_code", "Email confirmed"],
    free_email: ["dash.vendors.card.free_email", "Email address"],
    bank_name: ["dash.vendors.card.bank_name", "Bank account name"],
    known_all: ["dash.vendors.card.known_all", "What you already knew"],
    website_missing: ["dash.vendors.card.website_missing", "Website"],
    email_website: ["dash.vendors.card.email_website", "Email and website"],
    website_age: ["dash.vendors.card.website_age", "Website age"],
    email_domain_age: ["dash.vendors.card.email_domain_age", "Email domain age"],
    scam_reports: ["dash.vendors.card.scam_reports", "Scam reports"],
    social_presence: ["dash.detail.online_presence", "Online presence"],
    phone_scam: ["dash.vendors.card.phone_scam", "Phone in scam reports"],
    phone_online: ["dash.vendors.card.phone_online", "Phone number online"],
    web_warnings: ["dash.vendors.card.web_warnings", "Scam warnings online"],
    phone_country: ["dash.vendors.card.phone_country", "Phone country"],
    address_mailbox: ["dash.vendors.card.address_mailbox", "Address type"],
    address_map: ["dash.vendors.card.address_map", "Address on the map"],
    website_content: ["dash.vendors.card.website_content", "Website content"],
    bank_account: ["dash.vendors.card.bank_account", "Bank account number"],
    bank_code: ["dash.vendors.card.bank_code", "Bank code"],
    same_account: ["dash.vendors.card.same_account", "Bank account used by another vendor"],
    same_email: ["dash.vendors.card.same_email", "Email used for another company"],
    holder_sanctions: ["dash.vendors.card.holder_sanctions", "Bank account name on sanctions lists"],
    doc_registration: ["dash.vendors.card.doc_registration", "Registration document"],
    doc_bank: ["dash.vendors.card.doc_bank", "Bank document"],
    company_number: ["dash.vendors.card.company_number", "Company number"],
    no_website_free_email: ["dash.vendors.card.no_website_free_email", "No website and a free email"],
    bank_changed: ["dash.vendors.card.bank_changed", "Bank details changed"],
    age_size: ["dash.vendors.card.age_size", "Company age and size"],
    email_protection: ["dash.vendors.card.email_protection", "Email protection"],
    safe_browsing: ["dash.vendors.card.safe_browsing", "Safe-browsing lists"],
    online_reviews: ["dash.vendors.card.online_reviews", "Online reviews"],
    ein: ["dash.vendors.card.ein", "EIN"],
    owner_sanctions: ["dash.vendors.card.owner_sanctions", "Owner on sanctions lists"],
    email_fraud: ["dash.vendors.card.email_fraud", "Email fraud history"],
    phone_type: ["dash.vendors.card.phone_type", "Phone type"],
    license: ["dash.vendors.card.license", "Driver's license"],
    license_match: ["dash.vendors.card.license_match", "License front vs barcode"],
    license_expiry: ["dash.vendors.card.license_expiry", "License expiry"],
    license_owner: ["dash.vendors.card.license_owner", "License name vs owner"],
    license_address: ["dash.vendors.card.license_address", "License address"],
    address_proof: ["dash.vendors.card.address_proof", "Proof of address"],
    merchant_statements: ["dash.vendors.card.merchant_statements", "Merchant statements"],
    doc_ein: ["dash.vendors.card.doc_ein", "IRS EIN letter"],
};
// The kinds of file a vendor can upload (backend vendor_checks.rs).
const VENDOR_DOC_KINDS = {
    registration: ["dash.vendors.doc.registration", "Company registration"],
    bank_letter: ["dash.vendors.doc.bank_letter", "Bank letter"],
    ein_letter: ["dash.vendors.doc.ein_letter", "IRS EIN letter"],
    license_front: ["dash.vendors.doc.license_front", "Driver's license (front)"],
    license_back: ["dash.vendors.doc.license_back", "Driver's license (back)"],
    address_proof: ["dash.vendors.doc.address_proof", "Proof of address"],
    merchant_statement_1: ["dash.vendors.doc.merchant_statement_1", "Merchant statements (last 3 months)"],
    merchant_statement_2: ["dash.vendors.doc.merchant_statement_2", "Merchant statement (month before)"],
    merchant_statement_3: ["dash.vendors.doc.merchant_statement_3", "Merchant statement (2 months before)"],
};
// Report reasons, the same as the extension's (detail_view.ts
// REPORT_REASON_TRANSLATIONS).
const VENDOR_REPORT_REASONS = ["no_delivery", "fake_item", "wrong_item", "non_responsive", "scam"];
// "Before you pay" for a vendor: the supplier steps (detail_view.ts
// PAY_CHECKS), all but "Keep everything on the platform" - a vendor is
// paid directly, not through a platform.
// Read when the page is drawn (detail_view.ts loads first).
// "Before you approve" for a merchant: a bank's checks before it starts
// paying out to a new merchant. The same steps as the extension
// (chat/whatsapp.ts APPROVE_STEPS) - change both together.
// Each step: [title key, English title, text key, English text].
const APPROVE_CHECKS = [
    ["dash.approve.live_id", "Check the owner's ID on a live video call", "dash.approve.live_id_text", "Ask the owner to show their driver's license on a live video call and compare the face and the name with the license they sent. A photo alone can be borrowed or edited."],
    ["dash.approve.call", "Call the business on a number you found yourself", "dash.approve.call_text", "Look up the business's phone number yourself (its website, Google Maps, a register) and call it. Don't use the number given in the chat."],
    ["dash.approve.payout_name", "Pay out only to an account in the business's legal name", "dash.approve.payout_name_text", "The payout account must be in the business's legal name, never a person's. A personal account for a business is a common sign of a front company."],
    ["dash.approve.sells", "Check that what they sell matches their website and statements", "dash.approve.sells_text", "What the merchant says it sells should match its website and its past statements. A shop that says clothes but processes electronics or gift cards needs a closer look."],
    ["dash.approve.address", "Look at the business address yourself", "dash.approve.address_text", "Check the address on Street View or visit it. A mailbox, a virtual office or an empty lot is a warning for a business that says it has a shop or a warehouse."],
    ["dash.approve.limits", "Start with low limits", "dash.approve.limits_text", "For the first 90 days, set a cap on monthly volume or hold part of the payouts. Raise the limits once the merchant has a clean history with you."],
    ["dash.approve.bank_change", "Stop if the payout bank details change soon after approval", "dash.approve.bank_change_text", "A new payout account soon after approval is a common account takeover or bust-out trick. Confirm any change with the owner on a number you found yourself."],
    ["dash.approve.chargebacks", "Watch chargebacks in the first months", "dash.approve.chargebacks_text", "Check the merchant's chargebacks every month. Above 1% of sales needs a review; card networks start watching merchants at about this level."],
];
function vendorPayChecks() {
    return B2B_CHECK_IDS.filter((id) => id !== "platform");
}
let vendorList = null;
// The list's choices (kept while the page is open).
let vendorWho = "me";
let vendorRisk = "all";
let vendorSearch = "";
let vendorOpenId = null;
// The list's tab ("open" = everything not closed or archived), sort,
// how many rows are shown (25 more each "Show more"), and the rows
// the owner ticked.
let vendorTab = "open";
let vendorSort = "newest";
let vendorShown = 25;
const VENDOR_PAGE = 25;
const vendorPicked = new Set();
// Which tab a status belongs to.
function vendorGroup(status) {
    if (status === "ready")
        return "to_review";
    if (status === "approved" || status === "rejected")
        return status;
    if (status === "canceled" || status === "expired")
        return "closed";
    return "waiting";
}
// True when a row belongs in a tab (the open one by default).
function inVendorTab(group, archived, tab = vendorTab) {
    if (tab === "archived")
        return archived;
    if (archived)
        return false;
    if (tab === "open")
        return group !== "closed";
    return group === tab;
}
// Which page this script draws: the Vendors page ("vendor") or the
// Merchants page ("merchant": a bank or payment company onboarding
// merchants). The same code and API (onboarding checks), with its own
// list, address and words.
let vendorKind = "vendor";
// A merchant's questions, in its form's order (backend
// MERCHANT_FIELDS); a vendor's are VENDOR_FIELDS without these two.
const MERCHANT_ASK_FIELDS = [
    "company_name",
    "ein",
    "address",
    "owner_name",
    "email",
    "phone",
    "website",
    "bank_holder",
    "bank_account",
    "bank_code",
];
function vendorsBodyId() {
    return vendorKind === "merchant" ? "merchants-body" : "vendors-body";
}
function vendorsBody() {
    return document.getElementById(vendorsBodyId());
}
// The page's address: /vendors or /merchants.
function vendorsPath() {
    return vendorKind === "merchant" ? "/merchants" : "/vendors";
}
// The check's id in /vendors/<id> or /merchants/<id>, or null.
function checkIdFromAddress(path) {
    const match = path.match(/^\/(?:vendors|merchants)\/([0-9a-fA-F-]{36})\/?$/);
    return match ? match[1] : null;
}
// On the Merchants page, a vendor text in a bank's words ("vendor" ->
// "merchant", in English and Portuguese).
function vWords(text) {
    if (vendorKind !== "merchant")
        return text;
    return text
        .replace(/Vendors/g, "Merchants")
        .replace(/vendors/g, "merchants")
        .replace(/Vendor/g, "Merchant")
        .replace(/vendor/g, "merchant")
        .replace(/Suppliers/g, "Merchants")
        .replace(/suppliers/g, "merchants")
        .replace(/Supplier/g, "Merchant")
        .replace(/supplier/g, "merchant")
        .replace(/Fornecedores/g, "Comerciantes")
        .replace(/fornecedores/g, "comerciantes")
        .replace(/Fornecedor/g, "Comerciante")
        .replace(/fornecedor/g, "comerciante")
        // A bank approves a merchant; it does not pay it for goods.
        .replace("Don't pay this merchant yet", "Don't approve this merchant yet")
        .replace("Não pague este comerciante ainda", "Não aprove este comerciante ainda")
        .replace("IBAN or account number", "Account number")
        .replace("IBAN ou número da conta", "Número da conta")
        .replace(/before you pay/g, "before you approve")
        .replace(/Before you pay/g, "Before you approve")
        .replace(/antes de pagar/g, "antes de aprovar");
}
// On the Merchants page, a shared scan text (detail_view.ts) without
// "before you pay" (no vendor words: the HTML has data-vendor-
// attributes that must stay).
function vPay(html) {
    if (vendorKind !== "merchant")
        return html;
    return html
        .replace(/before you pay/g, "before you approve")
        .replace(/Before you pay/g, "Before you approve")
        .replace(/antes de pagar/g, "antes de aprovar");
}
function vt(key, fallback) {
    return vWords(t(key, fallback));
}
// The list's address in the API: this page's kind, and whose checks.
function vendorListQuery() {
    return "?kind=" + vendorKind + (vendorWho === "me" ? "" : "&who=" + encodeURIComponent(vendorWho));
}
// Switches the script to the Vendors or the Merchants page. The other
// page's content is cleared (both use the same ids inside).
function useVendorKind(kind) {
    if (kind === vendorKind)
        return;
    vendorTab = "open";
    vendorSort = "newest";
    vendorShown = VENDOR_PAGE;
    vendorPicked.clear();
    const other = vendorsBody();
    if (other) {
        other.innerHTML =
            '<div class="text-center text-muted text-sm py-16">' + vEsc(t("dash.common.loading", "Loading...")) + "</div>";
    }
    vendorKind = kind;
    vendorList = null;
    vendorWho = "me";
    vendorRisk = "all";
    vendorSearch = "";
    vendorOpenId = null;
    vendorOpenDetail = null;
    vendorsAddressShown = "";
}
function vEsc(text) {
    return String(text ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}
// A merchant's bank and address answers are US ones.
const MERCHANT_FIELD_NAMES = {
    address: ["dash.merchants.field.address", "US business address"],
    bank_account: ["dash.merchants.field.bank_account", "Account number"],
    bank_code: ["dash.merchants.field.bank_code", "Routing number"],
};
function vendorFieldName(field) {
    const merchantName = vendorKind === "merchant" ? MERCHANT_FIELD_NAMES[field] : undefined;
    if (merchantName)
        return t(merchantName[0], merchantName[1]);
    const found = VENDOR_FIELDS.find((f) => f[0] === field);
    return found ? vt(found[1], found[2]) : field;
}
function vPill(cls, text) {
    return ('<span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[12px] font-bold whitespace-nowrap ' +
        cls +
        '">' +
        vEsc(text) +
        "</span>");
}
// Colours from dashboard.css (the same as Home and Checks, light and dark).
const V_GREY = "bg-surface2 text-muted";
const V_GOOD = "v-good";
const V_BAD = "v-bad";
const V_WARN = "v-warn";
function vendorStatusPill(status) {
    switch (status) {
        case "invited":
            return vPill(V_GREY, vt("dash.vendors.status.invited", "Invited"));
        case "opened":
            return vPill(V_GREY, vt("dash.vendors.status.opened", "Opened the form"));
        case "checking":
            return vPill(V_GREY, vt("dash.vendors.status.checking", "Checking…"));
        case "no_scans":
            return vPill(V_WARN, vt("dash.vendors.status.no_scans", "Waiting for scans"));
        case "ready":
            return vPill("v-ready", vt("dash.vendors.status.ready", "Ready to review"));
        case "more_info":
            return vPill(V_WARN, vt("dash.vendors.status.more_info", "Asked for changes"));
        case "approved":
            return vPill(V_GOOD, "✓ " + vt("dash.vendors.status.approved", "Approved"));
        case "rejected":
            return vPill(V_BAD, vt("dash.vendors.status.rejected", "Rejected"));
        case "canceled":
            return vPill(V_GREY, vt("dash.vendors.status.canceled", "Canceled"));
        case "expired":
            return vPill(V_GREY, vt("dash.vendors.status.expired", "Link expired"));
        default:
            return vPill(V_GREY, status);
    }
}
function vendorRiskPill(level, score) {
    if (!level)
        return '<span class="text-muted">—</span>';
    const n = score === null ? "" : " · " + score;
    if (level === "high")
        return vPill(V_BAD, t("dash.filter.high", "High") + n);
    if (level === "caution")
        return vPill(V_WARN, t("dash.filter.caution", "Caution") + n);
    return vPill(V_GOOD, t("dash.filter.low", "Low") + n);
}
// The circle before a vendor's name: its score in the risk colour once
// checked, else its initials.
function vendorRing(item) {
    if (item.risk_level && typeof item.risk_score === "number") {
        return '<span class="ck-ring is-' + vEsc(item.risk_level) + '">' + item.risk_score + "</span>";
    }
    const words = (item.vendor_name || item.vendor_email || "?").trim().split(/\s+/);
    const letters = ((words[0] || "?")[0] + (words[1] ? words[1][0] : "")).toUpperCase();
    return '<span class="ck-ring is-none">' + vEsc(letters) + "</span>";
}
// One number card, like the Checks page: a small icon, the label, the
// number. `tone` colours the icon: "" (purple), "low", "caution", "high".
function vendorStat(big, label, tone = "", icon = "review") {
    return ('<div class="ck-stat has-ico"><span class="stat-ico' +
        (tone ? " is-" + tone : "") +
        '">' +
        (STAT_ICONS[icon] || "") +
        '</span><span class="stat-label">' +
        vEsc(label) +
        '</span><span class="ck-num">' +
        vEsc(big) +
        "</span></div>");
}
const V_BTN = "px-4 py-2 rounded-full bg-surface border border-line text-[13px] font-bold hover:border-ink/40 transition";
const V_BTN_DARK = "px-4 py-2 rounded-full bg-ink text-bg text-[13px] font-bold hover:opacity-90 transition";
const V_INPUT = "w-full h-12 px-4 rounded-[14px] border border-line bg-surface2 text-[14px] outline-none focus:border-ink/50 focus:bg-surface transition";
function vField(id, label, value = "", placeholder = "") {
    return ('<label class="block"><span class="vd-label">' +
        vEsc(label) +
        '</span><input id="' +
        id +
        '" class="' +
        V_INPUT +
        '" value="' +
        vEsc(value) +
        '" placeholder="' +
        vEsc(placeholder) +
        '" /></label>');
}
// The invite box: one vendor, or a list (CSV).
function buildInviteBox(buyer) {
    const optional = vt("dash.vendors.optional", "optional");
    return ('<div id="vendor-invite" class="hidden vd-invite">' +
        '<div class="vd-invite-head">' +
        '<h2 class="vd-invite-title">' +
        vEsc(vt("dash.vendors.invite_title", "Invite vendors")) +
        "</h2>" +
        '<div class="ck-filter vd-mode">' +
        '<button type="button" data-vendor-mode="one" class="is-on">' +
        vEsc(vt("dash.vendors.one_vendor", "One vendor")) +
        '</button><button type="button" data-vendor-mode="list">' +
        vEsc(vt("dash.vendors.upload_list", "Upload a list")) +
        "</button></div></div>" +
        '<div class="vd-invite-you grid sm:grid-cols-2 gap-4">' +
        vField("vi-buyer", vt("dash.vendors.your_company", "Your company name (the vendor sees it)"), buyer) +
        '<label class="block"><span class="vd-label">' +
        vEsc(vt("dash.vendors.form_language", "Form language")) +
        '</span><select id="vi-language" class="vd-select ' +
        V_INPUT +
        '"><option value="en">English</option><option value="pt">Português</option></select></label>' +
        "</div>" +
        '<div data-vendor-panel="one" class="grid sm:grid-cols-2 gap-4 mt-5">' +
        vField("vi-name", vt("dash.vendors.vendor_company", "Vendor's company name")) +
        vField("vi-email", vt("dash.vendors.vendor_email", "Vendor's email")) +
        (vendorKind === "merchant"
            ? ""
            : vField("vi-country", vt("dash.vendors.field.country", "Country") + " (" + optional + ")")) +
        vField("vi-phone", vt("dash.vendors.field.phone", "Phone") + " (" + optional + ")") +
        vField("vi-website", vt("dash.vendors.field.website", "Website") + " (" + optional + ")") +
        '<p class="text-[12.5px] text-muted self-end pb-3 leading-snug">' +
        vEsc(vt("dash.vendors.known_hint", "What you already know is compared with the vendor's answers.")) +
        "</p></div>" +
        '<div data-vendor-panel="list" class="hidden mt-5">' +
        '<p class="text-[13px] text-muted mb-3">' +
        vEsc(vt("dash.vendors.csv_help", "A CSV file with the columns name, email, country, phone, website (only name and email are needed). Up to 200 vendors.")) +
        '</p><input type="file" id="vi-file" accept=".csv,text/csv" class="vd-file" />' +
        '<textarea id="vi-csv" rows="5" class="mt-3 w-full p-4 rounded-[14px] border border-line bg-surface2 text-[13px] font-mono outline-none focus:border-ink/50 focus:bg-surface transition" placeholder="name,email,country\nNorthfield Metals,sales@northfield.com,United States"></textarea>' +
        '<p id="vi-csv-count" class="text-[12px] text-muted mt-1"></p></div>' +
        '<label class="vd-check"><input type="checkbox" id="vi-send" checked /> ' +
        vEsc(vt("dash.vendors.send_email", "Safely emails the link to the vendor")) +
        "</label>" +
        '<div class="vd-invite-foot">' +
        '<button type="button" data-vendor-send class="h-11 px-6 ' +
        V_BTN_DARK +
        '">' +
        vEsc(vt("dash.vendors.send_invite", "Send invite")) +
        '</button><button type="button" data-vendor-close-invite class="h-11 px-5 ' +
        V_BTN +
        '">' +
        vEsc(t("dash.common.cancel", "Cancel")) +
        "</button>" +
        '<span class="text-[12.5px] text-muted">' +
        vEsc(vt("dash.vendors.scan_note", "Each vendor uses 1 scan, when they send the form.")) +
        "</span></div>" +
        '<div id="vi-result" class="vd-invite-result"></div></div>');
}
// What the invite did: new links (Copy link), vendors already
// invited (Open), and emails Safely did not send because the address
// got too many today.
function buildInviteResult(invited, _vendors) {
    const fresh = invited.filter((i) => !i.already && i.link);
    const already = invited.filter((i) => i.already);
    const limited = fresh.filter((i) => i.email_limited);
    const sent = fresh.filter((i) => i.email_sent).length;
    let html = "";
    if (fresh.length) {
        html +=
            '<div class="text-[13px] font-bold mb-1">' +
                vEsc(vt("dash.vendors.invited_done", "{n} invited. {sent} emailed by Safely.")
                    .replace("{n}", String(fresh.length))
                    .replace("{sent}", String(sent))) +
                '</div><p class="text-[12px] text-muted mb-2">' +
                vEsc(vt("dash.vendors.links_once", "Copy the links now if you want to send them yourself: they are shown only once.")) +
                "</p>" +
                fresh.map((i) => vendorLinkBox(i.name, i.link)).join("");
    }
    if (limited.length) {
        html +=
            '<div class="mt-3 rounded-[16px] v-warn p-4 text-[13px]">' +
                vEsc(vt("dash.vendors.email_limited", "Not emailed to {list}: this address already got the most Safely emails for today. Copy the link and send it yourself.").replace("{list}", limited.map((i) => i.email).join(", "))) +
                "</div>";
    }
    if (already.length) {
        html +=
            '<div class="mt-3 text-[13px] font-bold mb-1">' +
                vEsc(vt("dash.vendors.already_title", "Already invited")) +
                '</div><p class="text-[12px] text-muted mb-1">' +
                vEsc(vt("dash.vendors.already_text", "These vendors already have an open check. Open it instead of inviting again; after your decision you can invite them again.")) +
                "</p>" +
                already
                    .map((i) => '<div class="flex flex-wrap items-center gap-2 py-2 border-b border-line last:border-0"><span class="text-[12.5px] font-semibold flex-1 min-w-0 truncate">' +
                    vEsc(i.name) +
                    ' <span class="text-muted font-normal">' +
                    vEsc(i.email) +
                    '</span></span><button type="button" data-vendor-open="' +
                    vEsc(i.id) +
                    '" class="' +
                    V_BTN +
                    '">' +
                    vEsc(t("dash.watch.open", "Open")) +
                    "</button></div>")
                    .join("");
    }
    return html;
}
// A new link and a button to copy it.
function vendorLinkBox(name, link) {
    return ('<div class="flex flex-wrap items-center gap-2.5 py-2.5 border-b border-line last:border-0">' +
        '<span class="text-[13px] font-semibold min-w-[140px]">' +
        vEsc(name) +
        '</span><code class="flex-1 min-w-0 truncate text-[12px] text-muted bg-surface2 px-3 py-2 rounded-full">' +
        vEsc(link) +
        '</code><button type="button" data-vendor-copy="' +
        vEsc(link) +
        '" class="' +
        V_BTN +
        '">' +
        vEsc(vt("dash.vendors.copy", "Copy link")) +
        "</button>" +
        "</div>");
}
// The whole list page.
function buildVendorsPage(list) {
    // Free with no vendors: the locked card. Free with vendors from a
    // paid plan: they stay listed, without inviting.
    if (!list.paid && !list.items.length) {
        return ('<div class="rounded-[24px] border border-dashed border-line p-8 text-center bg-surface">' +
            '<div class="text-[15px] font-bold">' +
            vEsc(vt("dash.vendors.locked_title", "Vendor checks are on the Team and Enterprise plans")) +
            "</div>" +
            '<div class="text-[13px] text-muted mt-1.5 max-w-md mx-auto leading-relaxed">' +
            vEsc(vt("dash.vendors.locked_text", "Send new vendors a short form. Safely checks their answers (bank account name, email, website age, sanctions lists, company registers, scam reports) and only your team sees the result.")) +
            "</div>" +
            '<button type="button" data-vendor-plans class="mt-4 ' +
            V_BTN_DARK +
            '">' +
            vEsc(t("dash.detail.see_plans", "See plans")) +
            "</button></div>");
    }
    const c = list.counts || {};
    const allTeam = vendorWho === "team";
    let html = (list.paid
        ? '<div class="flex flex-wrap gap-2 mb-5"><button type="button" data-vendor-invite class="h-11 ' +
            V_BTN_DARK +
            ' px-5 text-[14px]">+ ' +
            vEsc(vt("dash.vendors.invite", "Invite vendor")) +
            "</button></div>" +
            buildInviteBox(list.buyer_company || "")
        : '<div data-vendor-free class="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-[22px] border border-dashed border-line bg-surface px-5 py-4"><div class="text-[13px] text-muted max-w-xl">' +
            vEsc(vt("dash.vendors.free_note", "You're on the Free plan: your vendors show their score and top 3 reasons. Inviting vendors and the full checks are on the Team and Enterprise plans.")) +
            '</div><button type="button" data-vendor-plans class="' +
            V_BTN_DARK +
            '">' +
            vEsc(t("dash.detail.see_plans", "See plans")) +
            "</button></div>") +
        '<div class="ck-stats vd-stats">' +
        vendorStat(String(c.waiting || 0), vt("dash.vendors.stat_waiting", "waiting for the vendor"), "", "clock") +
        vendorStat(String(c.to_review || 0), vt("dash.vendors.stat_review", "ready to review"), "caution", "review") +
        vendorStat(String(c.approved || 0), vt("dash.vendors.stat_approved", "approved"), "low", "ok") +
        vendorStat(String(c.flagged || 0), vt("dash.vendors.stat_flagged", "high risk"), "high", "high") +
        "</div>";
    // The same bar as History: the title, whose vendors, search, risk.
    // Each pill shows how many checks it has in the open tab, like Checks.
    const inTab = list.items.filter((i) => inVendorTab(vendorGroup(i.status), !!i.archived));
    const riskCount = (risk) => risk === "all" ? inTab.length : inTab.filter((i) => i.risk_level === risk).length;
    const pill = (risk, label) => '<button type="button" data-vendor-risk="' +
        risk +
        '"' +
        (vendorRisk === risk ? ' class="is-on"' : "") +
        ">" +
        vEsc(label) +
        ' <span class="ck-n' +
        (risk === "all" ? "" : " is-" + risk) +
        '">' +
        riskCount(risk) +
        "</span></button>";
    html +=
        '<div class="ck-tools vd-tools">' +
            '<div class="vd-tools-left"><h2 class="vd-list-title">' +
            vEsc(vt("dash.vendors.list_title", "Vendor checks")) +
            "</h2>" +
            vendorRefreshButton() +
            (list.team ? '<div id="vendor-who" class="relative">' + buildVendorWho(list) + "</div>" : "") +
            '</div><div class="vd-tools-right"><label class="ck-search">' +
            '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>' +
            '<input id="vendor-search" type="text" value="' +
            vEsc(vendorSearch) +
            '" placeholder="' +
            vEsc(t("dash.vendors.search", "Search a name or email")) +
            '" /></label>' +
            '<div class="ck-filter">' +
            pill("all", t("dash.filter.all", "All")) +
            pill("high", t("dash.filter.high", "High")) +
            pill("caution", t("dash.filter.caution", "Caution")) +
            pill("low", t("dash.filter.low", "Low")) +
            "</div></div></div>";
    if (!list.items.length) {
        return (html +
            emptyBlock(vendorWho === "me"
                ? vt("dash.vendors.empty_title", "No vendors yet")
                : vt("dash.vendors.empty_other", "No vendors here yet"), vt("dash.vendors.empty_text", 'Click "Invite vendor" to send your first form.')));
    }
    // Tabs (where each check is), the sort, and the owner's tools.
    const owner = !!list.is_owner;
    const tabCount = (id) => list.items.filter((i) => inVendorTab(vendorGroup(i.status), !!i.archived, id)).length;
    const tab = (id, label) => '<button type="button" data-vendor-tab="' +
        id +
        '" class="vd-tab' +
        (vendorTab === id ? " is-on" : "") +
        '">' +
        vEsc(label) +
        ' <span class="opacity-70 num">' +
        tabCount(id) +
        "</span></button>";
    html +=
        '<div class="vd-tabs-row"><div class="vd-tabs">' +
            tab("open", t("dash.filter.all", "All")) +
            tab("to_review", vt("dash.vendors.tab_review", "To review")) +
            tab("waiting", vt("dash.vendors.tab_waiting", "Waiting")) +
            tab("approved", vt("dash.vendors.tab_approved", "Approved")) +
            tab("rejected", vt("dash.vendors.tab_rejected", "Rejected")) +
            tab("closed", vt("dash.vendors.tab_closed", "Closed")) +
            tab("archived", vt("dash.vendors.tab_archived", "Archived")) +
            '</div><label class="vd-sort">' +
            vEsc(vt("dash.vendors.sort", "Sort")) +
            ' <select data-vendor-sort class="vd-select">' +
            '<option value="newest"' +
            (vendorSort === "newest" ? " selected" : "") +
            ">" +
            vEsc(vt("dash.vendors.sort_newest", "Newest first")) +
            '</option><option value="risk"' +
            (vendorSort === "risk" ? " selected" : "") +
            ">" +
            vEsc(vt("dash.vendors.sort_risk", "Highest risk first")) +
            "</option></select></label></div>";
    if (owner) {
        html +=
            // The same black bar as Checks.
            '<div id="vendor-bulk" class="hidden ck-bulk">' +
                '<div class="ck-bulk-row"><span id="vendor-bulk-count" class="ck-bulk-count"></span>' +
                '<button type="button" data-vendor-archive class="ck-bulk-plain"></button>' +
                '<button type="button" data-vendor-delete class="ck-bulk-del">' +
                vEsc(vt("dash.vendors.delete", "Delete")) +
                '</button><button type="button" data-vendor-unpick class="ck-bulk-plain">' +
                vEsc(t("dash.common.cancel", "Cancel")) +
                "</button></div>" +
                '<div id="vendor-delete-confirm" class="hidden ck-bulk-confirm">' +
                '<p id="vendor-delete-text"></p>' +
                '<div class="ck-bulk-row"><button type="button" data-vendor-delete-yes class="ck-bulk-yes">' +
                vEsc(vt("dash.vendors.delete_yes", "Delete for good")) +
                '</button><button type="button" data-vendor-delete-no class="ck-bulk-plain">' +
                vEsc(t("dash.common.cancel", "Cancel")) +
                "</button></div></div></div>";
    }
    const rows = list.items.slice();
    if (vendorSort === "risk") {
        rows.sort((a, b) => (b.risk_score ?? -1) - (a.risk_score ?? -1));
    }
    html +=
        '<div class="ck-card"><table class="ck-table vd-table">' +
            "<colgroup>" +
            (owner ? '<col style="width:44px" />' : "") +
            "<col />" +
            (allTeam ? '<col class="cq-a" style="width:170px" />' : "") +
            '<col class="vd-col-status" style="width:170px" /><col class="cq-b" style="width:150px" /></colgroup>' +
            "<thead><tr>" +
            (owner
                ? '<th class="vd-pick"><input type="checkbox" data-vendor-pick-all aria-label="' +
                    vEsc(vt("dash.vendors.pick_all", "Select all shown")) +
                    '" /></th>'
                : "") +
            "<th>" +
            vEsc(vt("dash.vendors.col_vendor", "Vendor")) +
            "</th>" +
            (allTeam
                ? '<th class="cq-a">' + vEsc(vt("dash.vendors.col_invited_by", "Invited by")) + "</th>"
                : "") +
            "<th>" +
            vEsc(t("dash.watch.col_status", "Status")) +
            '</th><th class="cq-b">' +
            vEsc(t("dash.table.risk", "Risk")) +
            "</th></tr></thead><tbody>";
    rows.forEach((item) => {
        const who = item.invited_by_you
            ? t("dash.watch.added_by_you", "You")
            : item.invited_by_name || item.invited_by || "—";
        html +=
            '<tr class="vd-row" tabindex="0" data-vendor-row data-vendor-id="' +
                vEsc(item.id) +
                '" data-vendor-group="' +
                vendorGroup(item.status) +
                '" data-vendor-archived="' +
                (item.archived ? "1" : "0") +
                '" data-vendor-deletable="' +
                (item.can_delete ? "1" : "0") +
                '" data-vendor-sent="' +
                (item.sent ? "1" : "0") +
                '" data-vendor-level="' +
                vEsc(item.risk_level || "none") +
                '" data-vendor-text="' +
                vEsc((item.vendor_name + " " + item.vendor_email + " " + (item.invited_by || "")).toLowerCase()) +
                '">' +
                (owner
                    ? '<td class="vd-pick"><input type="checkbox" data-vendor-pick="' +
                        vEsc(item.id) +
                        '"' +
                        (vendorPicked.has(item.id) ? " checked" : "") +
                        " /></td>"
                    : "") +
                '<td><div class="ck-seller">' +
                vendorRing(item) +
                '<span class="ck-seller-text"><b>' +
                vEsc(item.vendor_name) +
                "</b><small><span>" +
                vEsc(item.vendor_email) +
                " · " +
                vEsc(item.sent_on || item.invited_on) +
                "</span></small></span></div></td>" +
                (allTeam ? '<td class="cq-a text-[13px] truncate">' + vEsc(who) + "</td>" : "") +
                "<td>" +
                vendorStatusPill(item.status) +
                '</td><td class="cq-b">' +
                vendorRiskPill(item.risk_level, item.risk_score) +
                // The whole row opens the check (no Open button), like Checks.
                "</td></tr>";
    });
    html +=
        '</tbody></table><div id="vendor-no-match" class="hidden text-center text-muted text-[13.5px] py-12">' +
            vEsc(vt("dash.vendors.no_match", "No vendors match your search.")) +
            '</div></div><div class="text-center mt-4"><button type="button" id="vendor-more" data-vendor-more class="hidden ' +
            V_BTN +
            '"></button></div>';
    return html;
}
// "My vendors" / "All team vendors" / one person, like History's
// dropdown (team_history.ts): the same people and rules.
function vendorWhoLabel(list, who) {
    if (who === "me")
        return vt("dash.vendors.who_mine", "My vendors");
    if (who === "team")
        return vt("dash.vendors.who_team", "All team vendors");
    const person = (list.people || []).find((p) => p.id === who);
    const email = person ? person.email : "";
    const name = email.indexOf("@") > 0 ? email.slice(0, email.indexOf("@")) : email;
    return vt("dash.vendors.who_person", "{name}'s vendors").replace("{name}", name);
}
function buildVendorWho(list) {
    const row = (who, text, badge, dark) => {
        const on = who === vendorWho;
        return ('<button type="button" data-vendor-who="' +
            vEsc(who) +
            '" class="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-left text-[12.5px] hover:bg-surface2 transition' +
            (on ? " bg-surface2 font-semibold" : "") +
            '">' +
            (badge
                ? '<span class="w-5 h-5 rounded-full ' +
                    (dark ? "bg-ink text-bg" : "bg-amber/20 text-ink") +
                    ' text-[10px] font-bold flex items-center justify-center flex-shrink-0">' +
                    vEsc(badge) +
                    "</span>"
                : "") +
            '<span class="truncate">' +
            vEsc(text) +
            "</span>" +
            (on ? '<span class="ml-auto text-brand font-bold">✓</span>' : "") +
            "</button>");
    };
    let menu = row("me", vendorWhoLabel(list, "me"), "", false);
    if (list.can_see_all)
        menu += row("team", vendorWhoLabel(list, "team"), "", false);
    const people = list.people || [];
    if (people.length) {
        menu +=
            '<div class="px-3 pt-2.5 pb-1 mt-1 border-t border-line text-[10.5px] font-semibold uppercase tracking-wide text-muted">' +
                vEsc(list.can_see_all ? t("dash.team_history.members", "Team members") : t("dash.team_history.team", "Team")) +
                "</div>";
        people.forEach((p) => {
            const text = p.is_owner ? p.email + " " + t("dash.team_history.owner_tag", "(owner)") : p.email;
            menu += row(p.id, text, (p.email[0] || "?").toUpperCase(), p.is_owner);
        });
    }
    return ('<button type="button" data-vendor-who-btn class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface border border-line text-[12px] font-bold hover:border-brand/40 transition">' +
        vEsc(vendorWhoLabel(list, vendorWho)) +
        '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" class="text-muted"><path d="M6 9l6 6 6-6"/></svg>' +
        '</button><div id="vendor-who-menu" class="hidden absolute left-0 top-full mt-1.5 w-64 max-w-[80vw] bg-surface border border-line rounded-xl p-1.5 shadow-xl z-30">' +
        menu +
        "</div>");
}
// Search and the risk filter: rows are hidden in the page (the list is
// already loaded).
function filterVendorRows() {
    const words = vendorSearch.trim().toLowerCase();
    let matching = 0;
    let shown = 0;
    document.querySelectorAll("#" + vendorsBodyId() + " tr[data-vendor-row]").forEach((tr) => {
        const el = tr;
        const okTab = inVendorTab(el.dataset.vendorGroup || "", el.dataset.vendorArchived === "1");
        const okRisk = vendorRisk === "all" || el.dataset.vendorLevel === vendorRisk;
        const okText = !words || (el.dataset.vendorText || "").indexOf(words) !== -1;
        const match = okTab && okRisk && okText;
        if (match)
            matching++;
        // 25 rows at a time ("Show more").
        const show = match && matching <= vendorShown;
        el.classList.toggle("hidden", !show);
        if (show)
            shown++;
    });
    const none = document.getElementById("vendor-no-match");
    if (none)
        none.classList.toggle("hidden", shown > 0 || !document.querySelector("#" + vendorsBodyId() + " tr[data-vendor-row]"));
    const more = document.getElementById("vendor-more");
    if (more) {
        const left = matching - shown;
        more.classList.toggle("hidden", left <= 0);
        more.textContent = vt("dash.vendors.show_more", "Show more ({n} left)").replace("{n}", String(left));
    }
    updateVendorBulk();
}
// The owner's tools for the ticked rows: Archive (or Bring back in the
// Archived tab) and Delete (after a warning).
function updateVendorBulk() {
    const bar = document.getElementById("vendor-bulk");
    if (!bar)
        return;
    const body = vendorsBody();
    const picked = Array.from(vendorPicked)
        .map((id) => body?.querySelector('tr[data-vendor-id="' + id + '"]'))
        .filter((tr) => !!tr);
    bar.classList.toggle("hidden", picked.length === 0);
    const count = document.getElementById("vendor-bulk-count");
    if (count)
        count.textContent = vt("dash.vendors.picked", "{n} selected").replace("{n}", String(picked.length));
    const archive = bar.querySelector("[data-vendor-archive]");
    if (archive) {
        archive.textContent =
            vendorTab === "archived"
                ? vt("dash.vendors.unarchive", "Bring back to the list")
                : vt("dash.vendors.archive", "Archive");
    }
    const deletable = picked.every((tr) => tr.dataset.vendorDeletable === "1");
    const del = bar.querySelector("[data-vendor-delete]");
    if (del) {
        del.disabled = !deletable;
        del.classList.toggle("opacity-40", !deletable);
    }
    if (picked.length === 0)
        document.getElementById("vendor-delete-confirm")?.classList.add("hidden");
}
// The warning before deleting the ticked checks.
function vendorDeleteWarning() {
    const body = vendorsBody();
    const sent = Array.from(vendorPicked).some((id) => body?.querySelector('tr[data-vendor-id="' + id + '"]')?.dataset.vendorSent === "1");
    // A merchant that sent its form: banks usually must keep it.
    if (sent && vendorKind === "merchant") {
        return t("dash.merchants.delete_warn_sent", "Banks and payment companies usually must keep merchant onboarding records for about 5 years (US rules). Check your own rules first. This deletes the answers, the result and the uploaded files for good: they can't be brought back, and the scans are not given back. Archive keeps everything instead.");
    }
    return sent
        ? vt("dash.vendors.delete_warn_sent", "This deletes the answers, the result and the uploaded files for good. If Safely watches this vendor, watching stops, and its earlier bank details are lost (no more bank-change alerts). Scam reports stay, and the scans are not given back. Archive keeps everything instead.")
        : vt("dash.vendors.delete_warn", "These links were never filled in, so no answers are lost. The links stop working.");
}
// Deletes the ticked checks, one by one.
async function deleteVendorChecks() {
    const auth = window.safelyAuth;
    let failed = 0;
    for (const id of Array.from(vendorPicked)) {
        try {
            const res = await fetch(API_BASE + "/vendors/" + encodeURIComponent(id), {
                method: "DELETE",
                headers: auth.authHeader(),
            });
            if (!res.ok)
                failed++;
        }
        catch (e) {
            failed++;
        }
    }
    vendorPicked.clear();
    showToast(failed
        ? vt("dash.vendors.delete_some_failed", "Some could not be deleted. Please try again.")
        : vt("dash.vendors.deleted", "Deleted."));
    loadVendors();
}
// Archives the ticked checks, or brings them back (Archived tab).
async function archiveVendorChecks() {
    const back = vendorTab === "archived";
    try {
        await vendorApi("/archive", { ids: Array.from(vendorPicked), archive: !back });
        showToast(back ? vt("dash.vendors.unarchived", "Back in the list.") : vt("dash.vendors.archived", "Archived."));
    }
    catch (e) {
        showToast(vendorError(e && e.code));
    }
    vendorPicked.clear();
    loadVendors();
}
// Draws the list again with the current tab and sort, keeping an open
// invite box (with its links).
function redrawVendorList() {
    const body = vendorsBody();
    if (!body || !vendorList)
        return;
    const keepInvite = inviteBoxHtml();
    body.innerHTML = buildVendorsPage(vendorList);
    const fresh = document.getElementById("vendor-invite");
    if (keepInvite && fresh)
        fresh.outerHTML = keepInvite;
    filterVendorRows();
}
// One check, as a row of a scan's Details tab (detail_view.ts
// detailRow): the mark, the title, the answer under it, and the
// explanation (with "Open on ..." buttons for its links) when opened.
function vendorCardRow(kind, title, value, detail, extra = false, badge = null) {
    const type = kind === "bad" ? "bad" : kind === "caution" ? "flag" : kind === "info" ? "info" : "ok";
    const { text, links } = splitLinks(capitalizeFirst((detail || "").trim()));
    const row = detailRow({
        mark: mark(type),
        title,
        value,
        moreHTML: text || links.length ? escapeHtml(text) + sourceButtons(links) : "",
        extra,
    });
    // The Verified / AI-read badge goes right after the title.
    const shownTitle = 'class="d-title">' + escapeHtml(title);
    return badge ? row.replace(shownTitle, shownTitle + vendorBadge(badge)) : row;
}
// "Verified": checked with an official source. "AI-read": Safely read
// an uploaded file with AI, not checked with whoever issued it.
function vendorBadge(badge) {
    const verified = badge === "verified";
    const text = verified
        ? t("dash.vendors.badge_verified", "Verified")
        : t("dash.vendors.badge_ai_read", "AI-read");
    const tip = verified
        ? t("dash.vendors.badge_verified_tip", "Checked with an official source.")
        : t("dash.vendors.badge_ai_read_tip", "Safely read the uploaded file with AI. It did not check it with whoever issued it.");
    return ('<span class="ml-1.5 inline-flex align-middle px-1.5 py-px rounded text-[10px] font-bold ' +
        (verified ? "bg-mint/10 text-mint" : "bg-surface2 text-muted border border-line") +
        '" title="' +
        vEsc(tip) +
        '">' +
        vEsc(text) +
        "</span>");
}
// One card of a vendor's or merchant's result, with its badge.
function vendorResultRow(d, c, extra = false) {
    const badge = (d.card_info && d.card_info[c.key] && d.card_info[c.key].badge) || null;
    return vendorCardRow(c.type, vendorCardTitle(c), c.value, c.detail, extra, badge);
}
const V_FLAGGED = (kind) => kind === "bad" || kind === "caution";
function vendorCardTitle(c) {
    const title = VENDOR_CARD_TITLES[c.key];
    return title ? vt(title[0], title[1]) : c.label;
}
// What adds to the score: the same points as the backend
// (vendors.rs score_for): a warning +25, a "check" +8 (a merchant's
// from card_info), a sanctions match (the company, the owner or the
// bank account name) sets 100.
const VENDOR_SANCTIONS = "Sanctions lists";
function vendorPoints(d) {
    const list = [];
    let sanctioned = false;
    if (!d.result)
        return { list, sanctioned };
    const add = (kind, title, points) => {
        if (points !== undefined) {
            if (points > 0)
                list.push({ title, points, kind });
        }
        else if (kind === "bad")
            list.push({ title, points: 25, kind });
        else if (kind === "caution")
            list.push({ title, points: 8, kind });
    };
    // A merchant's card points come from the backend (merchants.json).
    d.result.cards.forEach((c) => {
        // The owner's or the bank account holder's name on the lists (Dec 30).
        if ((c.key === "owner_sanctions" || c.key === "holder_sanctions") && c.type === "bad")
            sanctioned = true;
        add(c.type, vendorCardTitle(c), d.card_info?.[c.key]?.points);
    });
    d.result.records.forEach((r) => {
        // A match is a "caution" card (sanctions.rs); older results say "bad".
        if ((r.type === "bad" || r.type === "caution") && r.label === VENDOR_SANCTIONS)
            sanctioned = true;
        add(r.type, translateSignalLabel(r.label));
    });
    list.sort((a, b) => b.points - a.points);
    return { list, sanctioned };
}
const VENDOR_POINTS_SHOWN = 4;
// The dark score card, the same as a scan's result page, plus where
// the score sits (Low / Caution / High) and what added to it.
function vendorScoreCard(d) {
    if (!d.result || d.risk_score === null)
        return "";
    const all = [...d.result.cards.map((c) => c.type), ...d.result.records.map((r) => r.type)];
    const counts = d.result.counts;
    // A record that found nothing needs a look too (shown only).
    const recordNothing = d.result.records.filter((r) => recordFoundNothing(r)).length;
    const flags = counts ? counts.flagged : all.filter(V_FLAGGED).length + recordNothing;
    const total = counts ? counts.total : all.length;
    const level = d.risk_level || "low";
    const label = level === "high"
        ? t("dash.risk.high", "High risk")
        : level === "caution"
            ? t("dash.risk.caution", "Caution")
            : t("dash.risk.low", "Low risk");
    const say = level === "high"
        ? vt("dash.vendors.say_high", "Don't pay this vendor yet.")
        : level === "caution"
            ? vWords(t("dash.detail.say_caution", "Check these points before you pay."))
            : flags === 0
                ? t("dash.detail.say_low_clean", "No warning signs found.")
                : t("dash.detail.say_low", "No serious warning signs.");
    const sub = flags === 0
        ? t("dash.detail.sub_all_fine", "All {total} checks look fine.").replace("{total}", String(total))
        : flags === 1
            ? t("dash.detail.sub_one", "1 of {total} checks needs a look.").replace("{total}", String(total))
            : t("dash.detail.sub_many", "{n} of {total} checks need a look.")
                .replace("{n}", String(flags))
                .replace("{total}", String(total));
    const score = Math.max(0, Math.min(100, d.risk_score));
    const r = 42;
    const c = 2 * Math.PI * r;
    const ringColor = level === "high" ? "#ff6656" : level === "caution" ? "#ffb937" : "#3ed9a6";
    // Low 0-19, Caution 20-49, High 50-100, with a dot at the score.
    const zone = (cls, text, on) => '<span class="vd-zone vd-zone-' + cls + (on ? " is-on" : "") + '">' + vEsc(text) + "</span>";
    const scale = '<div class="vd-scale"><div class="vd-scale-track"><i class="vd-z-low"></i><i class="vd-z-caution"></i><i class="vd-z-high"></i>' +
        '<b style="left:' +
        score +
        '%"></b></div><div class="vd-scale-labels">' +
        zone("low", vt("dash.vendors.scale_low", "Low 0–19"), level === "low") +
        zone("caution", vt("dash.vendors.scale_caution", "Caution 20–49"), level === "caution") +
        zone("high", vt("dash.vendors.scale_high", "High 50+"), level === "high") +
        "</div></div>";
    const { list, sanctioned } = vendorPoints(d);
    // Free: what added to the score is on paid plans.
    const locked = vendorIsFree(d)
        ? '<div class="vd-points"><div class="vd-point is-none"><span>' +
            vEsc(t("dash.detail.score_locked", "See what adds to the score on the Team and Enterprise plans.")) +
            "</span></div></div>"
        : "";
    let points = '<div class="vd-points"><div class="vd-points-title">' + vEsc(vt("dash.vendors.score_adds", "What adds to the score")) + "</div>";
    if (sanctioned) {
        points +=
            '<div class="vd-point"><i class="vd-dot is-bad"></i><span>' +
                vEsc(vt("dash.vendors.score_sanctions", "On a sanctions list: the score is 100.")) +
                "</span><b>100</b></div>";
    }
    if (!list.length && !sanctioned) {
        points += '<div class="vd-point is-none"><span>' + vEsc(vt("dash.vendors.score_nothing", "Nothing added to the score.")) + "</span></div>";
    }
    list.slice(0, VENDOR_POINTS_SHOWN).forEach((p) => {
        points +=
            '<div class="vd-point"><i class="vd-dot ' +
                (p.kind === "bad" ? "is-bad" : "is-caution") +
                '"></i><span>' +
                vEsc(p.title) +
                "</span><b>+" +
                p.points +
                "</b></div>";
    });
    if (list.length > VENDOR_POINTS_SHOWN) {
        points +=
            '<div class="vd-point is-none"><span>' +
                vEsc(vt("dash.vendors.score_more", "+{n} more in the list below").replace("{n}", String(list.length - VENDOR_POINTS_SHOWN))) +
                "</span></div>";
    }
    points += "</div>";
    return ('<div class="verdict-card vd-verdict"><div class="vd-verdict-top"><div class="verdict-ring"><svg viewBox="0 0 100 100">' +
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
        (level === "low" ? " is-calm" : level === "high" ? " is-high" : "") +
        '">' +
        vEsc(label) +
        '</div><div class="verdict-say">' +
        vEsc(say) +
        '</div><div class="verdict-sub">' +
        vEsc(sub) +
        "</div></div></div>" +
        scale +
        (locked || points) +
        "</div>");
}
// Free plan: the short page (score, level, top 3 reasons) - no
// actions, answers, files or full details.
const vendorIsFree = (d) => d.full_result === false;
const V_PANEL = "vd-panel mt-4 bg-surface border border-line rounded-2xl p-4";
const V_PANEL_TITLE = "vd-panel-title text-[11.5px] font-bold uppercase tracking-wide text-muted";
// "Your decision": Approve / Reject / Ask for more info, who decided
// and the note. The note boxes open inside it. Only once there is a
// result.
function vendorDecisionPanel(d) {
    if (!d.result)
        return "";
    const b = (attr, text, dark = false) => '<button type="button" ' + attr + ' class="' + (dark ? V_BTN_DARK : V_BTN) + '">' + vEsc(text) + "</button>";
    const reviewed = ["ready", "approved", "rejected"].includes(d.status);
    const decided = !!d.decided_on && (d.status === "approved" || d.status === "rejected");
    const approved = d.status === "approved";
    let html = '<div id="vendor-decision" class="' + V_PANEL + '"><div class="' + V_PANEL_TITLE + '">' + vEsc(vt("dash.vendors.your_decision", "Your decision")) + "</div>";
    if (decided) {
        html +=
            '<div class="mt-3 flex items-start gap-3"><span class="w-7 h-7 rounded-full flex-shrink-0 flex items-center justify-center text-[13px] font-bold ' +
                (approved ? "bg-ink text-bg" : V_BAD) +
                '">' +
                (approved ? "✓" : "✕") +
                '</span><div class="min-w-0"><div class="text-[14px] font-bold">' +
                vEsc(approved ? vt("dash.vendors.status.approved", "Approved") : vt("dash.vendors.status.rejected", "Rejected")) +
                '</div><div class="text-[12.5px] text-muted mt-0.5">' +
                vEsc(vt("dash.vendors.decided", "Decided by {who} on {date}")
                    .replace("{who}", d.decided_by || "—")
                    .replace("{date}", d.decided_on || "")) +
                "</div>" +
                (d.decision_note ? '<div class="text-[13px] mt-1.5 break-words">“' + vEsc(d.decision_note) + "”</div>" : "") +
                "</div></div>";
    }
    else if (reviewed) {
        html +=
            '<div class="mt-2 text-[12.5px] text-muted">' +
                vEsc(vt("dash.vendors.not_decided", "Not decided yet. Your team sees your decision and note; the vendor never does.")) +
                "</div>";
    }
    else if (d.status === "more_info") {
        html +=
            '<div class="mt-2 text-[12.5px] text-muted">' +
                vEsc(vt("dash.vendors.waiting_fix", "Waiting for the vendor to fix some answers.")) +
                "</div>";
    }
    // Free: the decision is shown, but deciding needs a paid plan.
    if (vendorIsFree(d))
        return html + "</div>";
    const buttons = [];
    if (reviewed) {
        if (d.status !== "approved")
            buttons.push(b('data-vendor-decide="approve"', vt("dash.vendors.approve", "Approve"), true));
        if (d.status !== "rejected")
            buttons.push(b('data-vendor-decide="reject"', vt("dash.vendors.reject", "Reject")));
    }
    if (reviewed || d.status === "more_info")
        buttons.push(b("data-vendor-ask-open", vt("dash.vendors.ask", "Ask for more info")));
    if (buttons.length)
        html += '<div data-vendor-actions class="flex flex-wrap gap-2 mt-3.5">' + buttons.join("") + "</div>";
    html += buildDecideBox();
    // New bank details, or any other answers: "Ask for more info".
    html += buildAskBox();
    return html + "</div>";
}
// "Check an account before you pay": the buyer pastes the account number
// from an invoice or an email; Safely compares it with the one the
// vendor gave in the form (POST /vendors/<id>/check-account). Catches a
// fake invoice with "our new bank account". Paid plans, once there is a
// result.
function vendorAccountPanel(d) {
    if (!d.result || vendorIsFree(d))
        return "";
    return ('<div id="vendor-account-check" class="' +
        V_PANEL +
        '"><div class="' +
        V_PANEL_TITLE +
        '">' +
        vEsc(vt("dash.vendors.account_title", "Check an account before you pay")) +
        '</div><div class="text-[12.5px] text-muted mt-1.5">' +
        vEsc(vt("dash.vendors.account_text", "Got an invoice or an email with bank details? Paste the account number here. Safely compares it with the one this vendor gave you.")) +
        '</div><div class="flex gap-2 mt-3"><input id="vendor-account-input" class="' +
        V_INPUT +
        '" placeholder="' +
        vEsc(vt("dash.vendors.account_placeholder", "IBAN or account number")) +
        '" autocomplete="off" /><button type="button" data-vendor-account-check class="' +
        V_BTN_DARK +
        ' flex-shrink-0">' +
        vEsc(vt("dash.vendors.account_check", "Check")) +
        '</button></div><div id="vendor-account-result" class="mt-3 empty:hidden"></div></div>');
}
function vendorAccountResult(v) {
    const box = (cls, title, text) => '<div class="rounded-xl px-3.5 py-3 ' +
        cls +
        '"><div class="text-[13px] font-bold">' +
        vEsc(title) +
        '</div><div class="text-[12.5px] mt-0.5">' +
        vEsc(text) +
        "</div></div>";
    const end = v.on_file_end || "";
    let html;
    if (v.result === "same") {
        html = box(V_GOOD, vt("dash.vendors.account_same", "Same account as the one this vendor gave"), vt("dash.vendors.account_same_text", "Ending {end}, in the name \"{holder}\". Still check the name on the invoice is the company's.")
            .replace("{end}", end)
            .replace("{holder}", v.holder || "—"));
    }
    else if (v.result === "old") {
        html = box(V_BAD, vt("dash.vendors.account_old", "This is the vendor's OLD account"), vt("dash.vendors.account_old_text", "The vendor gave it on {date}, then changed it (the account now ends in {end}). Don't pay to it before you confirm with the vendor.")
            .replace("{date}", v.old_given_on || "—")
            .replace("{end}", end));
    }
    else if (v.result === "different") {
        html = box(V_BAD, vt("dash.vendors.account_different", "This is NOT the account this vendor gave you"), vt("dash.vendors.account_different_text", "The vendor's account ends in {end}. Don't pay. Call the vendor on a number you already had, not one in the invoice or email.").replace("{end}", end));
    }
    else {
        html = box(V_GREY, vt("dash.vendors.account_none", "This vendor gave no account number"), vt("dash.vendors.account_none_text", "There is nothing to compare with. Use \"Ask for more info\" and tick the bank answers to ask the vendor for them first."));
    }
    if (v.valid_iban === false) {
        html +=
            '<div class="text-[12px] text-coral font-semibold mt-2">' +
                vEsc(vt("dash.vendors.account_bad_iban", "This IBAN's check digits are wrong: a typo, or a made-up number.")) +
                "</div>";
    }
    return html;
}
async function checkVendorAccount() {
    const input = document.getElementById("vendor-account-input");
    const out = document.getElementById("vendor-account-result");
    if (!input || !out || !vendorOpenId)
        return;
    try {
        const v = (await vendorApi("/" + encodeURIComponent(vendorOpenId) + "/check-account", {
            account: input.value,
        }));
        out.innerHTML = vendorAccountResult(v);
    }
    catch (e) {
        out.innerHTML = "";
        showToast(vendorError(e && e.code));
    }
}
// Form link boxes the buyer closed (vendor id + the link's end date):
// a new "Ask for more info" makes a new end date, so its box shows again.
const VENDOR_CLOSED_KEY = "safely_vendor_link_closed";
function closedLinkBoxes() {
    try {
        return JSON.parse(localStorage.getItem(VENDOR_CLOSED_KEY) || "[]");
    }
    catch (e) {
        return [];
    }
}
function linkBoxKey(d) {
    return d.id + "|" + d.status + "|" + (d.expires_on || "");
}
function saveClosedLinkBoxes(keys) {
    try {
        localStorage.setItem(VENDOR_CLOSED_KEY, JSON.stringify(keys.slice(-200)));
    }
    catch (e) {
        // Storage blocked: the box just closes until the page reloads.
    }
}
// The vendor page shown now, to draw the "Form link" box again.
let vendorOpenDetail = null;
// A new link is shown only once (only its hash is saved), so it is kept
// here while the page is open, for "Copy link".
const vendorFreshLinks = {};
function rememberVendorLink(id, link) {
    vendorFreshLinks[id] = link;
}
function redrawLinkPanel() {
    const panel = document.getElementById("vendor-link");
    if (panel && vendorOpenDetail)
        panel.outerHTML = vendorLinkPanel(vendorOpenDetail);
}
// "Close": the box becomes one small line ("Show" opens it again). The
// link keeps working until it is canceled or ends.
function closeLinkBox(key) {
    const keys = closedLinkBoxes().filter((k) => k !== key);
    keys.push(key);
    saveClosedLinkBoxes(keys);
    const panel = document.getElementById("vendor-link");
    if (panel)
        panel.outerHTML = linkMiniLine(key, panel.getAttribute("data-until") || "");
}
function showLinkBox(key) {
    saveClosedLinkBoxes(closedLinkBoxes().filter((k) => k !== key));
    redrawLinkPanel();
}
function linkMiniLine(key, until) {
    return ('<div id="vendor-link" data-until="' +
        vEsc(until) +
        '" class="bg-surface border border-line rounded-2xl px-4 py-3 flex items-center justify-between gap-3 text-[12.5px]"><span class="text-muted">' +
        vEsc(until
            ? vt("dash.vendors.link_mini", "The form link is open until {date}.").replace("{date}", until)
            : vt("dash.vendors.link_mini_closed", "Form link")) +
        '</span><button type="button" data-vendor-link-show="' +
        vEsc(key) +
        '" class="font-bold text-ink hover:underline">' +
        vEsc(vt("dash.vendors.link_show", "Show")) +
        "</button></div>");
}
// "Form link": while the vendor can still fill the form (or the link
// closed): Cancel link and Close (the link keeps working, the box just
// goes away). A new link comes only from "Ask for more info". Also
// "Run the check now".
function vendorLinkPanel(d) {
    const b = (attr, text, dark = false) => '<button type="button" ' + attr + ' class="' + (dark ? V_BTN_DARK : V_BTN) + '">' + vEsc(text) + "</button>";
    const linkOpen = ["invited", "opened", "more_info"].includes(d.status);
    const closed = ["expired", "canceled"].includes(d.status);
    const waitingScans = d.status === "no_scans" || d.status === "checking";
    // A WhatsApp chat check has no form link: its answers are collected
    // in the chat, and Check is pressed in the extension.
    if (d.source === "chat" && linkOpen) {
        return ('<div class="' +
            V_PANEL +
            '"><div class="' +
            V_PANEL_TITLE +
            '">' +
            vEsc(vt("dash.vendors.chat_title", "WhatsApp chat check")) +
            '</div><div class="mt-2 text-[12.5px] text-muted">' +
            vEsc(vt("dash.vendors.chat_waiting", "The answers are collected in the WhatsApp chat. Press Check in the Safely extension to see the result here.")) +
            "</div></div>");
    }
    if (vendorIsFree(d) || (!linkOpen && !closed && !waitingScans))
        return "";
    const until = linkOpen ? d.expires_on || "" : "";
    if (!waitingScans && closedLinkBoxes().includes(linkBoxKey(d)))
        return linkMiniLine(linkBoxKey(d), until);
    const closeBtn = '<button type="button" data-vendor-link-close="' + vEsc(linkBoxKey(d)) + '" class="' + V_BTN + '">' + vEsc(vt("dash.vendors.close", "Close")) + "</button>";
    const fresh = linkOpen ? vendorFreshLinks[d.id] : undefined;
    let html = '<div id="vendor-link" data-until="' + vEsc(until) + '" class="' + V_PANEL + '"><div class="' + V_PANEL_TITLE + '">' + vEsc(waitingScans ? vt("dash.vendors.check_title", "The check") : vt("dash.vendors.form_link", "Form link")) + "</div>";
    const buttons = [];
    if (linkOpen) {
        html +=
            '<div class="mt-2 text-[12.5px] text-muted">' +
                vEsc(vt("dash.vendors.waiting_note", "The link works until {date}. Only you can see the result: the vendor never does.").replace("{date}", d.expires_on)) +
                (d.ask_fields.length
                    ? "<br />" + vEsc(vt("dash.vendors.asked_for", "Asked to fix: {list}").replace("{list}", d.ask_fields.map(vendorFieldName).join(", ")))
                    : "") +
                "</div>";
        // The new link itself, while this page is open (it can't be shown
        // again later: only its hash is saved).
        if (fresh) {
            html +=
                '<code class="block mt-3 truncate text-[11.5px] text-muted bg-surface2 px-3 py-2 rounded-lg">' +
                    vEsc(fresh) +
                    "</code>";
            buttons.push('<button type="button" data-vendor-copy="' + vEsc(fresh) + '" class="' + V_BTN_DARK + '">' + vEsc(vt("dash.vendors.copy", "Copy link")) + "</button>");
        }
        buttons.push(b("data-vendor-cancel", vt("dash.vendors.cancel", "Cancel link")));
        buttons.push(closeBtn);
    }
    else if (closed) {
        html +=
            '<div class="mt-2 text-[12.5px] text-muted">' +
                vEsc(vt("dash.vendors.link_closed_now", "This link is closed. To ask this vendor again, invite them again from the Vendors list.")) +
                "</div>";
        buttons.push(closeBtn);
    }
    else {
        html +=
            '<div class="mt-2 rounded-xl bg-[#fef3c7] text-[#92400e] p-3 text-[12.5px]">' +
                vEsc(d.status === "no_scans"
                    ? vt("dash.vendors.no_scans_note", "The vendor sent the form, but your plan has no scans left. The check runs by itself when your scans renew.")
                    : vt("dash.vendors.checking_note", "The vendor sent the form. Safely is checking the answers.")) +
                "</div>";
        buttons.push(b("data-vendor-retry", vt("dash.vendors.retry", "Run the check now"), true));
    }
    html += '<div data-vendor-actions class="flex flex-wrap gap-2 mt-3.5">' + buttons.join("") + "</div>";
    html += buildCancelBox();
    return html + "</div>";
}
// The vendor's website, only when they gave one (or the buyer did).
function vendorWebsite(d) {
    const given = d.answers.find((a) => a.field === "website")?.value || (d.known && d.known.website) || "";
    const raw = given.trim();
    if (!raw)
        return null;
    try {
        const url = new URL(/^https?:\/\//i.test(raw) ? raw : "https://" + raw);
        if ((url.protocol !== "https:" && url.protocol !== "http:") || url.hostname.indexOf(".") === -1)
            return null;
        return url.href;
    }
    catch (e) {
        return null;
    }
}
const V_TOOL = "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-[12px] font-bold transition flex-shrink-0";
const V_TOOL_LIGHT = V_TOOL + " bg-surface2 border-line hover:bg-surface3";
const V_ICON_OUT = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17L17 7"/><path d="M8 7h9v9"/></svg>';
const V_ICON_FLAG = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 22V4"/><path d="M4 4h12l-2 4 2 4H4"/></svg>';
const V_ICON_PDF = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12m0 0l-4-4m4 4l4-4"/><path d="M4 17v3a2 2 0 002 2h12a2 2 0 002-2v-3"/></svg>';
// The buttons at the top right, like a scan's page: Visit website,
// Watch this supplier, Report as scam, PDF.
function vendorToolbar(d) {
    // Free: no actions (watch, report, PDF are on paid plans).
    if (vendorIsFree(d))
        return "";
    const parts = [];
    const site = vendorWebsite(d);
    if (site) {
        parts.push('<a data-vendor-site href="' +
            vEsc(site) +
            '" title="' +
            vEsc(vt("dash.vendors.visit_website", "Visit website")) +
            '" target="_blank" rel="noopener noreferrer" class="' +
            V_TOOL_LIGHT +
            '"><span class="hidden sm:inline">' +
            vEsc(vt("dash.vendors.visit_website", "Visit website")) +
            "</span>" +
            V_ICON_OUT +
            "</a>");
    }
    if (d.result) {
        parts.push(d.watching
            ? '<span data-vendor-watching class="' +
                V_TOOL_LIGHT +
                '">' +
                WATCH_CHECK +
                '<span class="hidden sm:inline">' +
                vEsc(t("dash.watch.watching_btn", "Watching")) +
                "</span></span>"
            : '<button type="button" data-vendor-watch title="' +
                vEsc(vt("dash.vendors.watch", "Watch this supplier")) +
                '" class="' +
                V_TOOL +
                ' bg-ink text-bg border-ink hover:opacity-90">' +
                WATCH_EYE +
                '<span class="hidden sm:inline">' +
                vEsc(vt("dash.vendors.watch", "Watch this supplier")) +
                "</span></button>");
    }
    if (d.sent_on) {
        parts.push(d.reported_by_you
            ? '<span class="' +
                V_TOOL +
                ' bg-coral/10 border-coral/20 text-coral">' +
                V_ICON_FLAG +
                '<span class="hidden sm:inline">' +
                vEsc(vt("dash.vendors.reported", "Reported by you")) +
                "</span></span>"
            : '<button type="button" data-vendor-report-open title="' +
                vEsc(vt("dash.vendors.report", "Report as scam")) +
                '" class="' +
                V_TOOL +
                ' bg-surface border-coral/40 text-coral hover:bg-coral/10">' +
                V_ICON_FLAG +
                '<span class="hidden sm:inline">' +
                vEsc(vt("dash.vendors.report", "Report as scam")) +
                "</span></button>");
    }
    if (d.result) {
        parts.push('<button type="button" data-vendor-pdf class="' + V_TOOL_LIGHT + '">' + V_ICON_PDF + "<span>PDF</span></button>");
    }
    // Phones: on their own row under the name.
    return parts.length ? '<div class="flex items-center gap-2 flex-wrap w-full sm:w-auto">' + parts.join("") + "</div>" : "";
}
// The side card: the vendor's main facts, like a scan's "Supplier".
function vendorFacts(d) {
    const answer = (field) => (d.answers.find((a) => a.field === field)?.value || "").trim();
    const facts = [];
    const number = answer("company_number");
    if (number)
        facts.push(fact(vt("dash.vendors.field.company_number", "Company number"), number));
    const founded = answer("founded_year");
    if (founded)
        facts.push(fact(vt("dash.vendors.field.founded_year", "Year founded"), founded));
    const employees = answer("employees");
    if (employees)
        facts.push(fact(vt("dash.vendors.field.employees", "Number of employees"), employees));
    facts.push(fact(t("dash.detail.reports_on_safely", "Reports on Safely"), String(d.report_count || 0)));
    const email = answer("email") || d.vendor_email;
    facts.push(fact(d.email_confirmed && d.email_confirmed === email
        ? vt("dash.vendors.email_confirmed", "Email (confirmed)")
        : vt("dash.vendors.field.email", "Work email"), email));
    const phone = answer("phone");
    if (phone)
        facts.push(fact(t("dash.detail.phone", "Phone"), phone));
    const site = vendorWebsite(d);
    if (site)
        facts.push(fact(vt("dash.vendors.field.website", "Website"), new URL(site).hostname.replace(/^www\./, "")));
    facts.push(fact(vt("dash.vendors.invited_by", "Invited by"), d.invited_by_you ? vt("dash.vendors.you", "You") : d.invited_by || "—"));
    if (d.source === "chat")
        facts.push(fact(vt("dash.vendors.from", "From"), vt("dash.vendors.from_chat", "WhatsApp chat")));
    else if (d.sent_on)
        facts.push(fact(vt("dash.vendors.form_sent", "Form sent"), d.sent_on));
    else
        facts.push(fact(vt("dash.vendors.link_until", "Link works until"), d.expires_on));
    if (d.checked_on)
        facts.push(fact(vt("dash.vendors.checked", "Checked"), d.checked_on));
    const country = answer("country");
    const address = answer("address");
    return ('<div class="d-heading rs-first">' +
        vEsc(vt("dash.vendors.vendor", "Vendor")) +
        '</div><div class="st-card p-5"><div class="text-[16px] font-bold leading-snug break-words">' +
        vEsc(d.vendor_name) +
        "</div>" +
        (country || address
            ? '<div class="text-[13px] text-muted mt-0.5 break-words">' + vEsc([address, country].filter(Boolean).join(", ")) + "</div>"
            : "") +
        (d.invited_as && d.invited_as !== d.vendor_name
            ? '<div class="text-[12px] text-muted mt-0.5 break-words">' +
                vEsc(vt("dash.vendors.invited_as", "Invited as {name}").replace("{name}", d.invited_as)) +
                "</div>"
            : "") +
        '<div class="grid grid-cols-2 gap-x-3 gap-y-3.5 mt-4 pt-4 border-t border-line">' +
        facts.join("") +
        "</div>" +
        // A check from a WhatsApp chat: the reply-time chart, filled in by
        // loadVendorChatChart (as in the extension's panel).
        '<div data-vendor-chat-chart></div>' +
        "</div>");
}
// The web search's rows, as a scan saves them. Older vendor results
// only kept the pages found: those are turned into the same rows.
function vendorSocialRows(d) {
    const r = d.result;
    if (!r)
        return [];
    if (r.social_candidates && r.social_candidates.length)
        return r.social_candidates;
    const links = r.online || [];
    const sites = r.presence || Array.from(new Set(links.map((l) => l.platform))).map((platform) => ({ platform, found: true }));
    return sites.map((site) => ({
        platform: site.platform,
        variant_searched: "",
        found: site.found,
        candidates: links.filter((l) => l.platform === site.platform),
    }));
}
// The files the vendor uploaded, each with a download button.
function vendorDocuments(d) {
    const docs = d.documents || [];
    if (!docs.length)
        return "";
    return ('<div class="d-heading">' +
        vEsc(vt("dash.vendors.documents", "Documents")) +
        '</div><div class="d-rows">' +
        docs
            .map((doc) => {
            const kind = VENDOR_DOC_KINDS[doc.kind];
            return ('<div class="d-row"><div class="d-row-head">' +
                mark("info") +
                '<span class="d-title">' +
                vEsc(kind ? t(kind[0], kind[1]) : doc.kind) +
                "<small>" +
                vEsc(doc.file_name + " · " + Math.max(1, Math.round(doc.size / 1024)) + " KB · " + doc.uploaded_on) +
                '</small></span><button type="button" data-vendor-doc="' +
                vEsc(doc.id) +
                '" data-vendor-doc-name="' +
                vEsc(doc.file_name) +
                '" class="' +
                V_BTN +
                ' flex-shrink-0">' +
                vEsc(vt("dash.vendors.download", "Download")) +
                "</button></div></div>");
        })
            .join("") +
        "</div>");
}
// Report this vendor (marketplace sellers are reported from the
// extension; vendors here). Shows in My Reports.
function buildReportBox() {
    return ('<div id="vendor-report" class="hidden mt-4 bg-surface border border-coral/30 rounded-2xl p-4">' +
        '<div class="text-[13.5px] font-bold mb-1">' +
        vEsc(vt("dash.vendors.report_title", "Report this vendor as a scam")) +
        '</div><div class="text-[12px] text-muted mb-3">' +
        vEsc(vt("dash.vendors.report_text", "Your report warns other Safely users about this company. Your team sees it's you; others only see the number of reports.")) +
        '</div><div class="flex flex-col gap-2">' +
        VENDOR_REPORT_REASONS.map((reason, i) => '<label class="flex items-center gap-2 text-[13px]"><input type="radio" name="vendor-report-reason" value="' +
            reason +
            '"' +
            (i === 0 ? " checked" : "") +
            " /> " +
            vEsc(translateReportReason(reason)) +
            "</label>").join("") +
        '</div><textarea id="vendor-report-note" rows="3" class="mt-3 w-full p-3 rounded-lg border border-line bg-surface text-[13px] outline-none focus:border-ink" placeholder="' +
        vEsc(vt("dash.vendors.report_note", "What happened? (optional)")) +
        '"></textarea><div class="flex gap-2 mt-3"><button type="button" data-vendor-report-send class="px-3.5 py-2 rounded-lg bg-coral text-white text-[12.5px] font-bold hover:opacity-90 transition">' +
        vEsc(vt("dash.vendors.report_send", "Send report")) +
        '</button><button type="button" data-vendor-report-close class="' +
        V_BTN +
        '">' +
        vEsc(t("dash.common.cancel", "Cancel")) +
        "</button></div></div>");
}
// One vendor: the score, the decision, the buttons, the checks and the
// answers.
function buildVendorDetail(d) {
    const initial = (d.vendor_name.trim()[0] || "?").toUpperCase();
    let html = '<div class="flex flex-wrap items-center gap-2 mb-5"><button type="button" data-vendor-back class="rs-back">← ' +
        vEsc(vt("dash.vendors.back", "All vendors")) +
        "</button>" +
        vendorRefreshButton() +
        "</div>" +
        '<div class="flex flex-wrap items-start gap-x-3.5 gap-y-3">' +
        '<span class="rs-avatar">' +
        vEsc(initial) +
        '</span><div class="min-w-0 flex-1 basis-52"><div class="flex flex-wrap items-center gap-2">' +
        '<span data-vendor-title class="rs-title break-words">' +
        vEsc(d.vendor_name) +
        "</span>" +
        vendorStatusPill(d.status) +
        '</div><div class="text-[12.5px] text-muted mt-1 break-words">' +
        vEsc(d.vendor_email) +
        " · " +
        vEsc(vt("dash.vendors.invited_on", "Invited {date}").replace("{date}", d.invited_on)) +
        (d.sent_on ? " · " + vEsc(vt("dash.vendors.sent_on", "Sent {date}").replace("{date}", d.sent_on)) : "") +
        "</div></div>" +
        vendorToolbar(d) +
        "</div>";
    html += buildReportBox();
    // Like a scan's Risk tab: the score and the decision on the left,
    // the vendor on the right (one column on phones).
    html +=
        '<div class="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,360px)] gap-6 items-start mt-5"><div class="min-w-0">' +
            vendorScoreCard(d) +
            vendorDecisionPanel(d) +
            vendorAccountPanel(d) +
            vendorLinkPanel(d) +
            "</div><div class=\"min-w-0\">" +
            vendorFacts(d) +
            "</div></div>";
    // Free: the top 3 reasons and a card to see the plans; nothing else.
    if (vendorIsFree(d)) {
        if (d.result && d.result.cards.length) {
            html +=
                '<div class="d-heading">' +
                    vEsc(t("dash.detail.what_we_found", "What we found")) +
                    '</div><div class="d-rows">' +
                    d.result.cards.map((c) => vendorResultRow(d, c)).join("") +
                    "</div>";
        }
        return (html +
            '<div class="mt-5">' +
            detailUnlockCard(vt("dash.vendors.full_title", "See the full vendor check"), vt("dash.vendors.full_text", "All the checks with their reasons, outside records, online presence, the vendor's answers and files, decisions, new links and the PDF are on the Team and Enterprise plans.")) +
            "</div>");
    }
    if (d.result) {
        const order = (k) => (k === "bad" ? 0 : k === "caution" ? 1 : k === "good" ? 2 : 3);
        const cards = d.result.cards.slice().sort((x, y) => order(x.type) - order(y.type));
        const flagged = cards.filter((c) => V_FLAGGED(c.type));
        // "Looks fine" only for checks that passed. A check with nothing to
        // check ("Not given", "Not uploaded", "Not checked") has its own
        // group: it is not a good sign, only a missing one.
        const fine = cards.filter((c) => c.type === "good");
        const missing = cards.filter((c) => !V_FLAGGED(c.type) && c.type !== "good");
        // Outside records count with the cards. With MERGE_OUTSIDE_RECORDS
        // (detail_view.ts) they also sit in the same lists: a record that
        // found nothing needs a look, "Not checked" joins "Not given or not
        // checked" (shown only: the score does not change).
        const records = d.result.records;
        // A real warning before one that only found nothing.
        const recordFlagged = records
            .filter((r) => V_FLAGGED(r.type) || recordFoundNothing(r))
            .sort((a, b) => Number(!V_FLAGGED(a.type)) - Number(!V_FLAGGED(b.type)));
        const recordFine = records.filter((r) => r.type === "good");
        const recordNotes = MERGE_OUTSIDE_RECORDS ? records.filter((r) => recordFlagged.indexOf(r) === -1 && r.type !== "good") : [];
        const outsideFlags = recordFlagged.length;
        const outsideFine = recordFine.length;
        html +=
            '<div class="d-counts mt-6"><div class="d-count' +
                (flagged.length + outsideFlags > 0 ? " stat-hot" : "") +
                '"><b>' +
                (flagged.length + outsideFlags) +
                "</b><small>" +
                vEsc(flagged.length + outsideFlags === 1
                    ? t("dash.detail.needs_a_look_count", "needs a look")
                    : t("dash.detail.need_a_look_count", "need a look")) +
                '</small></div><div class="d-count"><b>' +
                (fine.length + outsideFine) +
                "</b><small>" +
                vEsc(t("dash.detail.look_fine_count", "look fine")) +
                "</small></div>" +
                (missing.length + recordNotes.length
                    ? '<div class="d-count"><b>' +
                        (missing.length + recordNotes.length) +
                        "</b><small>" +
                        vEsc(t("dash.vendors.not_given_count", "not given or not checked")) +
                        "</small></div>"
                    : "") +
                "</div>";
        // The records after the cards in each list (their rows keep the
        // source label and "Open on" buttons).
        const merge = MERGE_OUTSIDE_RECORDS;
        const flagRows = flagged.map((c) => vendorResultRow(d, c)).concat(merge ? recordFlagged.map((r) => outsideRow(r)) : []);
        const fineRows = fine.map((c) => (extra) => vendorResultRow(d, c, extra))
            .concat(merge ? recordFine.map((r) => (extra) => outsideRow(r, extra)) : []);
        const noteRows = missing.map((c) => (extra) => vendorResultRow(d, c, extra))
            .concat(merge ? recordNotes.map((r) => (extra) => outsideRow(r, extra)) : []);
        if (flagRows.length) {
            html +=
                '<div class="d-heading">' +
                    vEsc(t("dash.detail.needs_a_look", "Needs a look")) +
                    '</div><div class="d-rows">' +
                    flagRows.join("") +
                    "</div>";
        }
        if (fineRows.length) {
            html +=
                '<div class="d-heading">' +
                    vEsc(t("dash.detail.looks_fine", "Looks fine")) +
                    '</div><div class="d-rows">' +
                    fineRows.map((row, i) => row(i >= FIRST_FINE)).join("") +
                    moreButton(fineRows.length - FIRST_FINE) +
                    "</div>";
        }
        if (noteRows.length) {
            html +=
                '<div class="d-heading">' +
                    vEsc(t("dash.vendors.not_given", "Not given or not checked")) +
                    '</div><div class="d-rows">' +
                    noteRows.map((row, i) => row(i >= FIRST_FINE)).join("") +
                    moreButton(noteRows.length - FIRST_FINE) +
                    "</div>";
        }
        // Outside records, Online presence and Scam warnings online: drawn
        // by the same code as a scan's Details tab.
        html += buildOutsideRecords(d.result.records);
        const social = vendorSocialRows(d);
        const scams = social.filter((r) => WEB_SCAM_ROWS.indexOf(r.platform) !== -1);
        if (merge) {
            // The scam searches are rows of "Online presence".
            html += vPay(buildPresence(social.filter((r) => WEB_SCAM_ROWS.indexOf(r.platform) === -1), scams));
        }
        else {
            html += buildPresence(social.filter((r) => WEB_SCAM_ROWS.indexOf(r.platform) === -1));
            html += vPay(buildScamWarnings(scams));
        }
        // "Before you approve": a bank's own steps before paying out to a
        // new merchant.
        if (vendorKind === "merchant")
            html +=
                '<div class="d-heading">' +
                    vEsc(t("dash.detail.before_you_approve", "Before you approve")) +
                    '</div><div class="d-rows">' +
                    APPROVE_CHECKS.map(([titleKey, title, textKey, text], i) => detailRow({
                        mark: '<span class="d-mark d-mark-none"></span>',
                        title: t(titleKey, title),
                        moreHTML: escapeHtml(t(textKey, text)),
                        extra: i >= FIRST_STEPS,
                    })).join("") +
                    moreButton(APPROVE_CHECKS.length - FIRST_STEPS) +
                    "</div>";
        // "Before you pay" is for paying a vendor.
        if (vendorKind !== "merchant")
            html +=
                '<div class="d-heading">' +
                    vEsc(t("dash.detail.before_you_pay", "Before you pay")) +
                    '</div><div class="d-rows">' +
                    vendorPayChecks().map((id, i) => {
                        const [titleKey, title, textKey, text] = PAY_CHECKS[id];
                        return detailRow({
                            mark: '<span class="d-mark d-mark-none"></span>',
                            title: t(titleKey, title),
                            moreHTML: escapeHtml(t(textKey, text)),
                            extra: i >= FIRST_STEPS,
                        });
                    }).join("") +
                    moreButton(vendorPayChecks().length - FIRST_STEPS) +
                    "</div>";
    }
    html += vendorDocuments(d);
    const answers = d.answers
        .map((a) => '<div class="px-4 py-3 bg-surface min-w-0"><div class="text-[11.5px] text-muted">' +
        vEsc(vendorFieldName(a.field)) +
        '</div><div class="text-[13.5px] font-semibold mt-0.5 break-words">' +
        vEsc(a.value || "—") +
        (a.field === "email" && a.value && d.email_confirmed === a.value
            ? ' <span class="text-[11px] font-bold text-muted">✓ ' + vEsc(vt("dash.vendors.confirmed", "confirmed")) + "</span>"
            : "") +
        "</div></div>")
        .join("");
    html +=
        '<div class="d-heading">' +
            vEsc(vt("dash.vendors.answers", "The vendor's answers")) +
            '</div><div class="bg-line border border-line rounded-2xl overflow-hidden grid sm:grid-cols-2 gap-px">' +
            answers +
            (d.answers.length % 2 ? '<div class="hidden sm:block bg-surface"></div>' : "") +
            "</div>";
    if (d.previous && d.previous.length) {
        const rows = d.previous
            .slice()
            .reverse()
            .map((p) => {
            const changed = (p.asked || [])
                .map((f) => vendorFieldName(f) + ": " + (p.answers[f] || "—"))
                .join(" · ");
            return ('<div class="px-4 py-2.5 border-b border-line last:border-0 text-[12.5px]"><span class="text-muted">' +
                vEsc(p.sent_on || "") +
                "</span> " +
                vEsc(vt("dash.vendors.before", "Before:")) +
                " " +
                vEsc(changed) +
                "</div>");
        })
            .join("");
        html += vSection(vt("dash.vendors.history", "Earlier answers"), rows);
    }
    return html;
}
function vSection(title, inner) {
    return ('<div class="mt-6"><div class="text-[12px] font-bold uppercase tracking-wide text-muted mb-2">' +
        vEsc(title) +
        '</div><div class="bg-surface border border-line rounded-2xl overflow-hidden">' +
        inner +
        "</div></div>");
}
// Approve / Reject: a box under the buttons with a note for the team
// (saved with the decision; the whole team sees it, the vendor never).
function buildDecideBox() {
    return ('<div id="vendor-decide" class="hidden mt-3.5 bg-surface2 rounded-xl p-4">' +
        '<div id="vendor-decide-title" class="text-[13.5px] font-bold mb-1"></div>' +
        '<div class="text-[12px] text-muted mb-3">' +
        vEsc(vt("dash.vendors.decide_text", "Your team sees this note with your name and the date. The vendor never sees it.")) +
        '</div><textarea id="vendor-decide-note" rows="2" class="w-full p-3 rounded-lg border border-line bg-surface text-[13px] outline-none focus:border-ink" placeholder="' +
        vEsc(vt("dash.vendors.decision_note", "A short note for your team (optional)")) +
        '"></textarea><div class="flex gap-2 mt-3"><button type="button" data-vendor-decide-send class="' +
        V_BTN_DARK +
        '"></button><button type="button" data-vendor-decide-close class="' +
        V_BTN +
        '">' +
        vEsc(t("dash.common.cancel", "Cancel")) +
        "</button></div></div>");
}
// "Cancel the link": asked in the page, not in a browser pop-up.
function buildCancelBox() {
    return ('<div id="vendor-cancel-box" class="hidden mt-3.5 bg-surface2 rounded-xl p-4">' +
        '<div class="text-[13.5px] font-bold mb-1">' +
        vEsc(vt("dash.vendors.cancel_title", "Cancel this link?")) +
        '</div><div class="text-[12px] text-muted mb-3">' +
        vEsc(vt("dash.vendors.cancel_confirm", "Cancel this link? The vendor will not be able to open the form.")) +
        '</div><div class="flex gap-2"><button type="button" data-vendor-cancel-send class="px-3.5 py-2 rounded-lg bg-coral text-white text-[12.5px] font-bold hover:opacity-90 transition">' +
        vEsc(vt("dash.vendors.cancel", "Cancel link")) +
        '</button><button type="button" data-vendor-cancel-close class="' +
        V_BTN +
        '">' +
        vEsc(vt("dash.vendors.keep_link", "Keep it")) +
        "</button></div></div>");
}
// Only one box open at a time.
function openVendorBox(id) {
    ["vendor-decide", "vendor-ask", "vendor-report", "vendor-cancel-box"].forEach((box) => {
        const el = document.getElementById(box);
        if (el && box !== id)
            el.classList.add("hidden");
    });
    if (id)
        document.getElementById(id)?.classList.toggle("hidden");
}
function buildAskBox() {
    return ('<div id="vendor-ask" class="hidden mt-3.5 bg-surface2 rounded-xl p-4">' +
        '<div class="text-[13.5px] font-bold mb-2">' +
        vEsc(vt("dash.vendors.ask_title", "Which answers should the vendor fix?")) +
        '</div><label class="flex items-center gap-1.5 text-[12.5px] font-bold mb-2"><input type="checkbox" data-ask-all /> ' +
        vEsc(vt("dash.vendors.ask_all", "All answers")) +
        '</label><div class="flex flex-wrap gap-x-4 gap-y-2">' +
        VENDOR_FIELDS.filter(([field]) => vendorKind === "merchant" ? MERCHANT_ASK_FIELDS.includes(field) : field !== "ein" && field !== "owner_name")
            .sort(([a], [b]) => vendorKind === "merchant" ? MERCHANT_ASK_FIELDS.indexOf(a) - MERCHANT_ASK_FIELDS.indexOf(b) : 0)
            .map(([field]) => '<label class="flex items-center gap-1.5 text-[12.5px]"><input type="checkbox" data-ask-field="' +
            field +
            '" /> ' +
            vEsc(vendorFieldName(field)) +
            "</label>").join("") +
        "</div>" +
        '<div class="text-[11.5px] text-muted mt-2">' +
        vEsc(vt("dash.vendors.ask_required", "The vendor must fill in every answer you tick before sending the form.")) +
        "</div>" +
        '<input id="vendor-ask-note" class="' +
        V_INPUT +
        ' mt-3" placeholder="' +
        vEsc(vt("dash.vendors.ask_note", "A short note for the vendor (optional)")) +
        '" /><div class="flex gap-2 mt-3"><button type="button" data-vendor-ask-send class="' +
        V_BTN_DARK +
        '">' +
        vEsc(vt("dash.vendors.ask_send", "Send the link")) +
        '</button><button type="button" data-vendor-ask-close class="' +
        V_BTN +
        '">' +
        vEsc(t("dash.common.cancel", "Cancel")) +
        "</button></div></div>");
}
// A list of vendors from CSV text: name, email, country, phone, website.
function parseVendorCsv(text) {
    const rows = [];
    let row = [];
    let field = "";
    let quoted = false;
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (quoted) {
            if (c === '"' && text[i + 1] === '"') {
                field += '"';
                i++;
            }
            else if (c === '"')
                quoted = false;
            else
                field += c;
        }
        else if (c === '"')
            quoted = true;
        else if (c === "," || c === ";") {
            row.push(field);
            field = "";
        }
        else if (c === "\n" || c === "\r") {
            if (c === "\r" && text[i + 1] === "\n")
                i++;
            row.push(field);
            rows.push(row);
            row = [];
            field = "";
        }
        else
            field += c;
    }
    row.push(field);
    rows.push(row);
    const clean = rows.map((r) => r.map((f) => f.trim())).filter((r) => r.some((f) => f));
    if (!clean.length)
        return [];
    const header = clean[0].map((h) => h.toLowerCase());
    const hasHeader = header.includes("email") || header.includes("e-mail");
    const col = (names, fallback) => {
        const found = header.findIndex((h) => names.includes(h));
        return hasHeader ? found : fallback;
    };
    const idx = {
        name: col(["name", "company", "company name", "vendor", "nome", "empresa"], 0),
        email: col(["email", "e-mail"], 1),
        country: col(["country", "país", "pais"], 2),
        phone: col(["phone", "telefone", "whatsapp"], 3),
        website: col(["website", "site", "web"], 4),
    };
    const pick = (r, i) => (i >= 0 && r[i] ? r[i] : undefined);
    return clean
        .slice(hasHeader ? 1 : 0)
        .map((r) => ({
        name: pick(r, idx.name) || "",
        email: pick(r, idx.email) || "",
        country: pick(r, idx.country),
        phone: pick(r, idx.phone),
        website: pick(r, idx.website),
    }))
        .filter((v) => v.name || v.email);
}
function vendorError(code) {
    switch (code) {
        case "owner_only":
            return vt("dash.vendors.err_owner_only", "Only the team owner can archive or delete.");
        case "needs_paid_plan":
            return vt("dash.vendors.err_plan", "Vendor checks are on the Team and Enterprise plans.");
        case "buyer_company_missing":
            return vt("dash.vendors.err_buyer", "Please write your company name.");
        case "bad_email":
            return vt("dash.vendors.err_email", "One of the email addresses does not look right.");
        case "name_missing":
            return vt("dash.vendors.err_name", "Please write the vendor's company name.");
        case "too_many_vendors":
            return vt("dash.vendors.err_too_many", "Up to 200 vendors at a time.");
        case "no_vendors":
            return vt("dash.vendors.err_none", "Add at least one vendor.");
        case "no_fields":
            return vt("dash.vendors.err_fields", "Choose at least one answer to fix.");
        case "email_limit":
            return vt("dash.vendors.err_email_limit", "This address already got the most Safely emails for today. Send the link yourself, or try tomorrow.");
        case "already_reported":
            return vt("dash.vendors.err_already_reported", "You already reported this vendor.");
        case "watch_limit_reached":
            return vt("dash.vendors.err_watch_limit", "Your watch list is full.");
        case "account_too_short":
            return vt("dash.vendors.err_account", "Type the whole account number.");
        default:
            return t("dash.watch.failed", "Could not change this right now. Please try again.");
    }
}
async function vendorApi(path, body) {
    const auth = window.safelyAuth;
    const res = await fetch(API_BASE + "/vendors" + path, {
        method: body === undefined ? "GET" : "POST",
        headers: body === undefined ? auth.authHeader() : { ...auth.authHeader(), "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
    let json = {};
    try {
        json = await res.json();
    }
    catch (e) {
        json = {};
    }
    if (!res.ok) {
        const err = new Error(json.error || "failed");
        err.code = json.error;
        throw err;
    }
    return json;
}
// Back to the list, at /vendors.
function showVendorList() {
    if (window.location.pathname !== vendorsPath())
        history.pushState(null, "", vendorsPath());
    loadVendors();
}
// The round arrow of the refresh buttons.
const REFRESH_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7" /><path d="M20 4v7h-7" /></svg>';
// The Refresh button on the list and on one vendor's page: asks the
// server again and shows the newest status, score and message.
function vendorRefreshButton() {
    return (
    // An icon only (the word is for screen readers and the tooltip).
    '<button type="button" data-vendor-refresh class="ref-btn" title="' +
        vEsc(vt("dash.vendors.refresh", "Refresh")) +
        '" aria-label="' +
        vEsc(vt("dash.vendors.refresh", "Refresh")) +
        '">' +
        REFRESH_ICON +
        "</button>");
}
// The vendor or merchant still has the form, or the check is running:
// not finished yet. Used by the Refresh button to say "checked".
function vendorNotDone(status) {
    return (status === "invited" || status === "opened" || status === "more_info" || status === "checking");
}
// Finished since the last look (not canceled or expired).
function vendorJustDone(was, now) {
    return vendorNotDone(was) && !vendorNotDone(now) && now !== "canceled" && now !== "expired";
}
// A message at the bottom with an "Open" button: "<name> has been checked."
function vendorCheckedToast(id, name) {
    const toast = document.createElement("div");
    toast.className = "safely-toast";
    toast.style.pointerEvents = "auto";
    toast.style.display = "flex";
    toast.style.alignItems = "center";
    toast.style.gap = "12px";
    const text = document.createElement("span");
    text.textContent = vt("dash.vendors.checked_now", "{name} has been checked. The score is ready.").replace("{name}", name);
    const open = document.createElement("button");
    open.type = "button";
    open.textContent = t("dash.watch.open", "Open");
    open.style.textDecoration = "underline";
    open.style.fontWeight = "600";
    open.addEventListener("click", () => {
        toast.remove();
        openVendor(id);
    });
    toast.appendChild(text);
    toast.appendChild(open);
    document.body.appendChild(toast);
    setTimeout(() => {
        toast.classList.add("fade-out");
        setTimeout(() => toast.remove(), 300);
    }, 10000);
}
// The Refresh button: the list or the open vendor again, from the
// server. A check that finished since the last look gets its message.
async function refreshVendors(btn) {
    if (btn.disabled)
        return;
    btn.disabled = true;
    btn.classList.add("is-busy");
    try {
        if (vendorOpenId) {
            const id = vendorOpenId;
            const before = vendorOpenDetail && vendorOpenDetail.id === id ? vendorOpenDetail.status : "";
            await openVendor(id, false);
            const now = vendorOpenDetail && vendorOpenDetail.id === id ? vendorOpenDetail.status : "";
            if (now && now === before) {
                showToast(vt("dash.vendors.up_to_date", "Nothing new yet."), 2500);
            }
            else if (before && now && vendorJustDone(before, now)) {
                showToast(vt("dash.vendors.checked_open", "The check is done. The score is ready."), 5000);
            }
            return;
        }
        const before = new Map((vendorList ? vendorList.items : []).map((i) => [i.id, i.status]));
        await loadVendors();
        if (!vendorList)
            return;
        const done = vendorList.items.filter((i) => vendorJustDone(before.get(i.id) || "", i.status));
        done.forEach((i) => vendorCheckedToast(i.id, i.vendor_name));
        const changed = vendorList.items.some((i) => before.get(i.id) !== i.status) || vendorList.items.length !== before.size;
        if (!changed)
            showToast(vt("dash.vendors.up_to_date", "Nothing new yet."), 2500);
    }
    finally {
        // The page was drawn again (a new button); this one only if it stayed.
        btn.disabled = false;
        btn.classList.remove("is-busy");
    }
}
async function loadVendors() {
    const body = vendorsBody();
    if (!body)
        return;
    const auth = window.safelyAuth;
    if (!auth || !auth.getToken())
        return;
    vendorOpenId = null;
    vendorsAddressShown = vendorsPath();
    try {
        vendorList = (await vendorApi(vendorListQuery()));
        // A choice that is no longer allowed (left the team...): back to mine.
        if (vendorList.who)
            vendorWho = vendorList.who;
        // An open invite box (Refresh, a team choice) keeps what was typed.
        const box = document.getElementById("vendor-invite");
        const keepInvite = box && !box.classList.contains("hidden") ? inviteBoxHtml() : undefined;
        body.innerHTML = buildVendorsPage(vendorList);
        const fresh = document.getElementById("vendor-invite");
        if (keepInvite && fresh)
            fresh.outerHTML = keepInvite;
        filterVendorRows();
        // The count next to Vendors / Merchants in the menu (nav_fold.ts).
        setNavBadge(vendorKind, (vendorList.counts && vendorList.counts.to_review) || 0);
    }
    catch (e) {
        console.error("Safely: failed to load the vendors", e);
        body.innerHTML =
            '<div class="text-center text-muted text-sm py-16">' +
                vEsc(t("dash.watch.load_failed", "Could not load the list. Please refresh the page.")) +
                "</div>";
    }
}
// The address the Vendors page shows now ("/vendors" or
// "/vendors/<id>"), so the same address is not loaded twice.
let vendorsAddressShown = "";
// Shows the list or one vendor, from the address (a refresh, a shared
// link, Back / Forward). Old links /vendors?open=<id> still work.
function routeVendorsFromAddress() {
    const old = new URLSearchParams(window.location.search).get("open");
    if (old && /^[0-9a-fA-F-]{36}$/.test(old)) {
        history.replaceState(null, "", vendorsPath() + "/" + old);
    }
    const path = window.location.pathname.replace(/\/+$/, "") || vendorsPath();
    if (path === vendorsAddressShown)
        return;
    const id = checkIdFromAddress(path);
    if (id)
        openVendor(id, false);
    else
        loadVendors();
}
// One vendor's page, at its own address (/vendors/<id>). `push`: add
// the address to the browser's history (not when following Back).
// A check made from a WhatsApp chat (extension, chat_checks.rs): how
// fast the business answered each question, where a scan shows "Safely
// visits by month", and how many it answered, you skipped, or it never
// answered. Nothing for a form check (the server answers "not found").
function vendorReplyChart(state) {
    const questions = Array.isArray(state && state.questions) ? state.questions : [];
    const timed = questions.filter((q) => typeof q.reply_minutes === "number");
    const line = '<div class="text-[12px] text-muted mt-3">' +
        vEsc(vt("dash.vendors.chat.answer_line", "{a} answered · {s} skipped · {u} not answered")
            .replace("{a}", String(state.answered || 0))
            .replace("{s}", String(state.skipped || 0))
            .replace("{u}", String(state.unanswered || 0))) +
        "</div>";
    const minutes = (n) => n < 1 ? vt("dash.vendors.chat.under_minute", "under 1 min") : vt("dash.vendors.chat.minutes", "{n} min").replace("{n}", String(n));
    let chart = "";
    if (timed.length) {
        const most = Math.max(1, ...timed.map((q) => q.reply_minutes));
        const average = Math.round(timed.reduce((sum, q) => sum + q.reply_minutes, 0) / timed.length);
        chart =
            '<div class="d-bars">' +
                timed
                    .map((q) => {
                    const n = q.reply_minutes;
                    return ("<i" +
                        (n === most ? ' class="is-now"' : "") +
                        ' title="' +
                        vEsc(String(q.label || q.field) + ": " + minutes(n)) +
                        '" style="height:' +
                        Math.max(4, Math.round((n / most) * 42)) +
                        'px"></i>');
                })
                    .join("") +
                '</div><div class="d-bars-label"><span>' +
                vEsc(vt("dash.vendors.chat.reply_time", "Reply time per question")) +
                "</span><span>" +
                vEsc(vt("dash.vendors.chat.average", "Average reply: {time}").replace("{time}", minutes(average))) +
                "</span></div>";
    }
    return ('<div class="mt-4 pt-4 border-t border-line">' +
        chart +
        line +
        (timed.length
            ? ""
            : '<div class="text-[11.5px] text-muted mt-1.5">' +
                vEsc(vt("dash.vendors.chat.no_times", "Reply times show for questions asked during the check: with Put in chat, or the same question pasted in the chat. Answers typed in yourself have no reply time.")) +
                "</div>") +
        "</div>");
}
async function loadVendorChatChart(id) {
    const auth = window.safelyAuth;
    if (!auth)
        return;
    try {
        const res = await fetch(API_BASE + "/chat-checks/" + encodeURIComponent(id), { headers: auth.authHeader() });
        if (!res.ok)
            return;
        const state = await res.json();
        if (vendorOpenId !== id)
            return;
        const slot = document.querySelector("[data-vendor-chat-chart]");
        if (slot)
            slot.innerHTML = vendorReplyChart(state);
    }
    catch (e) {
        // A form check, or the internet dropped: no chart.
    }
}
async function openVendor(id, push = true) {
    const body = vendorsBody();
    if (!body)
        return;
    vendorOpenId = id;
    const address = vendorsPath() + "/" + id;
    vendorsAddressShown = address;
    if (push && window.location.pathname !== address)
        history.pushState(null, "", address);
    try {
        const d = (await vendorApi("/" + encodeURIComponent(id)));
        vendorOpenDetail = d;
        body.innerHTML = buildVendorDetail(d);
        window.scrollTo(0, 0);
        loadVendorChatChart(id);
    }
    catch (e) {
        console.error("Safely: failed to open the vendor", e);
        showToast(t("dash.watch.failed", "Could not change this right now. Please try again."));
        showVendorList();
    }
}
// Runs one action on the open vendor, then shows it again.
async function vendorAction(path, body, done) {
    if (!vendorOpenId)
        return null;
    const id = vendorOpenId;
    try {
        const res = await vendorApi("/" + encodeURIComponent(id) + path, body);
        if (done)
            showToast(done);
        await openVendor(id);
        return res;
    }
    catch (e) {
        showToast(vendorError(e && e.code));
        return null;
    }
}
// A new link (after "Ask for more info"): shown in the "Form link" box,
// with Copy link, Cancel link and Close.
function showVendorLink(link) {
    if (!vendorOpenId)
        return;
    rememberVendorLink(vendorOpenId, link);
    redrawLinkPanel();
}
// The open invite box as HTML, with what was typed in it. The page is
// drawn again after an invite or a filter change; a copy of the HTML
// alone would lose the typed values (they live in the fields, not in
// the HTML), so they are written into it first.
function inviteBoxHtml() {
    const box = document.getElementById("vendor-invite");
    if (!box)
        return undefined;
    box.querySelectorAll("input").forEach((el) => {
        if (el.type === "checkbox" || el.type === "radio") {
            el.toggleAttribute("checked", el.checked);
        }
        else if (el.type !== "file") {
            el.setAttribute("value", el.value);
        }
    });
    box.querySelectorAll("textarea").forEach((el) => {
        el.textContent = el.value;
    });
    box.querySelectorAll("select").forEach((el) => {
        Array.from(el.options).forEach((o) => o.toggleAttribute("selected", o.selected));
    });
    return box.outerHTML;
}
async function sendInvites() {
    const val = (id) => (document.getElementById(id)?.value || "").trim();
    const listMode = !document.querySelector('[data-vendor-panel="list"]')?.classList.contains("hidden");
    const vendors = listMode
        ? parseVendorCsv(val("vi-csv"))
        : [
            {
                name: val("vi-name"),
                email: val("vi-email"),
                country: val("vi-country") || undefined,
                phone: val("vi-phone") || undefined,
                website: val("vi-website") || undefined,
            },
        ];
    const result = document.getElementById("vi-result");
    const button = document.querySelector("[data-vendor-send]");
    if (button)
        button.disabled = true;
    try {
        const res = await vendorApi("/invite", {
            kind: vendorKind,
            buyer_company: val("vi-buyer"),
            language: val("vi-language") || "en",
            send_email: document.getElementById("vi-send")?.checked !== false,
            vendors,
        });
        if (result)
            result.innerHTML = buildInviteResult(res.invited || [], vendors);
        const listBody = await vendorApi(vendorListQuery());
        vendorList = listBody;
        // Keep the invite box (with the links) open; refresh the rest.
        const page = vendorsBody();
        const invite = document.getElementById("vendor-invite");
        if (page && invite) {
            // What was typed stays in the form, so a second invite only
            // needs small changes (inviteBoxHtml).
            const keep = inviteBoxHtml() || invite.outerHTML;
            page.innerHTML = buildVendorsPage(vendorList);
            const fresh = document.getElementById("vendor-invite");
            if (fresh)
                fresh.outerHTML = keep;
            filterVendorRows();
        }
    }
    catch (e) {
        if (result)
            result.innerHTML = '<div class="text-[12.5px] font-semibold text-coral">' + vEsc(vendorError(e && e.code)) + "</div>";
    }
    finally {
        const again = document.querySelector("[data-vendor-send]");
        if (again)
            again.disabled = false;
    }
}
function setInviteMode(mode) {
    document.querySelectorAll("[data-vendor-panel]").forEach((el) => {
        el.classList.toggle("hidden", el.dataset.vendorPanel !== mode);
    });
    document.querySelectorAll("[data-vendor-mode]").forEach((el) => {
        const on = el.dataset.vendorMode === mode;
        el.classList.toggle("is-on", on);
    });
}
// My Reports reloads its rows, so a new vendor report shows there.
function refreshReportRows() {
    const htmx = window.htmx;
    if (htmx && typeof htmx.ajax === "function" && document.getElementById("report-rows")) {
        htmx.ajax("GET", API_BASE + "/reports/html", { target: "#report-rows", swap: "innerHTML" });
    }
}
// The "Vendor" / "Marketplace" / "Website" labels in My Reports, in the
// reader's language.
function translateReportKinds() {
    const names = {
        vendor: ["dash.reports.kind_vendor", "Vendor"],
        marketplace: ["dash.reports.kind_marketplace", "Marketplace"],
        website: ["dash.reports.kind_website", "Website"],
    };
    document.querySelectorAll("#report-rows [data-report-kind]").forEach((el) => {
        const name = names[el.dataset.reportKind || ""];
        if (name)
            el.textContent = t(name[0], name[1]);
    });
    // The reason ("Took payment and never shipped") and the "Website" link.
    document.querySelectorAll("#report-rows [data-report-reason]").forEach((el) => {
        const reason = el.dataset.reportReason || "";
        if (REPORT_REASON_TRANSLATIONS[reason])
            el.textContent = translateReportReason(reason);
    });
    document.querySelectorAll('#report-rows [data-report-link="website"]').forEach((el) => {
        el.textContent = t("dash.reports.kind_website", "Website") + " \u2197";
    });
    // Platform names as buyers know them ("madeinchina" -> "Made-in-China").
    const platformNames = {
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
        website: "Website",
        olx: "OLX",
    };
    document.querySelectorAll("#report-rows [data-report-platform]").forEach((el) => {
        const id = el.dataset.reportPlatform || "";
        if (platformNames[id])
            el.textContent = id === "website" ? t("dash.reports.kind_website", "Website") : platformNames[id];
    });
}
// Downloads the vendor's PDF report (backend vendor_pdf.rs).
async function downloadVendorPdf(d, button) {
    const auth = window.safelyAuth;
    if (button)
        button.disabled = true;
    try {
        const res = await fetch(API_BASE + "/vendors/" + encodeURIComponent(d.id) + "/pdf", { headers: auth.authHeader() });
        if (!res.ok)
            throw new Error("failed");
        const url = URL.createObjectURL(await res.blob());
        const a = document.createElement("a");
        a.href = url;
        const safe = d.name.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "vendor";
        a.download = "safely-vendor-" + safe + ".pdf";
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
    }
    catch (e) {
        showToast(vt("dash.vendors.pdf_failed", "Could not make the PDF right now. Please try again."));
    }
    finally {
        if (button)
            button.disabled = false;
    }
}
async function downloadVendorDocument(id, docId, name) {
    const auth = window.safelyAuth;
    try {
        const res = await fetch(API_BASE + "/vendors/" + encodeURIComponent(id) + "/documents/" + encodeURIComponent(docId), {
            headers: auth.authHeader(),
        });
        if (!res.ok)
            throw new Error("failed");
        const url = URL.createObjectURL(await res.blob());
        const a = document.createElement("a");
        a.href = url;
        a.download = name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
    }
    catch (e) {
        showToast(t("dash.watch.failed", "Could not change this right now. Please try again."));
    }
}
async function copyVendorLink(link) {
    try {
        await navigator.clipboard.writeText(link);
        showToast(vt("dash.vendors.copied", "Link copied."));
    }
    catch (e) {
        window.prompt(vt("dash.vendors.copy", "Copy link"), link);
    }
}
document.addEventListener("DOMContentLoaded", () => {
    // The Vendors page and the Merchants page: the same code, each with
    // its own kind of check.
    const pages = [
        ["view-vendors", "vendor"],
        ["view-merchants", "merchant"],
    ];
    pages.forEach(([radioId, kind]) => {
        const radio = document.getElementById(radioId);
        if (!radio)
            return;
        radio.addEventListener("change", () => {
            if (!radio.checked)
                return;
            closeDetailPanel();
            const mobileToggle = document.getElementById("mobile-nav-toggle");
            if (mobileToggle)
                mobileToggle.checked = false;
            useVendorKind(kind);
            vendorsAddressShown = "";
            routeVendorsFromAddress();
        });
        if (radio.checked) {
            useVendorKind(kind);
            routeVendorsFromAddress();
        }
        // Back / Forward between the list and one check (shared.ts).
        document.addEventListener("safely:address-changed", () => {
            if (!radio.checked)
                return;
            useVendorKind(kind);
            routeVendorsFromAddress();
        });
        // "Vendors" / "Merchants" in the menu while one is open: back to the
        // list.
        document.querySelector('label[for="' + radioId + '"]')?.addEventListener("click", () => {
            if (radio.checked && vendorOpenId)
                showVendorList();
        });
    });
    document.body.addEventListener("htmx:afterSwap", (event) => {
        if (event.target && event.target.id === "report-rows")
            translateReportKinds();
    });
    // Scam reports: the seller's name opens that exact check inside the
    // dashboard (the saved scan, or the vendor / merchant), not the
    // whole page. The link stays a real link, so a new tab still works.
    document.getElementById("report-rows")?.addEventListener("click", (e) => {
        const link = e.target.closest("a[data-report-open]");
        if (!link || e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0)
            return;
        const href = link.getAttribute("href") || "";
        const id = (href.match(/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/) || [])[0];
        if (!id)
            return; // no check id in the link: the link works as before
        e.preventDefault();
        if (link.dataset.reportOpen === "history") {
            openDetail(id);
            return;
        }
        // A vendor or a merchant: its own page. The address says which; an
        // older link (/vendors/<id> or ?open=<id>) follows the account's setup.
        const merchant = /merchant/i.test(href) || document.body.dataset.checksFor === "merchants";
        history.pushState(null, "", (merchant ? "/merchants/" : "/vendors/") + id);
        window.dispatchEvent(new PopStateEvent("popstate"));
        window.scrollTo(0, 0);
    });
    // A click outside the "whose vendors" menu closes it.
    document.addEventListener("click", (e) => {
        const box = document.getElementById("vendor-who");
        if (box && !box.contains(e.target))
            document.getElementById("vendor-who-menu")?.classList.add("hidden");
    });
    // Clicks and typing on both pages (only one has content at a time).
    [document.getElementById("vendors-body"), document.getElementById("merchants-body")].forEach((body) => {
        if (!body)
            return;
        body.addEventListener("change", async (e) => {
            const target = e.target;
            if (target.hasAttribute("data-vendor-sort")) {
                vendorSort = target.value === "risk" ? "risk" : "newest";
                vendorShown = VENDOR_PAGE;
                redrawVendorList();
                return;
            }
            if (target.hasAttribute("data-vendor-pick")) {
                const id = target.dataset.vendorPick;
                if (target.checked)
                    vendorPicked.add(id);
                else
                    vendorPicked.delete(id);
                updateVendorBulk();
                return;
            }
            if (target.hasAttribute("data-vendor-pick-all")) {
                // Every row shown now (this tab, the search, the first rows).
                body.querySelectorAll("tr[data-vendor-row]:not(.hidden) input[data-vendor-pick]").forEach((box) => {
                    const b = box;
                    b.checked = target.checked;
                    if (target.checked)
                        vendorPicked.add(b.dataset.vendorPick);
                    else
                        vendorPicked.delete(b.dataset.vendorPick);
                });
                updateVendorBulk();
                return;
            }
            if (target.id === "vi-file" && target.files && target.files[0]) {
                const text = await target.files[0].text();
                const area = document.getElementById("vi-csv");
                if (area)
                    area.value = text;
                target.dispatchEvent(new Event("input", { bubbles: true }));
            }
        });
        body.addEventListener("input", (e) => {
            if (e.target.id === "vendor-search") {
                vendorSearch = e.target.value;
                filterVendorRows();
                return;
            }
            const count = document.getElementById("vi-csv-count");
            const area = document.getElementById("vi-csv");
            if (count && area) {
                const n = parseVendorCsv(area.value).length;
                count.textContent = n ? vt("dash.vendors.csv_count", "{n} vendors found").replace("{n}", String(n)) : "";
            }
        });
        // "All answers" ticks every answer; unticking one unticks "All".
        body.addEventListener("change", (e) => {
            const box = e.target;
            const fields = Array.from(document.querySelectorAll("#vendor-ask [data-ask-field]"));
            const all = document.querySelector("#vendor-ask [data-ask-all]");
            if (box.hasAttribute("data-ask-all")) {
                fields.forEach((f) => (f.checked = box.checked));
            }
            else if (box.hasAttribute("data-ask-field") && all) {
                all.checked = fields.every((f) => f.checked);
            }
        });
        // Enter in "Check an account" runs the check.
        body.addEventListener("keydown", (e) => {
            // Enter on a focused list row opens it.
            const el = e.target;
            if (e.key === "Enter" && el.matches && el.matches("tr[data-vendor-row]")) {
                e.preventDefault();
                openVendor(el.dataset.vendorId);
                return;
            }
            if (e.key === "Enter" && e.target.id === "vendor-account-input") {
                e.preventDefault();
                checkVendorAccount();
            }
        });
        body.addEventListener("click", async (e) => {
            const target = e.target;
            const on = (attr) => target.closest("[" + attr + "]");
            // Rows that open, and "Show more", as on a scan's result page.
            const opener = on("data-open");
            if (opener) {
                const row = opener.closest(".d-row");
                if (row)
                    opener.setAttribute("aria-expanded", row.classList.toggle("is-open") ? "true" : "false");
                return;
            }
            const more = on("data-more");
            if (more) {
                const list = more.closest(".d-rows");
                if (!list)
                    return;
                const all = list.classList.toggle("show-all");
                const label = more.querySelector("span");
                if (label)
                    label.textContent = all ? t("dash.detail.show_less", "Show less") : more.dataset.more || "";
                return;
            }
            // A click anywhere on a list row opens it, except on its tick box.
            const listRow = on("data-vendor-row");
            if (listRow && !target.closest(".vd-pick")) {
                openVendor(listRow.dataset.vendorId);
                return;
            }
            const tabPick = on("data-vendor-tab");
            if (tabPick) {
                vendorTab = tabPick.dataset.vendorTab || "open";
                vendorShown = VENDOR_PAGE;
                vendorPicked.clear();
                redrawVendorList();
                return;
            }
            if (on("data-vendor-more")) {
                vendorShown += VENDOR_PAGE;
                filterVendorRows();
                return;
            }
            if (on("data-vendor-archive")) {
                archiveVendorChecks();
                return;
            }
            if (on("data-vendor-delete")) {
                if (on("data-vendor-delete").disabled)
                    return;
                const text = document.getElementById("vendor-delete-text");
                if (text)
                    text.textContent = vendorDeleteWarning();
                document.getElementById("vendor-delete-confirm")?.classList.remove("hidden");
                return;
            }
            if (on("data-vendor-delete-yes")) {
                deleteVendorChecks();
                return;
            }
            if (on("data-vendor-unpick")) {
                vendorPicked.clear();
                body.querySelectorAll("input[data-vendor-pick], input[data-vendor-pick-all]").forEach((b) => (b.checked = false));
                updateVendorBulk();
                return;
            }
            if (on("data-vendor-delete-no")) {
                document.getElementById("vendor-delete-confirm")?.classList.add("hidden");
                return;
            }
            const whoPick = on("data-vendor-who");
            if (whoPick) {
                vendorWho = whoPick.dataset.vendorWho || "me";
                loadVendors();
                return;
            }
            if (on("data-vendor-who-btn")) {
                document.getElementById("vendor-who-menu")?.classList.toggle("hidden");
                return;
            }
            const riskPick = on("data-vendor-risk");
            if (riskPick && vendorList) {
                vendorRisk = riskPick.dataset.vendorRisk || "all";
                const keepInvite = inviteBoxHtml();
                body.innerHTML = buildVendorsPage(vendorList);
                const fresh = document.getElementById("vendor-invite");
                if (keepInvite && fresh)
                    fresh.outerHTML = keepInvite;
                filterVendorRows();
                return;
            }
            if (on("data-vendor-report-open")) {
                openVendorBox("vendor-report");
                return;
            }
            if (on("data-vendor-report-close")) {
                document.getElementById("vendor-report")?.classList.add("hidden");
                return;
            }
            if (on("data-vendor-report-send")) {
                const picked = document.querySelector('input[name="vendor-report-reason"]:checked');
                const note = document.getElementById("vendor-report-note")?.value || "";
                const res = await vendorAction("/report", { report_type: picked ? picked.value : "scam", description: note }, vt("dash.vendors.report_done", "Report sent. It's in My Reports."));
                if (res)
                    refreshReportRows();
                return;
            }
            const pdf = on("data-vendor-pdf");
            if (pdf && vendorOpenId) {
                const name = document.querySelector("#" + vendorsBodyId() + " [data-vendor-title]")?.textContent || "vendor";
                downloadVendorPdf({ id: vendorOpenId, name }, pdf);
                return;
            }
            const doc = on("data-vendor-doc");
            if (doc && vendorOpenId) {
                downloadVendorDocument(vendorOpenId, doc.dataset.vendorDoc, doc.dataset.vendorDocName || "document");
                return;
            }
            if (on("data-vendor-plans") || on("data-detail-unlock")) {
                window.location.href = "/dashboard/?manage_billing=1";
            }
            else if (on("data-vendor-invite")) {
                document.getElementById("vendor-invite")?.classList.remove("hidden");
            }
            else if (on("data-vendor-close-invite")) {
                document.getElementById("vendor-invite")?.classList.add("hidden");
            }
            else if (on("data-vendor-mode")) {
                setInviteMode(on("data-vendor-mode").dataset.vendorMode || "one");
            }
            else if (on("data-vendor-send")) {
                sendInvites();
            }
            else if (on("data-vendor-copy")) {
                e.preventDefault();
                copyVendorLink(on("data-vendor-copy").dataset.vendorCopy || "");
            }
            else if (on("data-vendor-open")) {
                openVendor(on("data-vendor-open").dataset.vendorOpen);
            }
            else if (on("data-vendor-back")) {
                showVendorList();
            }
            else if (on("data-vendor-refresh")) {
                refreshVendors(on("data-vendor-refresh"));
            }
            else if (on("data-vendor-decide")) {
                const decision = on("data-vendor-decide").dataset.vendorDecide;
                const box = document.getElementById("vendor-decide");
                const send = box?.querySelector("[data-vendor-decide-send]");
                const title = document.getElementById("vendor-decide-title");
                if (!box || !send || !title)
                    return;
                // The same button again closes the box.
                const open = !box.classList.contains("hidden") && box.dataset.decision === decision;
                openVendorBox(null);
                if (open)
                    return;
                box.dataset.decision = decision;
                const approve = decision === "approve";
                title.textContent = approve
                    ? vt("dash.vendors.approve_title", "Approve this vendor")
                    : vt("dash.vendors.reject_title", "Reject this vendor");
                send.textContent = approve ? vt("dash.vendors.approve", "Approve") : vt("dash.vendors.reject", "Reject");
                send.className = approve
                    ? V_BTN_DARK
                    : "px-3.5 py-2 rounded-lg bg-coral text-white text-[12.5px] font-bold hover:opacity-90 transition";
                box.classList.remove("hidden");
                document.getElementById("vendor-decide-note")?.focus();
            }
            else if (on("data-vendor-decide-send")) {
                const box = document.getElementById("vendor-decide");
                const decision = box?.dataset.decision || "approve";
                const note = document.getElementById("vendor-decide-note")?.value || "";
                vendorAction("/decision", { decision, note }, decision === "approve" ? vt("dash.vendors.approved", "Vendor approved.") : vt("dash.vendors.rejected", "Vendor rejected."));
            }
            else if (on("data-vendor-decide-close")) {
                openVendorBox(null);
                const note = document.getElementById("vendor-decide-note");
                if (note)
                    note.value = "";
            }
            else if (on("data-vendor-ask-open")) {
                openVendorBox("vendor-ask");
            }
            else if (on("data-vendor-ask-close")) {
                // Close the box and clear what was picked.
                const box = document.getElementById("vendor-ask");
                box?.classList.add("hidden");
                box?.querySelectorAll("[data-ask-field], [data-ask-all]").forEach((el) => (el.checked = false));
                const note = document.getElementById("vendor-ask-note");
                if (note)
                    note.value = "";
            }
            else if (on("data-vendor-ask-send")) {
                const fields = Array.from(document.querySelectorAll("[data-ask-field]"))
                    .filter((el) => el.checked)
                    .map((el) => el.dataset.askField);
                const note = document.getElementById("vendor-ask-note")?.value || "";
                const res = await vendorAction("/ask", { fields, note, reason: "more_info" }, vt("dash.vendors.asked", "Link sent to the vendor."));
                if (res && res.link)
                    showVendorLink(res.link);
            }
            else if (on("data-vendor-watch")) {
                vendorAction("/watch", {}, vt("dash.vendors.watching", "Safely now watches this supplier."));
            }
            else if (on("data-vendor-link-close")) {
                closeLinkBox(on("data-vendor-link-close").dataset.vendorLinkClose || "");
            }
            else if (on("data-vendor-link-show")) {
                showLinkBox(on("data-vendor-link-show").dataset.vendorLinkShow || "");
            }
            else if (on("data-vendor-cancel-send")) {
                vendorAction("/cancel", {}, vt("dash.vendors.canceled", "Link canceled."));
            }
            else if (on("data-vendor-cancel-close")) {
                openVendorBox(null);
            }
            else if (on("data-vendor-cancel")) {
                openVendorBox("vendor-cancel-box");
            }
            else if (on("data-vendor-account-check")) {
                checkVendorAccount();
            }
            else if (on("data-vendor-retry")) {
                vendorAction("/retry", {}, vt("dash.vendors.retrying", "The check is running. Refresh in a minute."));
            }
        });
    });
});
