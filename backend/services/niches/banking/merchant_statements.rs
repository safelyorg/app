//! A merchant's past merchant statements (banking, Part 2 / KYC): the
//! monthly statements from the card processor the merchant uses today
//! (Stripe, Square, PayPal, a bank's card terminal...), uploaded on the
//! form ("merchant_statement_1" to "merchant_statement_3", one file
//! each; one PDF may hold several months). Claude reads the processor,
//! the business name, and each month's sales, refunds and chargebacks;
//! Safely checks the name, how recent they are, the chargeback share and
//! how much sales move from month to month. Nothing here asks the
//! processor: the card says so ("AI-read"). Plaid (paid) would later
//! check the deposits with the merchant's bank.

use crate::services::features::vendors::{VendorCard, names_match};
use chrono::{Datelike, NaiveDate};
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::Value;

/// Said on the card.
pub const STATEMENTS_AI_READ: &str =
    " AI-read: Safely read the files, it did not check them with the processor.";

/// The newest month older than this (in days, counted from the month's
/// last day) is too old.
pub const MAX_AGE_DAYS: i64 = 90;

/// Chargebacks above this share of sales (1%) are high. Card networks
/// start watching a merchant at about this level.
pub const CHARGEBACK_LIMIT: f64 = 0.01;

/// The best month's sales more than this many times the weakest month's:
/// sales move a lot.
pub const SWING_LIMIT: f64 = 3.0;

/// The upload kinds (one file each).
pub const STATEMENT_KINDS: &[&str] = &[
    "merchant_statement_1",
    "merchant_statement_2",
    "merchant_statement_3",
];

/// True for a merchant statement upload.
pub fn is_statement_kind(kind: &str) -> bool {
    STATEMENT_KINDS.contains(&kind)
}

/// One month on a statement.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct StatementMonth {
    /// "YYYY-MM".
    pub month: Option<String>,
    /// Total card sales (gross) that month.
    #[serde(deserialize_with = "amount")]
    pub sales: Option<f64>,
    #[serde(deserialize_with = "amount")]
    pub refunds: Option<f64>,
    /// Chargebacks (disputes) that month, as money.
    #[serde(deserialize_with = "amount")]
    pub chargebacks: Option<f64>,
}

/// What Claude read on one file.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct MerchantStatement {
    /// True when it is a card processor's statement for a business.
    pub is_merchant_statement: bool,
    /// "Stripe", "Square", "Chase Merchant Services"...
    pub processor: Option<String>,
    /// The business the statement is for, as printed.
    pub business_name: Option<String>,
    /// "USD", "EUR"...
    pub currency: Option<String>,
    pub months: Vec<StatementMonth>,
    pub looks_edited: bool,
    pub notes: Option<String>,
}

/// A number, or a printed amount ("$12,345.60", "1.234"), or nothing.
fn amount<'de, D: Deserializer<'de>>(d: D) -> Result<Option<f64>, D::Error> {
    Ok(match Value::deserialize(d)? {
        Value::Number(n) => n.as_f64(),
        Value::String(s) => {
            let clean: String = s
                .chars()
                .filter(|c| c.is_ascii_digit() || *c == '.' || *c == '-')
                .collect();
            clean.parse().ok()
        }
        _ => None,
    })
}

/// The question Claude is asked about each file.
pub const STATEMENT_QUESTION: &str = "This file was sent to a bank by a business as its past merchant statements \
(the monthly statements from the company that processes its card payments). \
Read it and answer with JSON only, no other text: \
{\"is_merchant_statement\": true or false (is it a card processor's or merchant account statement for a business?), \
\"processor\": string or null (the company that issued it, e.g. Stripe, Square, PayPal, a bank), \
\"business_name\": string or null (the business it is for, exactly as printed), \
\"currency\": string or null (three letters, e.g. USD), \
\"months\": [{\"month\": \"YYYY-MM\", \"sales\": number or null (total card sales that month), \
\"refunds\": number or null, \"chargebacks\": number or null (chargebacks or disputes that month, as money)}] \
(one entry per month the file covers, newest first, at most 12; plain numbers, no currency signs), \
\"looks_edited\": true or false (clear signs of editing: mismatched fonts, pasted or covered numbers, totals that don't add up), \
\"notes\": string or null (one short sentence, only if something looks wrong)}.";

fn card(value: &str, kind: &str, detail: String) -> VendorCard {
    VendorCard {
        key: "merchant_statements".to_string(),
        label: "Merchant statements".to_string(),
        value: value.to_string(),
        kind: kind.to_string(),
        detail,
    }
}

/// "12,345" with a currency sign or code.
fn money(x: f64, currency: Option<&str>) -> String {
    let n = x.abs().round() as u64;
    let digits = n.to_string();
    let mut out = String::new();
    for (i, c) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i).is_multiple_of(3) {
            out.push(',');
        }
        out.push(c);
    }
    let sign = if x < 0.0 { "-" } else { "" };
    match currency.map(str::to_uppercase).as_deref() {
        None | Some("USD") => format!("{sign}${out}"),
        Some(code) => format!("{sign}{out} {code}"),
    }
}

/// "2026-10" → the first day of that month.
fn month_start(m: &str) -> Option<NaiveDate> {
    NaiveDate::parse_from_str(&format!("{}-01", m.trim().get(..7)?), "%Y-%m-%d").ok()
}

fn month_end(start: NaiveDate) -> NaiveDate {
    let (y, m) = if start.month() == 12 {
        (start.year() + 1, 1)
    } else {
        (start.year(), start.month() + 1)
    };
    NaiveDate::from_ymd_opt(y, m, 1)
        .map(|d| d - chrono::Duration::days(1))
        .unwrap_or(start)
}

/// The "Merchant statements" card. `uploaded`: how many statement files
/// were sent (0: "Not uploaded"). `readings`: the files Safely could read
/// (empty: "Not read").
pub fn merchant_statements_card(
    uploaded: usize,
    readings: &[MerchantStatement],
    company: &str,
    today: NaiveDate,
) -> VendorCard {
    if uploaded == 0 {
        return card(
            "Not uploaded",
            "info",
            "The merchant did not upload past merchant statements (the monthly statements from its card processor)."
                .to_string(),
        );
    }
    if readings.is_empty() {
        return card(
            "Not read",
            "info",
            "The files were uploaded but Safely could not read them. Open them and check them yourself."
                .to_string(),
        );
    }
    let mut bad: Vec<String> = Vec::new();
    let mut caution: Vec<String> = Vec::new();
    let mut good: Vec<String> = Vec::new();
    let (mut not_statement, mut too_old, mut high_cb) = (false, false, false);

    if readings.iter().any(|r| r.looks_edited) {
        bad.push("a file shows signs of editing".to_string());
    }
    if readings.iter().any(|r| !r.is_merchant_statement) {
        not_statement = true;
        caution.push("a file doesn't look like a card processor's statement".to_string());
    }
    // The name on each statement: the business.
    let mut names: Vec<&str> = readings
        .iter()
        .filter_map(|r| r.business_name.as_deref())
        .collect();
    names.dedup();
    let wrong: Vec<&str> = names
        .iter()
        .copied()
        .filter(|n| !names_match(n, company))
        .collect();
    if !wrong.is_empty() {
        bad.push(format!(
            "it is for \"{}\", not {company} (fine only if that is the business's trading name)",
            wrong.join("\", \"")
        ));
    } else if let Some(n) = names.first() {
        good.push(format!("it is for \"{n}\""));
    }
    let processors: Vec<&str> = {
        let mut p: Vec<&str> = readings
            .iter()
            .filter_map(|r| r.processor.as_deref())
            .collect();
        p.sort_unstable();
        p.dedup();
        p
    };
    let currency = readings.iter().find_map(|r| r.currency.as_deref());

    // Every month read, once (the first file that has it wins).
    let mut months: Vec<(NaiveDate, &StatementMonth)> = Vec::new();
    for r in readings {
        for m in &r.months {
            if let Some(start) = m.month.as_deref().and_then(month_start)
                && !months.iter().any(|(d, _)| *d == start)
            {
                months.push((start, m));
            }
        }
    }
    months.sort_by_key(|m| std::cmp::Reverse(m.0));

    if months.is_empty() {
        caution.push("Safely could not read the monthly totals".to_string());
    } else {
        let newest = months[0].0;
        let oldest = months[months.len() - 1].0;
        let span = if newest == oldest {
            newest.format("%b %Y").to_string()
        } else {
            format!("{} to {}", oldest.format("%b %Y"), newest.format("%b %Y"))
        };
        let days = (today - month_end(newest)).num_days();
        if days > MAX_AGE_DAYS {
            too_old = true;
            caution.push(format!(
                "the newest month is {}, more than 3 months ago",
                newest.format("%b %Y")
            ));
        } else if newest > today {
            bad.push(format!(
                "a month ({}) is in the future",
                newest.format("%b %Y")
            ));
        } else {
            good.push(format!(
                "{} month{} ({span})",
                months.len(),
                if months.len() == 1 { "" } else { "s" }
            ));
        }

        let sales: Vec<f64> = months.iter().filter_map(|(_, m)| m.sales).collect();
        let total_sales: f64 = sales.iter().sum();
        if !sales.is_empty() {
            good.push(format!(
                "average monthly sales {}",
                money(total_sales / sales.len() as f64, currency)
            ));
        }
        // Chargebacks against sales, over the months that have both.
        let (cb, cb_sales) = months
            .iter()
            .filter_map(|(_, m)| Some((m.chargebacks?, m.sales?)))
            .fold((0.0, 0.0), |(a, b), (c, s)| (a + c, b + s));
        if cb_sales > 0.0 {
            let share = cb / cb_sales;
            let pct = format!("{:.1}%", share * 100.0);
            if share > CHARGEBACK_LIMIT {
                high_cb = true;
                caution.push(format!(
                    "chargebacks are {pct} of sales (above 1%, the level card networks start watching)"
                ));
            } else {
                good.push(format!("chargebacks {pct} of sales"));
            }
        }
        // Sales that move a lot from month to month.
        let positive: Vec<f64> = sales.iter().copied().filter(|s| *s > 0.0).collect();
        if positive.len() >= 2 {
            let (lo, hi) = positive
                .iter()
                .fold((f64::MAX, 0.0_f64), |(l, h), s| (l.min(*s), h.max(*s)));
            if hi > lo * SWING_LIMIT {
                caution.push(format!(
                    "sales move a lot from month to month ({} to {})",
                    money(lo, currency),
                    money(hi, currency)
                ));
            }
        }
    }

    let by = if processors.is_empty() {
        String::new()
    } else {
        format!(" From {}.", processors.join(", "))
    };
    let notes: String = readings
        .iter()
        .filter_map(|r| r.notes.as_deref())
        .map(|n| format!(" {n}"))
        .collect();
    if !bad.is_empty() {
        card(
            "Doesn't match",
            "bad",
            format!(
                "The merchant statements don't match: {}.{by}{notes} Ask the merchant for the original statements, or get them from the processor.{STATEMENTS_AI_READ}",
                bad.iter()
                    .chain(caution.iter())
                    .cloned()
                    .collect::<Vec<_>>()
                    .join("; ")
            ),
        )
    } else if !caution.is_empty() {
        let value = if not_statement {
            "Not a merchant statement"
        } else if high_cb {
            "High chargebacks"
        } else if too_old {
            "Too old"
        } else {
            "Check it"
        };
        card(
            value,
            "caution",
            format!(
                "Look at the statements yourself: {}.{by}{notes} Ask for the last 3 months from the merchant's card processor.{STATEMENTS_AI_READ}",
                caution.join("; ")
            ),
        )
    } else if !good.is_empty() {
        card(
            "Matches",
            "good",
            format!(
                "The merchant statements: {}.{by}{STATEMENTS_AI_READ}",
                good.join(", ")
            ),
        )
    } else {
        card(
            "Nothing to compare",
            "info",
            "Safely read the files but found no business name or monthly totals to compare. Open them and check them yourself."
                .to_string(),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn today() -> NaiveDate {
        NaiveDate::from_ymd_opt(2026, 12, 17).unwrap()
    }

    fn month(m: &str, sales: f64, chargebacks: f64) -> StatementMonth {
        StatementMonth {
            month: Some(m.into()),
            sales: Some(sales),
            refunds: Some(0.0),
            chargebacks: Some(chargebacks),
        }
    }

    fn statement() -> MerchantStatement {
        MerchantStatement {
            is_merchant_statement: true,
            processor: Some("Square".into()),
            business_name: Some("Sunrise Cafe LLC".into()),
            currency: Some("USD".into()),
            months: vec![
                month("2026-11", 42_000.0, 80.0),
                month("2026-10", 39_500.0, 0.0),
                month("2026-09", 41_200.0, 120.0),
            ],
            ..Default::default()
        }
    }

    fn check(r: &[MerchantStatement]) -> VendorCard {
        merchant_statements_card(r.len(), r, "Sunrise Cafe LLC", today())
    }

    #[test]
    fn three_recent_months_for_the_business() {
        let c = check(&[statement()]);
        assert_eq!((c.value.as_str(), c.kind.as_str()), ("Matches", "good"));
        assert!(c.detail.contains("3 months (Sep 2026 to Nov 2026)"));
        assert!(c.detail.contains("$40,900"));
        assert!(c.detail.contains("Square"));
        assert!(c.detail.contains("AI-read"));
    }

    #[test]
    fn one_month_per_file_is_joined() {
        let mut files = Vec::new();
        for m in statement().months {
            files.push(MerchantStatement {
                months: vec![m],
                ..statement()
            });
        }
        let c = check(&files);
        assert_eq!(c.value, "Matches");
        assert!(c.detail.contains("3 months"));
    }

    #[test]
    fn another_business_or_editing_is_red() {
        let mut s = statement();
        s.business_name = Some("Other Shop Inc".into());
        let c = check(&[s]);
        assert_eq!(
            (c.value.as_str(), c.kind.as_str()),
            ("Doesn't match", "bad")
        );
        assert!(c.detail.contains("Other Shop Inc"));
        let mut s = statement();
        s.looks_edited = true;
        assert_eq!(check(&[s]).kind, "bad");
    }

    #[test]
    fn high_chargebacks_are_yellow() {
        let mut s = statement();
        s.months[0].chargebacks = Some(2_500.0);
        let c = check(&[s]);
        assert_eq!(
            (c.value.as_str(), c.kind.as_str()),
            ("High chargebacks", "caution")
        );
        assert!(c.detail.contains("2.1% of sales"));
    }

    #[test]
    fn old_months_or_big_swings_are_yellow() {
        let mut s = statement();
        s.months = vec![month("2026-07", 40_000.0, 0.0)];
        assert_eq!(check(&[s]).value, "Too old");
        let mut s = statement();
        s.months[1].sales = Some(5_000.0);
        let c = check(&[s]);
        assert_eq!((c.value.as_str(), c.kind.as_str()), ("Check it", "caution"));
        assert!(c.detail.contains("$5,000 to $42,000"));
    }

    #[test]
    fn not_a_statement_is_yellow() {
        let mut s = statement();
        s.is_merchant_statement = false;
        assert_eq!(check(&[s]).value, "Not a merchant statement");
    }

    #[test]
    fn printed_amounts_are_read() {
        let s: MerchantStatement = serde_json::from_value(serde_json::json!({
            "is_merchant_statement": true,
            "business_name": "Sunrise Cafe LLC",
            "months": [{ "month": "2026-11", "sales": "$42,000.50", "chargebacks": null }]
        }))
        .unwrap();
        assert_eq!(s.months[0].sales, Some(42_000.5));
        assert_eq!(check(&[s]).value, "Matches");
    }

    #[test]
    fn missing_or_unread() {
        let c = merchant_statements_card(0, &[], "X", today());
        assert_eq!(c.value, "Not uploaded");
        let c = merchant_statements_card(2, &[], "X", today());
        assert_eq!(c.value, "Not read");
    }
}
