use crate::models::analysis::Signal;
use crate::services::features::analysis::score_parts;
use crate::services::features::fraud_reports::already_reported;
use crate::services::features::results::{sees_full_results, trim_to_free};
use crate::services::features::team::plan_holder;
use crate::services::features::team_history::{
    HistoryWho, delete_check, email_of, history_choices, scan_owner_for_viewer,
    set_checks_archived, team_history, team_reports,
};
use crate::services::features::translation::get_or_create_translation;
use crate::services::features::watch::is_watched;
use crate::{
    errors::dashboard::DashboardError,
    models::{analysis::RiskLevel, fraud_reports::ReportTypes, history::HistoryItem},
    services::{
        features::auth::{extract_user_id, find_user_by_id, set_login_method},
        features::dashboard::{
            clean_checks_for, delete_user_account, is_admin, own_checks_for, set_checks_for,
            unlink_google_account,
        },
        features::history::{
            get_history_detail, get_user_history, get_user_history_in, get_user_reports,
        },
        features::reviews::{detect_image_type, save_review_photo},
        features::signals::platform_display_name,
        features::templates::get_tera,
    },
};
use axum::{
    Json,
    extract::{Multipart, Path, Query, State},
    http::{HeaderMap, header::CONTENT_TYPE},
    response::{Html, IntoResponse},
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json, to_value};
use sqlx::{Pool, Postgres, Row, query};
use tera::Context;
use uuid::Uuid;

#[derive(Debug, Deserialize)]
pub struct UpdateMeRequest {
    pub name: String,
}

/// PATCH /api/v1/me/checks-for: {"checks_for": "suppliers" | "merchants"}
#[derive(Debug, Deserialize)]
pub struct ChecksForRequest {
    pub checks_for: String,
}

#[derive(Serialize)]
struct HistoryRow {
    id: Uuid,
    created_at_formatted: String,
    risk_level: RiskLevel,
    risk_score: i16,
    listing_title: Option<String>,
    listing_url: String,
    /// The platform's name as buyers know it ("Alibaba", "Wholesale
    /// Central"), for the Platform column.
    platform_name: String,
    seller_name: Option<String>,
    reported: bool,
    search_text: String,
    /// Team lists only: who made the scan (email), whether it was the
    /// viewer, and the first letter for the small round badge.
    scanned_by: String,
    scanned_by_you: bool,
    scanned_by_initial: String,
}

/// ?who= on GET /api/v1/history/html: "team" (all team scans, owner
/// only), a teammate's user ID, or nothing for "My scans".
#[derive(Debug, Default, Deserialize)]
pub struct HistoryHtmlQuery {
    #[serde(default)]
    pub who: Option<String>,
    /// "1": the Archived tab (My scans only).
    #[serde(default)]
    pub archived: Option<String>,
}

/// ?archived=1 (or "true") asks for the Archived tab.
fn wants_archived(value: Option<&str>) -> bool {
    matches!(value.map(str::trim), Some("1") | Some("true"))
}

/// POST /api/v1/history/archive: {"ids": [...], "archive": true|false}
#[derive(Debug, Deserialize)]
pub struct ArchiveChecksRequest {
    pub ids: Vec<Uuid>,
    #[serde(default = "archive_default")]
    pub archive: bool,
}

fn archive_default() -> bool {
    true
}

/// Most checks archived in one go.
const MAX_ARCHIVE_IDS: usize = 500;

#[derive(Serialize)]
struct ReportRow {
    reported_at_formatted: String,
    report_type: ReportTypes,
    /// The reason in words ("No delivery"); the dashboard translates it.
    report_label: &'static str,
    platform: String,
    seller_name: Option<String>,
    listing_url: Option<String>,
    /// The saved scan on the History page (/dashboard/<platform>/<id>).
    history_url: Option<String>,
    /// A vendor's own website (https only, checked).
    website: Option<String>,
}

/// A report's reason in words, for My Reports: the same words as the
/// dashboard's report box (detail_view.ts REPORT_REASON_TRANSLATIONS),
/// which also translates them.
fn report_label(kind: &ReportTypes) -> &'static str {
    match kind {
        ReportTypes::Scam => "Something else looked like a scam",
        ReportTypes::FakeItem => "Goods were fake or not as described",
        ReportTypes::NoDelivery => "Took payment and never shipped",
        ReportTypes::WrongItem => "Sent the wrong goods",
        ReportTypes::Counterfeit => "Counterfeit goods",
        ReportTypes::NonResponsive => "Stopped replying after payment",
    }
}

/// A website someone typed ("acme.com", "http://acme.com/x") as a safe
/// link, or None when it is not a real http(s) address.
fn website_link(raw: &str) -> Option<String> {
    let raw = raw.trim();
    if raw.is_empty() {
        return None;
    }
    let with_scheme = if raw.contains("://") {
        raw.to_string()
    } else {
        format!("https://{raw}")
    };
    let url = reqwest::Url::parse(&with_scheme).ok()?;
    let host = url.host_str()?;
    (matches!(url.scheme(), "http" | "https") && host.contains('.')).then(|| url.to_string())
}

/// GET /api/v1/history
///
/// It hands back the person's real, complete analysis history — every
/// listing they've ever checked through Safely — so the dashboard can
/// show them a genuine record of what they've looked into.
///
/// It confirms who's genuinely signed in, then fetches their real
/// history from the database, reporting back specifically if either
/// step goes wrong, rather than a single, generic failure.
pub async fn get_history(
    State(pool): State<Pool<Postgres>>,
    headers: HeaderMap,
) -> Result<Json<Value>, DashboardError> {
    let user_id = extract_user_id(&headers, &pool)
        .await
        .map_err(|_| DashboardError::InternalError("Failed to verify session".to_string()))?
        .ok_or(DashboardError::Unauthorized)?;

    // Archived checks are left out (history.rs), so Home's summary
    // does not count them.
    let items = get_user_history(&pool, user_id)
        .await
        .map_err(|e| DashboardError::InternalError(e.to_string()))?;

    Ok(Json(json!({ "history": items })))
}

/// GET /api/v1/history/html
///
/// Same real history data as get_history, but rendered directly into
/// ready-to-use HTML table rows, for HTMX to drop straight into the
/// page - no separate JavaScript step needed to build the rows.
///
/// It confirms who's signed in, fetches the same real history, and
/// renders it through the shared history_rows template - Tera
/// auto-escapes every value, so a listing title or seller name can
/// never break out of the HTML it's placed into.
pub async fn get_history_html(
    State(pool): State<Pool<Postgres>>,
    headers: HeaderMap,
    Query(q): Query<HistoryHtmlQuery>,
) -> Result<Html<String>, DashboardError> {
    let user_id = extract_user_id(&headers, &pool)
        .await
        .map_err(|_| DashboardError::InternalError("Failed to verify session".to_string()))?
        .ok_or(DashboardError::Unauthorized)?;

    // A team list (team_history.rs), or "My scans" when none was asked
    // for or this person may not see the one asked for.
    let who = HistoryWho::parse(q.who.as_deref());
    let team_items = team_history(&pool, user_id, who)
        .await
        .map_err(|e| DashboardError::InternalError(e.to_string()))?;
    // The "Scanned by" column is only on "All team scans": one person's
    // list is all theirs, so it has the same 5 columns as "My scans".
    let show_who = team_items.is_some() && who == HistoryWho::AllTeam;
    let items: Vec<(HistoryItem, Uuid, String)> = match team_items {
        Some(list) => list
            .into_iter()
            .map(|t| (t.item, t.scanned_by_id, t.scanned_by))
            .collect(),
        None => {
            // My scans: the list, or the Archived tab (?archived=1).
            get_user_history_in(&pool, user_id, wants_archived(q.archived.as_deref()))
                .await
                .map_err(|e| DashboardError::InternalError(e.to_string()))?
                .into_iter()
                .map(|item| (item, user_id, String::new()))
                .collect()
        }
    };

    let rows: Vec<HistoryRow> = items
        .into_iter()
        .map(|(item, scanned_by_id, scanned_by)| {
            let platform_name = platform_display_name(&item.platform);
            // The search box also finds scans by platform ("alibaba").
            let search_text = format!(
                "{} {} {} {}",
                item.listing_title.as_deref().unwrap_or(""),
                item.seller_name.as_deref().unwrap_or(""),
                platform_name,
                scanned_by
            )
            .trim_end()
            .to_lowercase();
            let scanned_by_you = scanned_by_id == user_id;
            let scanned_by_initial = scanned_by
                .chars()
                .next()
                .map(|c| c.to_uppercase().to_string())
                .unwrap_or_default();

            HistoryRow {
                id: item.id,
                created_at_formatted: item.created_at.format("%Y-%m-%d").to_string(),
                risk_level: item.risk_level,
                risk_score: item.risk_score,
                listing_title: item.listing_title,
                listing_url: item.listing_url,
                platform_name,
                seller_name: item.seller_name,
                reported: item.reported,
                search_text,
                scanned_by,
                scanned_by_you,
                scanned_by_initial,
            }
        })
        .collect();

    let tera = get_tera();
    let mut context = Context::new();
    context.insert("items", &rows);
    context.insert("show_who", &show_who);

    let html = tera
        .render("history_rows.html", &context)
        .map_err(|e| DashboardError::InternalError(e.to_string()))?;

    Ok(Html(html))
}

/// GET /api/v1/history/{id}
///
/// It hands back the full, detailed record of one specific analysis the
/// person ran in the past, so they can revisit exactly what Safely told
/// them about a listing, rather than just seeing it in a summarized
/// list.
///
/// It confirms who's genuinely signed in, looks up that specific
/// analysis by its real ID, and confirms it actually belongs to this
/// person before returning it — a genuinely missing or someone-else's
/// analysis both correctly report back as not found, rather than
/// leaking whether a given ID exists at all.
#[derive(Debug, Deserialize)]
pub struct HistoryItemQuery {
    #[serde(default)]
    pub language: Option<String>,
}

pub async fn get_history_item(
    State(pool): State<Pool<Postgres>>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Query(q): Query<HistoryItemQuery>,
) -> Result<Json<Value>, DashboardError> {
    let user_id = extract_user_id(&headers, &pool)
        .await
        .map_err(|_| DashboardError::InternalError("Failed to verify session".to_string()))?
        .ok_or(DashboardError::Unauthorized)?;

    // Their own scan, or a teammate's scan in their team (team_history.rs).
    let scanner = scan_owner_for_viewer(&pool, id, user_id)
        .await
        .map_err(|e| DashboardError::InternalError(e.to_string()))?;
    let detail = match scanner {
        Some(scanner) => get_history_detail(&pool, id, scanner)
            .await
            .map_err(|e| DashboardError::InternalError(e.to_string()))?,
        None => None,
    };

    let language = q.language.as_deref().unwrap_or("en");

    match detail {
        Some(mut d) => {
            // "What adds to the score", from the English checks (before
            // they are translated or trimmed for the Free plan).
            let parts = serde_json::from_value::<Vec<Signal>>(d.signals.clone())
                .map(|signals| score_parts(&signals, d.fraud_report_count, d.platform == "website"))
                .unwrap_or(Value::Null);
            if language != "en" {
                let risk_factors_value = d
                    .risk_factors
                    .clone()
                    .unwrap_or_else(|| Value::Array(vec![]));
                if let Ok(translated) = get_or_create_translation(
                    &pool,
                    id,
                    &d.signals,
                    &risk_factors_value,
                    &d.seller.network_summary,
                    language,
                )
                .await
                {
                    d.signals = translated.signals;
                    d.risk_factors = Some(translated.risk_factors);
                    d.seller.network_summary = translated.network_summary;
                }
            }
            let mut value =
                to_value(d).map_err(|e| DashboardError::InternalError(e.to_string()))?;
            // Free: only the score and the top reasons (results.rs). The
            // scan is saved in full, so it shows in full once they pay.
            let full = sees_full_results(&pool, user_id).await;
            if !full {
                let mut signals = value["signals"].take();
                let mut factors = value["risk_factors"].take();
                let mut social = value["social_candidates"].take();
                trim_to_free(&mut signals, &mut factors, &mut social);
                value["signals"] = signals;
                value["risk_factors"] = factors;
                value["social_candidates"] = social;
            }
            value["full_result"] = Value::Bool(full);
            // "What adds to the score" names every check that added
            // points, so the Free plan gets only the score bar.
            value["score_parts"] = if full { parts } else { Value::Null };
            // In a team: everyone's reports about this seller, with who
            // made them (team_history.rs). Otherwise their own, as before.
            if let Some(seller_id) = value["seller"]["id"]
                .as_str()
                .and_then(|s| Uuid::parse_str(s).ok())
                && let Ok(Some(list)) = team_reports(&pool, user_id, seller_id).await
            {
                value["reported"] = Value::Bool(list.iter().any(|r| r["by_you"] == true));
                value["reports"] = Value::Array(list);
                value["team_reports"] = Value::Bool(true);
            }
            // "Report as scam" button: one report per person per seller,
            // so "reported" is about the seller, not only this listing.
            if let Some(seller_id) = value["seller"]["id"]
                .as_str()
                .and_then(|s| Uuid::parse_str(s).ok())
                && let Ok(done) = already_reported(&pool, user_id, seller_id).await
            {
                value["reported"] = Value::Bool(done);
            }
            // "Watch this supplier" button state (watch.rs).
            value["watching"] = Value::Bool(is_watched(&pool, user_id, id).await);
            // A teammate's scan: "Scanned by ..." on the result page.
            if let Some(scanner) = scanner.filter(|s| *s != user_id) {
                value["scanned_by"] = email_of(&pool, scanner)
                    .await
                    .map_or(Value::Null, Value::String);
            }
            Ok(Json(value))
        }
        None => Err(DashboardError::NotFound("Not found".to_string())),
    }
}

/// POST /api/v1/history/archive
///
/// Archives the ticked checks on the Checks page, or brings them back
/// ("archive": false). Only the person's own scans change (team_history.rs
/// set_checks_archived); others are skipped.
pub async fn archive_checks(
    State(pool): State<Pool<Postgres>>,
    headers: HeaderMap,
    Json(req): Json<ArchiveChecksRequest>,
) -> Result<Json<Value>, DashboardError> {
    let user_id = extract_user_id(&headers, &pool)
        .await
        .map_err(|_| DashboardError::InternalError("Failed to verify session".to_string()))?
        .ok_or(DashboardError::Unauthorized)?;
    if req.ids.is_empty() || req.ids.len() > MAX_ARCHIVE_IDS {
        return Err(DashboardError::BadRequest(
            "Choose between 1 and 500 checks".to_string(),
        ));
    }
    let changed = set_checks_archived(&pool, user_id, &req.ids, req.archive)
        .await
        .map_err(|e| DashboardError::InternalError(e.to_string()))?;
    Ok(Json(json!({ "success": true, "changed": changed })))
}

/// DELETE /api/v1/history/{id}
///
/// Deletes one check for good (team_history.rs delete_check). Only the
/// person who made the scan can; anything else is "not found", so it
/// does not tell whether the scan exists.
pub async fn delete_history_item(
    State(pool): State<Pool<Postgres>>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> Result<Json<Value>, DashboardError> {
    let user_id = extract_user_id(&headers, &pool)
        .await
        .map_err(|_| DashboardError::InternalError("Failed to verify session".to_string()))?
        .ok_or(DashboardError::Unauthorized)?;
    let deleted = delete_check(&pool, user_id, id)
        .await
        .map_err(|e| DashboardError::InternalError(e.to_string()))?;
    if !deleted {
        return Err(DashboardError::NotFound("Not found".to_string()));
    }
    Ok(Json(json!({ "success": true })))
}

/// GET /api/v1/history/people
///
/// What the History dropdown offers: "team" (in a paid team at all),
/// "can_see_all" (the owner: "All team scans") and the other people in
/// the team, each with their user ID, email and whether they are the
/// owner. Not in a team: {"team": false}, and no dropdown is shown.
pub async fn get_history_people(
    State(pool): State<Pool<Postgres>>,
    headers: HeaderMap,
) -> Result<Json<Value>, DashboardError> {
    let user_id = extract_user_id(&headers, &pool)
        .await
        .map_err(|_| DashboardError::InternalError("Failed to verify session".to_string()))?
        .ok_or(DashboardError::Unauthorized)?;

    let (team, can_see_all, people) = history_choices(&pool, user_id)
        .await
        .map_err(|e| DashboardError::InternalError(e.to_string()))?;

    Ok(Json(json!({
        "team": team,
        "can_see_all": can_see_all,
        "people": people,
    })))
}

/// GET /api/v1/reports
///
/// It hands back the real fraud reports this person has personally
/// submitted through Safely, so the dashboard can show them their own
/// contribution history.
///
/// It confirms who's genuinely signed in, then fetches their real
/// reports from the database, reporting back specifically if either
/// step goes wrong, rather than a single, generic failure.
pub async fn get_reports(
    State(pool): State<Pool<Postgres>>,
    headers: HeaderMap,
) -> Result<Json<Value>, DashboardError> {
    let user_id = extract_user_id(&headers, &pool)
        .await
        .map_err(|_| DashboardError::InternalError("Failed to verify session".to_string()))?
        .ok_or(DashboardError::Unauthorized)?;

    let items = get_user_reports(&pool, user_id)
        .await
        .map_err(|e| DashboardError::InternalError(e.to_string()))?;

    Ok(Json(json!({ "reports": items })))
}

/// GET /api/v1/reports/html
///
/// Same real report data as get_reports, but rendered directly into
/// ready-to-use HTML table rows, for HTMX to drop straight into the
/// page.
///
/// It confirms who's signed in, fetches the same real reports, and
/// renders them through the shared report_rows template.
pub async fn get_reports_html(
    State(pool): State<Pool<Postgres>>,
    headers: HeaderMap,
) -> Result<Html<String>, DashboardError> {
    let user_id = extract_user_id(&headers, &pool)
        .await
        .map_err(|_| DashboardError::InternalError("Failed to verify session".to_string()))?
        .ok_or(DashboardError::Unauthorized)?;

    let items = get_user_reports(&pool, user_id)
        .await
        .map_err(|e| DashboardError::InternalError(e.to_string()))?;

    let rows: Vec<ReportRow> = items
        .into_iter()
        .map(|item| ReportRow {
            reported_at_formatted: item.reported_at.format("%Y-%m-%d").to_string(),
            report_label: report_label(&item.report_type),
            report_type: item.report_type,
            history_url: item
                .scan_id
                .filter(|_| item.platform != "vendor")
                .map(|id| format!("/dashboard/{}/{}", item.platform.to_lowercase(), id)),
            website: item.vendor_website.as_deref().and_then(website_link),
            platform: item.platform,
            seller_name: item.seller_name,
            listing_url: item.listing_url,
        })
        .collect();

    let tera = get_tera();
    let mut context = Context::new();
    context.insert("items", &rows);

    let html = tera
        .render("report_rows.html", &context)
        .map_err(|e| DashboardError::InternalError(e.to_string()))?;

    Ok(Html(html))
}

/// GET /api/v1/me
///
/// Read-only account info for the Settings page - email, name, how the
/// person signed in, and account dates. Deliberately minimal: no plan/
/// billing section here, since there's no subscription system wired up
/// yet - showing one would be UI pretending a feature exists that doesn't.
///
/// It confirms who's genuinely signed in, looks up their real account
/// row, then a second, small query pulls in two extra fields
/// (last_login_method, whether an avatar is set) that aren't part of
/// the main User struct yet - reporting back specifically if any of
/// these steps fail, rather than a single, generic failure.
pub async fn get_me(
    State(pool): State<Pool<Postgres>>,
    headers: HeaderMap,
) -> Result<Json<Value>, DashboardError> {
    let user_id = extract_user_id(&headers, &pool)
        .await
        .map_err(|_| DashboardError::InternalError("Failed to verify session".to_string()))?
        .ok_or(DashboardError::Unauthorized)?;

    let user = find_user_by_id(&pool, user_id)
        .await
        .map_err(|e| DashboardError::InternalError(e.to_string()))?
        .ok_or(DashboardError::NotFound("User not found".to_string()))?;

    let method_row = query(
        "SELECT last_login_method, (avatar_data IS NOT NULL) AS has_avatar
         FROM users WHERE id = $1",
    )
    .bind(user_id)
    .fetch_one(&pool)
    .await
    .map_err(|e| DashboardError::InternalError(e.to_string()))?;

    let last_login_method: Option<String> = method_row.get("last_login_method");
    let has_avatar: bool = method_row.get("has_avatar");

    // Falls back to the old google_id-based guess only for accounts that
    // haven't logged in since this column was added (still NULL) - every
    // login going forward sets this explicitly and accurately.
    let signed_in_with = last_login_method.unwrap_or_else(|| {
        if user.google_id.is_some() {
            "google".to_string()
        } else {
            "email".to_string()
        }
    });

    // What the account checks (Settings). A team member follows the
    // owner whose plan they use, and cannot change it. Admins
    // (SAFELY_ADMIN_EMAILS) see both Vendors and Merchants.
    let holder = plan_holder(&pool, user_id).await;
    let checks_for = own_checks_for(&pool, holder)
        .await
        .map_err(|e| DashboardError::InternalError(e.to_string()))?;

    Ok(Json(json!({
        "email": user.email,
        "name": user.name,
        "checks_for": checks_for,
        "checks_for_from_team": holder != user_id,
        "sees_both": is_admin(&user.email),
        "signed_in_with": signed_in_with,
        "created_at": user.created_at,
        "last_login_at": user.last_login_at,
        "has_avatar": has_avatar,
        "google_linked": user.google_id.is_some(),
    })))
}

/// PATCH /api/v1/me
///
/// Currently only lets a person set/change their display name - this is
/// the one field magic-link users have no other way of ever getting
/// populated (there's no name to scrape from just an email address,
/// unlike Google sign-in which provides one automatically).
///
/// It confirms who's genuinely signed in, checks the new name is
/// neither empty nor unreasonably long, then saves it - reporting back
/// specifically which of those checks failed, rather than a single,
/// generic rejection.
pub async fn update_me(
    State(pool): State<Pool<Postgres>>,
    headers: HeaderMap,
    Json(req): Json<UpdateMeRequest>,
) -> Result<Json<Value>, DashboardError> {
    let user_id = extract_user_id(&headers, &pool)
        .await
        .map_err(|_| DashboardError::InternalError("Failed to verify session".to_string()))?
        .ok_or(DashboardError::Unauthorized)?;

    let trimmed = req.name.trim();
    if trimmed.is_empty() {
        return Err(DashboardError::BadRequest(
            "Name cannot be empty".to_string(),
        ));
    }

    if trimmed.chars().count() > 100 {
        return Err(DashboardError::BadRequest(
            "Name must be 100 characters or fewer".to_string(),
        ));
    }

    query("UPDATE users SET name = $1 WHERE id = $2")
        .bind(trimmed)
        .bind(user_id)
        .execute(&pool)
        .await
        .map_err(|e| DashboardError::InternalError(e.to_string()))?;

    Ok(Json(json!({ "success": true, "name": trimmed })))
}

/// PATCH /api/v1/me/checks-for
///
/// Saves what the account checks: "suppliers" or "merchants". The
/// dashboard menu follows it (Vendors or Merchants). A team member uses
/// the owner's choice, so only the owner can change it.
pub async fn update_checks_for(
    State(pool): State<Pool<Postgres>>,
    headers: HeaderMap,
    Json(req): Json<ChecksForRequest>,
) -> Result<Json<Value>, DashboardError> {
    let user_id = extract_user_id(&headers, &pool)
        .await
        .map_err(|_| DashboardError::InternalError("Failed to verify session".to_string()))?
        .ok_or(DashboardError::Unauthorized)?;

    let choice = clean_checks_for(&req.checks_for)
        .ok_or_else(|| DashboardError::BadRequest("Choose suppliers or merchants".to_string()))?;

    if plan_holder(&pool, user_id).await != user_id {
        return Err(DashboardError::BadRequest(
            "Your team owner chooses this".to_string(),
        ));
    }

    set_checks_for(&pool, user_id, choice)
        .await
        .map_err(|e| DashboardError::InternalError(e.to_string()))?;

    Ok(Json(json!({ "success": true, "checks_for": choice })))
}

/// DELETE /api/v1/me
///
/// Permanently deletes the account. See delete_user_account in
/// services/auth.rs for exactly what happens to each piece of data.
///
/// It confirms who's genuinely signed in, then hands off to the real
/// deletion logic - reporting back if either step fails, rather than a
/// single, generic failure.
pub async fn delete_account(
    State(pool): State<Pool<Postgres>>,
    headers: HeaderMap,
) -> Result<Json<Value>, DashboardError> {
    let user_id = extract_user_id(&headers, &pool)
        .await
        .map_err(|_| DashboardError::InternalError("Failed to verify session".to_string()))?
        .ok_or(DashboardError::Unauthorized)?;

    delete_user_account(&pool, user_id)
        .await
        .map_err(|e| DashboardError::InternalError(e.to_string()))?;

    Ok(Json(json!({ "success": true })))
}

/// GET /api/v1/me/avatar
///
/// Returns the raw image bytes with the correct Content-Type, so the
/// browser can render them directly - this is authenticated the same
/// way as every other endpoint (Bearer token), which is exactly why the
/// frontend can't just point a plain <img src="..."> at this URL; it
/// has to fetch the bytes itself with the auth header attached, then
/// hand the result to the browser as an object URL.
///
/// It confirms who's genuinely signed in, looks up their real avatar
/// data, and reports back specifically if either step fails, or if
/// this account genuinely has no avatar set at all.
pub async fn get_avatar(
    State(pool): State<Pool<Postgres>>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, DashboardError> {
    let user_id = extract_user_id(&headers, &pool)
        .await
        .map_err(|_| DashboardError::InternalError("Failed to verify session".to_string()))?
        .ok_or(DashboardError::Unauthorized)?;

    let row = query("SELECT avatar_data, avatar_content_type FROM users WHERE id = $1")
        .bind(user_id)
        .fetch_one(&pool)
        .await
        .map_err(|e| DashboardError::InternalError(e.to_string()))?;

    let data: Option<Vec<u8>> = row.get("avatar_data");
    let content_type: Option<String> = row.get("avatar_content_type");

    let bytes = data.ok_or(DashboardError::NotFound("No avatar set".to_string()))?;
    let ct = content_type.unwrap_or_else(|| "image/png".to_string());

    Ok(([(CONTENT_TYPE, ct)], bytes))
}

/// POST /api/v1/me/avatar
///
/// Accepts a single image file (PNG/JPEG/WEBP, 2MB max) and stores the
/// raw bytes directly in the database - no filesystem involved at all,
/// so the image lives and travels with the rest of the account data
/// (backups, restores, migrations between hosts all just work, since
/// there's no separate file to remember to move alongside the DB).
///
/// It confirms who's genuinely signed in, reads the uploaded file from
/// the real multipart request, checks it's genuinely present, under
/// the size limit, and a real, supported image type - reporting back
/// specifically which of those checks failed, rather than a single,
/// generic rejection.
pub async fn upload_avatar(
    State(pool): State<Pool<Postgres>>,
    headers: HeaderMap,
    mut multipart: Multipart,
) -> Result<Json<Value>, DashboardError> {
    let user_id = extract_user_id(&headers, &pool)
        .await
        .map_err(|_| DashboardError::InternalError("Failed to verify session".to_string()))?
        .ok_or(DashboardError::Unauthorized)?;

    let mut file_bytes: Option<Vec<u8>> = None;
    let mut content_type: Option<String> = None;

    while let Some(field) = multipart
        .next_field()
        .await
        .map_err(|e| DashboardError::BadRequest(e.to_string()))?
    {
        if field.name() == Some("avatar") {
            content_type = field.content_type().map(|s| s.to_string());
            let data = field
                .bytes()
                .await
                .map_err(|e| DashboardError::BadRequest(e.to_string()))?;
            file_bytes = Some(data.to_vec());
        }
    }

    let bytes = file_bytes.ok_or(DashboardError::BadRequest("No file provided".to_string()))?;

    if bytes.len() > 2 * 1024 * 1024 {
        return Err(DashboardError::BadRequest(
            "Image must be 2MB or smaller".to_string(),
        ));
    }

    let ct = match content_type.as_deref() {
        Some("image/png") => "image/png",
        Some("image/jpeg") => "image/jpeg",
        Some("image/webp") => "image/webp",
        _ => {
            return Err(DashboardError::BadRequest(
                "Only PNG, JPEG, or WEBP images are allowed".to_string(),
            ));
        }
    };

    query("UPDATE users SET avatar_data = $1, avatar_content_type = $2 WHERE id = $3")
        .bind(&bytes)
        .bind(ct)
        .bind(user_id)
        .execute(&pool)
        .await
        .map_err(|e| DashboardError::InternalError(e.to_string()))?;

    // The review shows the account photo: a new photo goes on the review
    // too, which waits for approval again (nothing happens without one).
    if let Some(kind) = detect_image_type(&bytes) {
        save_review_photo(&pool, user_id, &bytes, kind)
            .await
            .map_err(|e| DashboardError::InternalError(e.to_string()))?;
    }

    Ok(Json(json!({ "success": true })))
}

/// POST /api/v1/me/google/disconnect
///
/// Always safe to allow: email is the one identity that's never optional
/// on this account (even a Google-only signup has an email captured from
/// the Google profile), so disconnecting Google never locks anyone out -
/// they can always fall back to a magic link on that same email.
///
/// It confirms who's genuinely signed in, clears the Google connection
/// from their account, then immediately updates their "signed in with"
/// label to email - since Google no longer works as a way back in for
/// this account, the label should reflect that right away, not just
/// after their next actual login happens to update it.
pub async fn disconnect_google(
    State(pool): State<Pool<Postgres>>,
    headers: HeaderMap,
) -> Result<Json<Value>, DashboardError> {
    let user_id = extract_user_id(&headers, &pool)
        .await
        .map_err(|_| DashboardError::InternalError("Failed to verify session".to_string()))?
        .ok_or(DashboardError::Unauthorized)?;

    unlink_google_account(&pool, user_id)
        .await
        .map_err(|e| DashboardError::InternalError(e.to_string()))?;

    let _ = set_login_method(&pool, user_id, "email").await;

    Ok(Json(json!({ "success": true, "signed_in_with": "email" })))
}

#[cfg(test)]
mod tests {
    use super::{wants_archived, website_link};

    #[test]
    fn the_archived_tab_is_asked_for_with_1_or_true() {
        assert!(wants_archived(Some("1")));
        assert!(wants_archived(Some(" true ")));
        assert!(!wants_archived(None));
        assert!(!wants_archived(Some("0")));
        assert!(!wants_archived(Some("yes please")));
    }

    #[test]
    fn a_typed_website_becomes_a_safe_link() {
        assert_eq!(
            website_link("acme.com").as_deref(),
            Some("https://acme.com/")
        );
        assert_eq!(
            website_link(" http://www.acme.com/about ").as_deref(),
            Some("http://www.acme.com/about")
        );
        assert_eq!(website_link(""), None);
        assert_eq!(website_link("javascript:alert(1)"), None);
        assert_eq!(website_link("ftp://acme.com"), None);
        assert_eq!(website_link("not a site"), None);
    }
}
