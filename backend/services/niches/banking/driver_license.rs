//! A merchant owner's US driver's license (banking, Part 2 / KYC). The
//! merchant uploads two photos on the form:
//!
//! - the front ("license_front"): read by Claude (name, birth date,
//!   license number, expiry, address);
//! - the back ("license_back"): every US license has a PDF417 barcode
//!   with the same details (the AAMVA standard). Safely reads it itself
//!   (the rxing library), with no outside service.
//!
//! The cards compare the two sides, the expiry date, the owner's name and
//! the address. Nothing here asks the state (DMV) if the license is real:
//! every card says so ("AI-read"). Stripe Identity or Persona can do that
//! later (paid).

use crate::services::features::vendors::{VendorCard, names_match};
use chrono::{Datelike, NaiveDate};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

/// Said on every license card.
pub const LICENSE_AI_READ: &str =
    " AI-read: Safely read the photos, it did not check the license with the state (DMV).";

fn card(key: &str, label: &str, value: &str, kind: &str, detail: String) -> VendorCard {
    VendorCard {
        key: key.to_string(),
        label: label.to_string(),
        value: value.to_string(),
        kind: kind.to_string(),
        detail,
    }
}

// ───────────────────────── the front (Claude) ─────────────────────────

/// What Claude read on the front of the license.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct LicenseFront {
    /// True when the photo really shows a driver's license or state ID.
    pub is_license: bool,
    pub first_name: Option<String>,
    pub last_name: Option<String>,
    /// As printed (e.g. "03/14/1988").
    pub date_of_birth: Option<String>,
    pub license_number: Option<String>,
    pub expiry_date: Option<String>,
    pub address: Option<String>,
    /// Two letters, e.g. "TX".
    pub state: Option<String>,
    /// Clear signs of editing (mismatched fonts, pasted photo or text).
    pub looks_edited: bool,
    pub notes: Option<String>,
}

/// The question Claude is asked about the front photo.
pub const FRONT_QUESTION: &str = "This is a photo of the front of a US driver's license or state ID, sent to a bank that is checking a business owner. \
Read it and answer with JSON only, no other text: \
{\"is_license\": true or false (does it really show a US driver's license or state ID?), \
\"first_name\": string or null, \"last_name\": string or null, \
\"date_of_birth\": string or null (as printed), \"license_number\": string or null, \
\"expiry_date\": string or null (as printed), \"address\": string or null (one line), \"state\": string or null (two letters), \
\"looks_edited\": true or false (clear signs of editing: mismatched fonts, pasted photo or text, covered parts), \
\"notes\": string or null (one short sentence, only if something looks wrong)}. \
Write names and numbers exactly as the license shows them.";

// ───────────────────────── the back (barcode) ─────────────────────────

/// What the barcode on the back says (AAMVA fields).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct LicenseBarcode {
    pub first_name: Option<String>,
    pub middle_name: Option<String>,
    pub last_name: Option<String>,
    /// YYYY-MM-DD.
    pub date_of_birth: Option<String>,
    /// YYYY-MM-DD.
    pub expiry_date: Option<String>,
    pub license_number: Option<String>,
    pub street: Option<String>,
    pub city: Option<String>,
    pub state: Option<String>,
    pub zip: Option<String>,
}

/// The back's result, saved with the file so it is read once.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "result", rename_all = "snake_case")]
pub enum BackResult {
    /// The barcode was read.
    Read(LicenseBarcode),
    /// No barcode found in the photo (blurry, cut off, a PDF...).
    NoBarcode,
}

/// An AAMVA date: MMDDCCYY (US) or CCYYMMDD (Canada).
fn aamva_date(raw: &str) -> Option<String> {
    let d: String = raw.chars().filter(char::is_ascii_digit).collect();
    if d.len() != 8 {
        return None;
    }
    let us = NaiveDate::from_ymd_opt(
        d[4..8].parse().ok()?,
        d[0..2].parse().ok()?,
        d[2..4].parse().ok()?,
    );
    let ca = NaiveDate::from_ymd_opt(
        d[0..4].parse().ok()?,
        d[4..6].parse().ok()?,
        d[6..8].parse().ok()?,
    );
    us.or(ca).map(|x| x.format("%Y-%m-%d").to_string())
}

/// Reads the AAMVA text of a license barcode (element IDs like "DCS"
/// last name, "DAC" first name, "DBB" birth date). None when it is not a
/// license barcode.
pub fn parse_aamva(text: &str) -> Option<LicenseBarcode> {
    if !text.contains("ANSI") && !text.contains("AAMVA") {
        return None;
    }
    let mut fields: BTreeMap<String, String> = BTreeMap::new();
    for raw_line in text.split(['\n', '\r', '\u{1e}']) {
        let mut line = raw_line.trim();
        // The first element follows the subfile name ("DL" or "ID").
        if let Some(i) = line.find("DLDAQ").or_else(|| line.find("IDDAQ")) {
            line = &line[i + 2..];
        }
        if line.len() > 3
            && line.starts_with('D')
            && line[..3].chars().all(|c| c.is_ascii_uppercase())
        {
            fields
                .entry(line[..3].to_string())
                .or_insert_with(|| line[3..].trim().to_string());
        }
    }
    let get = |id: &str| {
        fields
            .get(id)
            .map(|v| v.trim().to_string())
            .filter(|v| !v.is_empty() && v != "NONE" && v != "unavl")
    };
    let barcode = LicenseBarcode {
        first_name: get("DAC").or_else(|| get("DCT")),
        middle_name: get("DAD"),
        last_name: get("DCS").or_else(|| get("DAB")),
        date_of_birth: get("DBB").and_then(|d| aamva_date(&d)),
        expiry_date: get("DBA").and_then(|d| aamva_date(&d)),
        license_number: get("DAQ"),
        street: get("DAG"),
        city: get("DAI"),
        state: get("DAJ"),
        zip: get("DAK").map(|z| z.chars().take(5).collect()),
    };
    (barcode.last_name.is_some() || barcode.license_number.is_some()).then_some(barcode)
}

/// Finds and reads the PDF417 barcode in a photo of the back (JPEG,
/// PNG or WebP). Slow on big photos, so it runs off the async threads.
pub async fn read_back(bytes: Vec<u8>) -> BackResult {
    let found = tokio::task::spawn_blocking(move || {
        let mut hints = rxing::DecodeHints::default().with(rxing::DecodeHintValue::TryHarder(true));
        rxing::helpers::detect_in_buffer_with_hints(
            &bytes,
            Some(rxing::BarcodeFormat::PDF_417),
            &mut hints,
        )
        .ok()
        .map(|r| r.getText().to_string())
    })
    .await
    .ok()
    .flatten();
    match found.as_deref().and_then(parse_aamva) {
        Some(b) => BackResult::Read(b),
        None => BackResult::NoBarcode,
    }
}

// ───────────────────────── the cards ─────────────────────────

/// A printed date ("03/14/1988", "1988-03-14", "14 MAR 1988") as YYYY-MM-DD.
pub fn printed_date(text: &str) -> Option<String> {
    let t = text.trim();
    for fmt in [
        "%B %d, %Y",
        "%B %d %Y",
        "%d %B %Y",
        "%m/%d/%Y",
        "%m-%d-%Y",
        "%Y-%m-%d",
        "%d %b %Y",
        "%b %d %Y",
        "%b %d, %Y",
        "%m.%d.%Y",
    ] {
        // A two-digit year ("10-05-17", read as year 17) is not a date
        // Safely can trust: dates before 1900 are dropped.
        if let Ok(d) = NaiveDate::parse_from_str(t, fmt)
            && d.year() >= 1900
        {
            return Some(d.format("%Y-%m-%d").to_string());
        }
    }
    None
}

fn clean_number(n: &str) -> String {
    n.chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .collect::<String>()
        .to_uppercase()
}

fn full_name(first: Option<&str>, last: Option<&str>) -> Option<String> {
    let name = [first, last]
        .into_iter()
        .flatten()
        .collect::<Vec<_>>()
        .join(" ");
    (!name.trim().is_empty()).then_some(name)
}

/// The license cards. `front` / `back`: None when that photo was not
/// uploaded (or the front could not be read). Nothing uploaded: one
/// "Not uploaded" card.
pub fn license_cards(
    front_uploaded: bool,
    front: Option<&LicenseFront>,
    back: Option<&BackResult>,
    owner_name: Option<&str>,
    business_address: Option<&str>,
    today: NaiveDate,
) -> Vec<VendorCard> {
    if !front_uploaded && back.is_none() {
        return vec![card(
            "license",
            "Driver's license",
            "Not uploaded",
            "info",
            "The merchant did not upload the owner's driver's license.".to_string(),
        )];
    }
    let barcode = match back {
        Some(BackResult::Read(b)) => Some(b),
        _ => None,
    };
    // Not a US license (another country's, or not a license at all) and
    // no US barcode: only the first card judges it; the others aren't
    // read from it.
    let front_seen = front;
    let not_us = front.is_some_and(|f| !f.is_license) && barcode.is_none();
    let front = if not_us { None } else { front };
    let mut cards = Vec::new();

    // 1. Is it a license at all, and do the two sides match?
    let mut problems: Vec<String> = Vec::new();
    let mut same: Vec<&str> = Vec::new();
    if let Some(f) = front_seen {
        if !f.is_license {
            problems.push(
                "the front photo doesn't look like a US driver's license or state ID".to_string(),
            );
        }
        if f.looks_edited {
            problems.push("the front shows signs of editing".to_string());
        }
    }
    if let (Some(f), Some(b)) = (front, barcode) {
        let front_name = full_name(f.first_name.as_deref(), f.last_name.as_deref());
        let back_name = full_name(b.first_name.as_deref(), b.last_name.as_deref());
        match (front_name.as_deref(), back_name.as_deref()) {
            (Some(x), Some(y)) if names_match(x, y) => same.push("name"),
            (Some(x), Some(y)) => problems.push(format!(
                "the name on the front (\"{x}\") is not the one in the barcode (\"{y}\")"
            )),
            _ => {}
        }
        match (
            f.date_of_birth.as_deref().and_then(printed_date),
            b.date_of_birth.as_deref(),
        ) {
            (Some(x), Some(y)) if x == y => same.push("birth date"),
            (Some(x), Some(y)) => problems.push(format!(
                "the birth date on the front ({x}) is not the one in the barcode ({y})"
            )),
            _ => {}
        }
        match (f.license_number.as_deref(), b.license_number.as_deref()) {
            (Some(x), Some(y)) if clean_number(x) == clean_number(y) => same.push("license number"),
            (Some(x), Some(y)) => problems.push(format!(
                "the license number on the front ({x}) is not the one in the barcode ({y})"
            )),
            _ => {}
        }
    }
    cards.push(if !problems.is_empty() {
        let mut detail = format!("Something is wrong with this license: {}.", problems.join("; "));
        if let Some(n) = front_seen.and_then(|f| f.notes.as_deref()) {
            detail.push(' ');
            detail.push_str(n);
        }
        detail.push_str(" A fake license often gets this wrong. Ask for a video call with the owner holding the license.");
        detail.push_str(LICENSE_AI_READ);
        card("license_match", "License front vs barcode", "Doesn't match", "bad", detail)
    } else if !same.is_empty() {
        card(
            "license_match",
            "License front vs barcode",
            "Match",
            "good",
            format!("The front and the barcode on the back show the same {}.{LICENSE_AI_READ}", same.join(", ")),
        )
    } else {
        let why = match (front_uploaded, back) {
            (_, None) => "The back of the license was not uploaded, so its barcode could not be compared with the front.",
            (_, Some(BackResult::NoBarcode)) => "Safely could not read the barcode on the back. Ask for a sharper, straight photo of the whole back.",
            (false, _) => "The front of the license was not uploaded, so it could not be compared with the barcode.",
            (true, _) => "Safely could not read the front clearly enough to compare it with the barcode.",
        };
        card("license_match", "License front vs barcode", "Not compared", "info", why.to_string())
    });

    // 2. The expiry date (the barcode first: it is read exactly).
    let expiry = barcode.and_then(|b| b.expiry_date.clone()).or_else(|| {
        front
            .and_then(|f| f.expiry_date.as_deref())
            .and_then(printed_date)
    });
    cards.push(
        match expiry
            .as_deref()
            .and_then(|e| NaiveDate::parse_from_str(e, "%Y-%m-%d").ok())
        {
            Some(d) if d < today => card(
                "license_expiry",
                "License expiry",
                "Expired",
                "bad",
                format!(
                    "The license expired on {d}. Ask the owner for a valid one.{LICENSE_AI_READ}"
                ),
            ),
            Some(d) => card(
                "license_expiry",
                "License expiry",
                "Valid",
                "good",
                format!("The license is valid until {d}.{LICENSE_AI_READ}"),
            ),
            None => card(
                "license_expiry",
                "License expiry",
                "Not read",
                "info",
                "Safely could not read the expiry date. Check it on the photo yourself."
                    .to_string(),
            ),
        },
    );

    // 3. The name against the owner in the form.
    let license_name = barcode
        .and_then(|b| full_name(b.first_name.as_deref(), b.last_name.as_deref()))
        .or_else(|| front.and_then(|f| full_name(f.first_name.as_deref(), f.last_name.as_deref())));
    let owner = owner_name.map(str::trim).filter(|o| !o.is_empty());
    cards.push(match (license_name.as_deref(), owner) {
        (Some(l), Some(o)) if names_match(l, o) => card(
            "license_owner",
            "License name vs owner",
            "Same person",
            "good",
            format!("The license is in the owner's name, {l}.{LICENSE_AI_READ}"),
        ),
        (Some(l), Some(o)) => card(
            "license_owner",
            "License name vs owner",
            "Another person",
            "bad",
            format!("The license is in the name \"{l}\", but the owner in the form is \"{o}\". Ask why before you approve.{LICENSE_AI_READ}"),
        ),
        _ => card(
            "license_owner",
            "License name vs owner",
            "Not compared",
            "info",
            "Safely could not read the name on the license, or no owner was given.".to_string(),
        ),
    });

    // 4. The address: an owner usually lives somewhere else than the
    // business, so a different address is only a note.
    let license_address = license_address(front, back);
    let business = business_address.map(str::trim).filter(|a| !a.is_empty());
    cards.push(match (license_address.as_deref(), business) {
        (Some(l), Some(b)) if same_address(l, b) => card(
            "license_address",
            "License address",
            "Same as the business",
            "good",
            format!("The license address is the business address: {l}.{LICENSE_AI_READ}"),
        ),
        (Some(l), _) => card(
            "license_address",
            "License address",
            "Owner's home",
            "info",
            format!("The license address is {l}. It's usually the owner's home, so it can differ from the business address. Use it if you need to reach the owner.{LICENSE_AI_READ}"),
        ),
        (None, _) => card(
            "license_address",
            "License address",
            "Not read",
            "info",
            "Safely could not read the address on the license.".to_string(),
        ),
    });
    cards
}

/// The owner's address from the license: the barcode first (read
/// exactly), else the front. None for a non-US license.
pub fn license_address(front: Option<&LicenseFront>, back: Option<&BackResult>) -> Option<String> {
    let barcode = match back {
        Some(BackResult::Read(b)) => Some(b),
        _ => None,
    };
    if front.is_some_and(|f| !f.is_license) && barcode.is_none() {
        return None;
    }
    barcode
        .and_then(|b| {
            let parts: Vec<&str> = [
                b.street.as_deref(),
                b.city.as_deref(),
                b.state.as_deref(),
                b.zip.as_deref(),
            ]
            .into_iter()
            .flatten()
            .collect();
            (!parts.is_empty()).then(|| parts.join(", "))
        })
        .or_else(|| front.and_then(|f| f.address.clone()))
}

/// Two addresses are the same when the house number and the street's
/// first word match, and the zip code too when both have one.
pub fn same_address(a: &str, b: &str) -> bool {
    let words = |s: &str| {
        s.to_lowercase()
            .split(|c: char| !c.is_alphanumeric())
            .filter(|w| !w.is_empty())
            .map(str::to_string)
            .collect::<Vec<_>>()
    };
    let (x, y) = (words(a), words(b));
    let number = |w: &[String]| {
        w.iter()
            .find(|t| t.chars().all(|c| c.is_ascii_digit()))
            .cloned()
    };
    let street = |w: &[String]| {
        w.iter()
            .find(|t| t.chars().all(char::is_alphabetic))
            .cloned()
    };
    let zip = |w: &[String]| {
        w.iter()
            .rev()
            .find(|t| t.len() == 5 && t.chars().all(|c| c.is_ascii_digit()))
            .cloned()
    };
    let zips_ok = match (zip(&x), zip(&y)) {
        (Some(p), Some(q)) => p == q,
        _ => true,
    };
    number(&x).is_some() && number(&x) == number(&y) && street(&x) == street(&y) && zips_ok
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A made-up license (AAMVA sample layout), not a real person.
    pub const SAMPLE: &str = "@\n\u{1e}\rANSI 636015090002DL00410278ZT03190008DLDAQT1234567\nDCSSAMPLE\nDDEN\nDACJANE\nDDFN\nDADQ\nDDGN\nDCAC\nDCBNONE\nDCDNONE\nDBD01012024\nDBB03141988\nDBA03142030\nDBC2\nDAU066 IN\nDAYBRO\nDAG123 MAIN ST\nDAIAUSTIN\nDAJTX\nDAK787010000  \nDCF0123456789\nDCGUSA\nDCK12345\r";

    fn today() -> NaiveDate {
        NaiveDate::from_ymd_opt(2026, 12, 16).unwrap()
    }

    fn front() -> LicenseFront {
        LicenseFront {
            is_license: true,
            first_name: Some("JANE".into()),
            last_name: Some("SAMPLE".into()),
            date_of_birth: Some("03/14/1988".into()),
            license_number: Some("T1234567".into()),
            expiry_date: Some("03/14/2030".into()),
            address: Some("123 MAIN ST, AUSTIN, TX 78701".into()),
            state: Some("TX".into()),
            ..Default::default()
        }
    }

    #[test]
    fn the_barcode_text_is_read() {
        let b = parse_aamva(SAMPLE).unwrap();
        assert_eq!(b.first_name.as_deref(), Some("JANE"));
        assert_eq!(b.last_name.as_deref(), Some("SAMPLE"));
        assert_eq!(b.date_of_birth.as_deref(), Some("1988-03-14"));
        assert_eq!(b.expiry_date.as_deref(), Some("2030-03-14"));
        assert_eq!(b.license_number.as_deref(), Some("T1234567"));
        assert_eq!(b.zip.as_deref(), Some("78701"));
        assert!(parse_aamva("hello").is_none());
    }

    #[test]
    fn a_matching_license() {
        let back = BackResult::Read(parse_aamva(SAMPLE).unwrap());
        let c = license_cards(
            true,
            Some(&front()),
            Some(&back),
            Some("Jane Sample"),
            Some("123 Main St, Austin, TX 78701"),
            today(),
        );
        let v: Vec<(&str, &str)> = c
            .iter()
            .map(|c| (c.key.as_str(), c.kind.as_str()))
            .collect();
        assert_eq!(
            v,
            [
                ("license_match", "good"),
                ("license_expiry", "good"),
                ("license_owner", "good"),
                ("license_address", "good")
            ]
        );
        assert!(c[0].detail.contains("AI-read"));
    }

    #[test]
    fn a_fake_or_wrong_license() {
        let back = BackResult::Read(parse_aamva(SAMPLE).unwrap());
        let mut f = front();
        f.date_of_birth = Some("03/14/1990".into());
        let c = license_cards(
            true,
            Some(&f),
            Some(&back),
            Some("Bilal Khan"),
            Some("9 Oak Rd, Dallas, TX 75201"),
            today(),
        );
        assert_eq!(
            (c[0].value.as_str(), c[0].kind.as_str()),
            ("Doesn't match", "bad")
        );
        assert!(c[0].detail.contains("birth date"));
        assert_eq!(c[2].value, "Another person");
        assert_eq!(
            (c[3].value.as_str(), c[3].kind.as_str()),
            ("Owner's home", "info")
        );
        // Expired.
        let late = NaiveDate::from_ymd_opt(2031, 1, 1).unwrap();
        let c = license_cards(true, Some(&front()), Some(&back), None, None, late);
        assert_eq!(c[1].value, "Expired");
    }

    #[test]
    fn missing_photos() {
        let c = license_cards(false, None, None, Some("Jane Sample"), None, today());
        assert_eq!(
            (c.len(), c[0].key.as_str(), c[0].value.as_str()),
            (1, "license", "Not uploaded")
        );
        let c = license_cards(
            true,
            Some(&front()),
            Some(&BackResult::NoBarcode),
            Some("Jane Sample"),
            None,
            today(),
        );
        assert_eq!(c[0].value, "Not compared");
        assert!(c[0].detail.contains("barcode"));
        // The front alone still gives the expiry and the name.
        assert_eq!(c[1].value, "Valid");
        assert_eq!(c[2].value, "Same person");
    }

    #[test]
    fn another_country_license_is_not_read_further() {
        let uk = LicenseFront {
            is_license: false,
            last_name: Some("SAMPLE".into()),
            first_name: Some("A.".into()),
            expiry_date: Some("10-05-17".into()),
            address: Some("HEATHROW, LONDON".into()),
            notes: Some("This is a UK driving licence.".into()),
            ..Default::default()
        };
        let c = license_cards(
            true,
            Some(&uk),
            Some(&BackResult::NoBarcode),
            Some("Bilal Khan"),
            None,
            today(),
        );
        assert_eq!(
            (c[0].value.as_str(), c[0].kind.as_str()),
            ("Doesn't match", "bad")
        );
        assert!(c[0].detail.contains("UK"));
        assert_eq!(c[1].value, "Not read");
        assert_eq!(c[2].value, "Not compared");
        assert_eq!(c[3].value, "Not read");
        assert!(c[1..].iter().all(|c| c.kind == "info"));
    }

    #[test]
    fn printed_dates() {
        assert_eq!(printed_date("10-05-17"), None);
        assert_eq!(printed_date("03/14/1988").as_deref(), Some("1988-03-14"));
        assert_eq!(printed_date("1988-03-14").as_deref(), Some("1988-03-14"));
        assert_eq!(printed_date("14 Mar 1988").as_deref(), Some("1988-03-14"));
        assert_eq!(aamva_date("19880314").as_deref(), Some("1988-03-14"));
    }

    #[tokio::test]
    async fn a_real_barcode_photo_is_read() {
        use rxing::Writer;
        let matrix = rxing::pdf417::PDF417Writer
            .encode(SAMPLE, &rxing::BarcodeFormat::PDF_417, 600, 200)
            .unwrap();
        let img: image::DynamicImage = (&matrix).into();
        let mut png = Vec::new();
        img.write_to(&mut std::io::Cursor::new(&mut png), image::ImageFormat::Png)
            .unwrap();
        match read_back(png).await {
            BackResult::Read(b) => assert_eq!(b.license_number.as_deref(), Some("T1234567")),
            BackResult::NoBarcode => panic!("the barcode was not read"),
        }
        assert_eq!(
            read_back(b"not an image".to_vec()).await,
            BackResult::NoBarcode
        );
    }
}
