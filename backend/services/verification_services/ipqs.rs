//! Email fraud history from IPQualityScore (ipqualityscore.com): whether
//! an email was recently used for fraud (chargebacks, fake sign-ups),
//! is a throwaway address, or has a high fraud score across IPQS's
//! network. Used for merchants (banking), on the "Email fraud history"
//! card.
//!
//! Switch: IPQS_API_KEY in .env (the key is never written anywhere
//! else). No key, no credits left or no answer: "Not checked", never a
//! warning. The free plan has 1,000 lookups.
//!
//! IPQS's own guide: a fraud score of 75 or more is suspicious, 90 or
//! more is risky.

use serde::Deserialize;
use std::time::Duration;

/// IPQS's answer for one email (only the parts Safely reads).
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct EmailReputation {
    pub success: bool,
    pub message: String,
    pub valid: bool,
    pub disposable: bool,
    /// Recent verified abuse (chargeback, fake sign-up...) in the last
    /// few days, across IPQS's network.
    pub recent_abuse: bool,
    /// In a recent database leak (common; not a warning on its own).
    pub leaked: bool,
    pub fraud_score: f64,
    pub timed_out: bool,
    pub first_seen: Option<FirstSeen>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct FirstSeen {
    /// "2 years ago".
    pub human: String,
}

/// Suspicious from this fraud score (IPQS: "75+ suspicious").
pub const SUSPICIOUS_SCORE: f64 = 75.0;
/// Risky from this fraud score (IPQS: "90+ risky").
pub const RISKY_SCORE: f64 = 90.0;

pub fn ipqs_key() -> Option<String> {
    std::env::var("IPQS_API_KEY")
        .ok()
        .map(|k| k.trim().to_string())
        .filter(|k| !k.is_empty())
}

/// Asks IPQS about one email. None: no key, or no usable answer.
pub async fn email_reputation(email: &str) -> Option<EmailReputation> {
    let key = ipqs_key()?;
    let email = email.trim();
    if !email.contains('@') {
        return None;
    }
    let url = format!(
        "https://www.ipqualityscore.com/api/json/email/{key}/{}?timeout=10&abuse_strictness=0",
        urlencoding::encode(email)
    );
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .build()
        .ok()?;
    let answer = match client.get(&url).send().await {
        Ok(a) => a,
        Err(e) => {
            // Without the address: it holds the key.
            eprintln!(
                "Safely: IPQS email check failed: could not reach IPQS ({})",
                e.without_url()
            );
            return None;
        }
    };
    let status = answer.status();
    let text = answer.text().await.unwrap_or_default();
    if !status.is_success() {
        eprintln!(
            "Safely: IPQS email check failed ({status}): {}",
            short(&text)
        );
        return None;
    }
    let found: EmailReputation = match serde_json::from_str(&text) {
        Ok(f) => f,
        Err(e) => {
            eprintln!(
                "Safely: IPQS email check failed: unreadable answer ({e}): {}",
                short(&text)
            );
            return None;
        }
    };
    if !found.success {
        // E.g. no credits left, or the account is not confirmed yet.
        // The message never holds the key.
        eprintln!("Safely: IPQS email check failed: {}", found.message);
        return None;
    }
    Some(found)
}

/// The first 300 characters of IPQS's answer, for the log.
fn short(text: &str) -> String {
    text.chars().take(300).collect()
}

/// The card's value, colour ("good", "caution", "bad", "info") and text.
/// `found` None: not checked.
pub fn email_fraud_verdict(
    email: &str,
    found: Option<&EmailReputation>,
) -> (&'static str, &'static str, String) {
    let Some(r) = found else {
        let why = if ipqs_key().is_none() {
            "The email fraud check (IPQualityScore) is not switched on."
        } else {
            "IPQualityScore did not answer, so this was not checked. Check again later."
        };
        return ("Not checked", "info", why.to_string());
    };
    let score = r.fraud_score.round() as i64;
    let seen = r
        .first_seen
        .as_ref()
        .map(|f| f.human.trim())
        .filter(|h| !h.is_empty())
        .map(|h| format!(" IPQualityScore first saw this email {h}."))
        .unwrap_or_default();
    let leaked = if r.leaked {
        " It was in a recent data leak, so someone else may have its password."
    } else {
        ""
    };
    if r.recent_abuse {
        return (
            "Recent fraud",
            "bad",
            format!(
                "IPQualityScore saw {email} used for fraud in the last few days (a chargeback, a fake sign-up or a hacked account). Fraud score {score} of 100.{leaked}{seen}"
            ),
        );
    }
    if r.disposable {
        return (
            "Throwaway email",
            "bad",
            format!(
                "{email} is a throwaway address from a temporary email service. Real businesses don't use these.{seen}"
            ),
        );
    }
    if r.fraud_score >= RISKY_SCORE {
        return (
            "High fraud score",
            "bad",
            format!(
                "IPQualityScore gives {email} a fraud score of {score} of 100 (90 or more is risky).{leaked}{seen}"
            ),
        );
    }
    if r.fraud_score >= SUSPICIOUS_SCORE {
        return (
            "Suspicious",
            "caution",
            format!(
                "IPQualityScore gives {email} a fraud score of {score} of 100 (75 or more is suspicious, not always fraud).{leaked}{seen}"
            ),
        );
    }
    (
        "No fraud found",
        "good",
        format!(
            "IPQualityScore has no recent fraud for {email}. Fraud score {score} of 100.{leaked}{seen}"
        ),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rep(score: f64) -> EmailReputation {
        EmailReputation {
            success: true,
            valid: true,
            fraud_score: score,
            ..Default::default()
        }
    }

    #[test]
    fn the_fraud_score_sets_the_colour() {
        assert_eq!(email_fraud_verdict("a@b.com", Some(&rep(10.0))).1, "good");
        assert_eq!(
            email_fraud_verdict("a@b.com", Some(&rep(75.0))).1,
            "caution"
        );
        assert_eq!(email_fraud_verdict("a@b.com", Some(&rep(90.0))).1, "bad");
    }

    #[test]
    fn recent_abuse_and_throwaway_emails_are_red() {
        let abuse = EmailReputation {
            recent_abuse: true,
            ..rep(20.0)
        };
        assert_eq!(
            email_fraud_verdict("a@b.com", Some(&abuse)).0,
            "Recent fraud"
        );
        let throwaway = EmailReputation {
            disposable: true,
            ..rep(20.0)
        };
        assert_eq!(
            email_fraud_verdict("a@b.com", Some(&throwaway)).0,
            "Throwaway email"
        );
    }

    #[test]
    fn a_leak_alone_is_not_a_warning() {
        let leaked = EmailReputation {
            leaked: true,
            ..rep(20.0)
        };
        let (value, kind, text) = email_fraud_verdict("a@b.com", Some(&leaked));
        assert_eq!((value, kind), ("No fraud found", "good"));
        assert!(text.contains("data leak"));
    }

    #[test]
    fn no_answer_is_not_checked() {
        assert_eq!(email_fraud_verdict("a@b.com", None).1, "info");
    }

    #[test]
    fn the_answer_reads_from_ipqs_json() {
        let r: EmailReputation = serde_json::from_str(
            r#"{"success":true,"valid":true,"disposable":false,"recent_abuse":false,
                "leaked":true,"fraud_score":25,"timed_out":false,
                "first_seen":{"human":"3 years ago","timestamp":1,"iso":"x"},
                "deliverability":"high"}"#,
        )
        .unwrap();
        assert_eq!(r.fraud_score, 25.0);
        assert!(r.leaked);
        assert_eq!(r.first_seen.unwrap().human, "3 years ago");
    }
}
