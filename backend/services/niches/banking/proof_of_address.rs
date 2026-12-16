//! A merchant's proof of address (banking, Part 2 / KYC): a recent
//! utility bill (electricity, water, gas, internet), bank statement or
//! lease, uploaded on the form ("address_proof"). Claude reads the name,
//! the address and the date; Safely compares them with the business,
//! the owner, the business address and the address on the owner's
//! driver's license. Nothing here asks the company that issued the bill:
//! the card says so ("AI-read").

use crate::services::features::vendors::{VendorCard, names_match};
use crate::services::niches::banking::driver_license::{printed_date, same_address};
use chrono::NaiveDate;
use serde::{Deserialize, Serialize};

/// Said on the card.
pub const ADDRESS_AI_READ: &str =
    " AI-read: Safely read the file, it did not check it with the company that issued it.";

/// A proof of address older than this (in days) is too old to count.
pub const MAX_AGE_DAYS: i64 = 90;

/// What Claude read on the document.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct AddressProof {
    /// "utility bill", "bank statement", "lease", "other".
    pub document_type: Option<String>,
    /// True when it is a document that can prove an address.
    pub is_address_proof: bool,
    /// The person or company the document is addressed to.
    pub name: Option<String>,
    /// One line.
    pub address: Option<String>,
    /// The date the document was issued, as printed.
    pub issue_date: Option<String>,
    /// Who issued it (the utility company or bank).
    pub issuer: Option<String>,
    pub looks_edited: bool,
    pub notes: Option<String>,
}

/// The question Claude is asked about the file.
pub const ADDRESS_QUESTION: &str = "This file was sent to a bank as proof of a business's or its owner's address. \
Read it and answer with JSON only, no other text: \
{\"document_type\": string or null (\"utility bill\", \"bank statement\", \"lease\", \"tax document\", \"other\"), \
\"is_address_proof\": true or false (is it a bill, statement, lease or official letter that shows a name and an address?), \
\"name\": string or null (who it is addressed to), \"address\": string or null (one line), \
\"issue_date\": string or null (the date of the bill or statement, as printed), \"issuer\": string or null (company or bank that sent it), \
\"looks_edited\": true or false (clear signs of editing: mismatched fonts, pasted or covered text), \
\"notes\": string or null (one short sentence, only if something looks wrong)}. \
Write names and addresses exactly as the document shows them.";

fn card(value: &str, kind: &str, detail: String) -> VendorCard {
    VendorCard {
        key: "address_proof".to_string(),
        label: "Proof of address".to_string(),
        value: value.to_string(),
        kind: kind.to_string(),
        detail,
    }
}

/// The "Proof of address" card. `uploaded` false: "Not uploaded".
/// `reading` None: uploaded but not read.
pub fn address_proof_card(
    uploaded: bool,
    reading: Option<&AddressProof>,
    company: &str,
    owner: Option<&str>,
    business_address: Option<&str>,
    license_address: Option<&str>,
    today: NaiveDate,
) -> VendorCard {
    if !uploaded {
        return card(
            "Not uploaded",
            "info",
            "The merchant did not upload a proof of address (a recent utility bill or bank statement).".to_string(),
        );
    }
    let Some(r) = reading else {
        return card(
            "Not read",
            "info",
            "The file was uploaded but Safely could not read it. Open it and check it yourself."
                .to_string(),
        );
    };
    let what = r
        .document_type
        .clone()
        .unwrap_or_else(|| "document".to_string());
    let mut bad: Vec<String> = Vec::new();
    let mut caution: Vec<String> = Vec::new();
    let mut good: Vec<String> = Vec::new();

    if !r.is_address_proof {
        caution.push(
            "it doesn't look like a bill, statement or lease that can prove an address".to_string(),
        );
    }
    if r.looks_edited {
        bad.push("it shows signs of editing".to_string());
    }
    // The name: the business or the owner.
    match r.name.as_deref() {
        Some(n) if names_match(n, company) || owner.is_some_and(|o| names_match(n, o)) => {
            good.push(format!("it is addressed to \"{n}\""))
        }
        Some(n) => bad.push(format!(
            "it is addressed to \"{n}\", not the business or the owner{}",
            owner.map(|o| format!(" ({o})")).unwrap_or_default()
        )),
        None => {}
    }
    // The address: the business's, or the owner's home on the license.
    if let Some(a) = r.address.as_deref() {
        if business_address.is_some_and(|b| same_address(a, b)) {
            good.push("the address is the business address".to_string());
        } else if license_address.is_some_and(|l| same_address(a, l)) {
            good.push("the address is the owner's home on the driver's license".to_string());
        } else {
            bad.push(format!(
                "the address on it ({a}) is not the business address{}",
                if license_address.is_some() {
                    " or the owner's license address"
                } else {
                    ""
                }
            ));
        }
    }
    // The date: recent enough.
    match r.issue_date.as_deref().and_then(printed_date) {
        Some(d) => {
            if let Ok(date) = NaiveDate::parse_from_str(&d, "%Y-%m-%d") {
                let days = (today - date).num_days();
                if days > MAX_AGE_DAYS {
                    caution.push(format!("it is from {d}, more than 3 months ago"));
                } else if days < -31 {
                    bad.push(format!("its date ({d}) is in the future"));
                } else {
                    good.push(format!("it is recent ({d})"));
                }
            }
        }
        None => caution.push("Safely could not read its date".to_string()),
    }

    let issuer = r
        .issuer
        .as_deref()
        .map(|i| format!(" Issued by {i}."))
        .unwrap_or_default();
    let notes = r
        .notes
        .as_deref()
        .map(|n| format!(" {n}"))
        .unwrap_or_default();
    if !bad.is_empty() {
        card(
            "Doesn't match",
            "bad",
            format!(
                "The {what} doesn't match: {}.{issuer}{notes} Ask the merchant for another proof of address.{ADDRESS_AI_READ}",
                bad.iter()
                    .chain(caution.iter())
                    .cloned()
                    .collect::<Vec<_>>()
                    .join("; ")
            ),
        )
    } else if !caution.is_empty() {
        let value = if !r.is_address_proof {
            "Not a proof of address"
        } else if caution.iter().any(|c| c.contains("3 months")) {
            "Too old"
        } else {
            "Check it"
        };
        card(
            value,
            "caution",
            format!(
                "Look at the {what} yourself: {}.{issuer}{notes} A proof of address should be a bill or statement from the last 3 months.{ADDRESS_AI_READ}",
                caution.join("; ")
            ),
        )
    } else if !good.is_empty() {
        card(
            "Matches",
            "good",
            format!("The {what}: {}.{issuer}{ADDRESS_AI_READ}", good.join(", ")),
        )
    } else {
        card(
            "Nothing to compare",
            "info",
            format!(
                "Safely read the {what} but found no name or address to compare. Open it and check it yourself."
            ),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn today() -> NaiveDate {
        NaiveDate::from_ymd_opt(2026, 12, 16).unwrap()
    }

    fn bill() -> AddressProof {
        AddressProof {
            document_type: Some("utility bill".into()),
            is_address_proof: true,
            name: Some("Sunrise Cafe LLC".into()),
            address: Some("123 Main St, Austin, TX 78701".into()),
            issue_date: Some("November 28, 2026".into()),
            issuer: Some("Austin Energy".into()),
            ..Default::default()
        }
    }

    fn check(r: &AddressProof) -> VendorCard {
        address_proof_card(
            true,
            Some(r),
            "Sunrise Cafe LLC",
            Some("Jane Sample"),
            Some("123 Main Street, Austin, TX 78701"),
            Some("9 Oak Rd, Dallas, TX 75201"),
            today(),
        )
    }

    #[test]
    fn a_recent_bill_for_the_business() {
        let c = check(&bill());
        assert_eq!((c.value.as_str(), c.kind.as_str()), ("Matches", "good"));
        assert!(c.detail.contains("Austin Energy"));
        assert!(c.detail.contains("AI-read"));
    }

    #[test]
    fn the_owner_at_home_also_counts() {
        let mut b = bill();
        b.name = Some("Jane Sample".into());
        b.address = Some("9 Oak Road, Dallas, TX 75201".into());
        assert_eq!(check(&b).value, "Matches");
    }

    #[test]
    fn wrong_name_or_address_is_red() {
        let mut b = bill();
        b.name = Some("John Other".into());
        let c = check(&b);
        assert_eq!(
            (c.value.as_str(), c.kind.as_str()),
            ("Doesn't match", "bad")
        );
        assert!(c.detail.contains("John Other"));
        let mut b = bill();
        b.address = Some("55 Elm St, Miami, FL 33101".into());
        assert_eq!(check(&b).kind, "bad");
        let mut b = bill();
        b.looks_edited = true;
        assert_eq!(check(&b).kind, "bad");
    }

    #[test]
    fn old_or_not_a_bill_is_yellow() {
        let mut b = bill();
        b.issue_date = Some("03/01/2026".into());
        let c = check(&b);
        assert_eq!((c.value.as_str(), c.kind.as_str()), ("Too old", "caution"));
        let mut b = bill();
        b.is_address_proof = false;
        assert_eq!(check(&b).value, "Not a proof of address");
    }

    #[test]
    fn missing_or_unread() {
        let c = address_proof_card(false, None, "X", None, None, None, today());
        assert_eq!(c.value, "Not uploaded");
        let c = address_proof_card(true, None, "X", None, None, None, today());
        assert_eq!(c.value, "Not read");
    }
}
