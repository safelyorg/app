use crate::{
    models::analysis::Signal,
    services::{
        trust_engine::claude::{
            B2bClaudeAnalysis, Finding, IMAGE_ANALYSIS_ENABLED, ImageAssessment, PriceAssessment,
        },
        trust_engine::standards::{
            self, HIDDEN_COMPANY_FIGURES, NO_FOUNDING_YEAR_FIELD, NO_ORDER_DETAILS,
            PRICES_FOR_SIGNED_IN, SUPPLIER_PAGE_SCANS,
        },
        trust_engine::whois::WhoisResult,
        data_collection::marketplaces::{
            B2bListingProfile, B2bSupplierProfile, SupplierRecord,
            china::madeinchina::{
                AUDITED_PREFIX as MIC_AUDITED_PREFIX, LICENCE_CHECKED as MIC_LICENCE_CHECKED,
            },
            hong_kong::globalsources::{
                TRADE_SHOW_ONLY as GS_TRADE_SHOW_ONLY, VERIFIED_PREFIX as GS_VERIFIED_PREFIX,
            },
        },
    },
};
use chrono::{Datelike, Utc};
use regex::Regex;
use std::sync::LazyLock;

/// It converts one of Claude's yes/no findings (like "was urgency language detected?")
/// into a properly-formatted Signal card, ready to display.
///
/// It takes three pieces of information, builds the value field, based on whether it was found,
/// builds the signal_type field, deciding how it should visually display.
pub fn finding_to_signal(
    label: &str,
    sub: &str,
    finding: &Finding,
    category: &str,
    check_type: &str,
) -> Signal {
    Signal {
        label: label.to_string(),
        sub: sub.to_string(),
        value: if finding.found {
            "Detected".to_string()
        } else {
            "None found".to_string()
        },
        signal_type: if finding.found {
            "caution".to_string()
        } else {
            "good".to_string()
        },
        category: category.to_string(),
        check_type: check_type.to_string(),
    }
}

/// It checks whether the extension flagged this website as a fake,
/// lookalike domain, and if so, builds a real signal card explaining
/// exactly what's wrong — otherwise, it returns nothing at all.
///
/// It matches on the domain check's status. If the domain is genuinely legitimate,
/// if the domain is suspicious — the more involved case. If anything else,
/// genuinely nothing to report.
/// The platform's name as buyers know it ("wholesalecentral" ->
/// "Wholesale Central"), for text the buyer reads. An unknown name is
/// shown as it is.
pub fn platform_display_name(platform: &str) -> String {
    match platform {
        "b2brazil" => "B2Brazil",
        "alibaba" => "Alibaba",
        "tradewheel" => "TradeWheel",
        "exporthub" => "ExportHub",
        "b2bmap" => "B2BMap",
        "thomasnet" => "ThomasNet",
        "kompass" => "Kompass",
        "wholesalecentral" => "Wholesale Central",
        "madeinchina" => "Made-in-China",
        "globalsources" => "Global Sources",
        "website" => "Website",
        other => other,
    }
    .to_string()
}

pub fn build_domain_signal(
    status: Option<&str>,
    real_name: Option<&str>,
    real_domain: Option<&str>,
    current_domain: Option<&str>,
    current_domain_html: Option<&str>,
    real_domain_html: Option<&str>,
) -> Option<Signal> {
    match status {
        Some("legitimate") => Some(Signal {
            label: "Domain check".to_string(),
            sub: format!(
                "This matches {}'s real, verified domain.",
                real_name
                    .map(platform_display_name)
                    .unwrap_or_else(|| "the marketplace".to_string())
            ),
            value: "Verified".to_string(),
            signal_type: "good".to_string(),
            category: "website".to_string(),
            check_type: "existence".to_string(),
        }),
        Some("suspicious") => {
            let current_display = current_domain_html
                .or(current_domain)
                .unwrap_or("an unrecognized domain");
            let real_display = real_domain_html.or(real_domain).unwrap_or("unknown");
            Some(Signal {
                label: "Domain check".to_string(),
                sub: format!(
                    "This does not match {}'s real domain ({}). You're currently on {} instead.",
                    real_name
                        .map(platform_display_name)
                        .unwrap_or_else(|| "the marketplace".to_string()),
                    real_display,
                    current_display,
                ),
                value: "Suspicious".to_string(),
                signal_type: "bad".to_string(),
                category: "website".to_string(),
                check_type: "existence".to_string(),
            })
        }
        _ => None,
    }
}

/// Builds a "Seller website check" card from a WHOIS lookup of a
/// website. Not used by the marketplace scan right now; kept for the
/// coming website checks (a seller's own website).
pub fn build_whois_signal(whois: Option<&WhoisResult>) -> Option<Signal> {
    let whois = whois?;

    if !whois.registered {
        return Some(Signal {
            label: "Seller website check".to_string(),
            sub:
                "The seller's mentioned website domain does not appear to be genuinely registered."
                    .to_string(),
            value: "Unregistered".to_string(),
            signal_type: "bad".to_string(),
            category: "website".to_string(),
            check_type: "existence".to_string(),
        });
    }

    let registrar_note = whois.registrar.as_deref().unwrap_or("an unknown registrar");
    let created_note = whois.created.as_deref().unwrap_or("an unknown date");

    Some(Signal {
        label: "Seller website check".to_string(),
        sub: format!(
            "This domain is registered through {}, since {}.",
            registrar_note, created_note
        ),
        value: "Registered".to_string(),
        signal_type: "good".to_string(),
        category: "website".to_string(),
        check_type: "existence".to_string(),
    })
}

/// Builds a signal from B2Brazil's own "Verified company" badge - a
/// real, direct trust indicator, since the platform's own disclaimer
/// text says an unverified company's info isn't guaranteed accurate.
pub fn build_b2b_verification_signal(supplier: &B2bSupplierProfile) -> Signal {
    let name = supplier.company_name.as_deref().unwrap_or("This company");

    // ExportHub has no company verification at all - its seals
    // ("Standard Membership", "Free Member") are paid tiers. Every
    // ExportHub seller would otherwise get the same "Unverified"
    // caution, which says nothing about this particular seller.
    if supplier.source_platform == "exporthub" {
        let tier = supplier
            .badge_honorific
            .as_deref()
            .map(|t| {
                let kind = if t.to_lowercase().contains("free") {
                    "ExportHub's free membership level"
                } else {
                    "a paid membership level"
                };
                format!(
                    " {} shows \"{}\", which is {}, not a check on the company.",
                    name, t, kind
                )
            })
            .unwrap_or_default();
        return Signal {
            label: "Platform verification".to_string(),
            sub: format!("ExportHub does not verify companies.{}", tier),
            value: "Not offered".to_string(),
            signal_type: "info".to_string(),
            category: "identity".to_string(),
            check_type: "existence".to_string(),
        };
    }

    // Wholesale Central has no company verification at all, so every
    // supplier there would otherwise get the same "Unverified" caution.
    // A "Verified" in the company's own name ("Upsell Wholesale-
    // Verified Distributor") is text the supplier typed, not a check.
    if supplier.source_platform == "wholesalecentral" {
        let name_claim = if name.to_lowercase().contains("verified") {
            " The word \"Verified\" in this company's name was typed by the supplier itself. It is not a check by Wholesale Central."
        } else {
            ""
        };
        return Signal {
            label: "Platform verification".to_string(),
            sub: format!("Wholesale Central does not verify suppliers.{}", name_claim),
            value: "Not offered".to_string(),
            signal_type: "info".to_string(),
            category: "identity".to_string(),
            check_type: "existence".to_string(),
        };
    }

    // Made-in-China has no "Verified" badge. Its own checks are an
    // on-site audit by an outside company (TÜV Rheinland, SGS...) and a
    // check of the business licence; the scraper puts which one it found
    // in badge_honorific. "Diamond Member" is a paid level and never
    // counts here. "Checked by ..." makes soften_no_presence treat the
    // company as proven, the same as on Alibaba.
    if supplier.source_platform == "madeinchina" {
        let badge = supplier.badge_honorific.as_deref().unwrap_or("");
        let (value, signal_type, sub) = if let Some(rest) = badge.strip_prefix(MIC_AUDITED_PREFIX) {
            // rest: " on site by SGS (report QIP-ASI269732)"
            (
                "Checked by Made-in-China",
                "good",
                format!(
                    "Made-in-China had {} audited{}. You can look up the report on the auditor's website. An audit checks the company and its factory, not each order, so still check the goods before you pay in full.",
                    name,
                    rest.trim_end()
                ),
            )
        } else if badge == MIC_LICENCE_CHECKED {
            (
                "Licence checked",
                "info",
                format!(
                    "Made-in-China checked the business licence of {}, but the company has had no on-site audit. A licence shows the company is registered, not that it delivers.",
                    name
                ),
            )
        } else {
            (
                "Unverified",
                "caution",
                format!(
                    "{} has no on-site audit and no business licence check on Made-in-China.",
                    name
                ),
            )
        };
        return Signal {
            label: "Platform verification".to_string(),
            sub,
            value: value.to_string(),
            signal_type: signal_type.to_string(),
            category: "identity".to_string(),
            check_type: "existence".to_string(),
        };
    }

    // Global Sources: "Verified Supplier" / "Verified Manufacturer" mean
    // the business registration was checked by an outside company (D&B,
    // Experian, TÜV SÜD); "Manufacturer" also means the registration
    // allows manufacturing. Trade-show exhibitors are met face to face
    // but not checked. The ranking ("Super Supplier") is a membership
    // level and never counts here.
    if supplier.source_platform == "globalsources" {
        let badge = supplier.badge_honorific.as_deref().unwrap_or("");
        let (value, signal_type, sub) = if badge.starts_with(GS_VERIFIED_PREFIX) {
            let maker = if badge.to_lowercase().contains("manufacturer") {
                ", and the registration allows it to manufacture"
            } else {
                ""
            };
            (
                "Checked by Global Sources",
                "good",
                format!(
                    "{} is a {} on Global Sources: its business registration was checked by an outside company (such as D&B, TÜV SÜD or Addcredit){}. This shows the company is registered, not that each order is safe, so still check the goods before you pay in full.",
                    name, badge, maker
                ),
            )
        } else if badge == GS_TRADE_SHOW_ONLY {
            (
                GS_TRADE_SHOW_ONLY,
                "info",
                format!(
                    "{} exhibits at Global Sources trade shows, where Global Sources staff meet suppliers face to face, but its business registration has not been checked.",
                    name
                ),
            )
        } else {
            (
                "Unverified",
                "caution",
                format!(
                    "{} has no Verified badge on Global Sources: its business registration has not been checked.",
                    name
                ),
            )
        };
        return Signal {
            label: "Platform verification".to_string(),
            sub,
            value: value.to_string(),
            signal_type: signal_type.to_string(),
            category: "identity".to_string(),
            check_type: "existence".to_string(),
        };
    }

    // TradeWheel's badges (Gold, Platinum) are paid membership levels.
    // Shown for information only, never as verification and never as
    // a caution - a company without one has simply not paid for it.
    if supplier.source_platform == "tradewheel" {
        let (value, sub) = match supplier.badge_honorific.as_deref() {
            Some(tier) => (
                format!("{} member", tier),
                format!(
                    "{} is a {} member on TradeWheel. This is a paid membership level, not a check on the company.",
                    name, tier
                ),
            ),
            None => (
                "No badge".to_string(),
                format!(
                    "{} has no membership badge on TradeWheel. TradeWheel's badges are paid membership levels, so this says little about the company.",
                    name
                ),
            ),
        };
        return Signal {
            label: "Platform verification".to_string(),
            sub,
            value,
            signal_type: "info".to_string(),
            category: "identity".to_string(),
            check_type: "existence".to_string(),
        };
    }

    // b2bmap does not verify companies either. Its "Free Member", paid
    // plans and the paid "B2BMAP Verified Seal" are memberships, so the
    // plan is shown for information only - never as verified, never as
    // a caution.
    if supplier.source_platform == "b2bmap" {
        let (value, sub) = match supplier.badge_honorific.as_deref() {
            Some(plan) => (
                plan.to_string(),
                format!(
                    "{} is a {} on b2bmap. b2bmap does not verify companies; this is only the membership plan.",
                    name, plan
                ),
            ),
            None => (
                "Not offered".to_string(),
                "b2bmap does not verify companies, so there is no verification to show."
                    .to_string(),
            ),
        };
        return Signal {
            label: "Platform verification".to_string(),
            sub,
            value,
            signal_type: "info".to_string(),
            category: "identity".to_string(),
            check_type: "existence".to_string(),
        };
    }

    if supplier.platform_verified_badge {
        Signal {
            label: "Platform verification".to_string(),
            sub: format!(
                "{} has a verified badge on {}.",
                supplier.company_name.as_deref().unwrap_or("This company"),
                supplier.source_platform
            ),
            value: "Verified".to_string(),
            signal_type: "good".to_string(),
            category: "identity".to_string(),
            check_type: "existence".to_string(),
        }
    } else {
        Signal {
            label: "Platform verification".to_string(),
            // The "not guaranteed accurate" wording is B2Brazil's own
            // disclaimer, so it is only quoted for B2Brazil.
            sub: if supplier.source_platform == "b2brazil" {
                format!(
                    "{} does not have a verified badge - B2Brazil itself states unverified company info is not guaranteed accurate.",
                    name
                )
            } else {
                format!(
                    "{} does not have a verified badge on {}.",
                    name, supplier.source_platform
                )
            },
            value: "Unverified".to_string(),
            signal_type: "caution".to_string(),
            category: "identity".to_string(),
            check_type: "existence".to_string(),
        }
    }
}

/// Words suppliers type in the founding-year box when they give no
/// year. They mean the same as an empty box.
const NO_YEAR_WORDS: [&str; 12] = [
    "n/a",
    "na",
    "n.a.",
    "n.a",
    "-",
    "--",
    "none",
    "unknown",
    "not provided",
    "not specified",
    "null",
    "0",
];

/// The founding year as the supplier wrote it, or None when the box is
/// empty or holds a "no year" word ("N/A", "-", "Unknown"...). Those
/// are a missing year, not a wrong one.
pub fn stated_founding_year(raw: Option<&str>) -> Option<&str> {
    let text = raw?.trim();
    if text.is_empty() || NO_YEAR_WORDS.contains(&text.to_ascii_lowercase().as_str()) {
        None
    } else {
        Some(text)
    }
}

/// The year in a founding-year text: "2015", or a four-digit year
/// inside other words ("Est. 2015", "Since 2015", "2015年").
fn read_founding_year(text: &str) -> Option<i32> {
    if let Ok(year) = text.parse::<i32>() {
        return Some(year);
    }
    let bytes = text.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i].is_ascii_digit() {
            let start = i;
            while i < bytes.len() && bytes[i].is_ascii_digit() {
                i += 1;
            }
            if i - start == 4 {
                if let Ok(year) = text[start..i].parse::<i32>() {
                    if (1800..=2100).contains(&year) {
                        return Some(year);
                    }
                }
            }
        } else {
            i += 1;
        }
    }
    None
}

/// How old and how big a company says it is, when the two do not fit.
/// The same rule for marketplace scans, website checks and vendor
/// checks. Each is a warning (yellow), not proof of a scam.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum AgeSize {
    /// Case 1: founded this year or last year, but says it has 500 or
    /// more employees or US$10 million or more in yearly sales.
    NewButLarge,
    /// Case 2: founded 10 or more years ago, but says it has 5 or fewer
    /// employees.
    OldButTiny,
}

/// Case 1: a company this many years old or newer is "new".
pub const NEW_COMPANY_YEARS: i32 = 1;
/// Case 2: a company this many years old or older is "old".
pub const OLD_COMPANY_YEARS: i32 = 10;
/// Case 1: this many employees or more is "large".
pub const LARGE_STAFF: u32 = 500;
/// Case 1: this much yearly sales (US$) or more is "large".
pub const LARGE_SALES_USD: f64 = 10_000_000.0;
/// Case 2: this many employees or fewer is "tiny".
pub const TINY_STAFF: u32 = 5;

/// The year in a founding-year text ("2015", "Est. 2015", "Since 2015").
pub fn founding_year_in(text: &str) -> Option<i32> {
    read_founding_year(text.trim())
}

/// The lowest and highest number of employees a text gives: "12" ->
/// (12, 12), "51-100 People" -> (51, 100), "Fewer than 5 People" ->
/// (0, 5), "Above 1000 People" or "1000+" -> (1000, MAX).
pub fn staff_range(text: &str) -> Option<(u32, u32)> {
    let lower = text.to_lowercase().replace([',', '.'], "");
    let numbers: Vec<u32> = lower
        .split(|c: char| !c.is_ascii_digit())
        .filter(|n| !n.is_empty())
        .filter_map(|n| n.parse().ok())
        .collect();
    let first = *numbers.first()?;
    let has = |words: &[&str]| words.iter().any(|w| lower.contains(w));
    if has(&["less than", "fewer than", "below", "under", "up to", "<"]) {
        return Some((0, first));
    }
    if has(&["above", "over", "more than", "+", ">"]) {
        return Some((first, u32::MAX));
    }
    match numbers.get(1) {
        Some(&second) => Some((first.min(second), first.max(second))),
        None => Some((first, first)),
    }
}

/// Numbers with their size word ("10 Million", "100K", "2.5bn").
static MONEY: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(\d[\d,]*(?:\.\d+)?)\s*(billion|million|thousand|bn|mn|b|m|k)?\b")
        .expect("valid pattern")
});

/// The lowest yearly sales in US dollars a text gives: "US$10 Million -
/// US$50 Million" -> 10 million, "Above US$100 Million" -> 100 million,
/// "Below US$1 Million" -> 0. None when the text is not in US dollars.
pub fn sales_floor_usd(text: &str) -> Option<f64> {
    let lower = text.to_lowercase();
    let dollars = lower.contains("us$")
        || lower.contains("usd")
        || lower.contains("us $")
        || lower.trim_start().starts_with('$');
    if !dollars {
        return None;
    }
    if ["less than", "fewer than", "below", "under", "up to", "<"]
        .iter()
        .any(|w| lower.contains(w))
    {
        return Some(0.0);
    }
    let found: Vec<(f64, Option<String>)> = MONEY
        .captures_iter(&lower)
        .filter_map(|c| {
            let n: f64 = c[1].replace(',', "").parse().ok()?;
            Some((n, c.get(2).map(|u| u.as_str().to_string())))
        })
        .collect();
    let (amount, unit) = found.first()?.clone();
    // "US$ 0 - 100K": the size word after the last number counts for both.
    let unit = unit.or_else(|| found.iter().find_map(|(_, u)| u.clone()));
    let times = match unit.as_deref() {
        Some("billion" | "bn" | "b") => 1_000_000_000.0,
        Some("million" | "mn" | "m") => 1_000_000.0,
        Some("thousand" | "k") => 1_000.0,
        _ => 1.0,
    };
    Some(amount * times)
}

/// Case 1 or case 2, or None when the age and the size fit (or a figure
/// is missing). `age_years`: this year minus the founding year.
pub fn age_size_mismatch(
    age_years: i32,
    staff: Option<&str>,
    sales: Option<&str>,
) -> Option<AgeSize> {
    let staff = staff.and_then(staff_range);
    if (0..=NEW_COMPANY_YEARS).contains(&age_years) {
        let big_staff = staff.is_some_and(|(low, _)| low >= LARGE_STAFF);
        let big_sales = sales
            .and_then(sales_floor_usd)
            .is_some_and(|s| s >= LARGE_SALES_USD);
        if big_staff || big_sales {
            return Some(AgeSize::NewButLarge);
        }
    }
    if age_years >= OLD_COMPANY_YEARS && staff.is_some_and(|(_, high)| high <= TINY_STAFF) {
        return Some(AgeSize::OldButTiny);
    }
    None
}

/// The sentence for case 1 or case 2, the same on every card that
/// shows it. `who`: "It" or "The vendor".
pub fn age_size_sentence(
    kind: AgeSize,
    who: &str,
    founded: i32,
    staff: Option<&str>,
    sales: Option<&str>,
) -> String {
    let age = Utc::now().year() - founded;
    match kind {
        AgeSize::NewButLarge => {
            let big_staff = staff
                .filter(|s| staff_range(s).is_some_and(|(low, _)| low >= LARGE_STAFF))
                .map(|s| format!("its staff as \"{}\"", s.trim()));
            let size = big_staff.unwrap_or_else(|| {
                format!(
                    "its yearly sales as \"{}\"",
                    sales.unwrap_or_default().trim()
                )
            });
            let when = if age <= 0 { "this year" } else { "last year" };
            format!(
                "{who} gives {size}, which is very large for a company founded {when}. Ask for its business licence to see the real founding date (a new branch of an older group can explain it)."
            )
        }
        AgeSize::OldButTiny => format!(
            "{who} gives its staff as \"{}\", which is very few people for a company founded {age} years ago. Scammers sometimes claim an old founding year to look trusted - check the date on its business licence or in the company register.",
            staff.unwrap_or_default().trim()
        ),
    }
}

/// Checks how long ago this company claims to have been established -
/// a genuinely new company is not inherently fraudulent, but it's a
/// real, honest anomaly worth noting.
///
/// A company that gives no founding year at all is a small warning:
/// scam companies often leave it out so buyers can't see how new they
/// are. It counts only 10 points (see warning_points in analysis.rs),
/// less than other warnings, since honest suppliers leave it out too.
/// "N/A" and similar words count as no year (see stated_founding_year).
pub fn build_b2b_company_age_signal(supplier: &B2bSupplierProfile) -> Signal {
    let Some(year_str) = stated_founding_year(supplier.year_established.as_deref()) else {
        // Still a warning. On a platform that has no founding-year field
        // the seller could not have filled it in, so the text says that
        // instead of "this company does not say". What the seller's own
        // text claims about its years in business is added, marked as
        // not checked. The join year is added later (apply_supplier_record).
        let no_field =
            standards::b2b().platform_has(NO_FOUNDING_YEAR_FIELD, &supplier.source_platform);
        let first = if no_field {
            format!(
                "{} does not show when a company was founded.",
                platform_display_name(&supplier.source_platform)
            )
        } else {
            "This company does not say when it was founded, so you cannot tell how new it is."
                .to_string()
        };
        let ask = if no_field {
            "Ask the supplier for its business licence to see the founding year."
        } else {
            "Ask the supplier for its founding year and business licence."
        };
        let claim = supplier
            .company_description
            .as_deref()
            .and_then(claimed_time_in_business)
            .map(|q| {
                format!(
                    " {} \"{}\" - that is the supplier's own claim, {}",
                    CLAIM_START, q, CLAIM_END
                )
            })
            .unwrap_or_default();
        return Signal {
            label: "Account age".to_string(),
            sub: format!("{}{} {}", first, claim, ask),
            value: "Not provided".to_string(),
            signal_type: "caution".to_string(),
            category: "company".to_string(),
            check_type: "anomaly".to_string(),
        };
    };
    let Some(established_year) = read_founding_year(year_str) else {
        return Signal {
            label: "Account age".to_string(),
            sub: format!(
                "The stated founding year ('{}') could not be understood.",
                year_str
            ),
            value: "Invalid date".to_string(),
            signal_type: "caution".to_string(),
            category: "company".to_string(),
            check_type: "anomaly".to_string(),
        };
    };

    let current_year = Utc::now().year();
    if established_year > current_year {
        return Signal {
            label: "Account age".to_string(),
            sub: format!(
                "The stated founding year ('{}') is in the future.",
                established_year
            ),
            value: "Invalid date".to_string(),
            signal_type: "caution".to_string(),
            category: "company".to_string(),
            check_type: "anomaly".to_string(),
        };
    }

    // Only the founding YEAR is known, so the age is shown in whole
    // years ("About 11 years"), not "11 years 9 months" - the months
    // would just be counted from 1 January and mean nothing.
    let age_years = current_year - established_year;
    let value = company_age_from_year(age_years);
    let signal_type = if age_years <= 1 { "caution" } else { "good" };
    // Age vs size (new but very large, old but very small) is its own
    // card now: build_b2b_age_size_signal.
    let sub = format!(
        "This company states it was established in {}.",
        established_year
    );
    Signal {
        label: "Account age".to_string(),
        sub,
        value,
        signal_type: signal_type.to_string(),
        category: "company".to_string(),
        check_type: "anomaly".to_string(),
    }
}

/// The "Company age vs size" card, on every marketplace scan (Dec 10:
/// all cards are always shown, so the buyer sees what was checked).
pub const AGE_SIZE_LABEL: &str = "Company age vs size";
pub const AGE_SIZE_FITS: &str = "Fits";
pub const AGE_SIZE_NEW_LARGE: &str = "New but very large";
pub const AGE_SIZE_OLD_TINY: &str = "Old but very small";
pub const AGE_SIZE_NOT_ENOUGH: &str = "Not enough details";

/// Compares the founding year with the employees and yearly sales the
/// company gives (the same rule as website and vendor checks):
/// - "New but very large" / "Old but very small": warning;
/// - "Fits": good;
/// - "Not enough details": info, the year or both size figures missing;
/// - "Not shown on this platform": info, the platform hides the figures.
pub fn build_b2b_age_size_signal(supplier: &B2bSupplierProfile) -> Signal {
    let card = |value: &str, kind: &str, sub: String| Signal {
        label: AGE_SIZE_LABEL.to_string(),
        sub,
        value: value.to_string(),
        signal_type: kind.to_string(),
        category: "company".to_string(),
        check_type: "consistency".to_string(),
    };
    let staff = supplier
        .employee_count
        .as_deref()
        .filter(|s| staff_range(s).is_some());
    let sales = supplier
        .sales_revenue
        .as_deref()
        .filter(|s| sales_floor_usd(s).is_some());
    let year = stated_founding_year(supplier.year_established.as_deref())
        .and_then(read_founding_year)
        .filter(|y| *y <= Utc::now().year());
    let Some(year) = year else {
        return card(
            AGE_SIZE_NOT_ENOUGH,
            "info",
            "Safely compares how old a company is with how big it says it is. This supplier does not give a founding year, so the two could not be compared.".to_string(),
        );
    };
    if staff.is_none() && sales.is_none() {
        if standards::b2b().platform_has(HIDDEN_COMPANY_FIGURES, &supplier.source_platform) {
            return card(
                "Not shown on this platform",
                "info",
                "This platform does not show employee or sales figures for every supplier, so its age and size could not be compared. This is not counted against the supplier.".to_string(),
            );
        }
        return card(
            AGE_SIZE_NOT_ENOUGH,
            "info",
            format!(
                "The company says it was founded in {year} but gives no number of employees or yearly sales, so its age and size could not be compared."
            ),
        );
    }
    let age_years = Utc::now().year() - year;
    match age_size_mismatch(age_years, staff, sales) {
        Some(kind) => {
            let value = match kind {
                AgeSize::NewButLarge => AGE_SIZE_NEW_LARGE,
                AgeSize::OldButTiny => AGE_SIZE_OLD_TINY,
            };
            card(
                value,
                "caution",
                age_size_sentence(kind, "It", year, staff, sales),
            )
        }
        None => {
            let size = match (staff, sales) {
                (Some(s), _) => format!("{s} employees"),
                (None, Some(s)) => format!("yearly sales of {s}"),
                (None, None) => String::new(),
            };
            card(
                AGE_SIZE_FITS,
                "good",
                format!("Founded in {year}, with {size}: its age and size fit together."),
            )
        }
    }
}

/// Start and end of the sentence quoting what the seller's own text
/// says about its years in business, so it can be kept when the card's
/// text is rewritten (see apply_supplier_record).
const CLAIM_START: &str = "Its own description says";
const CLAIM_END: &str = "not checked.";

/// Start of the last sentence on the "Not provided" card.
const ASK_SUPPLIER: &str = "Ask the supplier for";

/// Ways a seller's own text says how long it has been in business:
/// "for over 15 years", "20+ years", "10 years of experience",
/// "since 2008", "established in 1998". A bare "3 years" is not enough
/// (it is often a warranty or a product's life).
static TIME_IN_BUSINESS: LazyLock<Vec<Regex>> = LazyLock::new(|| {
    [
        r"(?i)\b(?:for\s+)?(?:over|more\s+than|nearly|almost)\s+\d{1,3}\+?\s+years?\b",
        r"(?i)\b\d{1,3}\+\s*years?\b",
        r"(?i)\b\d{1,3}\s+years?\s+(?:of\s+)?(?:experience|in\s+(?:the\s+)?(?:business|industry))",
        r"(?i)\b(?:since|founded\s+in|established\s+in|founded|established)\s+(?:18|19|20)\d{2}\b",
    ]
    .iter()
    .map(|p| Regex::new(p).expect("valid pattern"))
    .collect()
});

/// Words near a match that show it is not about the company's age.
/// "member" / "joined": a platform membership date ("Diamond Member (a
/// paid membership) since 2020", "Member of b2bmap since 2024") is how
/// long the company has paid the platform, not how old it is.
const NOT_COMPANY_AGE: &[&str] = &[
    "member",
    "joined",
    "warranty",
    "guarantee",
    "lifespan",
    "life span",
    " old",
    "money-back",
];

/// What the seller's own text claims about how long it has been in
/// business, quoted as written ("For over 15 years"). None when the text
/// says nothing like that. A year in the future is ignored.
pub fn claimed_time_in_business(text: &str) -> Option<String> {
    let current_year = Utc::now().year();
    for pattern in TIME_IN_BUSINESS.iter() {
        for m in pattern.find_iter(text) {
            let before = text[..m.start()].chars().rev().take(30).collect::<String>();
            let before: String = before.chars().rev().collect();
            let after: String = text[m.end()..].chars().take(30).collect();
            let near = format!("{} {}", before, after).to_lowercase();
            if NOT_COMPANY_AGE.iter().any(|w| near.contains(w)) {
                continue;
            }
            let quote = m.as_str().trim();
            let year_ok = quote
                .rsplit(|c: char| !c.is_ascii_digit())
                .find(|n| n.len() == 4)
                .and_then(|y| y.parse::<i32>().ok())
                .is_none_or(|y| y <= current_year);
            if year_ok {
                return Some(quote.to_string());
            }
        }
    }
    None
}

/// The "Its own description says ..." sentence from a card's text, with
/// a space in front, or "" when there is none.
fn claim_sentence(sub: &str) -> String {
    let Some(start) = sub.find(CLAIM_START) else {
        return String::new();
    };
    let rest = &sub[start..];
    match rest.find(CLAIM_END) {
        Some(end) => format!(" {}", &rest[..end + CLAIM_END.len()]),
        None => String::new(),
    }
}

/// Uses the platform's own record of a supplier (see SupplierRecord in
/// data_collection/marketplaces - only Alibaba has one for now) to correct two cards
/// and add one. Runs after the normal B2B cards are built and before
/// the score is added up. With no record, nothing changes.
///
/// - "Platform verification": a company without the Verified badge
///   that the platform has still checked (on-site check / third-party
///   assessment) reads "Checked by Alibaba" and is good. One that only
///   pays for a membership (e.g. Gold Supplier) reads "Paid membership"
///   and is info - paid, so it counts neither for nor against it.
///   Neither: stays "Unverified" (a caution), as before.
/// - "Account age": when no founding year was found but the account
///   has been on the platform for 2 years or more, it shows those
///   years as info instead of the "Not provided" warning. Under 2
///   years the warning stays - a brand-new account is worth noting -
///   and the year it joined is added to the text.
/// - "Seller track record" (new): the platform's own figures - orders
///   in the last 6 months, rating, on-time rate, reorder rate.
pub fn apply_supplier_record(signals: &mut Vec<Signal>, record: Option<&SupplierRecord>) {
    let Some(r) = record else {
        return;
    };
    let platform = r.platform.as_str();
    let years_text = |y: u32| format!("{} {}", y, if y == 1 { "year" } else { "years" });

    if let Some(s) = signals
        .iter_mut()
        .find(|s| s.label == "Platform verification" && s.value == "Unverified")
    {
        let membership = match (&r.member_label, r.years_on_platform) {
            (Some(label), Some(y)) => format!(
                " It has also been a paying {} on {} for {}.",
                label,
                platform,
                years_text(y)
            ),
            (Some(label), None) => format!(" It is also a paying {} on {}.", label, platform),
            _ => String::new(),
        };
        if r.checked_by_platform {
            s.value = format!("Checked by {}", platform);
            s.signal_type = "good".to_string();
            s.sub = format!(
                "This company does not have {p}'s Verified badge, but {p} has checked the company itself (an on-site check or a third-party assessment).{m}",
                p = platform,
                m = membership
            );
        } else if let Some(label) = &r.member_label {
            s.value = "Paid membership".to_string();
            s.signal_type = "info".to_string();
            let since = r
                .years_on_platform
                .map(|y| format!(" for {}", years_text(y)))
                .unwrap_or_default();
            s.sub = format!(
                "This company is a paying {label} on {p}{since}. That is a paid membership, not a check on the company, so it counts neither for nor against it. It does not have {p}'s Verified badge.",
                label = label,
                p = platform,
                since = since
            );
        }
    }

    if let Some(y) = r.years_on_platform.filter(|y| *y >= 2) {
        if let Some(s) = signals
            .iter_mut()
            .find(|s| s.label == "Account age" && s.value == "Not provided")
        {
            let claim = claim_sentence(&s.sub);
            s.value = years_text(y);
            s.signal_type = "info".to_string();
            s.sub = format!(
                "This company does not show its founding year, but its account has been on {p} for {y}. That is how long it has sold on {p}, not how old the company is - ask the supplier for its business licence to see the founding year.{claim}",
                p = platform,
                y = years_text(y),
                claim = claim
            );
        }
    }

    // No founding year and a new account (under 2 years, so the card is
    // still the "Not provided" warning): say when it joined, so the
    // buyer knows the platform has no record of it before that.
    if let Some(joined) = r.joined_platform_year {
        if let Some(s) = signals
            .iter_mut()
            .find(|s| s.label == "Account age" && s.value == "Not provided")
        {
            let note = format!(
                "This supplier joined {p} only in {joined}, so {p} has no record of it before that.",
                p = platform,
                joined = joined
            );
            s.sub = match s.sub.find(ASK_SUPPLIER) {
                Some(at) => format!("{}{} {}", &s.sub[..at], note, &s.sub[at..]),
                None => format!("{} {}", s.sub.trim(), note),
            };
        }
    }

    // The company says it is much older than its account here (B2Brazil:
    // "Established 2015" but "Since 2024"). Not a warning - many real
    // companies join late - but the buyer should know the platform has
    // no record of the years before.
    if let (Some(joined), Some(on_platform)) = (r.joined_platform_year, r.years_on_platform) {
        if let Some(s) = signals.iter_mut().find(|s| s.label == "Account age") {
            let company_years = s
                .value
                .strip_prefix("About ")
                .and_then(|v| v.split_whitespace().next())
                .and_then(|n| n.parse::<u32>().ok());
            if company_years.is_some_and(|y| y >= on_platform + 3) {
                s.sub = format!(
                    "{} It joined {p} only in {joined}, so {p} has no record of the years before that.",
                    s.sub.trim(),
                    p = platform,
                    joined = joined
                );
            }
        }
    }

    if let Some(track) = track_record_signal(r) {
        signals.push(track);
    }
}

/// "Product range" card values. The card is only added when the
/// company offers a product that is common bait in fake commodity
/// deals, so ordinary listings do not get it.
/// - "Commodity scam pattern" (caution): two or more different bait
///   products, or one bait product from a company that says it sells
///   "all kinds of products". risk_factors.rs makes this Serious.
/// - "Often used in scams" (info): one bait product only. Real sellers
///   of it exist, so it only adds a note.
pub const COMMODITY_SCAM_PATTERN: &str = "Commodity scam pattern";
pub const SCAM_BAIT_PRODUCT: &str = "Often used in scams";

/// Products that are the classic bait in fake commodity deals (the
/// buyer pays fees, a deposit or "documents" and nothing ships), as
/// (text to find, name to show). Lower case.
const BAIT_PRODUCTS: &[(&str, &str)] = &[
    ("icumsa", "ICUMSA 45 sugar"),
    ("urea 46", "Urea 46 fertilizer"),
    ("urea46", "Urea 46 fertilizer"),
    ("urea n46", "Urea 46 fertilizer"),
    ("en590", "EN590 diesel"),
    ("en 590", "EN590 diesel"),
    ("d2 diesel", "D2 diesel"),
    ("d2 gas oil", "D2 diesel"),
    ("d6 fuel", "D6 fuel oil"),
    ("d6 virgin", "D6 fuel oil"),
    ("jp54", "JP54 jet fuel"),
    ("jp 54", "JP54 jet fuel"),
    ("jp-54", "JP54 jet fuel"),
    ("jet a1", "Jet A-1 fuel"),
    ("jet a-1", "Jet A-1 fuel"),
    ("mazut", "mazut fuel oil"),
    ("chicken paws", "chicken paws"),
    ("chicken feet", "chicken paws"),
    ("copper cathode", "copper cathodes"),
    ("gold dust", "gold"),
    ("gold bar", "gold"),
    ("gold nugget", "gold"),
];

/// How a front company describes itself: it sells anything at all.
const CATCH_ALL_PHRASES: &[&str] = &[
    "all kinds of products",
    "all kinds of commodities",
    "all kinds of goods",
    "all types of products",
    "all types of commodities",
    "you name it",
    "any product you need",
];

/// Words in a certificate image's link that show it is a picture
/// downloaded from a free image or clipart site, not a scan of a real
/// certificate. Lower case.
const COPIED_IMAGE_MARKERS: &[&str] = &[
    "png-transparent",
    "pngtree",
    "pngwing",
    "pngegg",
    "pngitem",
    "kisspng",
    "freepik",
    "clipart",
    "clip-art",
    "shutterstock",
    "istockphoto",
    "dreamstime",
    "depositphotos",
    "123rf",
    "vecteezy",
    "stock-photo",
    "stock-vector",
];

/// ISO versions that were replaced long ago, so a certificate for them
/// can no longer be valid, as (text in the link, name to show).
const OUTDATED_ISO: &[(&str, &str)] = &[
    ("90012000", "ISO 9001:2000"),
    ("9001-2000", "ISO 9001:2000"),
    ("9001_2000", "ISO 9001:2000"),
    ("9001:2000", "ISO 9001:2000"),
    ("90012008", "ISO 9001:2008"),
    ("9001-2008", "ISO 9001:2008"),
    ("9001_2008", "ISO 9001:2008"),
    ("9001:2008", "ISO 9001:2008"),
    ("140012004", "ISO 14001:2004"),
    ("14001-2004", "ISO 14001:2004"),
    ("14001_2004", "ISO 14001:2004"),
    ("14001:2004", "ISO 14001:2004"),
];

pub const CERTIFICATES_COPIED: &str = "Look copied";
pub const CERTIFICATES_OUTDATED: &str = "Out of date";

/// Adds the cards that come from what the company lists about itself
/// (see SupplierRecord): "Product range" when it offers scam-bait
/// products, "Certificates" when its certificate images look copied or
/// name an ISO version that no longer exists. Nothing is added when
/// there is nothing to warn about.
pub fn apply_supplier_claims(
    signals: &mut Vec<Signal>,
    record: Option<&SupplierRecord>,
    supplier: &B2bSupplierProfile,
    listing: &B2bListingProfile,
) {
    if let Some(card) = product_range_signal(record, supplier, listing) {
        signals.push(card);
    }
    if let Some(card) = record.and_then(certificates_signal) {
        signals.push(card);
    }
}

fn product_range_signal(
    record: Option<&SupplierRecord>,
    supplier: &B2bSupplierProfile,
    listing: &B2bListingProfile,
) -> Option<Signal> {
    let mut texts: Vec<&str> = Vec::new();
    if let Some(r) = record {
        texts.extend(r.products_offered.iter().map(String::as_str));
    }
    texts.extend(listing.title.as_deref());
    texts.extend(listing.description.as_deref());
    texts.extend(supplier.company_description.as_deref());
    let all = texts.join("\n").to_lowercase();

    let mut bait: Vec<&str> = Vec::new();
    for (needle, name) in BAIT_PRODUCTS {
        if all.contains(needle) && !bait.contains(name) {
            bait.push(name);
        }
    }
    if bait.is_empty() {
        return None;
    }
    let catch_all = CATCH_ALL_PHRASES.iter().any(|p| all.contains(p));
    let name = supplier.company_name.as_deref().unwrap_or("This company");
    let items = join_names(&bait);
    let small = small_company_note(supplier);

    let (value, signal_type, sub) = if bait.len() >= 2 || catch_all {
        let sells_all = if catch_all {
            " and says it sells all kinds of products"
        } else {
            ""
        };
        (
            COMMODITY_SCAM_PATTERN,
            "caution",
            format!(
                "{name} offers {items}{sells_all}. These are some of the most common products in fake commodity deals: the buyer is asked to pay fees, a deposit or for documents first, and the goods never ship.{small} Never pay anything before the goods are inspected by a company you choose (such as SGS), and pay only by Letter of Credit."
            ),
        )
    } else {
        (
            SCAM_BAIT_PRODUCT,
            "info",
            format!(
                "{name} offers {items}. This product is often used in fake commodity deals, although real sellers exist.{small} Do not pay any fees or deposits before the goods are inspected by a company you choose (such as SGS)."
            ),
        )
    };
    Some(Signal {
        label: "Product range".to_string(),
        sub,
        value: value.to_string(),
        signal_type: signal_type.to_string(),
        category: "listing".to_string(),
        check_type: "pattern".to_string(),
    })
}

/// " The company also says it has 0-10 employees and yearly sales of
/// US$ 0 - 100K, which is very small for trading goods like these." -
/// or "" when the company does not look small.
fn small_company_note(supplier: &B2bSupplierProfile) -> String {
    let squash = |v: &str| v.to_lowercase().replace(' ', "");
    let small_staff = supplier
        .employee_count
        .as_deref()
        .filter(|e| ["0-10", "1-10", "0-5", "1-5"].contains(&squash(e).as_str()));
    let small_sales = supplier.sales_revenue.as_deref().filter(|v| {
        let v = squash(v);
        v.starts_with("0-") || v.starts_with("below") || v.starts_with("lessthan")
    });
    match (small_staff, small_sales) {
        (Some(e), Some(v)) => format!(
            " The company also says it has {} employees and yearly sales of US$ {}, which is very small for trading goods like these.",
            e, v
        ),
        (Some(e), None) => format!(
            " The company also says it has only {} employees, which is very small for trading goods like these.",
            e
        ),
        (None, Some(v)) => format!(
            " The company also says its yearly sales are US$ {}, which is very small for trading goods like these.",
            v
        ),
        (None, None) => String::new(),
    }
}

fn certificates_signal(record: &SupplierRecord) -> Option<Signal> {
    let total = record.certificate_images.len();
    let mut copied: Vec<String> = Vec::new();
    let mut outdated: Vec<&str> = Vec::new();
    for link in &record.certificate_images {
        let file = link.rsplit('/').next().unwrap_or(link).to_string();
        let lower = file.to_lowercase();
        if COPIED_IMAGE_MARKERS.iter().any(|m| lower.contains(m)) {
            copied.push(file.chars().take(60).collect());
        }
        for (needle, name) in OUTDATED_ISO {
            if lower.contains(needle) && !outdated.contains(name) {
                outdated.push(name);
            }
        }
    }
    if copied.is_empty() && outdated.is_empty() {
        return None;
    }
    let mut parts: Vec<String> = Vec::new();
    if !copied.is_empty() {
        parts.push(format!(
            "{} of {} certificate {} {} named like a picture downloaded from a free image website (\"{}\"), not a scan of a real certificate.",
            copied.len(),
            total,
            if total == 1 { "image" } else { "images" },
            if copied.len() == 1 { "is" } else { "are" },
            copied[0]
        ));
    }
    if !outdated.is_empty() {
        parts.push(format!(
            "A certificate names {}, a version that was replaced years ago, so a certificate for it can no longer be valid.",
            join_names(&outdated)
        ));
    }
    parts.push(
        "Ask for each certificate's number and check it directly with the body that issued it."
            .to_string(),
    );
    Some(Signal {
        label: "Certificates".to_string(),
        sub: parts.join(" "),
        value: if copied.is_empty() {
            CERTIFICATES_OUTDATED
        } else {
            CERTIFICATES_COPIED
        }
        .to_string(),
        signal_type: "caution".to_string(),
        category: "company".to_string(),
        check_type: "consistency".to_string(),
    })
}

/// Value of the price card when the listing shows no price at all.
pub const PRICE_NOT_LISTED: &str = "Not listed";

/// When a listing shows no price, the price card cannot be "Normal" -
/// there was nothing to compare. It then reads "Not listed" (info).
/// Directory platforms that never show prices are left alone, and a
/// price Claude flagged stays flagged.
pub fn apply_missing_price_note(signals: &mut [Signal], listing: &B2bListingProfile) {
    // Prices shown only to signed-in buyers: there was no price to
    // judge, whatever Claude said, so the card says so.
    if standards::b2b().platform_has(PRICES_FOR_SIGNED_IN, &listing.source_platform)
        && listing.unit_price.is_none()
        && listing.fob_price.is_none()
    {
        for card in signals.iter_mut().filter(|s| s.label == "Price analysis") {
            card.value = PRICE_HIDDEN.to_string();
            card.signal_type = "info".to_string();
            card.sub = "Wholesale Central shows prices only to signed-in buyers, so Safely could not check the price. Sign in to Wholesale Central to see it, and compare it with other suppliers before you order.".to_string();
        }
        return;
    }
    if standards::b2b().platform_has(NO_ORDER_DETAILS, &listing.source_platform)
        || listing.unit_price.is_some()
        || listing.fob_price.is_some()
    {
        return;
    }
    if let Some(card) = signals
        .iter_mut()
        .find(|s| s.label == "Price analysis" && s.value.eq_ignore_ascii_case("normal"))
    {
        card.value = PRICE_NOT_LISTED.to_string();
        card.signal_type = "info".to_string();
        card.sub = "No price is shown on this listing, so it could not be compared with the market. That is common in B2B trade - ask the supplier for a written quote before ordering.".to_string();
    }
}

/// Value of the photo card when the listing has no product photos.
pub const PHOTOS_NOT_PROVIDED: &str = "Not provided";

/// The listing has no product photos at all: Claude answers "not
/// verified", which reads (and counts, together with a vague listing)
/// as if photos were checked and could not be trusted. There was
/// nothing to check, so the card says "Not provided" instead.
pub fn apply_no_photos_note(signals: &mut [Signal], listing: &B2bListingProfile) {
    if !listing.image_urls.is_empty() {
        return;
    }
    if let Some(card) = signals
        .iter_mut()
        .find(|s| s.label == "Image authenticity" && s.value.eq_ignore_ascii_case("not verified"))
    {
        card.value = PHOTOS_NOT_PROVIDED.to_string();
        card.signal_type = "info".to_string();
        card.sub = "This listing has no product photos, so there was nothing to check. Ask the supplier for real photos or a video of the product.".to_string();
    }
}

/// Value of the website card when the company's own website was not on
/// the listing but turned up in the web search (social presence check).
pub const POSSIBLE_WEBSITE: &str = "Possible website found";

/// Endings of a company name that never appear in its web address
/// ("Co., Ltd", "Inc"...), lower case.
const NAME_ENDINGS: &[&str] = &[
    "co",
    "company",
    "ltd",
    "limited",
    "inc",
    "incorporated",
    "llc",
    "corp",
    "corporation",
    "gmbh",
    "ag",
    "kg",
    "pvt",
    "private",
    "plc",
    "sa",
    "sas",
    "srl",
    "spa",
    "bv",
    "nv",
    "ltda",
    "eireli",
    "me",
    "epp",
    "sdn",
    "bhd",
    "pte",
    "jsc",
    "the",
    "and",
    "of",
];

/// The main part of a web address: "https://www.goldensteelmill.com/about-us"
/// -> "goldensteelmill"; "shop.example.com.pk" -> "example". Sub-sites
/// of other sites ("goldensteel.tradeindia.com" -> "tradeindia") never
/// count as the company's own.
fn site_name(url: &str) -> Option<String> {
    let after_scheme = url.split("://").nth(1).unwrap_or(url);
    let host = after_scheme
        .split(['/', '?', '#', ':'])
        .next()?
        .trim()
        .to_lowercase();
    let parts: Vec<&str> = host.split('.').filter(|p| !p.is_empty()).collect();
    if parts.len() < 2 {
        return None;
    }
    let last = parts[parts.len() - 1];
    let second = parts[parts.len() - 2];
    // "example.com.pk", "example.co.uk": the name is one step further left.
    let two_part_ending =
        last.len() == 2 && ["com", "co", "net", "org", "gov", "edu", "ac"].contains(&second);
    let name = if two_part_ending {
        parts.get(parts.len().checked_sub(3)?)?
    } else {
        &second
    };
    Some(name.to_string())
}

/// "goldensteelmill.com" for "https://www.goldensteelmill.com/about-us".
fn site_root(url: &str) -> Option<String> {
    let after_scheme = url.split("://").nth(1).unwrap_or(url);
    let host = after_scheme
        .split(['/', '?', '#'])
        .next()?
        .trim()
        .to_lowercase();
    let host = host.strip_prefix("www.").unwrap_or(&host).to_string();
    (!host.is_empty()).then_some(host)
}

/// True when every word of the company name is in the site's name:
/// "Golden Steel Mills" matches "goldensteelmill" ("mills" may lose its
/// "s"), but not "goldensteel" - that could be a different company.
fn site_matches_company(site: &str, company_name: &str) -> bool {
    let words: Vec<String> = company_name
        .to_lowercase()
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty() && !NAME_ENDINGS.contains(w))
        .map(str::to_string)
        .collect();
    if words.is_empty() || words.concat().len() < 4 {
        return false;
    }
    words.iter().all(|w| {
        site.contains(w.as_str())
            || (w.len() > 4 && w.ends_with('s') && site.contains(&w[..w.len() - 1]))
    })
}

/// Words of spam pages (casino, betting, adult, pills) in several
/// languages. A company's real site never hosts these; an old or
/// abandoned company address that now shows them belongs to someone
/// else.
const SPAM_WORDS: &[&str] = &[
    "casino",
    "kazino",
    "καζίνο",
    "καζινο",
    "kasino",
    "cassino",
    "казино",
    "betting",
    "bet365",
    "slot",
    "slots",
    "poker",
    "jackpot",
    "porn",
    "xxx",
    "escort",
    "viagra",
    "cialis",
    "payday",
];

/// "%CF%86%CF%81" -> "φρ": the readable form of a web address, so the
/// words in it can be checked.
fn decode_percent(text: &str) -> String {
    fn hex(b: u8) -> Option<u8> {
        (b as char).to_digit(16).map(|d| d as u8)
    }
    let bytes = text.as_bytes();
    let mut out: Vec<u8> = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(h), Some(l)) = (hex(bytes[i + 1]), hex(bytes[i + 2])) {
                out.push(h * 16 + l);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// True when a search result (its title or its address) is a spam page.
fn is_spam_result(url: &str, title: &str) -> bool {
    let text = format!("{} {}", decode_percent(url), title).to_lowercase();
    text.split(|c: char| !c.is_alphanumeric())
        .any(|word| SPAM_WORDS.contains(&word))
}

/// When the listing showed no website but the web search found a site
/// whose address is the company's own name (e.g. "goldensteelmill.com"
/// for Golden Steel Mills), the website card shows it as a possible
/// website. Information only - it came from a search, not from the
/// supplier - so it never changes the score. A website the listing
/// already showed is never replaced. A site that shows spam pages
/// anywhere (e.g. a Greek casino page on hymtextile.com) is an old or
/// taken-over address, not the company's site, and is never shown.
/// `found_links` are the search results as (address, title).
pub fn apply_found_website(
    signals: &mut [Signal],
    company_name: Option<&str>,
    found_links: &[(&str, &str)],
) {
    let Some(name) = company_name.filter(|n| !n.trim().is_empty()) else {
        return;
    };
    let Some(card) = signals
        .iter_mut()
        .find(|s| s.label == "Seller website check" && s.value == "No website found")
    else {
        return;
    };
    let spam_sites: Vec<String> = found_links
        .iter()
        .filter(|(url, title)| is_spam_result(url, title))
        .filter_map(|(url, _)| site_root(url))
        .collect();
    let Some(root) = found_links
        .iter()
        .filter(|(url, _)| site_name(url).is_some_and(|site| site_matches_company(&site, name)))
        .filter_map(|(url, _)| site_root(url))
        .find(|root| !spam_sites.contains(root))
    else {
        return;
    };
    card.value = POSSIBLE_WEBSITE.to_string();
    card.signal_type = "info".to_string();
    card.sub = format!(
        "The listing shows no website, but a web search found {root}, whose address matches this company's name. It was not given by the supplier, so check that it really belongs to them before trusting it."
    );
}

/// When the platform itself shows the supplier is real - a good
/// "Seller track record" (orders and reviews on the platform) or a
/// company check by the platform ("Checked by Alibaba", "Verified") -
/// finding no social media pages is normal for a small factory and only
/// information, not a warning. Without that proof it stays a warning.
pub fn soften_no_presence(signals: &mut [Signal]) {
    let proven = signals.iter().any(|s| {
        s.signal_type == "good"
            && (s.label == "Seller track record"
                || (s.label == "Platform verification"
                    && (s.value == "Verified" || s.value.starts_with("Checked by"))))
    });
    if !proven {
        return;
    }
    if let Some(card) = signals.iter_mut().find(|s| {
        s.label == "Social presence check"
            && s.value == "No presence found"
            && s.signal_type == "caution"
    }) {
        card.signal_type = "info".to_string();
        card.sub = "This company was not found on Facebook, LinkedIn, Instagram, TikTok, Reddit, Trustpilot or review sites. Many small factories have no social media pages, and the platform's own record above already shows this supplier is active, so this is not counted as a warning.".to_string();
    }
}

/// Below this average rating (with enough reviews to mean something),
/// the track record is a warning.
const LOW_RATING: f64 = 3.5;
const MIN_REVIEWS_FOR_RATING: u64 = 5;

/// The "Seller track record" card from the platform's own figures.
/// None when the platform shows no order count.
fn track_record_signal(r: &SupplierRecord) -> Option<Signal> {
    let orders = r.orders_6_months?;
    let platform = r.platform.as_str();

    let mut facts = vec![format!(
        "{} {} paid through {} in the last 6 months{}",
        orders,
        if orders == 1 { "order" } else { "orders" },
        platform,
        r.order_value_6_months
            .as_deref()
            .map(|v| format!(" (US$ {})", v))
            .unwrap_or_default()
    )];
    if let Some(rating) = r.rating {
        facts.push(match r.review_count {
            Some(n) => format!(
                "a rating of {:.1} out of 5 from {} {}",
                rating,
                n,
                if n == 1 { "review" } else { "reviews" }
            ),
            None => format!("a rating of {:.1} out of 5", rating),
        });
    }
    if let Some(on_time) = &r.on_time_rate {
        facts.push(format!("{} on-time dispatch", on_time));
    }
    if let Some(reorder) = &r.reorder_rate {
        facts.push(format!("{} of buyers order again", reorder));
    }
    let listed = match facts.len() {
        1 => facts[0].clone(),
        n => format!("{} and {}", facts[..n - 1].join(", "), facts[n - 1]),
    };
    let source = format!(
        "These are {p}'s own figures for orders paid through {p}.",
        p = platform
    );

    let low_rating = r.rating.map_or(false, |x| x < LOW_RATING)
        && r.review_count.unwrap_or(0) >= MIN_REVIEWS_FOR_RATING;

    let (value, signal_type, sub) = if low_rating {
        (
            format!(
                "{} orders, {:.1} rating",
                orders,
                r.rating.unwrap_or_default()
            ),
            "caution",
            format!(
                "Buyers rate this supplier low. {} shows {}. {} Read the reviews before ordering.",
                platform, listed, source
            ),
        )
    } else if orders == 0 {
        (
            "No recent orders".to_string(),
            "info",
            format!(
                "{} shows {}. {} No recent orders is common for new or mostly offline suppliers, but it means there is less proof that this supplier delivers.",
                platform, listed, source
            ),
        )
    } else {
        (
            match r.rating {
                Some(x) => format!("{} orders, {:.1} rating", orders, x),
                None => format!("{} orders", orders),
            },
            "good",
            format!("{} shows {}. {}", platform, listed, source),
        )
    };

    Some(Signal {
        label: "Seller track record".to_string(),
        sub,
        value,
        signal_type: signal_type.to_string(),
        category: "reputation".to_string(),
        check_type: "anomaly".to_string(),
    })
}

/// "Founded this year", "About 1 year", "About 11 years".
pub fn company_age_from_year(age_years: i32) -> String {
    match age_years {
        i32::MIN..=0 => "Founded this year".to_string(),
        1 => "About 1 year".to_string(),
        n => format!("About {} years", n),
    }
}

/// Checks whether the company has genuinely filled in transparency
/// fields (employee count, sales revenue, export percentage). Missing
/// these isn't inherently suspicious - many legitimate businesses
/// leave them blank for privacy - so this stays a mild, informational
/// signal, not a harsh one.
pub fn build_b2b_transparency_signal(supplier: &B2bSupplierProfile) -> Signal {
    let fields: [(&str, bool); 3] = [
        ("Employee count", supplier.employee_count.is_some()),
        ("Sales revenue", supplier.sales_revenue.is_some()),
        ("Export percentage", supplier.export_percentage.is_some()),
    ];
    let filled_count = fields.iter().filter(|(_, present)| *present).count();

    // Kompass never shows sales or export figures, and shows the
    // employee count only to its paying members. Wholesale Central has
    // no place for any of the three. "0 of 3" there says nothing about
    // the supplier, so it reads like the listing card.
    if filled_count == 0
        && standards::b2b().platform_has(HIDDEN_COMPANY_FIGURES, &supplier.source_platform)
    {
        let sub = if supplier.source_platform == "kompass" {
            "This platform does not show sales or export figures, and shows the employee count only to its paying members, so this is not counted against the supplier."
        } else {
            "This platform does not show employee, sales or export figures for any supplier, so this is not counted against the supplier."
        };
        return Signal {
            label: "Company profile completeness".to_string(),
            sub: sub.to_string(),
            value: "Not shown on this platform".to_string(),
            signal_type: "info".to_string(),
            category: "company".to_string(),
            check_type: "existence".to_string(),
        };
    }

    let signal_type = if filled_count >= 2 { "good" } else { "info" };

    let checklist = fields
        .iter()
        .map(|(name, present)| format!("{}|{}", name, present))
        .collect::<Vec<_>>()
        .join(";");

    Signal {
        label: "Company profile completeness".to_string(),
        sub: format!(
            "{} of 3 transparency fields (employees, sales volume, export percentage) are filled in.###CHECKLIST###{}",
            filled_count, checklist
        ),
        value: format!("{}/3 fields provided", filled_count),
        signal_type: signal_type.to_string(),
        category: "company".to_string(),
        check_type: "existence".to_string(),
    }
}

/// Value of the price card on the "prices_for_signed_in" platforms
/// (backend/standards/b2b.json).
pub const PRICE_HIDDEN: &str = "Not shown on this platform";

/// Value of the product cards when the supplier's own page was scanned.
pub const OPEN_A_PRODUCT: &str = "Open a product to check this";

/// True when the scanned page was a supplier's own page with many
/// products (see "supplier_page_scans" in b2b.json), not one product.
pub fn is_supplier_page_scan(listing: &B2bListingProfile) -> bool {
    standards::b2b().platform_has(SUPPLIER_PAGE_SCANS, &listing.source_platform)
        && listing.title.is_none()
}

/// On a supplier's own page there is no single product, so the product
/// cards (listing detail, photos) cannot be checked. They say so, and
/// do not count as warnings. Every other scan is left alone.
pub fn apply_supplier_page_note(signals: &mut [Signal], listing: &B2bListingProfile) {
    if !is_supplier_page_scan(listing) {
        return;
    }
    for card in signals
        .iter_mut()
        .filter(|s| s.label == "Listing detail" || s.label == "Image authenticity")
    {
        card.value = OPEN_A_PRODUCT.to_string();
        card.signal_type = "info".to_string();
        card.sub = "This is the supplier's own page, which lists many products, so no single product was checked. Open one of its products and scan it to check the product too.".to_string();
    }
    // No single price either (Made-in-China). Wholesale Central's card,
    // which explains its hidden prices, is left as it is.
    if listing.unit_price.is_none()
        && listing.fob_price.is_none()
        && !standards::b2b().platform_has(PRICES_FOR_SIGNED_IN, &listing.source_platform)
    {
        for card in signals.iter_mut().filter(|s| s.label == "Price analysis") {
            card.value = OPEN_A_PRODUCT.to_string();
            card.signal_type = "info".to_string();
            card.sub = "This is the supplier's own page, which lists many products, so no single price was checked. Open one of its products and scan it to check the price too.".to_string();
        }
    }
}

/// Checks how many of the real, listing-specific fields (price, MOQ,
/// Incoterms, etc.) were genuinely filled in versus left as "Not
/// informed." Incomplete listings are common in B2B and not
/// inherently suspicious, so this stays a mild pattern check, not a
/// harsh red flag.
/// How many of the 9 listing details make the listing card "good".
const LISTING_FIELDS_FOR_GOOD: usize = 5;

pub fn build_b2b_listing_completeness_signal(listing: &B2bListingProfile) -> Signal {
    let fields: [(&str, &Option<String>); 9] = [
        ("Unit price", &listing.unit_price),
        ("FOB price", &listing.fob_price),
        ("Minimum order quantity", &listing.minimum_order_quantity),
        ("Payment type", &listing.payment_type),
        ("Preferred port", &listing.preferred_port),
        ("Production capacity", &listing.production_capacity),
        ("Delivery timeframe", &listing.delivery_timeframe),
        ("Incoterms", &listing.incoterms),
        ("Packaging details", &listing.packaging_details),
    ];
    let filled_count = fields.iter().filter(|(_, f)| f.is_some()).count();
    let total = fields.len();

    // A seller can't be marked down for details the platform has no
    // place for. Directory platforms (see "no_order_details" in b2b.json)
    // never show price, MOQ, Incoterms etc., so on them an empty
    // listing is normal and stays information only.
    if standards::b2b().platform_has(NO_ORDER_DETAILS, &listing.source_platform) {
        let sub = if listing.source_platform == "wholesalecentral" {
            "Wholesale Central does not show Incoterms, ports, delivery or packaging details for any supplier, and shows prices only to signed-in buyers, so this is not counted against the supplier."
        } else {
            "This platform is a supplier directory and does not show price, minimum order or delivery details for any supplier, so this is not counted against them."
        };
        return Signal {
            label: "Listing completeness".to_string(),
            sub: sub.to_string(),
            value: "Not shown on this platform".to_string(),
            signal_type: "info".to_string(),
            category: "listing".to_string(),
            check_type: "pattern".to_string(),
        };
    }

    // The supplier's own page (Made-in-China): no single listing, so
    // there are no listing details to count.
    if is_supplier_page_scan(listing) {
        return Signal {
            label: "Listing completeness".to_string(),
            sub: "This is the supplier's own page, which lists many products, so no single listing was checked. Open one of its products and scan it to check its price, minimum order and delivery details.".to_string(),
            value: OPEN_A_PRODUCT.to_string(),
            signal_type: "info".to_string(),
            category: "listing".to_string(),
            check_type: "pattern".to_string(),
        };
    }

    // Nothing filled in is a warning; most of it filled in (5 of 9 or
    // more) is good, the same idea as the company profile card (2 of 3);
    // anything in between is information only.
    let signal_type = if filled_count == 0 {
        "caution"
    } else if filled_count >= LISTING_FIELDS_FOR_GOOD {
        "good"
    } else {
        "info"
    };

    // Real, delimited checklist the frontend parses to build the
    // dropdown - "Field Name|true" or "Field Name|false" per line,
    // same, simple encoding style used elsewhere in this file.
    let checklist = fields
        .iter()
        .map(|(name, value)| format!("{}|{}", name, value.is_some()))
        .collect::<Vec<_>>()
        .join(";");

    Signal {
        label: "Listing completeness".to_string(),
        sub: format!(
            "{} of {} listing details (price, MOQ, Incoterms, etc.) were provided by the supplier.###CHECKLIST###{}",
            filled_count, total, checklist
        ),
        value: format!("{}/{} fields provided", filled_count, total),
        signal_type: signal_type.to_string(),
        category: "listing".to_string(),
        check_type: "pattern".to_string(),
    }
}

fn b2b_finding_to_signal(
    label: &str,
    category: &str,
    check_type: &str,
    finding: &Finding,
) -> Signal {
    Signal {
        label: label.to_string(),
        sub: finding.evidence.clone(),
        value: if finding.found {
            "Confirmed".to_string()
        } else {
            "Not confirmed".to_string()
        },
        signal_type: if finding.found {
            "good".to_string()
        } else {
            "caution".to_string()
        },
        category: category.to_string(),
        check_type: check_type.to_string(),
    }
}

/// B2B's listing card is fed by Claude's listing_specificity finding,
/// whose `found: true` means the listing IS specific (good). Claude
/// only judges whether the description is specific or vague and
/// template-like - it never searches for copies of the listing - so on
/// B2B the card is called "Listing detail" ("Specific" / "Vague"),
/// not "Duplicate listing", which read as "a copy was found".
fn b2b_listing_specificity_signal(finding: &Finding) -> Signal {
    Signal {
        label: "Listing detail".to_string(),
        sub: finding.evidence.clone(),
        value: if finding.found {
            "Specific".to_string()
        } else {
            "Vague".to_string()
        },
        signal_type: if finding.found {
            "good".to_string()
        } else {
            "caution".to_string()
        },
        category: "listing".to_string(),
        check_type: "pattern".to_string(),
    }
}

/// Phrases in the price reasoning that mean the price is far too low.
/// The analysis always runs in English (see handlers/analyze.rs).
const FAR_TOO_LOW: &[&str] = &[
    "extremely low",
    "far below",
    "unrealistically low",
    "implausibly low",
    "suspiciously low",
    "too low to be",
    "below the cost",
];

/// Words that, just before a phrase, turn it around: "not extremely
/// low", "neither suspiciously low nor suspiciously high" (Persy Booths,
/// B2BMap, Nov 6: a plausible price was flipped to "suspiciously low").
const NEGATIONS: &[&str] = &[
    "not", "no", "neither", "nor", "never", "without", "isn't", "wasn't",
];

/// true when the reasoning says the price is far too low, without a
/// negation in the three words right before it.
fn reasoning_says_far_too_low(reasoning: &str) -> bool {
    let lower = reasoning.to_lowercase();
    FAR_TOO_LOW.iter().any(|phrase| {
        lower.match_indices(phrase).any(|(i, _)| {
            let negated = lower[..i]
                .split(|c: char| !(c.is_alphanumeric() || c == '\''))
                .filter(|w| !w.is_empty())
                .rev()
                .take(3)
                .any(|w| NEGATIONS.contains(&w) || w.ends_with("n't"));
            !negated
        })
    })
}

/// The "Price analysis" card. A "normal" verdict whose own reasoning
/// says the price is far too low (a US$70 laptop with a new Core i7)
/// becomes "suspiciously low": the verdict and its explanation must
/// agree.
fn price_signal(price: &PriceAssessment) -> Signal {
    let verdict = if price.verdict == "normal" && reasoning_says_far_too_low(&price.reasoning) {
        "suspiciously low".to_string()
    } else {
        price.verdict.clone()
    };
    Signal {
        label: "Price analysis".to_string(),
        sub: price.reasoning.clone(),
        signal_type: if verdict == "normal" {
            "good".to_string()
        } else {
            "caution".to_string()
        },
        value: verdict,
        category: "listing".to_string(),
        check_type: "anomaly".to_string(),
    }
}

pub fn build_b2b_claude_signals(analysis: &B2bClaudeAnalysis) -> Vec<Signal> {
    let mut signals = vec![
        b2b_finding_to_signal(
            "Overall legitimacy check",
            "company",
            "existence",
            &analysis.business_legitimacy,
        ),
        b2b_finding_to_signal(
            "Registration consistency",
            "company",
            "consistency",
            &analysis.registration_consistency,
        ),
        b2b_listing_specificity_signal(&analysis.listing_specificity),
        price_signal(&analysis.pricing_transparency),
        b2b_finding_to_signal(
            "Contact info",
            "identity",
            "existence",
            &analysis.contact_verifiability,
        ),
        finding_to_signal(
            "Urgency language",
            &analysis.urgency_language.evidence,
            &analysis.urgency_language,
            "communication",
            "pattern",
        ),
        b2b_payment_signal(
            &analysis.advance_payment_request,
            &analysis.untraceable_payment_method,
        ),
        image_authenticity_signal(&analysis.image_authenticity),
    ];
    if let Some(regulated) =
        b2b_regulated_product_signal(&analysis.regulated_product, &analysis.maker_claim_mismatch)
    {
        signals.push(regulated);
    }
    signals.push(b2b_off_platform_signal(&analysis.off_platform_request));
    signals
}

/// "Deal off the platform" card, on every scan (Dec 10). A warning
/// (yellow) when the supplier's own text pushes the buyer to leave the
/// platform (WhatsApp / WeChat / email for a better price, pay directly,
/// no Trade Assurance); otherwise a good card, "None found".
pub const OFF_PLATFORM_LABEL: &str = "Deal off the platform";
pub const OFF_PLATFORM_VALUE: &str = "Asks to leave the platform";
pub const OFF_PLATFORM_NONE: &str = "None found";

fn b2b_off_platform_signal(finding: &Finding) -> Signal {
    let (value, kind, sub) = if finding.found {
        (
            OFF_PLATFORM_VALUE,
            "caution",
            finding.evidence.trim().to_string(),
        )
    } else {
        (
            OFF_PLATFORM_NONE,
            "good",
            "The listing and company description do not ask you to move to WhatsApp, email or another chat, or to pay outside the platform.".to_string(),
        )
    };
    Signal {
        label: OFF_PLATFORM_LABEL.to_string(),
        sub,
        value: value.to_string(),
        signal_type: kind.to_string(),
        category: "communication".to_string(),
        check_type: "pattern".to_string(),
    }
}

/// "Regulated product" card - shown ONLY when the product needs a
/// licence or prescription (botox, fillers, prescription medicines...).
/// Ordinary listings do not get this card, so their signal count does
/// not change.
/// - "Licence needed": regulated product. Worth noting.
/// - "Licence needed, not the maker": regulated product AND the seller
///   calls itself the manufacturer of another company's brand.
///   risk_factors.rs turns this into a combined flag (Pattern match).
pub const REGULATED_PRODUCT: &str = "Licence needed";
pub const REGULATED_NOT_MAKER: &str = "Licence needed, not the maker";

fn b2b_regulated_product_signal(regulated: &Finding, maker_mismatch: &Finding) -> Option<Signal> {
    if !regulated.found {
        return None;
    }
    let (value, sub) = if maker_mismatch.found {
        (
            REGULATED_NOT_MAKER,
            format!(
                "{} {}",
                regulated.evidence.trim(),
                maker_mismatch.evidence.trim()
            )
            .trim()
            .to_string(),
        )
    } else {
        (REGULATED_PRODUCT, regulated.evidence.trim().to_string())
    };
    Some(Signal {
        label: "Regulated product".to_string(),
        sub,
        value: value.to_string(),
        signal_type: "caution".to_string(),
        category: "listing".to_string(),
        check_type: "pattern".to_string(),
    })
}

/// B2B payment card. Two different problems get two different values,
/// because they are not equally dangerous:
/// - "Untraceable payment": Western Union, MoneyGram, crypto, gift
///   cards or a personal account - money that cannot be got back.
///   risk_factors.rs treats this as Serious.
/// - "Full prepayment": 100% before shipment by a normal method (bank
///   transfer). A real risk but common - Worth noting, or a combined
///   flag (Pattern match) when the company is brand new.
/// Both are "caution"; "None found" is good.
pub const UNTRACEABLE_PAYMENT: &str = "Untraceable payment";
pub const FULL_PREPAYMENT: &str = "Full prepayment";

fn b2b_payment_signal(advance: &Finding, untraceable: &Finding) -> Signal {
    let (value, sub, signal_type) = if untraceable.found {
        let mut sub = untraceable.evidence.clone();
        if advance.found && !advance.evidence.trim().is_empty() {
            sub = format!("{} {}", sub, advance.evidence).trim().to_string();
        }
        (UNTRACEABLE_PAYMENT, sub, "caution")
    } else if advance.found {
        (FULL_PREPAYMENT, advance.evidence.clone(), "caution")
    } else {
        ("None found", advance.evidence.clone(), "good")
    };
    Signal {
        label: "Advance payment request".to_string(),
        sub,
        value: value.to_string(),
        signal_type: signal_type.to_string(),
        category: "communication".to_string(),
        check_type: "pattern".to_string(),
    }
}

/// Value of the payment card when a risky way to pay (Western Union,
/// MoneyGram, crypto, gift cards) is listed next to protected ones.
pub const RISKY_OPTION_LISTED: &str = "Risky option listed";

/// Ways to pay that cannot be traced or reversed, as (text to find,
/// name to show). Matched case-insensitively on the listing's payment
/// methods.
const RISKY_METHODS: &[(&str, &str)] = &[
    ("western union", "Western Union"),
    ("moneygram", "MoneyGram"),
    ("money gram", "MoneyGram"),
    ("bitcoin", "cryptocurrency"),
    ("usdt", "cryptocurrency"),
    ("crypto", "cryptocurrency"),
    ("gift card", "gift cards"),
];

/// Ways to pay that protect the buyer or can be traced to a company,
/// as (text to find, name to show).
const PROTECTED_METHODS: &[(&str, &str)] = &[
    ("trade assurance", "Trade Assurance"),
    ("escrow", "escrow"),
    ("paypal", "PayPal"),
    ("credit card", "credit card"),
    ("visa", "credit card"),
    ("mastercard", "credit card"),
    ("l/c", "L/C"),
    ("letter of credit", "L/C"),
    ("d/p", "D/P"),
    ("d/a", "D/A"),
    ("t/t", "bank transfer (T/T)"),
    ("bank", "bank transfer (T/T)"),
    ("wire", "bank transfer (T/T)"),
];

/// Names from `methods` found in `text`, each once, in list order.
fn methods_in(text: &str, methods: &[(&str, &'static str)]) -> Vec<&'static str> {
    let mut found: Vec<&'static str> = Vec::new();
    for (needle, name) in methods {
        if text.contains(needle) && !found.contains(name) {
            found.push(name);
        }
    }
    found
}

/// "A", "A and B", "A, B and C".
fn join_names(names: &[&str]) -> String {
    match names {
        [] => String::new(),
        [one] => one.to_string(),
        [rest @ .., last] => format!("{} and {}", rest.join(", "), last),
    }
}

/// Checks the listing's own payment methods for risky ones, so the
/// buyer is always told about them - not only when Claude flags them.
/// It only changes the payment card when it reads "None found":
/// - a risky method next to protected ones: "Risky option listed",
///   info (no points). The card names the risky method, says why it is
///   dangerous and which protected option to use instead.
/// - risky methods only, nothing protected: "Untraceable payment",
///   caution - the same as when Claude flags it (Serious risk factor).
/// A card Claude already flagged (full prepayment / untraceable) stays
/// as it is.
pub fn apply_risky_payment_note(signals: &mut [Signal], payment_methods: Option<&str>) {
    risky_payment_note(signals, payment_methods);
    apply_full_prepayment_terms(signals, payment_methods);
}

/// "30% deposit" / "30% in advance" / "30% T/T advance".
static DEPOSIT_PART: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"(\d{1,3})\s*%[^%.;\n]{0,40}?\b(?:deposit|advance|upfront|up front|down payment|prepay)",
    )
    .unwrap()
});
/// "70% balance before the shipment" / "100% before delivery".
static BEFORE_SHIPMENT_PART: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"(\d{1,3})\s*%[^%.;\n]{0,40}?\bbefore\s+(?:the\s+)?(?:shipment|shipping|delivery|loading|dispatch)",
    )
    .unwrap()
});

/// Ways to pay where the buyer keeps a hold on the money until the goods
/// are shipped. When one is offered, the AI decides (the buyer can pick
/// it), so the card is left as it is.
const HOLD_METHODS: &[&str] = &[
    "l/c",
    "letter of credit",
    "escrow",
    "trade assurance",
    "d/p",
    "d/a",
];

/// The supplier's own terms that add up to the full price before
/// shipment ("30% deposit, 70% balance before the shipment", "100% in
/// advance"), as written. None when the terms leave part of the price
/// until after shipment.
fn full_prepayment_terms(text: &str) -> Option<String> {
    let lower = text.to_lowercase();
    let percent = |c: &regex::Captures| c[1].parse::<u32>().unwrap_or(0);
    let before = BEFORE_SHIPMENT_PART.captures(&lower);
    let deposit = DEPOSIT_PART.captures(&lower);
    let found = match (&deposit, &before) {
        (Some(d), Some(b)) if d.get(0)?.start() != b.get(0)?.start() => {
            percent(d) + percent(b) == 100
        }
        (Some(only), _) | (None, Some(only)) => percent(only) == 100,
        (None, None) => false,
    };
    if !found {
        return None;
    }
    // The supplier's sentence, as it is shown on the page.
    let start = [&deposit, &before]
        .iter()
        .filter_map(|c| c.as_ref().and_then(|c| c.get(0)).map(|m| m.start()))
        .min()?;
    let end = [&deposit, &before]
        .iter()
        .filter_map(|c| c.as_ref().and_then(|c| c.get(0)).map(|m| m.end()))
        .max()?;
    text.get(start..end).map(|t| t.trim().to_string())
}

/// The AI sometimes reads "30% deposit, 70% balance before the shipment"
/// as normal and sometimes as full prepayment, so the same listing could
/// score differently on two scans. The rule (see claude.rs) is that
/// terms adding up to 100% before shipment are full prepayment, so when
/// the supplier's own terms say so and no way to pay with a hold on the
/// money (L/C, escrow...) is offered, the card always says so.
pub fn apply_full_prepayment_terms(signals: &mut [Signal], payment_methods: Option<&str>) {
    let Some(text) = payment_methods else {
        return;
    };
    let lower = text.to_lowercase();
    if HOLD_METHODS.iter().any(|m| lower.contains(m)) {
        return;
    }
    let Some(terms) = full_prepayment_terms(text) else {
        return;
    };
    let Some(card) = signals
        .iter_mut()
        .find(|s| s.label == "Advance payment request")
    else {
        return;
    };
    if card.value != "None found" {
        return;
    }
    card.value = FULL_PREPAYMENT.to_string();
    card.signal_type = "caution".to_string();
    card.sub = format!(
        "The supplier's terms are \"{terms}\": the full price is paid before the goods are shipped, so you have nothing held back if the goods are wrong. Ask to pay the balance against a copy of the bill of lading (B/L), or use a letter of credit (L/C) or escrow."
    );
}

fn risky_payment_note(signals: &mut [Signal], payment_methods: Option<&str>) {
    let Some(text) = payment_methods else {
        return;
    };
    let text = text.to_lowercase();
    let risky = methods_in(&text, RISKY_METHODS);
    if risky.is_empty() {
        return;
    }
    let Some(card) = signals
        .iter_mut()
        .find(|s| s.label == "Advance payment request")
    else {
        return;
    };
    if card.value != "None found" {
        return;
    }
    let mut protected = methods_in(&text, PROTECTED_METHODS);
    // Platform order protection is the safest choice - recommend only it.
    if let Some(best) = protected
        .iter()
        .find(|m| **m == "Trade Assurance" || **m == "escrow")
        .copied()
    {
        protected = vec![best];
    }
    let risky_names = join_names(&risky);
    let verb = if risky.len() == 1 && !risky_names.ends_with('s') {
        "is"
    } else {
        "are"
    };
    let (value, signal_type, warning) = if protected.is_empty() {
        (
            UNTRACEABLE_PAYMENT,
            "caution",
            format!(
                "The only ways to pay listed are {risky_names}. Money sent this way cannot be traced or got back, and scammers often ask for it. Do not pay this way - ask for a protected payment method first."
            ),
        )
    } else {
        (
            RISKY_OPTION_LISTED,
            "info",
            format!(
                "{risky_names} {verb} listed as a way to pay. Money sent this way cannot be traced or got back, and scammers often ask for it. Avoid it and pay with {} instead.",
                join_names(&protected)
            ),
        )
    };
    card.sub = format!("{} {}", warning, card.sub.trim())
        .trim()
        .to_string();
    card.value = value.to_string();
    card.signal_type = signal_type.to_string();
}

/// Image authenticity card. While image checking
/// is switched off (IMAGE_ANALYSIS_ENABLED in claude.rs), Claude never
/// sees the photos, so "not verified" says nothing about the seller -
/// the card then reads "Not checked" and does not count as a caution.
///
/// With image checking on, "original" is good. "not verified" means
/// Claude could not confirm the photos are the supplier's own - most
/// real suppliers use catalogue photos, so on its own this is only
/// "info" and adds no points. Together with a vague or duplicate
/// listing it still makes a combined flag (see risk_factors.rs).
fn image_authenticity_signal(assessment: &ImageAssessment) -> Signal {
    if !IMAGE_ANALYSIS_ENABLED {
        return Signal {
            label: "Image authenticity".to_string(),
            sub: "Image checking is switched off in Safely for now, so this listing's photos were not reviewed. This does not count against the seller.".to_string(),
            value: "Not checked".to_string(),
            signal_type: "info".to_string(),
            category: "listing".to_string(),
            check_type: "existence".to_string(),
        };
    }
    Signal {
        label: "Image authenticity".to_string(),
        sub: assessment.reasoning.clone(),
        value: assessment.verdict.clone(),
        signal_type: if assessment.verdict == "original" {
            "good".to_string()
        } else {
            "info".to_string()
        },
        category: "listing".to_string(),
        check_type: "existence".to_string(),
    }
}

/// The real, fixed display order: Table 1 (unified signals) always
/// first, then Table 2 (the contact info/verifiability pair, which
/// looks similar but means opposite things per platform), then Table
/// 3 (genuinely platform-specific signals).
fn table_rank(label: &str) -> u8 {
    match label {
        "Domain check" => 0,
        "Price analysis" => 1,
        "Urgency language" => 2,
        // Shown right after Urgency language.
        "Deal off the platform" => 2,
        "Advance payment request" => 3,
        "Account age" => 4,
        // Shown right after Account age.
        "Company age vs size" => 4,
        "Listing detail" => 5,
        // Shown right after Listing detail (same rank, added after it).
        "Regulated product" => 5,
        "Product range" => 5,
        "Image authenticity" => 6,
        "Overall legitimacy check" => 7,
        "Safely history" => 8,
        "Seller website check" => 9,
        "Platform verification" => 10,
        "Contact info" => 11,
        "Seller track record" => 13,
        "Registration consistency" => 14,
        // Shown right after Registration consistency.
        "Certificates" => 14,
        "Company profile completeness" => 15,
        "Listing completeness" => 16,

        _ => 255,
    }
}

pub fn sort_signals_by_table(signals: &mut [Signal]) {
    signals.sort_by_key(|s| table_rank(&s.label));
}

#[cfg(test)]
mod b2b_signal_tests {
    use super::*;

    fn empty_listing(platform: &str) -> B2bListingProfile {
        B2bListingProfile {
            title: None,
            description: None,
            image_urls: Vec::new(),
            unit_price: None,
            fob_price: None,
            minimum_order_quantity: None,
            payment_type: None,
            preferred_port: None,
            reference: None,
            production_capacity: None,
            delivery_timeframe: None,
            incoterms: None,
            packaging_details: None,
            listing_url: "u".to_string(),
            source_platform: platform.to_string(),
        }
    }

    #[test]
    fn empty_listing_is_caution_on_a_marketplace() {
        let s = build_b2b_listing_completeness_signal(&empty_listing("alibaba"));
        assert_eq!(s.signal_type, "caution");
        assert_eq!(s.value, "0/9 fields provided");
    }

    #[test]
    fn mostly_filled_listing_is_good_and_a_few_fields_are_info() {
        let mut l = empty_listing("b2bmap");
        l.unit_price = Some("USD 62500".into());
        l.minimum_order_quantity = Some("1 Sets".into());
        l.payment_type = Some("L/C, T/T".into());
        l.packaging_details = Some("Export packing".into());
        let s = build_b2b_listing_completeness_signal(&l);
        assert_eq!(
            (s.value.as_str(), s.signal_type.as_str()),
            ("4/9 fields provided", "info")
        );
        l.incoterms = Some("FOB, CIF".into());
        let s = build_b2b_listing_completeness_signal(&l);
        assert_eq!(
            (s.value.as_str(), s.signal_type.as_str()),
            ("5/9 fields provided", "good")
        );
    }

    #[test]
    fn empty_listing_is_only_info_on_a_directory_platform() {
        for platform in ["thomasnet", "kompass", "wholesalecentral"] {
            let s = build_b2b_listing_completeness_signal(&empty_listing(platform));
            assert_eq!(s.signal_type, "info");
            assert_eq!(s.value, "Not shown on this platform");
        }
    }

    #[test]
    fn no_photos_means_not_provided_not_not_verified() {
        let card = || Signal {
            label: "Image authenticity".into(),
            sub: "No product images were provided.".into(),
            value: "not verified".into(),
            signal_type: "info".into(),
            category: "listing".into(),
            check_type: "pattern".into(),
        };
        let mut l = empty_listing("thomasnet");
        let mut signals = vec![card()];
        apply_no_photos_note(&mut signals, &l);
        assert_eq!(signals[0].value, PHOTOS_NOT_PROVIDED);
        assert_eq!(signals[0].signal_type, "info");

        // With photos, Claude's verdict stays.
        l.image_urls = vec!["https://x/1.jpg".into()];
        let mut signals = vec![card()];
        apply_no_photos_note(&mut signals, &l);
        assert_eq!(signals[0].value, "not verified");
    }

    #[test]
    fn kompass_hidden_company_figures_are_not_counted_against_the_supplier() {
        let empty = |platform: &str| B2bSupplierProfile {
            source_platform: platform.to_string(),
            ..Default::default()
        };
        let s = build_b2b_transparency_signal(&empty("kompass"));
        assert_eq!(
            (s.value.as_str(), s.signal_type.as_str()),
            ("Not shown on this platform", "info")
        );
        // Other platforms still show 0/3.
        let s = build_b2b_transparency_signal(&empty("alibaba"));
        assert_eq!(s.value, "0/3 fields provided");
        // A Kompass company that does show its employees is counted.
        let mut k = empty("kompass");
        k.employee_count = Some("47 Employees".into());
        assert_eq!(
            build_b2b_transparency_signal(&k).value,
            "1/3 fields provided"
        );
    }

    #[test]
    fn wholesale_central_company_figures_are_not_counted_against_the_supplier() {
        let s = build_b2b_transparency_signal(&B2bSupplierProfile {
            source_platform: "wholesalecentral".into(),
            ..Default::default()
        });
        assert_eq!(
            (s.value.as_str(), s.signal_type.as_str()),
            ("Not shown on this platform", "info")
        );
        assert!(s.sub.contains("for any supplier"));
        assert!(!s.sub.contains("paying members"), "that is Kompass's note");
    }

    #[test]
    fn wholesale_central_verifies_no_one_and_a_verified_name_is_only_a_claim() {
        let supplier = |name: &str| B2bSupplierProfile {
            company_name: Some(name.into()),
            source_platform: "wholesalecentral".into(),
            ..Default::default()
        };
        let s = build_b2b_verification_signal(&supplier("PrimePallet Wholesale LLC"));
        assert_eq!(
            (s.value.as_str(), s.signal_type.as_str()),
            ("Not offered", "info")
        );
        assert_eq!(s.sub, "Wholesale Central does not verify suppliers.");
        let s = build_b2b_verification_signal(&supplier("Upsell Wholesale- Verified Distributor"));
        assert_eq!(s.value, "Not offered");
        assert!(s.sub.contains("typed by the supplier itself"));
    }

    fn price_card(value: &str, signal_type: &str) -> Vec<Signal> {
        vec![Signal {
            label: "Price analysis".into(),
            sub: "Claude's reasoning.".into(),
            value: value.into(),
            signal_type: signal_type.into(),
            category: String::new(),
            check_type: String::new(),
        }]
    }

    #[test]
    fn wholesale_central_hidden_price_is_never_judged() {
        for (value, kind) in [("normal", "good"), ("suspiciously low", "caution")] {
            let mut cards = price_card(value, kind);
            apply_missing_price_note(&mut cards, &empty_listing("wholesalecentral"));
            assert_eq!(
                (cards[0].value.as_str(), cards[0].signal_type.as_str()),
                (PRICE_HIDDEN, "info")
            );
            assert!(cards[0].sub.contains("signed-in buyers"));
        }
        // Other directories keep Claude's answer, as before.
        let mut cards = price_card("normal", "good");
        apply_missing_price_note(&mut cards, &empty_listing("thomasnet"));
        assert_eq!(cards[0].value, "normal");
    }

    fn product_cards() -> Vec<Signal> {
        ["Listing detail", "Image authenticity", "Contact info"]
            .iter()
            .map(|label| Signal {
                label: label.to_string(),
                sub: "x".into(),
                value: "Vague".into(),
                signal_type: "caution".into(),
                category: String::new(),
                check_type: String::new(),
            })
            .collect()
    }

    #[test]
    fn a_supplier_page_scan_asks_for_a_product_instead_of_warning() {
        let mut cards = product_cards();
        let supplier_page = empty_listing("wholesalecentral");
        assert!(is_supplier_page_scan(&supplier_page));
        apply_supplier_page_note(&mut cards, &supplier_page);
        for card in &cards[..2] {
            assert_eq!(
                (card.value.as_str(), card.signal_type.as_str()),
                (OPEN_A_PRODUCT, "info")
            );
        }
        assert_eq!(cards[2].value, "Vague", "supplier cards are left alone");
    }

    #[test]
    fn a_product_page_scan_keeps_its_product_cards() {
        let mut product_page = empty_listing("wholesalecentral");
        product_page.title = Some("G102 earphones".into());
        assert!(!is_supplier_page_scan(&product_page));
        let mut cards = product_cards();
        apply_supplier_page_note(&mut cards, &product_page);
        assert_eq!(cards[0].value, "Vague");
        // Other platforms are never treated as a supplier page.
        let mut cards = product_cards();
        apply_supplier_page_note(&mut cards, &empty_listing("thomasnet"));
        assert_eq!(cards[0].value, "Vague");
    }

    #[test]
    fn the_domain_card_uses_the_platform_name_buyers_know() {
        let s = build_domain_signal(
            Some("legitimate"),
            Some("madeinchina"),
            Some("made-in-china.com"),
            None,
            None,
            None,
        )
        .unwrap();
        assert_eq!(s.sub, "This matches Made-in-China's real, verified domain.");
        let s = build_domain_signal(
            Some("suspicious"),
            Some("wholesalecentral"),
            Some("wholesalecentral.com"),
            Some("wholesalecentrall.com"),
            None,
            None,
        )
        .unwrap();
        assert!(
            s.sub
                .starts_with("This does not match Wholesale Central's real domain")
        );
        assert_eq!(platform_display_name("newplatform"), "newplatform");
    }

    #[test]
    fn global_sources_verified_exhibitor_and_nothing() {
        let gs = |badge: Option<&str>| B2bSupplierProfile {
            company_name: Some("Huizhou Boxin Electronics Co., Ltd".into()),
            source_platform: "globalsources".into(),
            badge_honorific: badge.map(str::to_string),
            ..Default::default()
        };
        let s = build_b2b_verification_signal(&gs(Some("Verified Manufacturer")));
        assert_eq!(
            (s.value.as_str(), s.signal_type.as_str()),
            ("Checked by Global Sources", "good")
        );
        assert!(s.sub.contains("allows it to manufacture"));
        let s = build_b2b_verification_signal(&gs(Some("Verified Supplier")));
        assert!(!s.sub.contains("manufacture"));
        let s = build_b2b_verification_signal(&gs(Some("Trade show exhibitor")));
        assert_eq!(s.signal_type, "info");
        let s = build_b2b_verification_signal(&gs(None));
        assert_eq!(
            (s.value.as_str(), s.signal_type.as_str()),
            ("Unverified", "caution")
        );
    }

    fn mic_supplier(badge: Option<&str>) -> B2bSupplierProfile {
        B2bSupplierProfile {
            company_name: Some("Changzhou Nanyi Bearing Co., Ltd.".into()),
            source_platform: "madeinchina".into(),
            badge_honorific: badge.map(str::to_string),
            ..Default::default()
        }
    }

    #[test]
    fn made_in_china_audit_licence_and_nothing() {
        let s = build_b2b_verification_signal(&mic_supplier(Some(
            "Audited on site by TÜV Rheinland (report MIC-ASI254819)",
        )));
        assert_eq!(
            (s.value.as_str(), s.signal_type.as_str()),
            ("Checked by Made-in-China", "good")
        );
        assert!(
            s.sub
                .contains("audited on site by TÜV Rheinland (report MIC-ASI254819).")
        );

        let s = build_b2b_verification_signal(&mic_supplier(Some("Business licence checked")));
        assert_eq!(
            (s.value.as_str(), s.signal_type.as_str()),
            ("Licence checked", "info")
        );

        let s = build_b2b_verification_signal(&mic_supplier(None));
        assert_eq!(
            (s.value.as_str(), s.signal_type.as_str()),
            ("Unverified", "caution")
        );
        assert!(s.sub.contains("on Made-in-China"));
    }

    #[test]
    fn made_in_china_supplier_page_does_not_judge_price_or_listing() {
        let supplier_page = empty_listing("madeinchina");
        assert!(is_supplier_page_scan(&supplier_page));
        let mut cards = price_card("Not listed", "info");
        apply_supplier_page_note(&mut cards, &supplier_page);
        assert_eq!(
            (cards[0].value.as_str(), cards[0].signal_type.as_str()),
            (OPEN_A_PRODUCT, "info")
        );
        let s = build_b2b_listing_completeness_signal(&supplier_page);
        assert_eq!(
            (s.value.as_str(), s.signal_type.as_str()),
            (OPEN_A_PRODUCT, "info")
        );

        // A product page is checked as on any marketplace.
        let mut product_page = empty_listing("madeinchina");
        product_page.title = Some("Excavator Pins".into());
        let s = build_b2b_listing_completeness_signal(&product_page);
        assert_eq!(s.value, "0/9 fields provided");
        let mut cards = price_card("normal", "good");
        apply_supplier_page_note(&mut cards, &product_page);
        assert_eq!(cards[0].value, "normal");

        // Wholesale Central's hidden-price card stays as it was.
        let mut cards = price_card(PRICE_HIDDEN, "info");
        apply_supplier_page_note(&mut cards, &empty_listing("wholesalecentral"));
        assert_eq!(cards[0].value, PRICE_HIDDEN);
    }
    use crate::services::trust_engine::claude::{ImageAssessment, PriceAssessment};

    fn f(found: bool) -> Finding {
        Finding {
            found,
            evidence: "e".into(),
        }
    }

    fn analysis(specific: bool, consistent: bool) -> B2bClaudeAnalysis {
        B2bClaudeAnalysis {
            business_legitimacy: f(true),
            registration_consistency: f(consistent),
            listing_specificity: f(specific),
            pricing_transparency: PriceAssessment {
                verdict: "normal".into(),
                reasoning: "r".into(),
            },
            contact_verifiability: f(true),
            urgency_language: f(false),
            advance_payment_request: f(false),
            untraceable_payment_method: f(false),
            regulated_product: f(false),
            maker_claim_mismatch: f(false),
            off_platform_request: f(false),
            image_authenticity: ImageAssessment {
                verdict: "not verified".into(),
                reasoning: "r".into(),
            },
            overall_risk_notes: String::new(),
        }
    }

    fn get<'a>(signals: &'a [Signal], label: &str) -> &'a Signal {
        signals.iter().find(|s| s.label == label).unwrap()
    }

    fn payment(advance: bool, untraceable: bool) -> Signal {
        let mut a = analysis(true, true);
        a.advance_payment_request = f(advance);
        a.untraceable_payment_method = f(untraceable);
        build_b2b_claude_signals(&a)
            .into_iter()
            .find(|s| s.label == "Advance payment request")
            .unwrap()
    }

    fn regulated(found: bool, mismatch: bool) -> Option<Signal> {
        let mut a = analysis(true, true);
        a.regulated_product = f(found);
        a.maker_claim_mismatch = f(mismatch);
        build_b2b_claude_signals(&a)
            .into_iter()
            .find(|s| s.label == "Regulated product")
    }

    #[test]
    fn regulated_product_card_only_appears_for_licence_only_products() {
        assert!(
            regulated(false, false).is_none(),
            "ordinary products get no card"
        );
        assert!(
            regulated(false, true).is_none(),
            "a maker claim alone does not add the card"
        );
        let r = regulated(true, false).unwrap();
        assert_eq!(
            (r.value.as_str(), r.signal_type.as_str()),
            (REGULATED_PRODUCT, "caution")
        );
        let r = regulated(true, true).unwrap();
        assert_eq!(
            (r.value.as_str(), r.signal_type.as_str()),
            (REGULATED_NOT_MAKER, "caution")
        );
        assert_eq!(r.sub, "e e");
    }

    #[test]
    fn payment_card_tells_full_prepayment_and_untraceable_methods_apart() {
        let none = payment(false, false);
        assert_eq!(
            (none.value.as_str(), none.signal_type.as_str()),
            ("None found", "good")
        );
        let prepay = payment(true, false);
        assert_eq!(
            (prepay.value.as_str(), prepay.signal_type.as_str()),
            (FULL_PREPAYMENT, "caution")
        );
        let wu = payment(false, true);
        assert_eq!(
            (wu.value.as_str(), wu.signal_type.as_str()),
            (UNTRACEABLE_PAYMENT, "caution")
        );
        let both = payment(true, true);
        assert_eq!(
            both.value, UNTRACEABLE_PAYMENT,
            "the more serious problem wins"
        );
        assert_eq!(both.sub, "e e");
    }

    fn none_found_card() -> Vec<Signal> {
        vec![payment(false, false)]
    }

    #[test]
    fn risky_method_next_to_protected_ones_is_info_with_a_warning() {
        let mut s = none_found_card();
        apply_risky_payment_note(&mut s, Some("Trade Assurance/Paypal/Western Union/T/T"));
        assert_eq!(
            (s[0].value.as_str(), s[0].signal_type.as_str()),
            (RISKY_OPTION_LISTED, "info")
        );
        assert!(
            s[0].sub
                .starts_with("Western Union is listed as a way to pay.")
        );
        assert!(
            s[0].sub
                .contains("Avoid it and pay with Trade Assurance instead.")
        );
        let mut s = none_found_card();
        apply_risky_payment_note(&mut s, Some("PayPal, Western Union, T/T"));
        assert!(
            s[0].sub
                .contains("pay with PayPal and bank transfer (T/T) instead")
        );
    }

    #[test]
    fn only_risky_methods_is_untraceable_caution() {
        let mut s = none_found_card();
        apply_risky_payment_note(&mut s, Some("Western Union, MoneyGram"));
        assert_eq!(
            (s[0].value.as_str(), s[0].signal_type.as_str()),
            (UNTRACEABLE_PAYMENT, "caution")
        );
        assert!(
            s[0].sub
                .starts_with("The only ways to pay listed are Western Union and MoneyGram.")
        );
    }

    #[test]
    fn safe_methods_only_leave_the_card_alone() {
        let mut s = none_found_card();
        apply_risky_payment_note(&mut s, Some("T/T, L/C, PayPal"));
        assert_eq!(
            (s[0].value.as_str(), s[0].signal_type.as_str()),
            ("None found", "good")
        );
        let mut s = none_found_card();
        apply_risky_payment_note(&mut s, None);
        assert_eq!(s[0].value, "None found");
    }

    #[test]
    fn deposit_and_balance_before_shipment_is_always_full_prepayment() {
        let terms = "Payment, in the supplier's own words: 1: we can accept T/T and Paypal , you can choose yourself. 2: 30% deposit, 70% balance before the shipment.";
        let mut s = none_found_card();
        apply_risky_payment_note(&mut s, Some(terms));
        assert_eq!(
            (s[0].value.as_str(), s[0].signal_type.as_str()),
            (FULL_PREPAYMENT, "caution")
        );
        assert!(s[0].sub.starts_with(
            "The supplier's terms are \"30% deposit, 70% balance before the shipment\""
        ));
        for full in [
            "T/T 100% in advance",
            "40% advance, 60% before shipment",
            "100% before delivery",
        ] {
            let mut s = none_found_card();
            apply_risky_payment_note(&mut s, Some(full));
            assert_eq!(s[0].value, FULL_PREPAYMENT, "{full}");
        }
    }

    #[test]
    fn terms_that_keep_part_until_after_shipment_are_left_to_the_ai() {
        for safe in [
            "30% deposit, 70% against copy of B/L",
            "30% deposit, 60% before shipment, 10% after arrival",
            "T/T, PayPal",
            "30% deposit, 70% balance before shipment, or L/C at sight",
            "30% deposit, 70% before shipment; Trade Assurance",
        ] {
            let mut s = none_found_card();
            apply_risky_payment_note(&mut s, Some(safe));
            assert_eq!(s[0].value, "None found", "{safe}");
        }
    }

    #[test]
    fn a_card_claude_already_flagged_is_not_changed() {
        let mut s = vec![payment(true, false)];
        apply_risky_payment_note(&mut s, Some("Western Union, T/T"));
        assert_eq!(s[0].value, FULL_PREPAYMENT);
        assert_eq!(s[0].sub, "e");
    }

    #[test]
    fn company_age_is_shown_in_whole_years() {
        assert_eq!(company_age_from_year(0), "Founded this year");
        assert_eq!(company_age_from_year(1), "About 1 year");
        assert_eq!(company_age_from_year(11), "About 11 years");
    }

    #[test]
    fn specific_listing_reads_specific_and_good() {
        let s = build_b2b_claude_signals(&analysis(true, true));
        let d = get(&s, "Listing detail");
        assert_eq!(
            (d.value.as_str(), d.signal_type.as_str()),
            ("Specific", "good")
        );
    }

    #[test]
    fn templated_listing_reads_vague_and_caution() {
        let s = build_b2b_claude_signals(&analysis(false, true));
        let d = get(&s, "Listing detail");
        assert_eq!(
            (d.value.as_str(), d.signal_type.as_str()),
            ("Vague", "caution")
        );
        assert!(s.iter().all(|x| x.label != "Duplicate listing"));
    }

    #[test]
    fn image_not_checked_is_info_while_images_are_off() {
        let s = build_b2b_claude_signals(&analysis(true, true));
        let i = get(&s, "Image authenticity");
        if !IMAGE_ANALYSIS_ENABLED {
            assert_eq!(
                (i.value.as_str(), i.signal_type.as_str()),
                ("Not checked", "info")
            );
        }
    }

    #[test]
    fn unconfirmed_photos_are_info_not_a_warning() {
        if !IMAGE_ANALYSIS_ENABLED {
            return;
        }
        let s = build_b2b_claude_signals(&analysis(true, true));
        let i = get(&s, "Image authenticity");
        assert_eq!(
            (i.value.as_str(), i.signal_type.as_str()),
            ("not verified", "info")
        );
        let mut a = analysis(true, true);
        a.image_authenticity.verdict = "original".into();
        let s = build_b2b_claude_signals(&a);
        assert_eq!(get(&s, "Image authenticity").signal_type, "good");
    }

    fn supplier(platform: &str, verified: bool, tier: Option<&str>) -> B2bSupplierProfile {
        B2bSupplierProfile {
            company_name: Some("Acme".into()),
            logo_url: None,
            year_established: None,
            country: None,
            platform_verified_badge: verified,
            employee_count: None,
            sales_revenue: None,
            export_percentage: None,
            profile_url: String::new(),
            source_platform: platform.into(),
            contact_name: None,
            contact_phone: None,
            badge_honorific: tier.map(|t| t.to_string()),
            company_description: None,
            website_url: None,
        }
    }

    #[test]
    fn a_hidden_founding_year_is_a_small_warning() {
        let s = build_b2b_company_age_signal(&supplier("alibaba", true, None));
        assert_eq!(
            (s.value.as_str(), s.signal_type.as_str()),
            ("Not provided", "caution")
        );
        assert!(s.sub.contains("does not say when it was founded"));
    }

    fn with_year(year: &str) -> B2bSupplierProfile {
        let mut s = supplier("alibaba", true, None);
        s.year_established = Some(year.into());
        s
    }

    #[test]
    fn no_year_words_count_as_a_hidden_year() {
        for word in ["N/A", "n/a", "NA", " - ", "Unknown", "Not specified", ""] {
            let s = build_b2b_company_age_signal(&with_year(word));
            assert_eq!(
                (s.value.as_str(), s.signal_type.as_str()),
                ("Not provided", "caution"),
                "{word:?}"
            );
        }
    }

    #[test]
    fn a_year_inside_words_is_read() {
        let year = Utc::now().year() - 11;
        for text in [
            format!("Est. {year}"),
            format!("Since {year}"),
            format!("{year}年"),
        ] {
            let s = build_b2b_company_age_signal(&with_year(&text));
            assert_eq!(s.value, "About 11 years", "{text:?}");
        }
    }

    #[test]
    fn a_text_with_no_year_is_still_invalid() {
        let s = build_b2b_company_age_signal(&with_year("long ago"));
        assert_eq!(
            (s.value.as_str(), s.signal_type.as_str()),
            ("Invalid date", "caution")
        );
    }

    #[test]
    fn a_push_off_the_platform_is_a_yellow_card_only_when_found() {
        let a = analysis(true, true);
        let normal = build_b2b_claude_signals(&a);
        // Always shown: "None found" (good) when there is no push.
        let none = get(&normal, "Deal off the platform");
        assert_eq!(
            (none.value.as_str(), none.signal_type.as_str()),
            ("None found", "good")
        );

        let mut a = analysis(true, true);
        a.off_platform_request = Finding {
            found: true,
            evidence: "\"WhatsApp me for best price\"".into(),
        };
        let signals = build_b2b_claude_signals(&a);
        let card = get(&signals, "Deal off the platform");
        assert_eq!(card.value, "Asks to leave the platform");
        assert_eq!(card.signal_type, "caution");
        assert_eq!(signals.len(), normal.len());
        assert_eq!(
            table_rank("Deal off the platform"),
            table_rank("Urgency language")
        );
    }

    #[test]
    fn old_but_tiny_and_new_but_large_are_warnings() {
        let year = Utc::now().year();
        let mut s = with_year(&(year - 12).to_string());
        s.employee_count = Some("Fewer than 5 People".into());
        // Account age itself stays good; the age-size card warns.
        let age = build_b2b_company_age_signal(&s);
        assert_eq!(
            (age.value.as_str(), age.signal_type.as_str()),
            ("About 12 years", "good")
        );
        let card = build_b2b_age_size_signal(&s);
        assert_eq!(
            (card.value.as_str(), card.signal_type.as_str()),
            ("Old but very small", "caution")
        );
        assert!(
            card.sub
                .contains("gives its staff as \"Fewer than 5 People\"")
        );
        assert!(card.sub.contains("founded 12 years ago"));

        let mut s = with_year(&year.to_string());
        s.employee_count = Some("Above 1000 People".into());
        let card = build_b2b_age_size_signal(&s);
        assert_eq!(
            (card.value.as_str(), card.signal_type.as_str()),
            ("New but very large", "caution")
        );
        assert!(
            card.sub
                .contains("very large for a company founded this year")
        );

        let mut s = with_year(&year.to_string());
        s.sales_revenue = Some("US$10 Million - US$50 Million".into());
        assert!(
            build_b2b_age_size_signal(&s)
                .sub
                .contains("its yearly sales as \"US$10 Million - US$50 Million\"")
        );

        // Fits: an old company with 51-100 people is good.
        let mut s = with_year(&(year - 12).to_string());
        s.employee_count = Some("51 - 100 People".into());
        let card = build_b2b_age_size_signal(&s);
        assert_eq!(
            (card.value.as_str(), card.signal_type.as_str()),
            ("Fits", "good")
        );

        // No size figures, or no year: not enough details (info).
        let s = with_year(&(year - 12).to_string());
        assert_eq!(build_b2b_age_size_signal(&s).value, "Not enough details");
        let mut s = with_year("N/A");
        s.employee_count = Some("51 - 100 People".into());
        let card = build_b2b_age_size_signal(&s);
        assert_eq!(
            (card.value.as_str(), card.signal_type.as_str()),
            ("Not enough details", "info")
        );
    }

    #[test]
    fn age_and_size_figures_are_read() {
        assert_eq!(staff_range("12"), Some((12, 12)));
        assert_eq!(staff_range("51 - 100 People"), Some((51, 100)));
        assert_eq!(staff_range("Fewer than 5 People"), Some((0, 5)));
        assert_eq!(staff_range("Above 1000 People"), Some((1000, u32::MAX)));
        assert_eq!(staff_range("1,000+"), Some((1000, u32::MAX)));
        assert_eq!(staff_range("Unknown"), None);
        assert_eq!(
            sales_floor_usd("US$10 Million - US$50 Million"),
            Some(10_000_000.0)
        );
        assert_eq!(sales_floor_usd("Above US$100 Million"), Some(100_000_000.0));
        assert_eq!(sales_floor_usd("US$ 0 - 100K"), Some(0.0));
        assert_eq!(sales_floor_usd("Below US$1 Million"), Some(0.0));
        assert_eq!(sales_floor_usd("R$ 10 milhões"), None);
        assert_eq!(age_size_mismatch(2, Some("1000+"), None), None);
        assert_eq!(age_size_mismatch(0, Some("201-500"), None), None);
        assert_eq!(age_size_mismatch(12, Some("5-10"), None), None);
        assert_eq!(age_size_mismatch(9, Some("2"), None), None);
        assert_eq!(
            age_size_mismatch(10, Some("3"), None),
            Some(AgeSize::OldButTiny)
        );
    }

    #[test]
    fn stated_founding_year_drops_only_no_year_words() {
        assert_eq!(stated_founding_year(Some(" N/A ")), None);
        assert_eq!(stated_founding_year(None), None);
        assert_eq!(stated_founding_year(Some(" 2015 ")), Some("2015"));
    }

    fn yingmo_record() -> SupplierRecord {
        SupplierRecord {
            platform: "Alibaba".into(),
            checked_by_platform: true,
            member_label: Some("Gold Supplier".into()),
            years_on_platform: Some(7),
            orders_6_months: Some(197),
            order_value_6_months: Some("260,000+".into()),
            rating: Some(4.8),
            review_count: Some(466),
            on_time_rate: Some("100.0%".into()),
            reorder_rate: Some("21%".into()),
            ..Default::default()
        }
    }

    fn alibaba_cards() -> Vec<Signal> {
        let s = supplier("alibaba", false, None);
        vec![
            build_b2b_verification_signal(&s),
            build_b2b_company_age_signal(&s),
        ]
    }

    #[test]
    fn no_record_changes_nothing() {
        let mut cards = alibaba_cards();
        apply_supplier_record(&mut cards, None);
        assert_eq!(cards.len(), 2);
        assert_eq!(cards[0].value, "Unverified");
        assert_eq!(cards[1].value, "Not provided");
    }

    #[test]
    fn checked_supplier_with_history_has_no_warnings() {
        let mut cards = alibaba_cards();
        apply_supplier_record(&mut cards, Some(&yingmo_record()));
        let v = get(&cards, "Platform verification");
        assert_eq!(
            (v.value.as_str(), v.signal_type.as_str()),
            ("Checked by Alibaba", "good")
        );
        assert!(
            v.sub
                .contains("paying Gold Supplier on Alibaba for 7 years")
        );
        let a = get(&cards, "Account age");
        assert_eq!(
            (a.value.as_str(), a.signal_type.as_str()),
            ("7 years", "info")
        );
        assert!(a.sub.contains("not how old the company is"));
        let t = get(&cards, "Seller track record");
        assert_eq!(
            (t.value.as_str(), t.signal_type.as_str()),
            ("197 orders, 4.8 rating", "good")
        );
        assert_eq!(
            t.sub,
            "Alibaba shows 197 orders paid through Alibaba in the last 6 months (US$ 260,000+), a rating of 4.8 out of 5 from 466 reviews, 100.0% on-time dispatch and 21% of buyers order again. These are Alibaba's own figures for orders paid through Alibaba."
        );
        assert!(cards.iter().all(|c| c.signal_type != "caution"));
    }

    #[test]
    fn paid_membership_alone_is_info_not_verified() {
        let mut r = yingmo_record();
        r.checked_by_platform = false;
        let mut cards = alibaba_cards();
        apply_supplier_record(&mut cards, Some(&r));
        let v = get(&cards, "Platform verification");
        assert_eq!(
            (v.value.as_str(), v.signal_type.as_str()),
            ("Paid membership", "info")
        );
        assert!(v.sub.contains("not a check on the company"));
    }

    #[test]
    fn no_check_and_no_membership_stays_unverified() {
        let mut r = yingmo_record();
        r.checked_by_platform = false;
        r.member_label = None;
        let mut cards = alibaba_cards();
        apply_supplier_record(&mut cards, Some(&r));
        assert_eq!(get(&cards, "Platform verification").signal_type, "caution");
    }

    #[test]
    fn verified_badge_is_never_replaced() {
        let s = supplier("alibaba", true, None);
        let mut cards = vec![build_b2b_verification_signal(&s)];
        apply_supplier_record(&mut cards, Some(&yingmo_record()));
        assert_eq!(cards[0].value, "Verified");
    }

    #[test]
    fn a_new_account_without_a_founding_year_is_still_a_warning() {
        let mut r = yingmo_record();
        r.years_on_platform = Some(1);
        let mut cards = alibaba_cards();
        apply_supplier_record(&mut cards, Some(&r));
        let a = get(&cards, "Account age");
        assert_eq!(
            (a.value.as_str(), a.signal_type.as_str()),
            ("Not provided", "caution")
        );
    }

    #[test]
    fn a_real_founding_year_is_never_replaced() {
        let mut s = supplier("alibaba", false, None);
        s.year_established = Some("2020".into());
        let mut cards = vec![build_b2b_company_age_signal(&s)];
        apply_supplier_record(&mut cards, Some(&yingmo_record()));
        assert!(cards[0].value.starts_with("About"));
    }

    #[test]
    fn low_rating_is_a_warning_and_no_orders_is_info() {
        let mut r = yingmo_record();
        r.rating = Some(2.9);
        r.review_count = Some(40);
        let t = track_record_signal(&r).unwrap();
        assert_eq!(
            (t.value.as_str(), t.signal_type.as_str()),
            ("197 orders, 2.9 rating", "caution")
        );
        assert!(t.sub.starts_with("Buyers rate this supplier low."));

        // A low rating from only a few reviews is not enough.
        r.review_count = Some(2);
        assert_eq!(track_record_signal(&r).unwrap().signal_type, "good");

        let mut r = yingmo_record();
        r.orders_6_months = Some(0);
        r.rating = None;
        let t = track_record_signal(&r).unwrap();
        assert_eq!(
            (t.value.as_str(), t.signal_type.as_str()),
            ("No recent orders", "info")
        );

        r.orders_6_months = None;
        assert!(track_record_signal(&r).is_none());
    }

    fn daakiiya() -> (SupplierRecord, B2bSupplierProfile, B2bListingProfile) {
        let record = SupplierRecord {
            platform: "B2Brazil".into(),
            joined_platform_year: Some(2024),
            years_on_platform: Some(2),
            products_offered: vec![
                "SUGAR".into(),
                "CHICKEN PAWS".into(),
                "ICUMSA 45 Sugar".into(),
                "Urea 46 Fertilizer".into(),
            ],
            certificate_images: vec![
                "https://cdn.b2brazil.com/certs/thumb_sem_titulo54-52c3a5.png.webp".into(),
                "https://cdn.b2brazil.com/certs/395_sgssystemcertiso90012000-13bb15.jpg.webp"
                    .into(),
                "https://cdn.b2brazil.com/certs/png-transparent-halal-tourism-logo-e3ed98.png.webp"
                    .into(),
            ],
            ..Default::default()
        };
        let mut s = supplier("b2brazil", true, None);
        s.company_name = Some("DAAKIIYA".into());
        s.employee_count = Some("0-10".into());
        s.sales_revenue = Some("0 - 100K".into());
        s.company_description = Some(
            "Welcome to DAAKIIYA, your one-stop Commodity store for all kinds of products.".into(),
        );
        let mut l = empty_listing("b2brazil");
        l.title = Some("Bethel Nut".into());
        (record, s, l)
    }

    #[test]
    fn bait_products_from_a_small_sell_everything_company_are_a_scam_pattern() {
        let (r, s, l) = daakiiya();
        let mut cards = Vec::new();
        apply_supplier_claims(&mut cards, Some(&r), &s, &l);
        let p = get(&cards, "Product range");
        assert_eq!(
            (p.value.as_str(), p.signal_type.as_str()),
            (COMMODITY_SCAM_PATTERN, "caution")
        );
        assert!(p.sub.starts_with(
            "DAAKIIYA offers ICUMSA 45 sugar, Urea 46 fertilizer and chicken paws and says it sells all kinds of products."
        ));
        assert!(
            p.sub
                .contains("0-10 employees and yearly sales of US$ 0 - 100K")
        );
        let c = get(&cards, "Certificates");
        assert_eq!(
            (c.value.as_str(), c.signal_type.as_str()),
            (CERTIFICATES_COPIED, "caution")
        );
        assert!(
            c.sub
                .starts_with("1 of 3 certificate images is named like a picture")
        );
        assert!(c.sub.contains("ISO 9001:2000"));
    }

    #[test]
    fn one_bait_product_alone_is_only_info() {
        let (_, mut s, mut l) = daakiiya();
        s.company_description = None;
        s.employee_count = None;
        s.sales_revenue = None;
        l.title = Some("Urea 46% Granular".into());
        let mut cards = Vec::new();
        apply_supplier_claims(&mut cards, None, &s, &l);
        let p = get(&cards, "Product range");
        assert_eq!(
            (p.value.as_str(), p.signal_type.as_str()),
            (SCAM_BAIT_PRODUCT, "info")
        );
        assert!(cards.iter().all(|c| c.label != "Certificates"));
    }

    #[test]
    fn ordinary_products_and_certificates_add_no_cards() {
        let (mut r, mut s, mut l) = daakiiya();
        r.products_offered = vec!["Reading glasses".into(), "Sunglasses".into()];
        r.certificate_images = vec!["https://cdn.example.com/certs/ce-certificate-2023.jpg".into()];
        s.company_description = Some("We make optical frames.".into());
        l.title = Some("TR90 reading glasses".into());
        let mut cards = Vec::new();
        apply_supplier_claims(&mut cards, Some(&r), &s, &l);
        assert!(cards.is_empty());
        apply_supplier_claims(&mut cards, None, &s, &l);
        assert!(cards.is_empty());
    }

    /// Like the real iPhoenix Technology Corp. page on Wholesale Central
    /// (Oct 2026): no founding-year field, "For over 15 years" in its own
    /// text, a member since 2026.
    fn iphoenix() -> (SupplierRecord, B2bSupplierProfile) {
        let s = B2bSupplierProfile {
            source_platform: "wholesalecentral".into(),
            company_description: Some(
                "Address: 11268 Rust St., South El Monte, CA 91733, United States.\niPhoenix Technology Corporation is a leading importer of Bluetooth speakers. For over 15 years, we have been dedicated to bringing joy to music lovers.".into(),
            ),
            ..Default::default()
        };
        let r = SupplierRecord {
            platform: "Wholesale Central".into(),
            years_on_platform: Some(0),
            joined_platform_year: Some(2026),
            ..Default::default()
        };
        (r, s)
    }

    #[test]
    fn no_founding_year_field_is_not_blamed_on_the_seller() {
        let (r, s) = iphoenix();
        let mut cards = vec![build_b2b_company_age_signal(&s)];
        assert_eq!(
            cards[0].sub,
            "Wholesale Central does not show when a company was founded. Its own description says \"For over 15 years\" - that is the supplier's own claim, not checked. Ask the supplier for its business licence to see the founding year."
        );
        apply_supplier_record(&mut cards, Some(&r));
        let a = get(&cards, "Account age");
        assert_eq!(a.value, "Not provided");
        assert_eq!(a.signal_type, "caution", "still a warning");
        assert_eq!(
            a.sub,
            "Wholesale Central does not show when a company was founded. Its own description says \"For over 15 years\" - that is the supplier's own claim, not checked. This supplier joined Wholesale Central only in 2026, so Wholesale Central has no record of it before that. Ask the supplier for its business licence to see the founding year."
        );
    }

    #[test]
    fn other_platforms_keep_their_text_and_get_the_claim_and_join_year() {
        let (_, mut s) = iphoenix();
        s.source_platform = "b2bmap".into();
        s.company_description = None;
        let card = build_b2b_company_age_signal(&s);
        assert_eq!(
            card.sub,
            "This company does not say when it was founded, so you cannot tell how new it is. Ask the supplier for its founding year and business licence."
        );
        s.company_description = Some("Trading since 2008 with buyers in Europe.".into());
        let mut cards = vec![build_b2b_company_age_signal(&s)];
        let r = SupplierRecord {
            platform: "B2BMap".into(),
            years_on_platform: Some(0),
            joined_platform_year: Some(2026),
            ..Default::default()
        };
        apply_supplier_record(&mut cards, Some(&r));
        assert_eq!(
            get(&cards, "Account age").sub,
            "This company does not say when it was founded, so you cannot tell how new it is. Its own description says \"since 2008\" - that is the supplier's own claim, not checked. This supplier joined B2BMap only in 2026, so B2BMap has no record of it before that. Ask the supplier for its founding year and business licence."
        );
    }

    #[test]
    fn two_years_on_the_platform_keeps_the_claim() {
        let (mut r, s) = iphoenix();
        r.years_on_platform = Some(3);
        r.joined_platform_year = Some(Utc::now().year() - 3);
        let mut cards = vec![build_b2b_company_age_signal(&s)];
        apply_supplier_record(&mut cards, Some(&r));
        let a = get(&cards, "Account age");
        assert_eq!(a.signal_type, "info");
        assert!(a.sub.ends_with("Its own description says \"For over 15 years\" - that is the supplier's own claim, not checked."), "{}", a.sub);
        assert!(!a.sub.contains("joined"), "not a new account");
    }

    #[test]
    fn a_price_its_own_reasoning_calls_far_too_low_is_not_normal() {
        let price = |verdict: &str, reasoning: &str| {
            price_signal(&PriceAssessment {
                verdict: verdict.to_string(),
                reasoning: reasoning.to_string(),
            })
        };
        // The real Clover Industrial laptop scan (Oct 2026).
        let card = price(
            "normal",
            "These price points (approximately US$62-72) are extremely low for a laptop with a claimed 12th Gen Intel Core i7-12700H processor, 32GB RAM, and 1TB SSD.",
        );
        assert_eq!(card.value, "suspiciously low");
        assert_eq!(card.signal_type, "caution");
        // A negation further back does not hide a real "far below".
        let card = price(
            "normal",
            "Shipping is not included. The price is far below the cost of the parts.",
        );
        assert_eq!(card.value, "suspiciously low");
        // A plain normal price, or one that is "not extremely low", stays normal.
        for reasoning in [
            "US$250 per carton is plausible for this product.",
            "The price is not extremely low for a generic phone.",
            "The price isn't far below the usual range.",
            // The real Persy Booths scan (B2BMap, Nov 6).
            "The stated price is plausible and consistent with the market range for premium European-made acoustic office pods of this type. The price is neither suspiciously low nor suspiciously high.",
        ] {
            let card = price("normal", reasoning);
            assert_eq!(card.value, "normal", "{reasoning}");
            assert_eq!(card.signal_type, "good");
        }
        // Other verdicts are kept as they are.
        assert_eq!(price("suspiciously high", "x").value, "suspiciously high");
    }

    #[test]
    fn claims_about_years_in_business_are_found() {
        for (text, claim) in [
            ("For over 15 years, we have served", "For over 15 years"),
            ("with 20+ years in apparel", "20+ years"),
            (
                "We have 10 years of experience in sportswear",
                "10 years of experience",
            ),
            ("more than 30 years in the business", "more than 30 years"),
            ("Established in 1998 in Sialkot", "Established in 1998"),
        ] {
            assert_eq!(
                claimed_time_in_business(text).as_deref(),
                Some(claim),
                "{text}"
            );
        }
        for text in [
            "Every booth has a 3-year warranty",
            "a three-year warranty and over 2 years of guarantee",
            "warranty for over 2 years",
            "for children over 3 years old",
            "present in over 31 countries",
            "built for a lifespan of over 10 years",
            "since 2999",
            "delivery within 4-6 weeks",
            "On Made-in-China: Diamond Member (a paid membership) since 2020; 7 years on Made-in-China.",
            "Member of b2bmap since 2024",
            "Joined Alibaba since 2019",
        ] {
            assert_eq!(claimed_time_in_business(text), None, "{text}");
        }
    }

    #[test]
    fn a_late_join_is_noted_on_the_account_age_card() {
        let (r, mut s, _) = daakiiya();
        s.year_established = Some((Utc::now().year() - 11).to_string());
        let mut cards = vec![build_b2b_company_age_signal(&s)];
        apply_supplier_record(&mut cards, Some(&r));
        let a = get(&cards, "Account age");
        assert_eq!(a.signal_type, "good", "not a warning");
        assert!(a.sub.ends_with(
            "It joined B2Brazil only in 2024, so B2Brazil has no record of the years before that."
        ));
        // A company that joined soon after it was founded gets no note.
        s.year_established = Some((Utc::now().year() - 3).to_string());
        let mut cards = vec![build_b2b_company_age_signal(&s)];
        apply_supplier_record(&mut cards, Some(&r));
        assert!(!get(&cards, "Account age").sub.contains("joined"));
    }

    #[test]
    fn no_price_on_the_listing_reads_not_listed() {
        let price = || {
            vec![Signal {
                label: "Price analysis".into(),
                sub: "Pricing on request is standard.".into(),
                value: "normal".into(),
                signal_type: "good".into(),
                category: String::new(),
                check_type: String::new(),
            }]
        };
        let mut cards = price();
        apply_missing_price_note(&mut cards, &empty_listing("b2brazil"));
        assert_eq!(
            (cards[0].value.as_str(), cards[0].signal_type.as_str()),
            (PRICE_NOT_LISTED, "info")
        );
        let mut priced = empty_listing("b2brazil");
        priced.unit_price = Some("US$ 5".into());
        let mut cards = price();
        apply_missing_price_note(&mut cards, &priced);
        assert_eq!(cards[0].value, "normal");
        let mut cards = price();
        apply_missing_price_note(&mut cards, &empty_listing("kompass"));
        assert_eq!(cards[0].value, "normal", "directories never show prices");
    }

    fn no_website_card() -> Vec<Signal> {
        vec![Signal {
            label: "Seller website check".into(),
            sub: "No website was found for this supplier on this platform.".into(),
            value: "No website found".into(),
            signal_type: "info".into(),
            category: "website".into(),
            check_type: "existence".into(),
        }]
    }

    #[test]
    fn a_found_site_with_the_company_name_is_a_possible_website() {
        let mut cards = no_website_card();
        apply_found_website(
            &mut cards,
            Some("Golden Steel Mills"),
            &[
                (
                    "https://www.facebook.com/goldensteelmillsofficial/",
                    "Golden Steel Mills",
                ),
                (
                    "https://www.exportersindia.com/golden-steel-mills/",
                    "Golden Steel Mills",
                ),
                ("https://goldensteelmill.com/about-us/", "About Us"),
            ],
        );
        assert_eq!(
            (cards[0].value.as_str(), cards[0].signal_type.as_str()),
            (POSSIBLE_WEBSITE, "info")
        );
        assert!(
            cards[0]
                .sub
                .contains("found goldensteelmill.com, whose address")
        );
        assert!(
            !cards[0].sub.contains("about-us"),
            "only the site, not the long link"
        );
    }

    #[test]
    fn a_site_missing_part_of_the_name_or_on_another_site_is_ignored() {
        for link in [
            "https://goldensteel.com/",                           // "mill" missing
            "https://goldensteelmills.tradeindia.com/",           // a page on another site
            "https://www.facebook.com/goldensteelmills/",         // a social network
            "https://www.exportersindia.com/golden-steel-mills/", // name only in the path
        ] {
            let mut cards = no_website_card();
            apply_found_website(&mut cards, Some("Golden Steel Mills"), &[(link, "x")]);
            assert_eq!(cards[0].value, "No website found", "{link}");
        }
    }

    #[test]
    fn legal_endings_and_country_domains_are_handled() {
        let mut cards = no_website_card();
        apply_found_website(
            &mut cards,
            Some("Loyal Vina Co., Ltd"),
            &[("http://www.loyalvina.com.vn/en/", "Loyal Vina")],
        );
        assert_eq!(cards[0].value, POSSIBLE_WEBSITE);
        assert!(cards[0].sub.contains("found loyalvina.com.vn"));
    }

    #[test]
    fn a_site_showing_spam_pages_is_not_the_companys_website() {
        // The real HYM Textile result: a Greek casino page on hymtextile.com.
        let casino = "https://www.hymtextile.com/2026/10/01/%CF%86%CF%81%CF%8D%CE%BC%CE%B6%CE%B9-%CE%BA%CE%B1%CE%B6%CE%AF%CE%BD%CE%BF-%CE%B5%CE%BB%CE%BB%CE%AC%CE%B4%CE%B1/";
        let mut cards = no_website_card();
        apply_found_website(
            &mut cards,
            Some("HYM Textile"),
            &[(casino, "Φρύμζι Καζίνο Ελλάδα η Απόλυτη Εμπειρία Νίκης")],
        );
        assert_eq!(cards[0].value, "No website found");
        // An innocent-looking page on the same site is not used either.
        let mut cards = no_website_card();
        apply_found_website(
            &mut cards,
            Some("HYM Textile"),
            &[("https://hymtextile.com/about/", "About"), (casino, "")],
        );
        assert_eq!(cards[0].value, "No website found");
        assert!(decode_percent("%CE%BA%CE%B1%CE%B6%CE%AF%CE%BD%CE%BF").contains("καζίνο"));
        // Without spam, the same site would be shown.
        let mut cards = no_website_card();
        apply_found_website(
            &mut cards,
            Some("HYM Textile"),
            &[("https://hymtextile.com/about/", "About HYM Textile")],
        );
        assert_eq!(cards[0].value, POSSIBLE_WEBSITE);
    }

    #[test]
    fn a_website_from_the_listing_is_never_replaced() {
        let mut cards = no_website_card();
        cards[0].value = "Website found".into();
        apply_found_website(
            &mut cards,
            Some("Golden Steel Mills"),
            &[("https://goldensteelmill.com/", "Home")],
        );
        assert_eq!(cards[0].value, "Website found");
        let mut cards = no_website_card();
        apply_found_website(
            &mut cards,
            None,
            &[("https://goldensteelmill.com/", "Home")],
        );
        assert_eq!(cards[0].value, "No website found");
    }

    fn no_presence() -> Signal {
        Signal {
            label: "Social presence check".into(),
            sub: "not found".into(),
            value: "No presence found".into(),
            signal_type: "caution".into(),
            category: String::new(),
            check_type: String::new(),
        }
    }

    #[test]
    fn no_social_pages_is_info_when_the_platform_proves_the_supplier() {
        let mut cards = alibaba_cards();
        apply_supplier_record(&mut cards, Some(&yingmo_record()));
        cards.push(no_presence());
        soften_no_presence(&mut cards);
        let p = get(&cards, "Social presence check");
        assert_eq!(p.signal_type, "info");
        assert!(p.sub.contains("not counted as a warning"));

        // A platform-verified company (e.g. B2Brazil's badge) too.
        let mut cards = vec![
            build_b2b_verification_signal(&supplier("b2brazil", true, None)),
            no_presence(),
        ];
        soften_no_presence(&mut cards);
        assert_eq!(get(&cards, "Social presence check").signal_type, "info");
    }

    #[test]
    fn no_social_pages_stays_a_warning_without_platform_proof() {
        // Unverified, no track record.
        let mut cards = vec![
            build_b2b_verification_signal(&supplier("alibaba", false, None)),
            no_presence(),
        ];
        soften_no_presence(&mut cards);
        assert_eq!(get(&cards, "Social presence check").signal_type, "caution");
        // A paid membership is not proof.
        let mut cards = vec![
            build_b2b_verification_signal(&supplier("tradewheel", false, Some("Gold"))),
            no_presence(),
        ];
        soften_no_presence(&mut cards);
        assert_eq!(get(&cards, "Social presence check").signal_type, "caution");
    }

    #[test]
    fn exporthub_verification_is_not_offered() {
        let v = build_b2b_verification_signal(&supplier(
            "exporthub",
            false,
            Some("Standard Membership"),
        ));
        assert_eq!(
            (v.value.as_str(), v.signal_type.as_str()),
            ("Not offered", "info")
        );
        assert!(v.sub.contains("Standard Membership"));
        assert!(v.sub.contains("a paid membership level"));
        let free =
            build_b2b_verification_signal(&supplier("exporthub", false, Some("Free Member")));
        assert!(free.sub.contains("free membership level"));
        assert!(!free.sub.contains("paid"));
    }

    #[test]
    fn tradewheel_tier_is_info_never_verified_or_caution() {
        let gold = build_b2b_verification_signal(&supplier("tradewheel", false, Some("Gold")));
        assert_eq!(
            (gold.value.as_str(), gold.signal_type.as_str()),
            ("Gold member", "info")
        );
        assert!(gold.sub.contains("paid membership level"));
        let none = build_b2b_verification_signal(&supplier("tradewheel", false, None));
        assert_eq!(
            (none.value.as_str(), none.signal_type.as_str()),
            ("No badge", "info")
        );
    }

    #[test]
    fn b2bmap_plan_is_info_never_verified_or_caution() {
        let free = build_b2b_verification_signal(&supplier("b2bmap", false, Some("Free Member")));
        assert_eq!(
            (free.value.as_str(), free.signal_type.as_str()),
            ("Free Member", "info")
        );
        assert!(free.sub.contains("b2bmap does not verify companies"));
        // Even if a badge flag were set, b2bmap is never shown as verified.
        let paid = build_b2b_verification_signal(&supplier("b2bmap", true, Some("Gold Member")));
        assert_eq!(
            (paid.value.as_str(), paid.signal_type.as_str()),
            ("Gold Member", "info")
        );
        let none = build_b2b_verification_signal(&supplier("b2bmap", false, None));
        assert_eq!(
            (none.value.as_str(), none.signal_type.as_str()),
            ("Not offered", "info")
        );
    }

    #[test]
    fn unverified_elsewhere_is_still_a_caution() {
        let v = build_b2b_verification_signal(&supplier("alibaba", false, None));
        assert_eq!(
            (v.value.as_str(), v.signal_type.as_str()),
            ("Unverified", "caution")
        );
        assert!(!v.sub.contains("B2Brazil"));
        let b = build_b2b_verification_signal(&supplier("b2brazil", false, None));
        assert!(b.sub.contains("not guaranteed accurate"));
    }

    #[test]
    fn consistent_registration_is_good() {
        let s = build_b2b_claude_signals(&analysis(true, true));
        let r = get(&s, "Registration consistency");
        assert_eq!(
            (r.value.as_str(), r.signal_type.as_str()),
            ("Confirmed", "good")
        );
    }
}
