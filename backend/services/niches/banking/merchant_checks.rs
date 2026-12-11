//! Checks only a merchant gets (kind "merchant" in onboarding_checks):
//!
//! - the EIN: 9 digits with a prefix the IRS really gives out. Only the
//!   format: whether the number belongs to this business needs the IRS
//!   or a paid service (Middesk), switched on later;
//! - the owner's name on the sanctions lists (US, UN, EU).

use crate::models::analysis::Signal;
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

/// The "EIN" card: "Valid format" (a note: the format only, not who the
/// number belongs to) or "Not a real EIN" (a warning).
pub fn ein_card(ein: Option<&str>) -> VendorCard {
    match ein.map(str::trim).filter(|e| !e.is_empty()) {
        None => merchant_card(
            "ein",
            "EIN",
            "Not given",
            "info",
            "The merchant did not give an EIN, so this was not checked.".to_string(),
        ),
        Some(e) => match ein_problem(e) {
            Some(why) => merchant_card(
                "ein",
                "EIN",
                "Not a real EIN",
                "caution",
                format!(
                    "{e}: {why} Ask the merchant for the IRS letter that shows its EIN (CP 575 or 147C)."
                ),
            ),
            None => merchant_card(
                "ein",
                "EIN",
                "Valid format",
                "info",
                format!(
                    "{e} is written like a real EIN. Safely checked the format only, not that it belongs to this business."
                ),
            ),
        },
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
        (Some(_), Some(s)) if s.signal_type == "bad" => merchant_card(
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

fn to_merchant(text: &str) -> String {
    text.replace("Vendors", "Merchants")
        .replace("vendors", "merchants")
        .replace("Vendor", "Merchant")
        .replace("vendor", "merchant")
        .replace("before you pay", "before you approve")
        .replace("Before you pay", "Before you approve")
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
        assert_eq!(ein_card(Some("12-3456789")).value, "Valid format");
        assert_eq!(ein_card(Some("12-3456789")).kind, "info");
        assert_eq!(ein_card(Some("07-3456789")).value, "Not a real EIN");
        assert_eq!(ein_card(Some("07-3456789")).kind, "caution");
        assert_eq!(ein_card(None).value, "Not given");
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
        let clean = owner_sanctions_card(Some("John Doe"), Some(signal("good")));
        assert_eq!(clean.value, "Not on the lists");
        assert_eq!(
            owner_sanctions_card(Some("John Doe"), None).value,
            "Not checked"
        );
        assert_eq!(owner_sanctions_card(None, None).value, "Not given");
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
