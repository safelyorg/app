//! Checks only a merchant gets (kind "merchant" in onboarding_checks):
//!
//! - the EIN: 9 digits with a prefix the IRS really gives out; for a
//!   company on the US stock market, the EIN the SEC has for it
//!   (Verified). For other businesses only the format: whether the
//!   number belongs to them needs a paid service (Middesk), later. The
//!   IRS EIN letter the merchant uploads is read by AI (vendor_checks.rs
//!   document_cards, "ein_letter");
//! - the owner's name on the sanctions lists (US, UN, EU).

use crate::models::analysis::Signal;
use crate::services::data_collection::public_records::sanctions;
use crate::services::data_collection::public_records::usa::{SecEin, same_full_name};
use crate::services::niches::manufacturing::vendors::VendorCard;

/// The first two digits the IRS gives EINs (IRS: "How EINs are assigned
/// and valid EIN prefixes", every campus and the internet together).
const EIN_PREFIXES: &[u8] = &[
    1, 2, 3, 4, 5, 6, 10, 11, 12, 13, 14, 15, 16, 20, 21, 22, 23, 24, 25, 26, 27, 30, 31, 32, 33,
    34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 50, 51, 52, 53, 54, 55, 56, 57, 58,
    59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 71, 72, 73, 74, 75, 76, 77, 80, 81, 82, 83, 84, 85, 86,
    87, 88, 90, 91, 92, 93, 94, 95, 98, 99,
];

fn merchant_card(key: &str, label: &str, value: &str, kind: &str, detail: String) -> VendorCard {
    VendorCard {
        key: key.to_string(),
        label: label.to_string(),
        value: value.to_string(),
        kind: kind.to_string(),
        detail,
    }
}

/// The EIN's 9 digits ("12-3456789" and "123456789" are the same), or
/// None when it is not 9 digits.
pub fn ein_digits(text: &str) -> Option<String> {
    let digits: String = text.chars().filter(char::is_ascii_digit).collect();
    let only_number_marks = text
        .chars()
        .all(|c| c.is_ascii_digit() || c == '-' || c == ' ');
    (digits.len() == 9 && only_number_marks).then_some(digits)
}

/// Why an EIN can't be real, or None when its format is fine.
pub fn ein_problem(text: &str) -> Option<&'static str> {
    let Some(digits) = ein_digits(text) else {
        return Some("An EIN has 9 digits, written like 12-3456789.");
    };
    let prefix: u8 = digits[..2].parse().unwrap_or(0);
    if !EIN_PREFIXES.contains(&prefix) {
        return Some("The IRS never gives out EINs starting with these two digits.");
    }
    let first = digits.as_bytes()[0];
    if digits.bytes().all(|b| b == first) || &digits[2..] == "1234567" {
        return Some("The number looks made up.");
    }
    None
}

/// The "EIN" card. With the SEC's answer (`sec`, for a company on the
/// US stock market): "Matches the SEC" (Verified, good) or "Not the
/// SEC's EIN" (a red warning: someone may be using a listed company's
/// name). Otherwise the format only: "Valid format" (a note) or "Not a
/// real EIN" (a warning).
/// The EIN card. `merchant` is the business name the merchant gave: the
/// SEC's EIN is compared only when it is the listed company's whole name,
/// legal form included (Dec 30: a private "Sunrise LLC" was matched with
/// a listed "Sunrise Inc." and called red).
pub fn ein_card(
    ein: Option<&str>,
    sec: Option<&Option<SecEin>>,
    merchant: Option<&str>,
) -> VendorCard {
    let Some(e) = ein.map(str::trim).filter(|e| !e.is_empty()) else {
        return merchant_card(
            "ein",
            "EIN",
            "Not given",
            "info",
            "The merchant did not give an EIN, so this was not checked.".to_string(),
        );
    };
    if let Some(why) = ein_problem(e) {
        return merchant_card(
            "ein",
            "EIN",
            "Not a real EIN",
            "caution",
            format!(
                "{e}: {why} Ask the merchant for the IRS letter that shows its EIN (CP 575 or 147C)."
            ),
        );
    }
    let typed = ein_digits(e).unwrap_or_default();
    match sec {
        Some(Some(SecEin {
            name,
            cik,
            ein: Some(theirs),
        })) => {
            let same_company = merchant.is_some_and(|m| same_full_name(m, name));
            if *theirs != typed && !same_company {
                return merchant_card(
                    "ein",
                    "EIN",
                    "Valid format",
                    "info",
                    format!(
                        "{e} is written like a real EIN. A company on the US stock market has a similar name (\"{name}\", SEC number {cik}) with another EIN, so it is most likely a different company. If the merchant says it is \"{name}\", ask for the IRS letter that shows its EIN."
                    ),
                );
            }
            if *theirs == typed {
                merchant_card(
                    "ein",
                    "EIN",
                    "Matches the SEC",
                    "good",
                    format!(
                        "Verified: the SEC has the same EIN ({e}) for \"{name}\" (SEC number {cik})."
                    ),
                )
            } else {
                merchant_card(
                    "ein",
                    "EIN",
                    "Not the SEC's EIN",
                    "bad",
                    format!(
                        "\"{name}\" is on the US stock market, and the SEC has its EIN as {}-{}, not {e}. Someone may be using a listed company's name. Ask the merchant for the IRS letter that shows its EIN, and contact the company through its official website.",
                        &theirs[..2],
                        &theirs[2..]
                    ),
                )
            }
        }
        Some(Some(SecEin { name, .. })) => merchant_card(
            "ein",
            "EIN",
            "Valid format",
            "info",
            format!(
                "{e} is written like a real EIN. \"{name}\" is on the US stock market, but the SEC shows no EIN to compare. Safely checked the format only."
            ),
        ),
        _ => merchant_card(
            "ein",
            "EIN",
            "Valid format",
            "info",
            format!(
                "{e} is written like a real EIN. Safely checked the format only, not that it belongs to this business: the SEC has EINs only for companies on the US stock market. The IRS letter, if uploaded, is compared below."
            ),
        ),
    }
}

/// The "Owner on sanctions lists" card, from the sanctions check of the
/// owner's name (sanctions_signal). None: the lists were not checked.
pub fn owner_sanctions_card(owner: Option<&str>, found: Option<Signal>) -> VendorCard {
    match (owner.map(str::trim).filter(|o| !o.is_empty()), found) {
        (None, _) => merchant_card(
            "owner_sanctions",
            "Owner on sanctions lists",
            "Not given",
            "info",
            "The merchant did not give the owner's name, so this was not checked.".to_string(),
        ),
        (Some(_), Some(s)) if sanctions::is_match(&s) => merchant_card(
            "owner_sanctions",
            "Owner on sanctions lists",
            "Listed",
            "bad",
            s.sub,
        ),
        (Some(owner), Some(s)) if s.signal_type == "good" => merchant_card(
            "owner_sanctions",
            "Owner on sanctions lists",
            "Not on the lists",
            "good",
            format!("{owner} is not on the US, UN or EU sanctions lists."),
        ),
        (Some(_), _) => merchant_card(
            "owner_sanctions",
            "Owner on sanctions lists",
            "Not checked",
            "info",
            "The sanctions lists were still loading, so the owner's name was not checked. Check again later."
                .to_string(),
        ),
    }
}

/// The vendor checks' texts in a bank's words: "vendor" becomes
/// "merchant", "before you pay" becomes "before you approve", and the
/// bank cards speak of US accounts (a routing number, no IBAN).
pub fn merchant_wording(cards: &mut [VendorCard]) {
    for c in cards.iter_mut() {
        match (c.key.as_str(), c.value.as_str()) {
            ("bank_code", "Not a bank code") => {
                c.value = "Not a routing number".to_string();
                c.detail = "A US routing number has 9 digits. This one does not look like one: it may be mistyped or made up. Ask the merchant for the routing number on a bank statement or a voided check.".to_string();
                continue;
            }
            ("bank_account", "Given") => {
                c.detail = "US account numbers have no check digits, so their format can't be checked. A bank connection (Plaid, later) can confirm the account is the merchant's.".to_string();
                continue;
            }
            _ => {}
        }
        c.label = to_merchant(&c.label);
        c.detail = to_merchant(&c.detail);
    }
}

/// A vendor or supplier text in a bank's words.
pub fn to_merchant(text: &str) -> String {
    text.replace("Vendors", "Merchants")
        .replace("vendors", "merchants")
        .replace("Vendor", "Merchant")
        .replace("vendor", "merchant")
        .replace("Suppliers", "Merchants")
        .replace("suppliers", "merchants")
        .replace("Supplier", "Merchant")
        .replace("supplier", "merchant")
        .replace("before you pay", "before you approve")
        .replace("Before you pay", "Before you approve")
        // The sanctions text is written for a buyer (Dec 30).
        .replace(
            "do not pay or ship anything until you have checked it",
            "do not approve this merchant until you have checked it",
        )
        .replace(
            "Paying a sanctioned company",
            "Doing business with a sanctioned company",
        )
}

/// The outside records' texts (sanctions, GLEIF, SEC...) in a bank's
/// words, on a merchant's result.
pub fn merchant_record_wording(records: &mut [Signal]) {
    for r in records.iter_mut() {
        r.sub = to_merchant(&r.sub);
        r.value = to_merchant(&r.value);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_ein_needs_9_digits_and_a_real_prefix() {
        assert_eq!(ein_problem("12-3456789"), None);
        assert_eq!(ein_problem("953456789"), None);
        assert!(ein_problem("12-34567").is_some());
        assert!(ein_problem("12-3456789-1").is_some());
        assert!(ein_problem("EIN 123456789").is_some());
        // 07, 89 and 00 are never given out.
        assert!(ein_problem("07-3456789").is_some());
        assert!(ein_problem("89-3456789").is_some());
        assert!(ein_problem("00-3456789").is_some());
        // Made-up looking numbers.
        assert!(ein_problem("11-1111111").is_some());
        assert!(ein_problem("12-1234567").is_some());
    }

    #[test]
    fn the_ein_card() {
        assert_eq!(
            ein_card(Some("12-3456789"), None, None).value,
            "Valid format"
        );
        assert_eq!(ein_card(Some("12-3456789"), None, None).kind, "info");
        assert_eq!(
            ein_card(Some("07-3456789"), None, None).value,
            "Not a real EIN"
        );
        assert_eq!(ein_card(Some("07-3456789"), None, None).kind, "caution");
        assert_eq!(ein_card(None, None, None).value, "Not given");
        // A listed company: the SEC's EIN.
        let sec = |ein: Option<&str>| {
            Some(SecEin {
                name: "Apple Inc.".to_string(),
                cik: 320193,
                ein: ein.map(str::to_string),
            })
        };
        let same = ein_card(
            Some("94-2404110"),
            Some(&sec(Some("942404110"))),
            Some("Apple Inc"),
        );
        assert_eq!(
            (same.value.as_str(), same.kind.as_str()),
            ("Matches the SEC", "good")
        );
        assert!(same.detail.starts_with("Verified"));
        let other = ein_card(
            Some("12-3456789"),
            Some(&sec(Some("942404110"))),
            Some("APPLE, INC."),
        );
        assert_eq!(
            (other.value.as_str(), other.kind.as_str()),
            ("Not the SEC's EIN", "bad")
        );
        // Another legal form: most likely another company, a note only.
        let similar = ein_card(
            Some("12-3456789"),
            Some(&sec(Some("942404110"))),
            Some("Apple LLC"),
        );
        assert_eq!(
            (similar.value.as_str(), similar.kind.as_str()),
            ("Valid format", "info")
        );
        assert!(similar.detail.contains("most likely a different company"));
        assert!(other.detail.contains("94-2404110"));
        assert_eq!(
            ein_card(Some("12-3456789"), Some(&sec(None)), None).value,
            "Valid format"
        );
        assert_eq!(
            ein_card(Some("12-3456789"), Some(&None), None).value,
            "Valid format"
        );
    }

    #[test]
    fn the_owner_card() {
        let signal = |kind: &str| Signal {
            label: "Sanctions lists".to_string(),
            value: String::new(),
            sub: "On the US list (SDN).".to_string(),
            signal_type: kind.to_string(),
            category: "outside_records".to_string(),
            check_type: "existence".to_string(),
        };
        let listed = owner_sanctions_card(Some("John Doe"), Some(signal("bad")));
        assert_eq!(
            (listed.value.as_str(), listed.kind.as_str()),
            ("Listed", "bad")
        );
        // A match as the sanctions check gives it today ("caution").
        let listed = owner_sanctions_card(Some("John Doe"), Some(signal("caution")));
        assert_eq!(
            (listed.value.as_str(), listed.kind.as_str()),
            ("Listed", "bad")
        );
        let clean = owner_sanctions_card(Some("John Doe"), Some(signal("good")));
        assert_eq!(clean.value, "Not on the lists");
        assert_eq!(
            owner_sanctions_card(Some("John Doe"), None).value,
            "Not checked"
        );
        assert_eq!(owner_sanctions_card(None, None).value, "Not given");
    }

    #[test]
    fn sanctions_text_speaks_of_approving() {
        let text = to_merchant(
            "It may be a different company with the same name, but do not pay or ship anything until you have checked it on the official list (x). Paying a sanctioned company can be against the law.",
        );
        assert!(text.contains("do not approve this merchant until you have checked it"));
        assert!(text.contains("Doing business with a sanctioned company can be against the law."));
        assert!(!text.contains("pay or ship"));
    }

    #[test]
    fn a_merchant_reads_merchant_words() {
        let mut cards = vec![
            merchant_card(
                "email_code",
                "Email confirmed",
                "Confirmed",
                "good",
                "The vendor typed the code.".to_string(),
            ),
            merchant_card(
                "bank_code",
                "Bank code",
                "Not a bank code",
                "caution",
                "Ask the vendor for the bank's SWIFT/BIC.".to_string(),
            ),
            merchant_card(
                "bank_name",
                "Bank account name",
                "Different name",
                "caution",
                "Ask why before you pay.".to_string(),
            ),
        ];
        merchant_wording(&mut cards);
        assert_eq!(cards[0].detail, "The merchant typed the code.");
        assert_eq!(cards[1].value, "Not a routing number");
        assert!(cards[1].detail.contains("routing number"));
        assert_eq!(cards[2].detail, "Ask why before you approve.");
    }
}
