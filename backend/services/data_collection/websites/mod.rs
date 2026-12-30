//! Sellers' own shop websites (not a marketplace): the "Check this
//! website" scan. The extension sends a few of the shop's own pages
//! (home, about, contact, shipping, returns, terms, privacy), read in the
//! buyer's browser after they click the button. Safely then:
//! - reads emails, phone links, company numbers and policies itself
//!   (pages.rs) and asks the AI the rest (ai.rs);
//! - checks the domain: a copied brand name, its age (WHOIS / RDAP),
//!   whether it can receive email and is protected against fake emails
//!   (DNS: MX, SPF, DMARC), and whether Google lists it as phishing or
//!   malware (Web Risk, when WEB_RISK_API_KEY is set);
//! - runs the outside records (sanctions, GLEIF, company number, official
//!   register) - the same checker as marketplace scans.
//!
//! What it reads and checks, and the points of each card, are in
//! backend/standards/websites.json (build step 1 cards).

pub mod ai;
pub mod pages;

use crate::{
    errors::analyze::AnalyzeError,
    models::{analysis::Signal, lookalike::LookalikeVerdict},
    services::{
        data_collection::public_records::{
            OUTSIDE_RECORDS, SellerFacts, add_fixed_records, check_outside_records,
        },
        features::{
            analysis::{note_adds_points, serper_enabled},
            domain_age::{LookupError, lookup, normalize_domain},
            fraud_reports::{report_floor, report_points},
            lookalike::{check_brands, parse_domain},
            network_memory::build_network_memory_signal,
            osint::{
                PlatformCheckResult, domain_review_pages, merge_review_pages,
                no_online_reviews_signal, online_reviews_signal_for, search_down_signal,
                search_names, social_presence_search, social_presence_signal,
            },
            risk_factors::{
                NETWORK_REPORTS_FACTOR, derive_risk_factors, not_enough_information_factor,
            },
            signals::{AgeSize, age_size_mismatch, age_size_sentence, founding_year_in},
        },
        trust_engine::{claude::send_with_photo_fallback, standards},
    },
};
use serde::{Deserialize, Serialize};
use sqlx::{Pool, Postgres};
use std::time::Duration;
use uuid::Uuid;

/// The platform name website checks are saved under.
pub const PLATFORM: &str = "website";

/// Most pages read from one shop (standards/websites.json "max_pages").
pub const MAX_PAGES: usize = 12;

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct PageLink {
    pub href: String,
    #[serde(default)]
    pub text: String,
}

/// One page of the shop, as the extension read it.
#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct WebsitePage {
    pub url: String,
    #[serde(default)]
    pub title: String,
    /// The text the page shows.
    #[serde(default)]
    pub text: String,
    #[serde(default)]
    pub links: Vec<PageLink>,
    /// Product photo web addresses found on the page (e.g. `<img>`
    /// tags), for the "Image authenticity" check. `#[serde(default)]`
    /// so older extension versions that do not send this yet still
    /// deserialize - the check then honestly reads "not verified": no
    /// photos were found, same as a marketplace listing with none.
    #[serde(default)]
    pub images: Vec<String>,
}

/// POST /api/v1/check-website
#[derive(Debug, Deserialize)]
pub struct WebsiteCheckRequest {
    /// The page the buyer was on.
    pub url: String,
    #[serde(default)]
    pub language: Option<String>,
    #[serde(default)]
    pub pages: Vec<WebsitePage>,
}

/// Only the shop's own pages are read (the same domain, or a part of
/// it), at most MAX_PAGES.
pub fn own_pages(pages: &[WebsitePage], domain: &str) -> Vec<WebsitePage> {
    pages
        .iter()
        .filter(|p| {
            normalize_domain(&p.url)
                .is_some_and(|d| d == domain || d.ends_with(&format!(".{domain}")))
        })
        .take(MAX_PAGES)
        .cloned()
        .collect()
}

/// For checking what the extension read from a shop: when
/// SAFELY_SAVE_WEBSITE_PAGES=true, the pages sent for a website check
/// are saved to website_pages/<domain>.json (next to where the backend
/// runs). Off by default - only for testing, never in production.
pub fn save_pages_for_testing(domain: &str, pages: &[WebsitePage]) {
    let on = std::env::var("SAFELY_SAVE_WEBSITE_PAGES")
        .map(|v| matches!(v.trim().to_ascii_lowercase().as_str(), "true" | "1" | "yes"))
        .unwrap_or(false);
    if !on {
        return;
    }
    let file = format!(
        "website_pages/{}.json",
        domain.replace(['/', '\\', ':'], "_")
    );
    let saved = std::fs::create_dir_all("website_pages")
        .map_err(|e| e.to_string())
        .and_then(|_| serde_json::to_string_pretty(pages).map_err(|e| e.to_string()))
        .and_then(|json| std::fs::write(&file, json).map_err(|e| e.to_string()));
    match saved {
        Ok(()) => eprintln!(
            "Safely: saved the {} pages read from {domain} to {file}",
            pages.len()
        ),
        Err(e) => eprintln!("Safely: could not save the pages read from {domain}: {e}"),
    }
}

/// Product photo addresses found across the pages read, for "Image
/// authenticity" - up to 3, the same cap a marketplace scan uses.
/// De-duplicated while keeping the order they were found in (the home
/// page's own photos first), not a HashSet's arbitrary order.
pub fn collect_image_urls(pages: &[WebsitePage]) -> Vec<String> {
    let mut seen = std::collections::HashSet::new();
    pages
        .iter()
        .flat_map(|p| p.images.iter().cloned())
        .filter(|url| !is_icon_or_tracker(url))
        .filter(|url| seen.insert(url.clone()))
        .take(3)
        .collect()
}

/// A drawing (.svg: an icon, never a product photo, and the AI cannot
/// read it) or an image made by a script (.php: a tracker, e.g.
/// webtraxs.php on xtoinc.com). The extension skips these too; this
/// also covers an older extension that still sends them.
fn is_icon_or_tracker(url: &str) -> bool {
    let path = url.split(['?', '#']).next().unwrap_or("").to_lowercase();
    path.ends_with(".svg") || path.ends_with(".php")
}

fn card(label: &str, value: &str, signal_type: &str, sub: String, category: &str) -> Signal {
    Signal {
        label: label.to_string(),
        sub,
        value: value.to_string(),
        signal_type: signal_type.to_string(),
        category: category.to_string(),
        check_type: "existence".to_string(),
    }
}

/// "Domain check": does the domain copy a famous brand? Uses the same
/// checker as vendor emails (lookalike.rs), which knows each brand's real
/// websites, so "amazon.deals-shop.top" or "paypal.secure-login.xyz" is
/// caught (Dec 30: the old check let a brand name in front through).
pub fn domain_card(domain: &str) -> Signal {
    let looks_like = |brand: &str| {
        card(
            "Domain check",
            &format!("Looks like {brand}"),
            "caution",
            format!(
                "\"{domain}\" uses the name of {brand} but is not {brand}'s own website. Scam shops copy famous names to look trusted - check you are on the brand's real site before paying."
            ),
            "website",
        )
    };
    let answer = parse_domain(domain).map(|d| check_brands(&d));
    if let Some(a) = &answer {
        let brand = a.brand.clone().unwrap_or_default();
        match a.verdict {
            LookalikeVerdict::Same => {
                return card(
                    "Domain check",
                    "Brand's own website",
                    "good",
                    format!("\"{domain}\" is {brand}'s own website."),
                    "website",
                );
            }
            LookalikeVerdict::Lookalike if !brand.is_empty() => return looks_like(&brand),
            // The same name with another ending, or two small changes:
            // maybe the brand's site for another country, maybe a copy.
            LookalikeVerdict::Close if !brand.is_empty() => {
                let real = a.compared_with.clone().unwrap_or_default();
                return card(
                    "Domain check",
                    &format!("Close to {brand}"),
                    "info",
                    format!(
                        "\"{domain}\" is very close to {brand}'s website ({real}). It may be {brand}'s site for another country, or a copy - open {real} yourself and compare before paying."
                    ),
                    "website",
                );
            }
            // Letters from another alphabet mixed in ("gооgle" with a
            // Cyrillic "о"): a trick even without a brand.
            LookalikeVerdict::Close => {
                return card(
                    "Domain check",
                    "Hidden lookalike letters",
                    "caution",
                    format!(
                        "\"{domain}\" mixes letters from another alphabet that look like normal ones. Scam sites do this to look like a real address."
                    ),
                    "website",
                );
            }
            _ => {}
        }
    }
    // The older word check, for brands written inside a longer address.
    match pages::copied_brand(domain) {
        Some(brand) => looks_like(brand),
        None => card(
            "Domain check",
            "No lookalike found",
            "good",
            format!("\"{domain}\" does not copy the name of a famous brand."),
            "website",
        ),
    }
}

/// "Website age", from the domain's registration date.
pub fn age_card(
    domain: &str,
    answer: &Result<crate::models::domain_age::DomainAge, LookupError>,
) -> Signal {
    let label = "Website age";
    match answer {
        Ok(age) => match age.age_days {
            Some(days) => {
                let since = age
                    .registered_on
                    .as_deref()
                    .map(|d| format!(" on {d}"))
                    .unwrap_or_default();
                let months = (days / 30).max(1);
                let (value, kind, note) = if days < 30 {
                    (
                        "Under a month old".to_string(),
                        "caution",
                        " Most scam shops are only weeks old.",
                    )
                } else if days < 183 {
                    (
                        format!("{months} months old"),
                        "caution",
                        " A shop this new has no track record yet.",
                    )
                } else if days < 730 {
                    (format!("{months} months old"), "info", "")
                } else {
                    (format!("{} years old", days / 365), "good", "")
                };
                card(
                    label,
                    &value,
                    kind,
                    format!("The domain {domain} was registered{since}.{note}"),
                    "website",
                )
            }
            None => card(
                label,
                "Not checked",
                "info",
                format!("The registration date of {domain} is not public."),
                "website",
            ),
        },
        Err(LookupError::NotFound) => card(
            label,
            "Not found",
            "caution",
            format!("No registration record was found for {domain}."),
            "website",
        ),
        Err(LookupError::Failed) => card(
            label,
            "Not checked",
            "info",
            format!("The registration date of {domain} could not be checked right now."),
            "website",
        ),
    }
}

/// "Company email": an email on the shop's own domain is a good sign
/// (and the domain must be able to receive email); only a free address
/// (Gmail, Hotmail) is a note, never proof of a scam.
pub fn email_card(domain: &str, emails: &[String], receives_email: Option<bool>) -> Signal {
    let label = "Company email";
    let own: Vec<&String> = emails
        .iter()
        .filter(|e| pages::is_own_domain_email(e, domain))
        .collect();
    if let Some(first) = own.first() {
        if receives_email == Some(false) {
            return card(
                label,
                "Can't receive email",
                "caution",
                format!(
                    "The shop shows {first}, but {domain} is not set up to receive email, so messages to it may never arrive."
                ),
                "identity",
            );
        }
        return card(
            label,
            "On the shop's domain",
            "good",
            format!("The shop gives an email on its own domain: {first}."),
            "identity",
        );
    }
    if let Some(free) = emails.iter().find(|e| pages::is_free_email(e)) {
        return card(
            label,
            "Free email only",
            "info",
            format!(
                "The only email is {free}, a free address anyone can open. Many small shops do this; it is a note, not proof of a scam."
            ),
            "identity",
        );
    }
    if let Some(other) = emails.first() {
        return card(
            label,
            "Email on another domain",
            "info",
            format!("The email {other} is not on {domain}. Ask the shop how the two are related."),
            "identity",
        );
    }
    card(
        label,
        "No email shown",
        "info",
        "The pages read show no email address.".to_string(),
        "identity",
    )
}

/// "Shop policies": shipping, returns, terms and privacy pages with real text.
pub fn policies_card(found: &[&'static str]) -> Signal {
    let missing: Vec<&str> = pages::POLICIES
        .iter()
        .map(|p| p.name)
        .filter(|n| !found.contains(n))
        .collect();
    let total = pages::POLICIES.len();
    let (value, kind) = match found.len() {
        n if n == total => (format!("All {total} found"), "good"),
        n if n >= 2 => (format!("{n} of {total} found"), "info"),
        n => (format!("{n} of {total} found"), "caution"),
    };
    let sub = if missing.is_empty() {
        "The shop has shipping, return / refund, terms and privacy pages with real text."
            .to_string()
    } else {
        format!(
            "No page with real text was found for: {}. A real shop explains how it ships and how refunds work - ask before paying.",
            missing.join(", ")
        )
    };
    card("Shop policies", &value, kind, sub, "website")
}

/// Can the domain receive email? Asked through Google's public DNS
/// (an MX record). None when the answer could not be read.
async fn receives_email(domain: &str) -> Option<bool> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(5))
        .build()
        .ok()?;
    let answer: serde_json::Value = client
        .get(format!("https://dns.google/resolve?name={domain}&type=MX"))
        .send()
        .await
        .ok()?
        .json()
        .await
        .ok()?;
    let records = answer.get("Answer").and_then(|a| a.as_array());
    Some(records.is_some_and(|r| {
        r.iter()
            .any(|x| x.get("type").and_then(|t| t.as_u64()) == Some(15))
    }))
}

/// TXT records of a name, read through Google's public DNS, with the
/// quotes taken off. None when the answer could not be read.
async fn txt_records(name: &str) -> Option<Vec<String>> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(5))
        .build()
        .ok()?;
    let answer: serde_json::Value = client
        .get(format!("https://dns.google/resolve?name={name}&type=TXT"))
        .send()
        .await
        .ok()?
        .json()
        .await
        .ok()?;
    let records = answer
        .get("Answer")
        .and_then(|a| a.as_array())
        .map(|list| {
            list.iter()
                .filter(|x| x.get("type").and_then(|t| t.as_u64()) == Some(16))
                .filter_map(|x| x.get("data").and_then(|d| d.as_str()))
                .map(|d| d.replace("\" \"", "").replace('"', ""))
                .collect()
        })
        .unwrap_or_default();
    Some(records)
}

/// How well a domain is protected against emails that fake it (someone
/// sending "From: billing@supplier.com" without being the supplier).
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum EmailProtection {
    /// DMARC tells mail servers to block or quarantine fakes.
    Protected,
    /// SPF or a DMARC that only watches (p=none): fakes can still arrive.
    Partly,
    /// No SPF and no DMARC: anyone can send email in this domain's name.
    None,
}

/// Reads the SPF records (TXT on the domain) and DMARC records (TXT on
/// _dmarc.domain).
pub fn email_protection_from(domain_txt: &[String], dmarc_txt: &[String]) -> EmailProtection {
    let spf = domain_txt
        .iter()
        .any(|t| t.trim().to_lowercase().starts_with("v=spf1"));
    let dmarc = dmarc_txt
        .iter()
        .map(|t| t.to_lowercase().replace(' ', ""))
        .find(|t| t.starts_with("v=dmarc1"));
    let enforced = dmarc
        .as_deref()
        .is_some_and(|d| d.contains("p=reject") || d.contains("p=quarantine"));
    if enforced {
        EmailProtection::Protected
    } else if spf || dmarc.is_some() {
        EmailProtection::Partly
    } else {
        EmailProtection::None
    }
}

/// SPF and DMARC of a domain, through Google's public DNS. None when
/// either answer could not be read.
pub async fn email_protection(domain: &str) -> Option<EmailProtection> {
    let dmarc_name = format!("_dmarc.{domain}");
    let (own, dmarc) = tokio::join!(txt_records(domain), txt_records(&dmarc_name));
    Some(email_protection_from(&own?, &dmarc?))
}

/// The sentence added to "Company email" when nothing stops fake
/// emails in the shop's name. A note only: it does not change the card.
pub fn unprotected_email_note(domain: &str) -> String {
    format!(
        "{domain} has no SPF or DMARC record, so anyone can send email that looks like it comes from it. If an email asks you to pay or to change bank details, confirm by phone first."
    )
}

/// The sentence added to "Company email" for each level, so the buyer
/// sees the check ran. Never changes the card or the score.
pub fn email_protection_note(domain: &str, level: EmailProtection) -> String {
    match level {
        EmailProtection::Protected => format!("{domain} blocks fake emails that use its name."),
        EmailProtection::Partly => format!(
            "{domain} has only basic protection, so fake emails in its name can still arrive."
        ),
        EmailProtection::None => unprotected_email_note(domain),
    }
}

/// The Web Risk key (Google's list of phishing and malware sites, the
/// commercial version of Safe Browsing). No key = the check is off and
/// its card is not shown. The first 100,000 lookups a month are free.
pub fn web_risk_key() -> Option<String> {
    std::env::var("WEB_RISK_API_KEY")
        .ok()
        .map(|k| k.trim().to_string())
        .filter(|k| !k.is_empty())
}

/// Plain words for Web Risk's threat types.
fn threat_words(kind: &str) -> &'static str {
    match kind {
        "SOCIAL_ENGINEERING" => "phishing or scam",
        "MALWARE" => "malware",
        "UNWANTED_SOFTWARE" => "unwanted software",
        _ => "dangerous",
    }
}

/// The threat types Web Risk gives for a list of addresses (empty = not
/// listed). None when no address could be checked.
pub async fn web_risk_threats(urls: &[String], key: &str) -> Option<Vec<String>> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(5))
        .build()
        .ok()?;
    let mut found: Vec<String> = Vec::new();
    let mut checked = false;
    for url in urls {
        // The address with its parameters, encoded (the page address
        // itself has its own "?" and "&").
        let Ok(address) = reqwest::Url::parse_with_params(
            "https://webrisk.googleapis.com/v1/uris:search",
            &[
                ("threatTypes", "MALWARE"),
                ("threatTypes", "SOCIAL_ENGINEERING"),
                ("threatTypes", "UNWANTED_SOFTWARE"),
                ("uri", url.as_str()),
                ("key", key),
            ],
        ) else {
            continue;
        };
        let response = client.get(address).send().await;
        let Ok(response) = response else { continue };
        if !response.status().is_success() {
            eprintln!("Safely: Web Risk answered {}", response.status());
            continue;
        }
        let Ok(answer) = response.json::<serde_json::Value>().await else {
            continue;
        };
        checked = true;
        for kind in answer["threat"]["threatTypes"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|t| t.as_str())
        {
            if !found.iter().any(|f| f == kind) {
                found.push(kind.to_string());
            }
        }
    }
    checked.then_some(found)
}

/// "Safe-browsing lists": is the site on Google's list of phishing and
/// malware sites?
pub fn safe_browsing_card(domain: &str, threats: &[String]) -> Signal {
    if threats.is_empty() {
        return card(
            "Safe-browsing lists",
            "Not on the lists",
            "good",
            format!(
                "Google's list of phishing and malware sites does not name {domain}. The list only knows sites already reported, so a brand-new scam site may not be on it yet."
            ),
            "website",
        );
    }
    let mut words: Vec<&str> = threats.iter().map(|t| threat_words(t)).collect();
    words.dedup();
    card(
        "Safe-browsing lists",
        "Listed as dangerous",
        "caution",
        format!(
            "Google lists {domain} as {}. Do not pay, and do not type a password or card number on this site.",
            words.join(" and ")
        ),
        "website",
    )
}

/// Under this many days old, Google has had too little time to hear
/// about a site, so "not on the lists" says little. The same 6 months
/// as the "Website age" warning.
pub const TOO_NEW_FOR_LISTS_DAYS: i64 = 183;

/// A site that is not on the lists but too new for that to mean much:
/// the card turns grey ("Too new to tell") and says so plainly. Used for
/// websites and vendor websites.
pub fn too_new_to_tell(domain: &str, age_days: Option<i64>) -> Option<(String, String)> {
    let days = age_days.filter(|d| *d < TOO_NEW_FOR_LISTS_DAYS)?;
    let age = if days < 30 {
        "less than a month old".to_string()
    } else {
        format!("only {} months old", days / 30)
    };
    Some((
        "Too new to tell".to_string(),
        format!(
            "Google's list of phishing and malware sites does not name {domain}, but this website is {age}. Google only knows sites that someone has already reported, so a new scam site is usually not on the list yet. Not being listed does not mean it is safe."
        ),
    ))
}

/// The addresses Web Risk is asked about: the home page, and the page
/// the buyer is on when it is a different one.
fn web_risk_urls(domain: &str, pages: &[WebsitePage]) -> Vec<String> {
    let home = format!("https://{domain}/");
    let mut urls = vec![home.clone()];
    if let Some(first) = pages.first()
        && first.url.starts_with("http")
        && first.url != home
    {
        urls.push(first.url.clone());
    }
    urls
}

/// Removes the cards a standards file switches off.
fn keep_enabled_cards(signals: &mut Vec<Signal>) {
    signals.retain(|s| {
        if s.category == OUTSIDE_RECORDS {
            standards::database_card_enabled(&s.label)
        } else {
            standards::websites().card_enabled(&s.label)
        }
    });
}

/// The website risk score, the same way as a marketplace scan but with
/// the points of standards/websites.json (outside records: databases).
pub fn website_score_from_signals(signals: &[Signal], fraud_count: i64) -> i16 {
    let scoring = &standards::websites().scoring;
    let warnings: i16 = signals
        .iter()
        .filter(|s| s.signal_type == "caution")
        .map(|s| {
            if s.category == OUTSIDE_RECORDS {
                standards::database_warning_points(&s.label, &s.value)
            } else {
                standards::websites().warning_points(&s.label, &s.value)
            }
        })
        .sum();
    let infos = signals.iter().filter(|s| note_adds_points(s)).count() as i16;
    let info_points = (infos * scoring.info_points_each).min(scoring.info_points_max);
    let base = (warnings + info_points).min(100) + report_points(fraud_count);
    let factors = derive_risk_factors(signals);
    let count = |severity: &str| {
        factors
            .iter()
            .filter(|f| f.severity == severity && f.name != NETWORK_REPORTS_FACTOR)
            .count() as i16
    };
    let (serious, compound) = (count("hard"), count("compound"));
    let floor = if serious > 0 {
        67 + (serious - 1) * 10
    } else if compound > 0 {
        (45 + (compound - 1) * 10).min(66)
    } else {
        0
    };
    let mut score = base.max(floor).max(report_floor(fraud_count));
    if not_enough_information_factor(signals).is_some() {
        score = score.max(scoring.not_enough_information_floor);
    }
    score.min(100)
}

/// Everything a website check found.
pub struct WebsiteResult {
    pub signals: Vec<Signal>,
    pub risk_score: i16,
    pub notes: String,
    pub company_name: Option<String>,
    pub country: Option<String>,
    pub phone: Option<String>,
    /// What the social presence search found on each site (Facebook,
    /// LinkedIn, Trustpilot, review sites...). The extension's
    /// Intelligence tab and the dashboard draw the "Online presence"
    /// list from this; empty when SERPER_ENABLED is off.
    pub social_candidates: Vec<PlatformCheckResult>,
}

fn non_empty(text: &str) -> Option<String> {
    let t = text.trim();
    (!t.is_empty()).then(|| t.to_string())
}

/// The name the social presence search uses when the AI read no
/// company name off the site: the part of the home page title that is
/// the site's own name ("Palmer Holland | Distributor" -> "Palmer
/// Holland", "Custom Gasket... | XTO Inc." -> "XTO Inc."). When no part
/// is, the domain's name ("gloflux.com" -> "Gloflux"): a title like
/// "Custom Lithium Battery Manufacturer" is a description, and searching
/// it next to scam words finds other companies.
fn website_display_name(pages: &[WebsitePage], domain: &str) -> Option<String> {
    let squash = |s: &str| -> String {
        s.chars()
            .filter(|c| c.is_alphanumeric())
            .flat_map(char::to_lowercase)
            .collect()
    };
    let stem = domain.split('.').next().unwrap_or("").to_string();
    let stem_squashed = squash(&stem);
    let title = pages.first().map(|p| p.title.trim()).unwrap_or("");
    let own_part = title
        .split(['|', '-', '–', '—'])
        .map(str::trim)
        .find(|part| {
            let p = squash(part);
            p.len() >= 3
                && stem_squashed.len() >= 3
                && (p.contains(&stem_squashed) || stem_squashed.contains(&p))
        });
    if let Some(part) = own_part {
        return Some(part.to_string());
    }
    let mut chars = stem.chars();
    let first = chars.next()?;
    Some(first.to_uppercase().collect::<String>() + chars.as_str())
}

/// A factory or supplier's own website sells by quote: no prices and no
/// way to pay are shown (the same test as the "Before you pay" steps,
/// pdf_report.rs is_supplier_website).
fn is_supplier_site(signals: &[Signal]) -> bool {
    let not_shown = |label: &str| {
        signals
            .iter()
            .any(|s| s.label == label && s.value == "Not shown")
    };
    not_shown("Payment at checkout") && not_shown("Prices")
}

/// On a supplier's own website, missing shipping and return pages are
/// normal (each order is agreed by quote), so "Shop policies" is a note,
/// not a warning, there. It still says which pages are missing.
fn soften_policies_for_supplier_site(signals: &mut [Signal]) {
    if !is_supplier_site(signals) {
        return;
    }
    if let Some(card) = signals
        .iter_mut()
        .find(|s| s.label == "Shop policies" && s.signal_type == "caution")
    {
        card.signal_type = "info".to_string();
        card.sub.push_str(
            " This looks like a supplier's website that sells by quote, where shipping and return pages are often missing - ask for the terms in writing before you pay.",
        );
    }
}

/// The "Company age vs size" card, on every website check (Dec 10), from
/// what the site says about itself. The same rule as marketplace scans:
/// "New but very large" / "Old but very small" (warning), "Fits" (good),
/// "Not enough details" (note) when the year or both size figures are
/// missing.
pub fn age_size_card(founding_year: &str, staff: &str, sales: &str) -> Signal {
    use crate::services::features::signals::{sales_floor_usd, staff_range};
    use chrono::Datelike;
    let staff = Some(staff.trim()).filter(|s| staff_range(s).is_some());
    let sales = Some(sales.trim()).filter(|s| sales_floor_usd(s).is_some());
    let now = chrono::Utc::now().year();
    let founded = founding_year_in(founding_year).filter(|y| *y <= now);
    let make = |value: &str, kind: &str, sub: String| Signal {
        check_type: "consistency".to_string(),
        ..card("Company age vs size", value, kind, sub, "company")
    };
    let Some(founded) = founded else {
        return make(
            "Not enough details",
            "info",
            "Safely compares how old a company is with how big it says it is. This website does not say when the company was founded, so the two could not be compared.".to_string(),
        );
    };
    if staff.is_none() && sales.is_none() {
        return make(
            "Not enough details",
            "info",
            format!(
                "The site says the company was founded in {founded} but gives no number of employees or yearly sales, so its age and size could not be compared."
            ),
        );
    }
    match age_size_mismatch(now - founded, staff, sales) {
        Some(kind) => {
            let value = match kind {
                AgeSize::NewButLarge => "New but very large",
                AgeSize::OldButTiny => "Old but very small",
            };
            make(
                value,
                "caution",
                format!(
                    "The site says the company was founded in {founded}. {}",
                    age_size_sentence(kind, "It", founded, staff, sales)
                ),
            )
        }
        None => {
            let size = match (staff, sales) {
                (Some(s), _) => format!("{s} employees"),
                (None, Some(s)) => format!("yearly sales of {s}"),
                (None, None) => String::new(),
            };
            make(
                "Fits",
                "good",
                format!("Founded in {founded}, with {size}: its age and size fit together."),
            )
        }
    }
}

/// A company that says it is 3+ years old on a domain under a year old
/// gets a sentence on "Website age" (not a warning on its own: real
/// companies move to new domains). Age against size is its own card
/// (age_size_card).
pub fn apply_age_size(
    signals: &mut [Signal],
    founding_year: &str,
    _staff: &str,
    _sales: &str,
    domain_days: Option<i64>,
) {
    use chrono::Datelike;
    let Some(founded) = founding_year_in(founding_year) else {
        return;
    };
    let age_years = chrono::Utc::now().year() - founded;
    if age_years < 0 {
        return;
    }
    if age_years >= 3
        && domain_days.is_some_and(|d| d < 365)
        && let Some(card) = signals.iter_mut().find(|s| s.label == "Website age")
    {
        card.sub = format!(
            "{} The site says the company was founded in {founded}, but this domain is less than a year old. Real companies do move to new domains - ask why, and check the founding date on its business licence.",
            card.sub.trim()
        );
    }
}

/// Runs every website check on the pages the buyer's browser sent.
pub async fn build_website_analysis(
    pool: &Pool<Postgres>,
    domain: &str,
    pages: &[WebsitePage],
    fraud_count: i64,
    seller_id: Uuid,
) -> Result<WebsiteResult, AnalyzeError> {
    let emails = pages::emails(pages);
    let phones = pages::phone_links(pages);
    let numbers = pages::company_numbers(pages);
    let policies = pages::policies_found(pages);
    // Product photos found on the pages read, for "Image
    // authenticity" - up to 3, the same cap a marketplace scan uses.
    let image_urls = collect_image_urls(pages);

    let known_facts = ai::KnownFacts {
        domain,
        emails: &emails,
        phones: &phones,
        company_numbers: &numbers,
        policies: &policies,
    };
    let prompt = ai::website_prompt(pages, &known_facts, &image_urls);
    let has_own_email = emails.iter().any(|e| pages::is_own_domain_email(e, domain));
    let web_risk = web_risk_key();
    let risk_urls = web_risk_urls(domain, pages);
    let (answer, age, (mx, protection), history, threats) = tokio::join!(
        send_with_photo_fallback(prompt, &image_urls, || {
            ai::website_prompt_photos_blocked(pages, &known_facts, &image_urls)
        }),
        lookup(domain),
        async {
            if has_own_email {
                tokio::join!(receives_email(domain), email_protection(domain))
            } else {
                (None, None)
            }
        },
        build_network_memory_signal(pool, seller_id),
        async {
            match &web_risk {
                Some(key) => web_risk_threats(&risk_urls, key).await,
                None => None,
            }
        },
    );
    let answer = answer.map_err(|e| AnalyzeError::ClaudeAnalysisFailed(format!("{e:?}")))?;
    let analysis: ai::WebsiteClaudeAnalysis = serde_json::from_str(&answer)
        .map_err(|e| AnalyzeError::ClaudeAnalysisFailed(e.to_string()))?;

    let mut signals: Vec<Signal> = Vec::new();
    signals.extend(history);
    signals.push(domain_card(domain));
    signals.push(age_card(domain, &age));
    eprintln!(
        "Safely: email check for {domain}: own email {has_own_email}, receives email {mx:?}, protection {protection:?}"
    );
    let mut email = email_card(domain, &emails, mx);
    if mx == Some(true)
        && let Some(note) = protection.map(|level| email_protection_note(domain, level))
    {
        email.sub = format!("{} {}", email.sub, note);
    }
    signals.push(email);
    if let Some(threats) = &threats {
        let mut lists = safe_browsing_card(domain, threats);
        if threats.is_empty()
            && let Some((value, sub)) =
                too_new_to_tell(domain, age.as_ref().ok().and_then(|a| a.age_days))
        {
            lists.value = value;
            lists.sub = sub;
            lists.signal_type = "info".to_string();
        }
        signals.push(lists);
    } else {
        // No Google key (or Google did not answer): the card still shows
        // (Dec 10), so every website check has all its cards.
        signals.push(card(
            "Safe-browsing lists",
            "Not checked",
            "info",
            "Google's list of phishing and malware sites was not checked for this website."
                .to_string(),
            "website",
        ));
    }
    signals.push(policies_card(&policies));
    signals.extend(ai::ai_cards(&analysis));
    // Age vs size: its own card on every website check (Dec 10).
    signals.push(age_size_card(
        &analysis.founding_year,
        &analysis.employee_count,
        &analysis.yearly_sales,
    ));
    apply_age_size(
        &mut signals,
        &analysis.founding_year,
        &analysis.employee_count,
        &analysis.yearly_sales,
        age.as_ref().ok().and_then(|a| a.age_days),
    );
    soften_policies_for_supplier_site(&mut signals);

    let company_name = non_empty(&analysis.company_name);
    let country = non_empty(&analysis.country);
    let phone = non_empty(&analysis.phone).or_else(|| phones.first().cloned());

    // Social presence search (Serper, costs credits): off unless
    // SERPER_ENABLED=true, the same switch a marketplace scan uses.
    // Searched by the brand name first (the site's own name from its home
    // page title or domain, "Linkhouse"), then by the legal name the AI
    // read ("Grupa KBR Chlewiński i Kozłowski S.K.A."), and the website
    // address next to scam words ("linkhouse.net").
    let social_candidates = if serper_enabled() {
        let names = search_names(
            website_display_name(pages, domain).as_deref(),
            company_name.as_deref(),
        );
        let found = social_presence_search(
            &names,
            Some(domain),
            None,
            country.as_deref(),
            phone.as_deref(),
            PLATFORM,
        )
        .await;
        match found {
            Ok((social_signal, candidates)) => {
                // The star rating on Trustpilot, Sitejabber... when the
                // search results show one: the name searches above, plus
                // one search by the website address (review sites list a
                // company under its domain, not its legal name).
                let mut candidates = candidates;
                let mut social_signal = social_signal;
                if let Some(pages) = domain_review_pages(domain).await
                    && pages.found
                {
                    merge_review_pages(&mut candidates, pages);
                    // Worked out again with the review pages, so it never
                    // says "No presence found" next to a Trustpilot page
                    // (linkhouse.net, Nov 28).
                    social_signal = social_presence_signal(&candidates);
                }
                signals.push(social_signal);
                // Always shown (Dec 10): "Not found" when no rating was found.
                signals.push(
                    online_reviews_signal_for(&candidates, Some(domain))
                        .unwrap_or_else(|| no_online_reviews_signal(true)),
                );
                candidates
            }
            // The web search is down: the check still finishes, with both
            // cards "Not checked" (Dec 30: before, the whole check failed).
            Err(e) => {
                eprintln!("Safely: social presence search skipped: {e}");
                signals.push(search_down_signal());
                signals.push(no_online_reviews_signal(false));
                Vec::new()
            }
        }
    } else {
        // Search switched off: both cards still show, "Not checked".
        signals.push(card(
            "Social presence check",
            "Not checked",
            "info",
            "The web search was switched off for this check, so Facebook, LinkedIn and the other sites were not searched.".to_string(),
            "external_intelligence",
        ));
        signals.push(no_online_reviews_signal(false));
        Vec::new()
    };

    let facts = SellerFacts {
        company_name: company_name.clone(),
        country: country.clone(),
        website: Some(domain.to_string()),
        company_numbers: numbers,
        about: Some(
            pages
                .iter()
                .map(|p| p.text.as_str())
                .collect::<Vec<_>>()
                .join("\n"),
        ),
    };
    signals.extend(check_outside_records(&facts).await);
    // "Sanctions lists" (and "Website history", if the archive did not
    // answer) on every website check, "Not checked" when there was
    // nothing to check.
    add_fixed_records(&mut signals, &facts);
    keep_enabled_cards(&mut signals);
    // For "Watch this supplier": the same checks again later (watch.rs).
    crate::services::features::watch::remember_seller_facts(pool, seller_id, &facts).await;

    let risk_score = website_score_from_signals(&signals, fraud_count);
    Ok(WebsiteResult {
        signals,
        risk_score,
        notes: analysis.overall_risk_notes.clone(),
        company_name,
        country,
        phone,
        social_candidates,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::domain_age::{DomainAge, Verdict};

    fn age(days: Option<i64>) -> Result<DomainAge, LookupError> {
        Ok(DomainAge {
            domain: "shop.com".into(),
            registered_on: Some("2026-10-01".into()),
            expires_on: None,
            updated_on: None,
            registrar: None,
            age_days: days,
            verdict: Verdict::New,
            expires_soon: false,
        })
    }

    fn page(url: &str) -> WebsitePage {
        WebsitePage {
            url: url.into(),
            title: String::new(),
            text: String::new(),
            links: vec![],
            images: vec![],
        }
    }

    #[test]
    fn only_the_shops_own_pages_are_read() {
        let pages = own_pages(
            &[
                page("https://www.shop.com/"),
                page("https://help.shop.com/refunds"),
                page("https://evil.com/"),
                page("https://notshop.com/"),
            ],
            "shop.com",
        );
        assert_eq!(pages.len(), 2);
    }

    #[test]
    fn image_urls_are_collected_in_order_deduped_and_capped_at_3() {
        let mut home = page("https://shop.com/");
        home.images = vec![
            "https://shop.com/a.jpg".into(),
            "https://shop.com/b.jpg".into(),
        ];
        let mut about = page("https://shop.com/about");
        about.images = vec![
            "https://shop.com/b.jpg".into(), // already seen on the home page
            "https://shop.com/c.jpg".into(),
            "https://shop.com/d.jpg".into(),
        ];
        let urls = collect_image_urls(&[home, about]);
        assert_eq!(
            urls,
            vec![
                "https://shop.com/a.jpg".to_string(),
                "https://shop.com/b.jpg".to_string(),
                "https://shop.com/c.jpg".to_string(),
            ]
        );
    }

    #[test]
    fn display_name_is_the_sites_own_name() {
        let mut home = page("https://shop.com/");
        home.title = "".into();
        assert_eq!(
            website_display_name(&[home.clone()], "gloflux.com"),
            Some("Gloflux".to_string())
        );
        assert_eq!(
            website_display_name(&[], "shop.com"),
            Some("Shop".to_string())
        );
        home.title = "Palmer Holland | Specialty Chemical Distributor".into();
        assert_eq!(
            website_display_name(&[home.clone()], "palmerholland.com"),
            Some("Palmer Holland".to_string())
        );
        home.title = "SC Fastening Systems - Home".into();
        assert_eq!(
            website_display_name(&[home.clone()], "scfastening.com"),
            Some("SC Fastening Systems".to_string())
        );
        // Real titles (Nov 3).
        home.title = "Custom Gasket, Die Cutting and Quality Fabricating | XTO Inc.".into();
        assert_eq!(
            website_display_name(&[home.clone()], "xtoinc.com"),
            Some("XTO Inc.".to_string())
        );
        home.title = "Custom Lithium Battery Manufacturer | OEM Battery Packs".into();
        assert_eq!(
            website_display_name(&[home], "gloflux.com"),
            Some("Gloflux".to_string())
        );
    }

    #[test]
    fn icons_and_trackers_are_not_photos() {
        // Real addresses (xtoinc.com, Nov 3).
        let mut home = page("https://www.xtoinc.com/");
        home.images = vec![
            "https://www.xtoinc.com/wp-content/themes/xto-default/img/ico-exit.svg".into(),
            "https://www.xtoinc.com/wp-content/uploads/xto_management_285.jpg".into(),
            "https://www.webtraxs.com/webtraxs.php?id=wt-28d89fd5&st=img".into(),
        ];
        assert_eq!(
            collect_image_urls(&[home]),
            vec!["https://www.xtoinc.com/wp-content/uploads/xto_management_285.jpg".to_string()]
        );
    }

    #[test]
    fn a_supplier_site_without_shop_policies_gets_a_note_not_a_warning() {
        let sig = |label: &str, value: &str, kind: &str| Signal {
            label: label.into(),
            sub: "No page with real text was found for: shipping policy.".into(),
            value: value.into(),
            signal_type: kind.into(),
            category: "website".into(),
            check_type: String::new(),
        };
        let mut factory = vec![
            sig("Shop policies", "1 of 4 found", "caution"),
            sig("Payment at checkout", "Not shown", "info"),
            sig("Prices", "Not shown", "info"),
        ];
        soften_policies_for_supplier_site(&mut factory);
        assert_eq!(factory[0].signal_type, "info");
        assert!(factory[0].sub.contains("sells by quote"));
        // A shop with prices keeps the warning.
        let mut shop = vec![
            sig("Shop policies", "1 of 4 found", "caution"),
            sig("Payment at checkout", "Normal", "good"),
            sig("Prices", "normal", "good"),
        ];
        soften_policies_for_supplier_site(&mut shop);
        assert_eq!(shop[0].signal_type, "caution");
    }

    #[test]
    fn email_protection_is_read_from_spf_and_dmarc() {
        let t = |v: &[&str]| v.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        assert_eq!(
            email_protection_from(
                &t(&["v=spf1 include:_spf.google.com ~all"]),
                &t(&["v=DMARC1; p=reject"])
            ),
            EmailProtection::Protected
        );
        assert_eq!(
            email_protection_from(
                &t(&[]),
                &t(&["v=DMARC1; p = quarantine; rua=mailto:x@y.com"])
            ),
            EmailProtection::Protected
        );
        assert_eq!(
            email_protection_from(&t(&["v=spf1 -all"]), &t(&["v=DMARC1; p=none"])),
            EmailProtection::Partly
        );
        assert_eq!(
            email_protection_from(&t(&["google-site-verification=abc"]), &t(&[])),
            EmailProtection::None
        );
        assert!(unprotected_email_note("shop.com").contains("confirm by phone first"));
        assert_eq!(
            email_protection_note("happen.com", EmailProtection::Protected),
            "happen.com blocks fake emails that use its name."
        );
        assert!(
            email_protection_note("shop.com", EmailProtection::Partly)
                .contains("only basic protection")
        );
        assert!(
            email_protection_note("shop.com", EmailProtection::None)
                .contains("confirm by phone first")
        );
    }

    #[test]
    fn safe_browsing_cards() {
        let clean = safe_browsing_card("shop.com", &[]);
        assert_eq!(
            (clean.value.as_str(), clean.signal_type.as_str()),
            ("Not on the lists", "good")
        );
        let listed = safe_browsing_card(
            "shop.com",
            &["SOCIAL_ENGINEERING".to_string(), "MALWARE".to_string()],
        );
        assert_eq!(listed.value, "Listed as dangerous");
        assert_eq!(listed.signal_type, "caution");
        assert!(listed.sub.contains("phishing or scam and malware"));
        assert_eq!(listed.label, "Safe-browsing lists");
    }

    #[test]
    fn a_new_site_that_is_not_listed_is_too_new_to_tell() {
        let (value, sub) = too_new_to_tell("shop.com", Some(12)).unwrap();
        assert_eq!(value, "Too new to tell");
        assert!(sub.contains("less than a month old"));
        assert!(sub.contains("Not being listed does not mean it is safe"));
        assert!(
            too_new_to_tell("shop.com", Some(100))
                .unwrap()
                .1
                .contains("only 3 months old")
        );
        assert!(too_new_to_tell("shop.com", Some(400)).is_none());
        assert!(too_new_to_tell("shop.com", None).is_none());
    }

    #[test]
    fn the_web_risk_address_encodes_the_page_address() {
        let a = reqwest::Url::parse_with_params(
            "https://webrisk.googleapis.com/v1/uris:search",
            &[("uri", "https://shop.com/p?id=1&x=2"), ("key", "k")],
        )
        .unwrap();
        assert_eq!(
            a.as_str(),
            "https://webrisk.googleapis.com/v1/uris:search?uri=https%3A%2F%2Fshop.com%2Fp%3Fid%3D1%26x%3D2&key=k"
        );
    }

    #[test]
    fn web_risk_checks_the_home_page_and_the_page_the_buyer_is_on() {
        let page = |url: &str| WebsitePage {
            url: url.into(),
            title: String::new(),
            text: String::new(),
            links: vec![],
            images: vec![],
        };
        assert_eq!(
            web_risk_urls("shop.com", &[page("https://shop.com/p/1")]),
            vec!["https://shop.com/", "https://shop.com/p/1"]
        );
        assert_eq!(
            web_risk_urls("shop.com", &[page("https://shop.com/")]),
            vec!["https://shop.com/"]
        );
        assert_eq!(web_risk_urls("shop.com", &[]), vec!["https://shop.com/"]);
    }

    #[test]
    fn old_but_tiny_and_new_but_large_sites_get_a_warning() {
        use chrono::Datelike;
        let year = chrono::Utc::now().year();
        let sig = |label: &str, value: &str, kind: &str| Signal {
            label: label.into(),
            sub: "Looks consistent.".into(),
            value: value.into(),
            signal_type: kind.into(),
            category: "company".into(),
            check_type: String::new(),
        };
        let fresh = || {
            vec![
                sig("Registration consistency", "Confirmed", "good"),
                sig("Website age", "3 months old", "caution"),
            ]
        };
        // Case 2: since 12 years, a team of 3: its own card warns now,
        // Registration consistency is left alone.
        let mut s = fresh();
        apply_age_size(
            &mut s,
            &(year - 12).to_string(),
            "a team of 3",
            "",
            Some(90),
        );
        assert_eq!(s[0].signal_type, "good");
        assert!(s[1].sub.contains("this domain is less than a year old"));
        let c = age_size_card(&(year - 12).to_string(), "a team of 3", "");
        assert_eq!(
            (c.value.as_str(), c.signal_type.as_str()),
            ("Old but very small", "caution")
        );
        assert!(c.sub.contains("founded 12 years ago"));
        // Case 1: founded this year, 1000+ employees.
        let c = age_size_card(&year.to_string(), "1000+ employees", "");
        assert_eq!(c.value, "New but very large");
        assert!(c.sub.contains("very large for a company founded this year"));
        let mut s = fresh();
        apply_age_size(&mut s, &year.to_string(), "1000+ employees", "", Some(90));
        assert!(!s[1].sub.contains("less than a year old"));
        // Fits, or nothing stated.
        assert_eq!(
            age_size_card(&(year - 12).to_string(), "200", "").value,
            "Fits"
        );
        assert_eq!(age_size_card("", "3", "").value, "Not enough details");
        assert_eq!(
            age_size_card(&(year - 12).to_string(), "", "").value,
            "Not enough details"
        );
        // Fits, or nothing stated: no change.
        let mut s = fresh();
        apply_age_size(&mut s, &(year - 12).to_string(), "200", "", Some(4000));
        assert_eq!(s[0].signal_type, "good");
        assert_eq!(s[1].sub, "Looks consistent.");
        let mut s = fresh();
        apply_age_size(&mut s, "", "3", "", Some(90));
        assert_eq!(s[0].signal_type, "good");
    }

    #[test]
    fn domain_age_cards() {
        let c = age_card("shop.com", &age(Some(12)));
        assert_eq!(
            (c.value.as_str(), c.signal_type.as_str()),
            ("Under a month old", "caution")
        );
        assert!(c.sub.contains("registered on 2026-10-01"));
        assert_eq!(age_card("shop.com", &age(Some(100))).value, "3 months old");
        assert_eq!(age_card("shop.com", &age(Some(400))).signal_type, "info");
        assert_eq!(age_card("shop.com", &age(Some(4000))).value, "10 years old");
        assert_eq!(
            age_card("shop.com", &Err(LookupError::NotFound)).value,
            "Not found"
        );
        assert_eq!(
            age_card("shop.com", &Err(LookupError::Failed)).signal_type,
            "info"
        );
    }

    #[test]
    fn email_cards() {
        let own = vec!["sales@shop.com".to_string()];
        assert_eq!(email_card("shop.com", &own, Some(true)).signal_type, "good");
        assert_eq!(email_card("shop.com", &own, None).signal_type, "good");
        assert_eq!(
            email_card("shop.com", &own, Some(false)).value,
            "Can't receive email"
        );
        let free = vec!["shop2026@gmail.com".to_string()];
        let c = email_card("shop.com", &free, None);
        assert_eq!(
            (c.value.as_str(), c.signal_type.as_str()),
            ("Free email only", "info")
        );
        assert_eq!(email_card("shop.com", &[], None).value, "No email shown");
    }

    #[test]
    fn policy_cards() {
        let all = [
            "shipping policy",
            "return / refund policy",
            "terms",
            "privacy policy",
        ];
        assert_eq!(policies_card(&all).signal_type, "good");
        let c = policies_card(&["privacy policy", "terms"]);
        assert_eq!(
            (c.value.as_str(), c.signal_type.as_str()),
            ("2 of 4 found", "info")
        );
        assert!(c.sub.contains("shipping policy, return / refund policy"));
        assert_eq!(policies_card(&[]).signal_type, "caution");
    }

    #[test]
    fn a_copied_brand_is_a_warning() {
        let c = domain_card("amaz0n-deals.shop");
        assert_eq!(
            (c.value.as_str(), c.signal_type.as_str()),
            ("Looks like Amazon", "caution")
        );
        assert_eq!(domain_card("bellacasa.com.br").signal_type, "good");
        // A brand name in front of another site (Dec 30).
        for fake in ["amazon.deals-shop.top", "paypal.com.login-help.xyz"] {
            let c = domain_card(fake);
            assert_eq!(c.signal_type, "caution", "{fake}");
        }
        // The brand's own site.
        assert_eq!(domain_card("www.amazon.co.uk").value, "Brand's own website");
        // The same name with another ending: a note.
        assert_eq!(domain_card("paypal.ru").value, "Close to PayPal");
    }

    #[test]
    fn the_score_uses_the_website_points() {
        let sig = |label: &str, value: &str, kind: &str| Signal {
            label: label.into(),
            sub: String::new(),
            value: value.into(),
            signal_type: kind.into(),
            category: "website".into(),
            check_type: String::new(),
        };
        // 25 (new domain) + 15 (policies) = 40.
        let signals = vec![
            sig("Website age", "Under a month old", "caution"),
            sig("Shop policies", "0 of 4 found", "caution"),
            sig("Domain check", "No lookalike found", "good"),
            sig("Contact info", "Given", "good"),
            sig("Business details", "Shown", "good"),
            sig("Prices", "normal", "good"),
            sig("Overall legitimacy check", "Confirmed", "good"),
            sig("Urgency language", "None found", "good"),
        ];
        assert_eq!(website_score_from_signals(&signals, 0), 40);
        // A copied brand is a "Serious" problem: High risk.
        let mut lookalike = signals.clone();
        lookalike.push(sig("Domain check", "Looks like Amazon", "caution"));
        lookalike.retain(|s| !(s.label == "Domain check" && s.signal_type == "good"));
        assert!(website_score_from_signals(&lookalike, 0) >= 67);
    }
}
