//! Phone type from Twilio Lookup (line type intelligence): whether a
//! merchant's phone is a mobile, a landline, an office VoIP line, or an
//! internet number made online in minutes (Google Voice and the like),
//! which scammers like because it hides who they are. Used for merchants
//! (banking), on the "Phone type" card.
//!
//! Switch: TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN in .env (never
//! written anywhere else). No keys, no credit or no answer: "Not
//! checked", never a warning. Each lookup costs a little (Twilio's line
//! type price); a trial account's free credit covers the first ones.

use serde::Deserialize;
use std::time::Duration;

/// Twilio's answer (only the parts Safely reads).
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct PhoneLookup {
    pub valid: bool,
    pub country_code: Option<String>,
    pub line_type_intelligence: Option<LineType>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct LineType {
    /// "mobile", "landline", "fixedVoip", "nonFixedVoip", "tollFree"...
    #[serde(rename = "type")]
    pub kind: Option<String>,
    pub carrier_name: Option<String>,
    pub error_code: Option<i64>,
}

fn twilio_keys() -> Option<(String, String)> {
    let get = |name: &str| {
        std::env::var(name)
            .ok()
            .map(|v| v.trim().to_string())
            .filter(|v| !v.is_empty())
    };
    Some((get("TWILIO_ACCOUNT_SID")?, get("TWILIO_AUTH_TOKEN")?))
}

/// The number in the form Twilio wants (+ and digits). A 10-digit number
/// without a country code is taken as a US number.
pub fn e164(phone: &str) -> Option<String> {
    let plus = phone.trim_start().starts_with('+') || phone.trim_start().starts_with("00");
    let mut digits: String = phone.chars().filter(char::is_ascii_digit).collect();
    if phone.trim_start().starts_with("00") {
        digits = digits.trim_start_matches("00").to_string();
    }
    if !plus && digits.len() == 10 {
        digits = format!("1{digits}");
    }
    (8..=15)
        .contains(&digits.len())
        .then(|| format!("+{digits}"))
}

/// Asks Twilio about one phone number. None: no keys, or no usable answer.
pub async fn phone_lookup(phone: &str) -> Option<PhoneLookup> {
    let (sid, token) = twilio_keys()?;
    let number = e164(phone)?;
    let url = format!(
        "https://lookups.twilio.com/v2/PhoneNumbers/{}?Fields=line_type_intelligence",
        urlencoding::encode(&number)
    );
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .build()
        .ok()?;
    let answer = match client.get(&url).basic_auth(&sid, Some(&token)).send().await {
        Ok(a) => a,
        Err(e) => {
            eprintln!(
                "Safely: Twilio phone check failed: could not reach Twilio ({})",
                e.without_url()
            );
            return None;
        }
    };
    let status = answer.status();
    let text = answer.text().await.unwrap_or_default();
    if !status.is_success() {
        // Twilio's error text never holds the token.
        eprintln!(
            "Safely: Twilio phone check failed ({status}): {}",
            text.chars().take(300).collect::<String>()
        );
        return None;
    }
    match serde_json::from_str::<PhoneLookup>(&text) {
        Ok(found) => {
            if let Some(code) = found
                .line_type_intelligence
                .as_ref()
                .and_then(|l| l.error_code)
            {
                eprintln!(
                    "Safely: Twilio phone type not given, error {code}: {}",
                    twilio_error_text(code)
                );
            }
            Some(found)
        }
        Err(e) => {
            eprintln!("Safely: Twilio phone check failed: unreadable answer ({e})");
            None
        }
    }
}

/// Twilio's line type error codes, in plain words (twilio.com/docs/api/errors).
pub fn twilio_error_text(code: i64) -> &'static str {
    match code {
        60627 => {
            "the Twilio trial account has used up its lookups; upgrading the account removes the limit"
        }
        60600 => "Twilio has no line data for this number",
        60601 => "Canadian numbers need extra approval from Twilio",
        _ => "Twilio could not get the line type",
    }
}

/// The card's value, colour ("good", "caution", "bad", "info") and text.
/// `found` None: not checked.
pub fn phone_type_verdict(
    phone: &str,
    found: Option<&PhoneLookup>,
) -> (&'static str, &'static str, String) {
    let Some(r) = found else {
        let why = if twilio_keys().is_none() {
            "The phone type check (Twilio) is not switched on."
        } else {
            "Twilio did not answer, so this was not checked. Check again later."
        };
        return ("Not checked", "info", why.to_string());
    };
    if !r.valid {
        return (
            "Not a real number",
            "caution",
            format!(
                "Twilio says {phone} is not a valid phone number. Ask the merchant for the right one."
            ),
        );
    }
    let line = r.line_type_intelligence.as_ref();
    // Twilio answered, but without the line type: say why, no points.
    if let Some(code) = line.and_then(|l| l.error_code) {
        return (
            "Not checked",
            "info",
            format!(
                "{phone} is a valid number, but the line type was not checked: {} (Twilio error {code}).",
                twilio_error_text(code)
            ),
        );
    }
    let carrier = line
        .and_then(|l| l.carrier_name.as_deref())
        .map(str::trim)
        .filter(|c| !c.is_empty())
        .map(|c| format!(" Carrier: {c}."))
        .unwrap_or_default();
    let kind = line.and_then(|l| l.kind.as_deref()).unwrap_or("unknown");
    match kind {
        "mobile" => (
            "Mobile",
            "good",
            format!("{phone} is a mobile number.{carrier}"),
        ),
        "landline" => (
            "Landline",
            "good",
            format!("{phone} is a landline.{carrier}"),
        ),
        "fixedVoip" => (
            "Office internet line",
            "good",
            format!(
                "{phone} is an internet phone line tied to a real device or office, which many businesses use.{carrier}"
            ),
        ),
        "nonFixedVoip" => (
            "Internet number",
            "caution",
            format!(
                "{phone} is an internet number that anyone can get online in minutes (like Google Voice), with no address behind it. Scammers often use these. Call it and ask for another way to reach the business.{carrier}"
            ),
        ),
        "tollFree" => (
            "Toll-free",
            "info",
            format!(
                "{phone} is a toll-free number. Many businesses use these, but they don't show where the business is."
            ),
        ),
        "premium" => (
            "Premium-rate",
            "caution",
            format!(
                "{phone} is a premium-rate number: calling it costs extra. A business rarely gives one as its main phone."
            ),
        ),
        _ => (
            "Unknown type",
            "info",
            format!("Twilio could not tell what kind of line {phone} is.{carrier}"),
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lookup(kind: &str) -> PhoneLookup {
        PhoneLookup {
            valid: true,
            country_code: Some("US".into()),
            line_type_intelligence: Some(LineType {
                kind: Some(kind.into()),
                carrier_name: Some("Test Carrier".into()),
                error_code: None,
            }),
        }
    }

    #[test]
    fn numbers_become_e164() {
        assert_eq!(e164("+92 300 0000000").as_deref(), Some("+923000000000"));
        assert_eq!(e164("(415) 992-9960").as_deref(), Some("+14159929960"));
        assert_eq!(e164("0044 20 7946 0958").as_deref(), Some("+442079460958"));
        assert_eq!(e164("123"), None);
    }

    #[test]
    fn line_types_get_their_colour() {
        let p = "+14159929960";
        assert_eq!(phone_type_verdict(p, Some(&lookup("mobile"))).1, "good");
        assert_eq!(phone_type_verdict(p, Some(&lookup("landline"))).1, "good");
        assert_eq!(phone_type_verdict(p, Some(&lookup("fixedVoip"))).1, "good");
        let (value, kind, text) = phone_type_verdict(p, Some(&lookup("nonFixedVoip")));
        assert_eq!((value, kind), ("Internet number", "caution"));
        assert!(text.contains("Test Carrier"));
        assert_eq!(phone_type_verdict(p, Some(&lookup("tollFree"))).1, "info");
        assert_eq!(phone_type_verdict(p, Some(&lookup("unknown"))).1, "info");
        assert_eq!(phone_type_verdict(p, None).1, "info");
    }

    #[test]
    fn a_twilio_error_says_why() {
        let r: PhoneLookup = serde_json::from_str(
            r#"{"country_code":"PK","valid":true,"line_type_intelligence":{"carrier_name":null,
                "error_code":60627,"mobile_country_code":null,"mobile_network_code":null,"type":null}}"#,
        )
        .unwrap();
        let (value, kind, text) = phone_type_verdict("+923000000000", Some(&r));
        assert_eq!((value, kind), ("Not checked", "info"));
        assert!(text.contains("trial account"));
        assert!(text.contains("60627"));
    }

    #[test]
    fn an_invalid_number_is_yellow() {
        let bad = PhoneLookup {
            valid: false,
            ..Default::default()
        };
        assert_eq!(phone_type_verdict("+1", Some(&bad)).0, "Not a real number");
    }

    #[test]
    fn the_answer_reads_from_twilio_json() {
        let r: PhoneLookup = serde_json::from_str(
            r#"{"calling_country_code":"1","country_code":"US","phone_number":"+14159929960",
                "national_format":"(415) 992-9960","valid":true,"validation_errors":null,
                "line_type_intelligence":{"carrier_name":"T-Mobile USA, Inc.","error_code":null,
                "mobile_country_code":"310","mobile_network_code":"160","type":"mobile"},
                "url":"https://lookups.twilio.com/v2/PhoneNumbers/+14159929960"}"#,
        )
        .unwrap();
        assert!(r.valid);
        assert_eq!(
            r.line_type_intelligence.unwrap().kind.as_deref(),
            Some("mobile")
        );
    }
}
