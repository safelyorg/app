use crate::models::analysis::{RiskLevel, Signal};
use crate::models::fraud_reports::ReportTypes;
use crate::models::sellers::Sellers;
use crate::services::data_collection::websites::website_score_from_signals;
use crate::services::features::analysis::b2b_score_from_signals;
use crate::services::features::auth::extract_user_id;
use crate::services::features::fraud_reports::{
    already_reported, count_fraud_reports, report_floor, report_points,
};
use crate::services::features::network_memory::fraud_report_history;
use crate::services::features::risk_factors::{derive_risk_factors, not_enough_information_factor};
use crate::services::features::sellers::find_seller;
use crate::services::features::team_history::scan_owner_for_viewer;
use crate::services::features::vendors::refresh_report_cards;
use crate::{errors::fraud_reports::FraudReportError, models::fraud_reports::FraudReportsRequest};
use axum::{
    Json,
    extract::{Path, State},
    http::HeaderMap,
};
use serde::Deserialize;
use serde_json::{Value, from_value, json, to_value};
use sqlx::{Pool, Postgres, query, query_as, query_scalar};
use uuid::Uuid;

/// The platform's stored name ("thomasnet", "b2bmap") from what the
/// extension sends. The extension shows the platform with capitals
/// ("ThomasNet", "B2BMap") and has been sending that shown name,
/// while sellers are saved under the lower-case name - so the seller was
/// never found and every report failed. Spaces and dashes are removed
/// too: "Wholesale Central" is saved as "wholesalecentral" and
/// "Made-in-China" as "madeinchina", "Global Sources" as
/// "globalsources".
fn platform_key(platform: &str) -> String {
    platform
        .chars()
        .filter(|c| c.is_alphanumeric())
        .collect::<String>()
        .to_lowercase()
}

/// The risk level for a score: the same bands as the scan (analyze.rs).
pub fn risk_level_for(score: i16) -> RiskLevel {
    match score {
        i16::MIN..=33 => RiskLevel::Low,
        34..=66 => RiskLevel::Caution,
        _ => RiskLevel::High,
    }
}

/// True for the "Safely history" line built from scam reports ("No scam
/// reports", "Reported once", "Reported 3 times"). The line built from
/// past scores ("New to Safely", "Checked before") is left alone.
fn is_report_history(signal: &Signal) -> bool {
    signal.label == "Safely history"
        && (signal.value == "No scam reports" || signal.value.starts_with("Reported"))
}

/// Puts the new report count into the "Safely history" line.
fn refresh_report_history(signals: &mut [Signal], total_reports: i64) {
    for signal in signals.iter_mut().filter(|s| is_report_history(s)) {
        *signal = fraud_report_history(total_reports);
    }
}

/// The "Company details: Couldn't be loaded" note. The scan adds it
/// after scoring (analyze.rs), so it is left out when scoring again.
fn is_company_page_note(signal: &Signal) -> bool {
    signal.label == "Company details" && signal.value == "Couldn't be loaded"
}

/// A saved scan's new score after a report: scored again from the saved
/// check results with the new report count - exactly the score a new
/// scan would give. A scan whose checks can't be read gets the old score
/// plus what this one report adds, and at least the report minimum.
///
/// `platform` picks the points table: a scan of a seller's own website
/// (platform "website") is scored with the website points
/// (standards/websites.json), every other platform with the B2B points -
/// the same split `handlers/analyze.rs` makes between `analyze()` and
/// `check_website()`.
fn new_score(
    old_score: i16,
    signals: Option<&[Signal]>,
    total_reports: i64,
    platform: &str,
) -> i16 {
    match signals {
        Some(signals) => {
            let scored: Vec<Signal> = signals
                .iter()
                .filter(|s| !is_company_page_note(s))
                .cloned()
                .collect();
            if platform == crate::services::data_collection::websites::PLATFORM {
                website_score_from_signals(&scored, total_reports)
            } else {
                b2b_score_from_signals(&scored, total_reports)
            }
        }
        None => {
            let added = report_points(total_reports) - report_points(total_reports - 1);
            (old_score + added)
                .max(report_floor(total_reports))
                .clamp(0, 100)
        }
    }
}

/// Updates every saved scan of this seller, from every user - score,
/// level, the "Safely history" line and the reasons - so everyone's
/// dashboard shows the new report count without scanning again.
///
/// Returns the new score and level of the reporter's latest scan of the
/// seller, or None when they have no saved scan of it.
async fn refresh_seller_scans(
    pool: &Pool<Postgres>,
    seller_id: Uuid,
    user_id: Uuid,
    total_reports: i64,
) -> Result<Option<(i16, RiskLevel)>, FraudReportError> {
    let internal = |e: String| FraudReportError::InternalError(e);
    let scans: Vec<(Uuid, Option<Uuid>, i16, Value, String)> = query_as(
        "SELECT a.id, a.user_id, a.risk_score, a.signals, l.platform
         FROM analysis a
         JOIN listings l ON a.listing_id = l.id
         WHERE l.seller_id = $1
         ORDER BY a.created_at DESC",
    )
    .bind(seller_id)
    .fetch_all(pool)
    .await
    .map_err(|e| internal(e.to_string()))?;

    let mut latest = None;
    for (id, scan_user, old_score, signals_json, platform) in scans {
        // A scan whose saved checks can't be read keeps its checks and
        // reasons; only its score changes.
        let mut parsed: Option<Vec<Signal>> = from_value(signals_json).ok();
        // The "Safely history" line gets the new count first, so the
        // score is worked out from the same checks a new scan would see.
        if let Some(signals) = parsed.as_mut() {
            refresh_report_history(signals, total_reports);
        }
        let score = new_score(old_score, parsed.as_deref(), total_reports, &platform);
        let level = risk_level_for(score);

        if let Some(signals) = parsed {
            let mut factors = derive_risk_factors(&signals);
            if let Some(note) = not_enough_information_factor(&signals) {
                factors.push(note);
            }
            let signals_json = to_value(&signals).map_err(|e| internal(e.to_string()))?;
            let factors_json = to_value(&factors).map_err(|e| internal(e.to_string()))?;
            query(
                "UPDATE analysis
                 SET risk_score = $1, risk_level = $2, signals = $3, risk_factors = $4
                 WHERE id = $5",
            )
            .bind(score)
            .bind(&level)
            .bind(signals_json)
            .bind(factors_json)
            .bind(id)
            .execute(pool)
            .await
            .map_err(|e| internal(e.to_string()))?;
        } else {
            query("UPDATE analysis SET risk_score = $1, risk_level = $2 WHERE id = $3")
                .bind(score)
                .bind(&level)
                .bind(id)
                .execute(pool)
                .await
                .map_err(|e| internal(e.to_string()))?;
        }

        // Newest first, so the first scan of the reporter is their latest.
        if latest.is_none() && scan_user == Some(user_id) {
            latest = Some((score, level));
        }
    }
    Ok(latest)
}

/// POST /api/v1/reports
///
/// It records a real, permanent fraud report against a seller, and
/// immediately updates that seller's stored verification status to
/// "reported" - not just a temporary, in-memory display change, but a
/// genuine, lasting update to their real record.
///
/// It confirms who's genuinely signed in - reporting doesn't cost real
/// money the way /analyze does, but still requires a real account, so a
/// stranger's website can't silently submit fake reports through an
/// innocent visitor's browser, and every report stays tied to a genuine
/// person. It then finds the real seller being reported, saves the
/// report itself, and updates the seller's status to reflect it.
///
/// Each person can report a seller once: a second report gets 409
/// "already_reported" (checked here, and by a database rule from
/// migration 0015 in case two reports arrive at the same moment).
///
/// It also updates every saved scan of the seller, from every user
/// (refresh_seller_scans), and returns the new score and level of the
/// latest one ("risk_score" / "risk_level", null when there is none),
/// which the extension shows instead of working it out itself.
pub async fn create_fraud_report(
    State(pool): State<Pool<Postgres>>,
    headers: HeaderMap,
    Json(request): Json<FraudReportsRequest>,
) -> Result<Json<Value>, FraudReportError> {
    let user_id = extract_user_id(&headers, &pool)
        .await
        .map_err(|_| FraudReportError::InternalError("Failed to verify session".to_string()))?
        .ok_or(FraudReportError::Unauthorized)?;

    let platform = platform_key(&request.platform);
    let platform_id = request.platform_id.as_deref().unwrap_or("");

    let seller = find_seller(&pool, &platform, platform_id)
        .await
        .map_err(|e| FraudReportError::InternalError(e.to_string()))?
        .ok_or_else(|| {
            eprintln!(
                "Safely: report failed - no seller saved for platform \"{}\" and id \"{}\"",
                platform, platform_id
            );
            FraudReportError::NotFound("Seller not found".to_string())
        })?;

    file_report(
        &pool,
        user_id,
        &seller,
        &request.report_type,
        request.description.as_deref(),
        request.listing_url.as_deref(),
    )
    .await
    .map(Json)
}

/// Saves one person's scam report on a seller and updates the seller's
/// saved scans, and vendor / merchant checks with the same name. Used by the extension (create_fraud_report) and by the
/// dashboard's result page (report_from_history), so both work the same.
async fn file_report(
    pool: &Pool<Postgres>,
    user_id: Uuid,
    seller: &Sellers,
    report_type: &ReportTypes,
    description: Option<&str>,
    listing_url: Option<&str>,
) -> Result<Value, FraudReportError> {
    let platform = &seller.platform;
    let platform_id = &seller.platform_id;
    let reported = already_reported(pool, user_id, seller.id)
        .await
        .map_err(|e| FraudReportError::InternalError(e.to_string()))?;
    if reported {
        return Err(FraudReportError::AlreadyReported);
    }

    let id = Uuid::now_v7();
    query(
        "INSERT INTO fraud_reports (
            id, seller_id, platform, platform_id,
            report_type, description, listing_url, user_id, reported_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())",
    )
    .bind(id)
    .bind(seller.id)
    .bind(platform)
    .bind(platform_id)
    .bind(report_type)
    .bind(description)
    .bind(listing_url)
    .bind(user_id)
    .execute(pool)
    .await
    .map_err(|e| match e.as_database_error() {
        // Two reports from the same person arrived at once and the
        // database rule stopped the second one.
        Some(db) if db.is_unique_violation() => FraudReportError::AlreadyReported,
        _ => FraudReportError::InternalError(e.to_string()),
    })?;

    query("UPDATE sellers SET verification = 'reported' WHERE id = $1")
        .bind(seller.id)
        .execute(pool)
        .await
        .map_err(|e| FraudReportError::InternalError(e.to_string()))?;

    let total_reports = count_fraud_reports(pool, seller.id)
        .await
        .map_err(|e| FraudReportError::InternalError(e.to_string()))?;
    let latest = refresh_seller_scans(pool, seller.id, user_id, total_reports).await?;
    // Vendor and merchant checks of a company with the same name get
    // their "Scam reports" card and score updated too (vendors.rs).
    if let Some(name) = seller.name.as_deref() {
        refresh_report_cards(pool, name).await;
    }

    Ok(match latest {
        Some((risk_score, risk_level)) => json!({
            "success": true,
            "risk_score": risk_score,
            "risk_level": risk_level,
        }),
        None => json!({ "success": true, "risk_score": null, "risk_level": null }),
    })
}

/// What the dashboard sends to report the seller of a saved scan.
#[derive(Debug, Deserialize)]
pub struct HistoryReportRequest {
    pub report_type: ReportTypes,
    #[serde(default)]
    pub description: Option<String>,
}

/// POST /api/v1/history/{id}/report
///
/// "Report as scam" on the dashboard's result page, for a person who did
/// not report the seller from the extension. The scan must be theirs or
/// a teammate's (team_history.rs). Same rules as the extension: one
/// report per person per seller (409), and every saved scan of the
/// seller gets its new score.
pub async fn report_from_history(
    State(pool): State<Pool<Postgres>>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(request): Json<HistoryReportRequest>,
) -> Result<Json<Value>, FraudReportError> {
    let user_id = extract_user_id(&headers, &pool)
        .await
        .map_err(|_| FraudReportError::InternalError("Failed to verify session".to_string()))?
        .ok_or(FraudReportError::Unauthorized)?;
    let allowed = scan_owner_for_viewer(&pool, id, user_id)
        .await
        .map_err(|e| FraudReportError::InternalError(e.to_string()))?;
    if allowed.is_none() {
        return Err(FraudReportError::NotFound("Scan not found".to_string()));
    }
    // The scan's listing gives the seller and the listing's address.
    let seller: Sellers = query_as(
        "SELECT s.* FROM analysis a
         JOIN listings l ON l.id = a.listing_id
         JOIN sellers s ON s.id = l.seller_id
         WHERE a.id = $1",
    )
    .bind(id)
    .fetch_optional(&pool)
    .await
    .map_err(|e| FraudReportError::InternalError(e.to_string()))?
    .ok_or_else(|| FraudReportError::NotFound("Seller not found".to_string()))?;
    let listing_url: Option<String> = query_scalar(
        "SELECT l.listing_url FROM analysis a JOIN listings l ON l.id = a.listing_id WHERE a.id = $1",
    )
    .bind(id)
    .fetch_optional(&pool)
    .await
    .map_err(|e| FraudReportError::InternalError(e.to_string()))?;
    let description = request
        .description
        .as_deref()
        .map(str::trim)
        .filter(|d| !d.is_empty());
    file_report(
        &pool,
        user_id,
        &seller,
        &request.report_type,
        description,
        listing_url.as_deref(),
    )
    .await
    .map(Json)
}

#[cfg(test)]
mod tests {
    use super::{
        is_report_history, new_score, platform_key, refresh_report_history, risk_level_for,
    };
    use crate::models::analysis::{RiskLevel, Signal};

    fn sig(label: &str, value: &str, signal_type: &str) -> Signal {
        Signal {
            label: label.to_string(),
            sub: String::new(),
            value: value.to_string(),
            signal_type: signal_type.to_string(),
            category: String::new(),
            check_type: String::new(),
        }
    }

    #[test]
    fn supplier_scores_follow_the_report_table() {
        // A clean supplier with only the history line.
        let signals = vec![sig("Safely history", "No scam reports", "info")];
        let score = |n| new_score(0, Some(&signals), n, "alibaba");
        // One report adds a little, never a jump.
        assert!(score(1) >= score(0) && score(1) <= score(0) + 5);
        // Then the minimum rises step by step.
        assert_eq!([2, 3, 4, 5, 6, 9].map(score), [35, 67, 77, 87, 95, 95]);
    }

    #[test]
    fn a_higher_supplier_score_is_kept() {
        let signals = vec![
            sig("Payment terms", "Western Union only", "bad"),
            sig("Safely history", "No scam reports", "info"),
        ];
        let before = new_score(0, Some(&signals), 0, "alibaba");
        assert!(new_score(0, Some(&signals), 2, "alibaba") >= before.max(35));
    }

    #[test]
    fn the_company_details_note_does_not_change_the_score() {
        let plain = vec![sig("Safely history", "No scam reports", "info")];
        let mut with_note = plain.clone();
        with_note.push(sig("Company details", "Couldn't be loaded", "info"));
        assert_eq!(
            new_score(0, Some(&plain), 1, "alibaba"),
            new_score(0, Some(&with_note), 1, "alibaba")
        );
    }

    #[test]
    fn unreadable_supplier_checks_still_reach_the_minimum() {
        assert_eq!(new_score(20, None, 2, "alibaba"), 35);
        assert_eq!(new_score(20, None, 1, "alibaba"), 25);
    }

    #[test]
    fn a_website_scan_is_scored_with_website_points_not_b2b_points() {
        // "Payment at checkout" is a website-only card (standards/websites.json
        // gives it 25 warning points); standards/b2b.json has no such
        // card, so it scores 0 points there. Enough other signals are
        // included so confidence stays above "low" (which would otherwise
        // force both scores to the same not-enough-information floor) -
        // this checks the website points table is actually used for
        // platform "website", not the B2B one.
        let signals = vec![
            sig("Payment at checkout", "Risky methods only", "caution"),
            sig("Business details", "Shown", "good"),
            sig("Contact info", "Given", "good"),
            sig("Overall legitimacy check", "Confirmed", "good"),
            sig("Urgency language", "None found", "good"),
            sig("Prices", "normal", "good"),
            sig("Safely history", "No scam reports", "info"),
        ];
        let website_score = new_score(0, Some(&signals), 0, "website");
        let b2b_score = new_score(0, Some(&signals), 0, "alibaba");
        assert_ne!(website_score, b2b_score);
    }

    #[test]
    fn the_history_line_shows_the_new_count() {
        let mut signals = vec![
            sig("Safely history", "Reported once", "bad"),
            sig("Founded", "2010", "good"),
        ];
        refresh_report_history(&mut signals, 3);
        assert_eq!(signals[0].value, "Reported 3 times");
        assert_eq!(signals[1].value, "2010");
        // The past-scores version of the line is left alone.
        assert!(!is_report_history(&sig(
            "Safely history",
            "New to Safely",
            "info"
        )));
    }

    #[test]
    fn risk_levels_use_the_scan_bands() {
        assert!(matches!(risk_level_for(33), RiskLevel::Low));
        assert!(matches!(risk_level_for(34), RiskLevel::Caution));
        assert!(matches!(risk_level_for(66), RiskLevel::Caution));
        assert!(matches!(risk_level_for(67), RiskLevel::High));
    }

    #[test]
    fn shown_platform_names_become_the_stored_names() {
        for (shown, stored) in [
            ("ThomasNet", "thomasnet"),
            ("B2BMap", "b2bmap"),
            ("B2Brazil", "b2brazil"),
            ("TradeWheel", "tradewheel"),
            ("ExportHub", "exporthub"),
            ("Kompass", "kompass"),
            ("Wholesale Central", "wholesalecentral"),
            (" wholesalecentral ", "wholesalecentral"),
            ("Made-in-China", "madeinchina"),
            ("madeinchina", "madeinchina"),
            ("Alibaba", "alibaba"),
            ("Global Sources", "globalsources"),
        ] {
            assert_eq!(platform_key(shown), stored);
        }
    }
}
