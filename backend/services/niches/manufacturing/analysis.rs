use crate::{
    errors::analyze::AnalyzeError,
    models::{
        analysis::{Analysis, AnalyzeRequest, AnalyzeResponse, RiskLevel, Signal},
        listings::ListingsRequest,
        sellers::{SellerVerification, Sellers, SellersRequest, SellersResponse},
    },
    services::{
        data_collection::marketplaces::{B2bListingProfile, B2bSupplierProfile, SupplierRecord},
        data_collection::public_records::{
            OUTSIDE_RECORDS, SellerFacts, add_fixed_records, check_outside_records,
            numbers::company_numbers_in,
        },
        data_collection::websites::{
            email_protection, email_protection_note, safe_browsing_card, too_new_to_tell,
            web_risk_key, web_risk_threats,
        },
        features::auth::extract_user_id,
        features::billing::{
            ScanCharge, ScanLimitError, give_back_scan, reserve_scan, scan_ended, scan_started,
        },
        features::domain_age::lookup,
        features::fraud_reports::{
            already_reported, build_network_summary, count_fraud_reports, report_floor,
            report_points,
        },
        features::listings::get_monthly_visit_activity,
        features::network_memory::build_network_memory_signal,
        features::osint::{
            PlatformCheckResult, domain_review_pages, merge_review_pages, no_online_reviews_signal,
            online_reviews_signal_for, search_down_signal, search_names, social_presence_search,
            social_presence_signal, social_site_name,
        },
        features::risk_factors::{
            NETWORK_REPORTS_FACTOR, derive_risk_factors, not_enough_information_factor,
        },
        features::sellers::{create_seller, find_seller},
        features::signals::{
            apply_found_website, apply_missing_price_note, apply_no_photos_note,
            apply_risky_payment_note, apply_supplier_claims, apply_supplier_page_note,
            apply_supplier_record, build_b2b_age_size_signal, build_b2b_claude_signals,
            build_b2b_company_age_signal, build_b2b_listing_completeness_signal,
            build_b2b_transparency_signal, build_b2b_verification_signal, build_domain_signal,
            is_supplier_page_scan, soften_no_presence, stated_founding_year,
        },
        features::team::plan_holder,
        features::watch::remember_seller_facts,
        trust_engine::claude::{CallB2bClaudeArguments, call_b2b_claude},
        trust_engine::confidence::calculate_confidence,
        trust_engine::evidence::{record_evidence, record_risk_factors},
        trust_engine::standards::{self, PRICES_FOR_SIGNED_IN},
    },
};
use axum::{Json, http::HeaderMap};
use chrono::{Datelike, NaiveDate};
use serde_json::{Value, json, to_value};
use sqlx::{Error, Pool, Postgres, query_as};
use std::{
    collections::HashMap,
    sync::{Mutex, OnceLock},
    time::{Duration, Instant},
};
use uuid::Uuid;

// This stops any one person from calling the /analyze endpoint more than 10 times within any 5-minute stretch.
// It sets up a way to track how many times each logged-in user has called the expensive /analyze endpoint recently.
pub static RATE_LIMITS: OnceLock<Mutex<HashMap<Uuid, (u32, Instant)>>> = OnceLock::new();
const RATE_LIMIT_WINDOW: Duration = Duration::from_secs(300);
const RATE_LIMIT_MAX_REQUESTS: u32 = 10;

pub struct CreateAnalysisData<'a> {
    pub pool: &'a Pool<Postgres>,
    pub listing_id: Uuid,
    pub risk_score: i16,
    pub risk_level: RiskLevel,
    pub signals: Value,
    pub network_summary: String,
    pub claude_raw: String,
    pub user_id: Uuid,
    pub confidence_level: String,
    pub confidence_reasoning: String,
    pub risk_factors: Value,
    pub social_candidates: Value,
}

pub struct ResolvedSeller {
    pub seller: Sellers,
    pub fraud_count: i64,
    pub network_summary: String,
}

pub struct BuildResponseData<'a> {
    pub pool: &'a Pool<Postgres>,
    pub listing_id: Uuid,
    pub risk_score: i16,
    pub risk_level: RiskLevel,
    pub signals: Vec<Signal>,
    pub overall_risk_notes: String,
    pub user_id: Uuid,
    pub seller: Sellers,
    pub fraud_count: i64,
    pub network_summary: String,
    pub social_candidates: Vec<PlatformCheckResult>,
}

/// Confirms the caller is genuinely signed in, then checks they haven't
/// exceeded their request rate limit. Real analysis costs real Claude
/// API money per request, so this endpoint must actually reject an
/// anonymous or over-limit caller, not just proceed anyway.
///
/// It checks if this is a genuinely signed-in person, checks if they've
/// already hit their rate limit and if both checks passed, hand back their real user ID.
pub async fn authorize_request(
    headers: &HeaderMap,
    pool: &Pool<Postgres>,
) -> Result<Uuid, AnalyzeError> {
    let (user_id, hold) = authorize_scan(headers, pool).await?;
    // Counted straight away, as before.
    hold.finish();
    Ok(user_id)
}

/// One scan held while /analyze works. The scan is counted when it
/// starts (so the limit is checked and two scans at once can't both
/// slip past it), and given back if it does not finish: an error, or
/// the buyer closed or refreshed the tab, which stops the request. Call
/// finish() once the result is saved to keep it counted.
pub struct ScanHold {
    pool: Pool<Postgres>,
    charge: Option<ScanCharge>,
    /// Set by shown_after_result: the user whose scans-used number
    /// leaves this scan out until it finishes.
    shown_for: Option<Uuid>,
}

impl ScanHold {
    pub fn new(pool: Pool<Postgres>, charge: ScanCharge) -> Self {
        ScanHold {
            pool,
            charge: Some(charge),
            shown_for: None,
        }
    }

    /// The scans-used number the user sees (extension, dashboard) leaves
    /// this scan out until its result is in, and never shows it if it is
    /// given back. Only for a counted scan (an unlimited plan's scan is
    /// not counted, so there is nothing to leave out).
    pub fn shown_after_result(mut self, user_id: Uuid) -> Self {
        if matches!(
            self.charge,
            Some(ScanCharge::Free { .. } | ScanCharge::Paid { .. })
        ) {
            scan_started(user_id);
            self.shown_for = Some(user_id);
        }
        self
    }

    /// The scan finished: it stays counted, and now shows as used.
    pub fn finish(mut self) {
        self.charge = None;
        if let Some(user_id) = self.shown_for.take() {
            scan_ended(user_id);
        }
    }
}

impl Drop for ScanHold {
    fn drop(&mut self) {
        let shown_for = self.shown_for.take();
        let Some(charge) = self.charge.take() else {
            return;
        };
        let pool = self.pool.clone();
        // Drop can't wait, so the scan is given back in the background.
        // It stays left out of the number until it is given back.
        match tokio::runtime::Handle::try_current() {
            Ok(runtime) => {
                runtime.spawn(async move {
                    give_back_scan(&pool, charge).await;
                    if let Some(user_id) = shown_for {
                        scan_ended(user_id);
                    }
                });
            }
            Err(_) => {
                if let Some(user_id) = shown_for {
                    scan_ended(user_id);
                }
                eprintln!("Safely: could not give back an unfinished scan (no runtime)")
            }
        }
    }
}

/// The signed-in user, checked against the rate limit and their scan
/// allowance, and the one scan held for them (see ScanHold).
pub async fn authorize_scan(
    headers: &HeaderMap,
    pool: &Pool<Postgres>,
) -> Result<(Uuid, ScanHold), AnalyzeError> {
    let user_id = extract_user_id(headers, pool)
        .await
        .map_err(|_| AnalyzeError::Unauthorized)?
        .ok_or(AnalyzeError::Unauthorized)?;

    check_rate_limit(user_id)?;

    let charge = reserve_scan(pool, user_id).await.map_err(|e| match e {
        ScanLimitError::LimitReached { limit } => AnalyzeError::ScanLimitReached(limit),
        ScanLimitError::FreeLimitReached { limit, resets_on } => {
            AnalyzeError::FreeScanLimitReached { limit, resets_on }
        }
        ScanLimitError::Unavailable => {
            AnalyzeError::Database("Could not check your scan allowance".to_string())
        }
    })?;

    Ok((
        user_id,
        ScanHold::new(pool.clone(), charge).shown_after_result(user_id),
    ))
}

/// Every time someone tries to use /analyze, this checks their notebook entry, lets them
/// through and counts it, unless they've already hit 10 within the last 5 minutes, in which
/// case it tells them exactly how many seconds until they can try again.
///
/// Gets the notebook (creating it, if this is the very first time), finds this person's
/// page in the notebook — or creates one, if they've never called before, checks
/// if their 5-minute window has already run out and counts the current request,
/// checks if they're still under the limit. If they've gone over and calculate
/// exactly how long they need to wait.
pub fn check_rate_limit(user_id: Uuid) -> Result<(), AnalyzeError> {
    let map = RATE_LIMITS.get_or_init(|| Mutex::new(HashMap::new()));
    let mut map = map.lock().expect("expected to lock the map");
    let now = Instant::now();
    let entry = map.entry(user_id).or_insert((0, now));

    if now.duration_since(entry.1) > RATE_LIMIT_WINDOW {
        entry.0 = 0;
        entry.1 = now;
    }
    entry.0 += 1;

    if entry.0 <= RATE_LIMIT_MAX_REQUESTS {
        Ok(())
    } else {
        let elapsed = now.duration_since(entry.1);
        let remaining = RATE_LIMIT_WINDOW.saturating_sub(elapsed);
        Err(AnalyzeError::RateLimited(remaining.as_secs()))
    }
}

/// It takes the one big request that arrives from your extension, and splits it into two separate,
/// smaller pieces. One containing just the seller's information, and one containing just
/// the listing's information.
///
/// It builds the seller-specific piece, builds the listing-specific piece
/// and returns both pieces together, as a pair.
pub fn build_requests(r: &AnalyzeRequest) -> (SellersRequest, ListingsRequest) {
    let seller_request = SellersRequest {
        platform: r.platform.clone(),
        platform_id: r.platform_id.clone(),
        name: r.seller_name.clone(),
        handle: r.seller_handle.clone(),
        phone: r.seller_phone.clone(),
        profile_url: r.seller_profile_url.clone(),
        join_date: r.seller_join_date.clone(),
        location: r.seller_location.clone(),
        last_active: r.seller_last_active.clone(),
    };

    let listing_request = ListingsRequest {
        seller_id: r.seller_id,
        platform: r.platform.clone(),
        listing_url: r.listing_url.clone(),
        listing_id: r.listing_id.clone(),
        title: r.title.clone(),
        price: r.price,
        description: r.description.clone(),
        category: r.category.clone(),
        image_urls: r.image_urls.clone(),
        posted_date: r.posted_date.clone(),
    };

    (seller_request, listing_request)
}

/// Before writing anything to the database, first check if this seller already has fraud
/// reports against them so their very first database record is already correct, never briefly,
/// incorrectly saying 'Unknown' about someone who's already known to be a problem.
///
/// It checks if this seller already exists in the database. If they already exist,
/// checks how many fraud reports they have — before doing anything else, decides their
/// verification status, based on that count, creates (or updates) the seller row,
/// using that correctly-determined verification, counts their fraud reports again,
/// this time for the real, final result.
pub async fn resolve_seller(
    pool: &Pool<Postgres>,
    seller_req: &SellersRequest,
    platform: &str,
    platform_id: &str,
) -> Result<ResolvedSeller, AnalyzeError> {
    let existing_seller = find_seller(pool, platform, platform_id)
        .await
        .map_err(|e| AnalyzeError::Database(e.to_string()))?;

    let preliminary_fraud_count = if let Some(ref s) = existing_seller {
        count_fraud_reports(pool, s.id)
            .await
            .map_err(|e| AnalyzeError::Database(e.to_string()))?
    } else {
        0
    };

    let verification = if preliminary_fraud_count > 0 {
        SellerVerification::Reported
    } else {
        SellerVerification::Unknown
    };

    let seller = create_seller(pool, seller_req, verification)
        .await
        .map_err(|e| AnalyzeError::Database(e.to_string()))?;

    let fraud_count = count_fraud_reports(pool, seller.id)
        .await
        .map_err(|e| AnalyzeError::Database(e.to_string()))?;

    let network_summary = build_network_summary(fraud_count);

    Ok(ResolvedSeller {
        seller,
        fraud_count,
        network_summary,
    })
}

/// It saves the complete analysis result to the database, fetches the seller's
/// real visit-history chart, and packages everything together into the final
/// response the extension actually receives.
///
/// It converts the signals list into a format the database can store, actually
/// saves the analysis to the database, fetches the seller's real visit history,
/// for the chart, builds the seller portion of the response, assembles and returns
/// the complete, final response.
pub async fn save_and_build_response(
    data: BuildResponseData<'_>,
) -> Result<Json<AnalyzeResponse>, AnalyzeError> {
    let signals_json =
        to_value(&data.signals).map_err(|e| AnalyzeError::SerializationFailed(e.to_string()))?;

    // Every scan is a supplier on a B2B marketplace: always a business.
    let entity_type = "business".to_string();
    let (confidence_level, confidence_reasoning) = calculate_confidence(&data.signals);

    let mut risk_factors = derive_risk_factors(&data.signals);
    // When Safely could check too little, say so (the score was
    // already lifted to Moderate in build_b2b_analysis_path).
    if let Some(note) = not_enough_information_factor(&data.signals) {
        risk_factors.push(note);
    }
    let risk_factors_json =
        to_value(&risk_factors).map_err(|e| AnalyzeError::SerializationFailed(e.to_string()))?;

    let social_candidates_json = to_value(&data.social_candidates)
        .map_err(|e| AnalyzeError::SerializationFailed(e.to_string()))?;
    let saved_analysis = create_analysis(CreateAnalysisData {
        pool: data.pool,
        listing_id: data.listing_id,
        risk_score: data.risk_score,
        risk_level: data.risk_level,
        signals: signals_json,
        network_summary: data.overall_risk_notes.clone(),
        claude_raw: String::new(),
        user_id: data.user_id,
        confidence_level: confidence_level.clone(),
        confidence_reasoning: confidence_reasoning.clone(),
        risk_factors: risk_factors_json,
        social_candidates: social_candidates_json,
    })
    .await
    .map_err(|e| AnalyzeError::Database(e.to_string()))?;

    record_evidence(
        data.pool,
        saved_analysis.id,
        data.seller.id,
        &data.signals,
        data.risk_score,
    )
    .await;

    record_risk_factors(data.pool, saved_analysis.id, data.seller.id, &risk_factors).await;

    let monthly_activity = get_monthly_visit_activity(data.pool, data.listing_id)
        .await
        .unwrap_or_else(|_| vec![0i32; 12]);

    // A failed check only means the Report link stays visible; the
    // server still refuses a second report.
    let reported_by_you = already_reported(data.pool, data.user_id, data.seller.id)
        .await
        .unwrap_or(false);

    let mut seller_response = SellersResponse::from(data.seller);
    // B2B: show the same company age as the "Account age" check
    // ("About 11 years"), not one counted in months from 1 January -
    // only the founding year is known.
    if let Some(age) = b2b_company_age(&data.signals) {
        seller_response.account_age = age;
    }
    seller_response.network_summary = data.network_summary;
    seller_response.monthly_activity = monthly_activity;

    Ok(Json(AnalyzeResponse {
        analysis_id: saved_analysis.id,
        risk_score: saved_analysis.risk_score,
        risk_level: saved_analysis.risk_level,
        seller: seller_response,
        signals: data.signals,
        network_summary: data.overall_risk_notes,
        fraud_report_count: data.fraud_count,
        reported_by_you,
        entity_type,
        confidence_level,
        confidence_reasoning,
        risk_factors,
        social_candidates: data.social_candidates,
        // Set for the person's plan in the handler (results.rs).
        full_result: true,
    }))
}

// This only ever fails for one genuine reason - a real database
// problem (e.g. a bad foreign key on listing_id/user_id) - so plain
// sqlx::Error is honest here; a custom error type isn't needed.
pub async fn create_analysis(data: CreateAnalysisData<'_>) -> Result<Analysis, Error> {
    let id = Uuid::now_v7();
    // The team this scan belongs to: the owner's account when a team
    // member scans, else the person's own (team_history.rs).
    let team_owner_id = plan_holder(data.pool, data.user_id).await;
    let analysis = query_as::<_, Analysis>(
        "
        INSERT INTO analysis (
            id,
            listing_id,
            risk_score,
            risk_level,
            signals,
            network_summary,
            claude_raw,
            user_id,
            confidence_level,
            confidence_reasoning,
            risk_factors,
            social_candidates,
            team_owner_id,
            created_at
        )
        VALUES (
            $1,  $2,  $3,  $4,   $5,
            $6,  $7,  $8,  $9,   $10, $11, $12, $13, NOW()
        )
        RETURNING *
        ",
    )
    .bind(id)
    .bind(&data.listing_id)
    .bind(&data.risk_score)
    .bind(&data.risk_level)
    .bind(&data.signals)
    .bind(&data.network_summary)
    .bind(&data.claude_raw)
    .bind(&data.user_id)
    .bind(&data.confidence_level)
    .bind(&data.confidence_reasoning)
    .bind(&data.risk_factors)
    .bind(&data.social_candidates)
    .bind(team_owner_id)
    .fetch_one(data.pool)
    .await?;

    Ok(analysis)
}

/// Applies the client-side website fallback (some platforms, e.g.
/// TradeWheel, only reveal a supplier's real website to a logged-in
/// visitor, so the anonymous server-side fetch genuinely can't see
/// it) and builds the resulting "Seller website check" signal - never
/// overwrites a website the server-side fetch already found on its
/// own. Pulled out as a pure function, with no database/Claude/Serper
/// dependency, specifically so this logic can be tested directly.
pub fn resolve_supplier_website(
    mut supplier: B2bSupplierProfile,
    client_website: Option<&str>,
) -> (B2bSupplierProfile, Signal) {
    if supplier.website_url.is_none() {
        if let Some(website) = client_website {
            if !website.is_empty() {
                supplier.website_url = Some(website.to_string());
            }
        }
    }

    let social = supplier.website_url.as_deref().and_then(social_site_name);
    let signal = match supplier.website_url.as_deref() {
        // A Facebook page as the "website" (Strong Metal Design, Nov 30):
        // the supplier has no website of its own, and the website checks
        // are skipped (supplier_site_domain).
        Some(url) if social.is_some() => Signal {
            label: "Seller website check".to_string(),
            sub: format!(
                "This supplier gives only a {} page as its website ({url}), not a website of its own.",
                social.unwrap_or_default()
            ),
            value: "No website found".to_string(),
            signal_type: "info".to_string(),
            category: "website".to_string(),
            check_type: "existence".to_string(),
        },
        Some(url) => Signal {
            label: "Seller website check".to_string(),
            sub: format!("This supplier's website was found: {}", url),
            value: "Website found".to_string(),
            signal_type: "info".to_string(),
            category: "website".to_string(),
            check_type: "existence".to_string(),
        },
        None => Signal {
            label: "Seller website check".to_string(),
            sub: "No website was found for this supplier on this platform.".to_string(),
            value: "No website found".to_string(),
            signal_type: "info".to_string(),
            category: "website".to_string(),
            check_type: "existence".to_string(),
        },
    };

    (supplier, signal)
}

/// Marketplaces whose pages are never a supplier's own website (an
/// Alibaba mini-site "acme.en.alibaba.com" is a page on Alibaba), on top
/// of config/platform_domains.json.
const MARKETPLACE_HOSTS: &[&str] = &["alibaba.com", "made-in-china.com", "globalsources.com"];

/// The supplier's own website domain ("acme.com"), for the website
/// checks a scan runs on it: email protection (SPF/DMARC), Google's list
/// of dangerous sites, and its review page. None when it has none, or
/// when the "website" is a page on a marketplace or a social site
/// (facebook.com/acme).
pub fn supplier_site_domain(url: Option<&str>) -> Option<String> {
    if url.and_then(social_site_name).is_some() {
        return None;
    }
    // Leaves out the marketplaces Safely reads (config/platform_domains.json).
    let domain =
        crate::services::data_collection::public_records::website_records::site_domain(url?)?;
    let on_marketplace = MARKETPLACE_HOSTS
        .iter()
        .any(|p| domain == *p || domain.ends_with(&format!(".{p}")));
    (!on_marketplace).then_some(domain)
}

/// Same category of problem as resolve_supplier_website - b2bmap only
/// ever shows a masked phone number to an anonymous fetch (e.g.
/// "+8618217xxxxx"), so a server-side scrape can look like it found a
/// phone that isn't actually usable. Prefers the server-scraped
/// number when it doesn't look masked; otherwise falls back to
/// whatever the client (a genuinely signed-in visitor) read directly
/// off the page. If neither is real, drops it entirely rather than
/// analyzing or displaying a masked value as if it were genuine.
pub fn resolve_supplier_phone(
    mut supplier: B2bSupplierProfile,
    client_phone: Option<&str>,
) -> B2bSupplierProfile {
    let scraped_is_usable = supplier
        .contact_phone
        .as_deref()
        .map(|p| !looks_masked(p))
        .unwrap_or(false);

    if !scraped_is_usable {
        let usable_client_phone = client_phone
            .map(|p| p.trim())
            .filter(|p| !p.is_empty() && !looks_masked(p));

        supplier.contact_phone = usable_client_phone.map(|p| p.to_string());
    }

    supplier
}

fn looks_masked(value: &str) -> bool {
    // "+848783xxxxx" or "55 35****". One "x" is an extension
    // ("555 123 4567 x22"), not a mask (Dec 30).
    value.contains('*') || value.to_lowercase().contains("xx")
}

/// It makes sure "Contact info" never disagrees with "Username" — if this scan's
/// server-side scrape didn't find a contact name (the enrichment fetch can fail
/// independently of the main page fetch), it falls back to the same handle the
/// extension already scraped client-side and that "Username" displays, instead
/// of telling Claude no name was found when one actually is known.
pub fn resolve_supplier_contact_name(
    mut supplier: B2bSupplierProfile,
    client_handle: Option<&str>,
) -> B2bSupplierProfile {
    if supplier.contact_name.is_none() {
        let usable_handle = client_handle.map(|h| h.trim()).filter(|h| !h.is_empty());
        supplier.contact_name = usable_handle.map(|h| h.to_string());
    }
    supplier
}

/// Same idea as resolve_supplier_contact_name, for the founding year.
/// A scan doesn't always find the year (Alibaba serves more than one
/// page layout), but an earlier scan of the same seller may have saved
/// it. Falls back to that saved year so "Account age" never shows
/// "Not provided" when Safely already knows the answer. A year found by
/// this scan always wins over the saved one.
pub fn resolve_supplier_year(
    mut supplier: B2bSupplierProfile,
    saved_join_date: Option<NaiveDate>,
) -> B2bSupplierProfile {
    // "N/A" and similar count as no year, so the saved year is used.
    let has_year = stated_founding_year(supplier.year_established.as_deref()).is_some();
    if !has_year {
        if let Some(date) = saved_join_date {
            supplier.year_established = Some(date.year().to_string());
        }
    }
    supplier
}

/// The company age from the B2B "Account age" check, when it has one
/// (not "Not provided" / "Invalid date").
fn b2b_company_age(signals: &[Signal]) -> Option<String> {
    signals
        .iter()
        .find(|s| s.label == "Account age")
        .map(|s| s.value.clone())
        .filter(|v| v != "Not provided" && v != "Invalid date")
}

/// Points one warning adds to a B2B score, from
/// backend/standards/b2b.json ("warning_points" of each card, or
/// "points_when_value" for one exact value). Strong scam signs count
/// more (25: price, contact info, payment demands, a company that
/// doesn't look real, scam mentions online), weak ones less (10: no
/// verified badge, no order details, a hidden founding year), and every
/// other warning 15.
/// Only "caution" results count here; "bad" results (fake website,
/// scam reports) are handled by the risk factors instead.
fn warning_points(signal: &Signal) -> i16 {
    if signal.signal_type != "caution" {
        return 0;
    }
    if signal.category == OUTSIDE_RECORDS {
        return standards::database_warning_points(&signal.label, &signal.value);
    }
    standards::b2b().warning_points(&signal.label, &signal.value)
}

/// Note values that add no points (Dec 30, Bilal's choice): Safely did
/// not check, or there was nothing to check. Real mild concerns (a risky
/// way to pay listed next to safe ones, a free email only...) still add
/// their points.
pub const NO_POINT_NOTES: &[&str] = &[
    "Not checked",
    "Not listed",
    "Not provided",
    "Not shown on this platform",
];

/// True when an "info" card adds note points: not an outside record
/// (those never add notes points) and not one of NO_POINT_NOTES. Used by
/// marketplace scans and website checks alike.
pub fn note_adds_points(signal: &Signal) -> bool {
    signal.signal_type == "info"
        && signal.category != OUTSIDE_RECORDS
        && !NO_POINT_NOTES.contains(&signal.value.as_str())
}

/// Points each "info" card adds to a B2B score (b2b.json "scoring").
/// Info is not a warning, but it is not good news either (photos not
/// confirmed, a risky payment option listed, a company page that would
/// not load...), so it adds a little. Capped so info alone can never
/// leave Low risk.
///
/// Outside records (company registers, sanctions lists) never add info
/// points: "not in the register" is not a warning (databases/global.json).
fn info_points(signals: &[Signal]) -> i16 {
    let scoring = &standards::b2b().scoring;
    let count = signals.iter().filter(|s| note_adds_points(s)).count() as i16;
    (count * scoring.info_points_each).min(scoring.info_points_max)
}

/// Removes the cards b2b.json switches off ("enabled": false), so they
/// are neither shown nor scored.
fn keep_enabled_cards(signals: &mut Vec<Signal>) {
    signals.retain(|s| {
        if s.category == OUTSIDE_RECORDS {
            standards::database_card_enabled(&s.label)
        } else {
            standards::b2b().card_enabled(&s.label)
        }
    });
}

/// The full B2B risk score from a scan's signals and the seller's number
/// of fraud reports. Used by the scan, and again when someone reports
/// the seller (handlers/fraud_reports.rs), so a report gives exactly the
/// score a new scan would.
///
/// - Warnings give the base score, plus 5 per report (20 at most).
/// - Counting warnings alone treats a Western Union demand the same as
///   a missing field, so any "Serious" risk factor (legitimacy concern,
///   unsafe payment terms...) puts the scan in the High band (67+),
///   plus 10 for each extra one. The factor for "several Safely users
///   reported this seller" is not counted here: report_floor already
///   sets the score from the number of reports.
/// - Reports set a minimum: 2 reports 35, 3 reports 67, then +10 each.
/// - Too little information lifts a low score to Moderate.
pub fn b2b_score_from_signals(signals: &[Signal], fraud_count: i64) -> i16 {
    let warning_score: i16 = signals.iter().map(warning_points).sum::<i16>() + info_points(signals);
    let base_score = warning_score.min(100) + report_points(fraud_count);
    let factors = derive_risk_factors(signals);
    let count = |severity: &str| {
        factors
            .iter()
            .filter(|f| f.severity == severity && f.name != NETWORK_REPORTS_FACTOR)
            .count() as i16
    };
    let mut risk_score = b2b_risk_score(base_score, count("hard"), count("compound"));
    risk_score = risk_score.max(report_floor(fraud_count));
    if not_enough_information_factor(signals).is_some() {
        // The lowest score when Safely could check too little about the
        // supplier (b2b.json "scoring"): the start of Moderate, so
        // "nothing found" never reads as "Low risk".
        risk_score = risk_score.max(standards::b2b().scoring.not_enough_information_floor);
    }
    risk_score.min(100)
}

/// "What adds to the score" on the dashboard's result page: the same
/// rules as b2b_score_from_signals / website_score_from_signals, one
/// line per thing that adds points, then the minimum scores (risk
/// patterns, reports, too little information). Worked out again from
/// the saved checks, so it uses today's rules: "total" can differ from
/// the score saved with an older scan.
///
/// {"items": [{"label", "value", "points"}], "notes": {"count", "points",
///  "labels"}, "reports": {"count", "points"}, "minimums": [{"kind",
///  "score", "labels"}], "total"}
pub fn score_parts(signals: &[Signal], fraud_count: i64, website: bool) -> Value {
    let warning_of = |s: &Signal| -> i16 {
        if s.signal_type != "caution" {
            return 0;
        }
        if s.category == OUTSIDE_RECORDS {
            standards::database_warning_points(&s.label, &s.value)
        } else if website {
            standards::websites().warning_points(&s.label, &s.value)
        } else {
            standards::b2b().warning_points(&s.label, &s.value)
        }
    };
    let scoring = if website {
        &standards::websites().scoring
    } else {
        &standards::b2b().scoring
    };
    let mut items: Vec<(String, String, i16)> = signals
        .iter()
        .map(|s| (s.label.clone(), s.value.clone(), warning_of(s)))
        .filter(|(_, _, points)| *points > 0)
        .collect();
    items.sort_by_key(|i| std::cmp::Reverse(i.2));
    let notes: Vec<&Signal> = signals.iter().filter(|s| note_adds_points(s)).collect();
    let note_points = (notes.len() as i16 * scoring.info_points_each).min(scoring.info_points_max);
    let warnings: i16 = items.iter().map(|i| i.2).sum();
    let base = (warnings + note_points).min(100) + report_points(fraud_count);

    // Minimum scores. Each risk pattern names the checks it comes from.
    let factors: Vec<_> = derive_risk_factors(signals)
        .into_iter()
        .filter(|f| f.name != NETWORK_REPORTS_FACTOR)
        .collect();
    let labels_of = |severity: &str| -> Vec<Value> {
        factors
            .iter()
            .filter(|f| f.severity == severity)
            .map(|f| json!({ "name": f.name, "signals": f.contributing_signals }))
            .collect()
    };
    let serious = labels_of("hard");
    let pattern = labels_of("compound");
    let mut minimums: Vec<Value> = Vec::new();
    let mut floor: i16 = 0;
    if !serious.is_empty() {
        let score = 67 + (serious.len() as i16 - 1) * 10;
        floor = floor.max(score);
        minimums.push(json!({ "kind": "serious", "score": score.min(100), "labels": serious }));
    } else if !pattern.is_empty() {
        let score = (45 + (pattern.len() as i16 - 1) * 10).min(66);
        floor = floor.max(score);
        minimums.push(json!({ "kind": "pattern", "score": score, "labels": pattern }));
    }
    let reports_floor = report_floor(fraud_count);
    if reports_floor > 0 {
        floor = floor.max(reports_floor);
        minimums.push(json!({ "kind": "reports", "score": reports_floor, "labels": [] }));
    }
    if not_enough_information_factor(signals).is_some() {
        floor = floor.max(scoring.not_enough_information_floor);
        minimums.push(json!({ "kind": "not_enough", "score": scoring.not_enough_information_floor, "labels": [] }));
    }
    json!({
        "items": items.iter().map(|(label, value, points)| json!({ "label": label, "value": value, "points": points })).collect::<Vec<_>>(),
        "notes": {
            "count": notes.len(),
            "points": note_points,
            "labels": notes.iter().map(|s| s.label.clone()).collect::<Vec<_>>(),
        },
        "reports": { "count": fraud_count.max(0), "points": report_points(fraud_count) },
        "minimums": minimums,
        "total": base.max(floor).min(100),
    })
}

/// B2B risk score: warnings give the base score, and any "Serious"
/// risk factor lifts it to at least the High band (67), +10 for each
/// extra one. A "Pattern match" (compound) factor, e.g. full prepayment
/// to a brand-new company, lifts it to at least the Caution band (45),
/// +10 for each extra one, but never into High on its own (max 66).
/// Capped at 100.
fn b2b_risk_score(base_score: i16, serious_count: i16, compound_count: i16) -> i16 {
    let floor = if serious_count > 0 {
        67 + (serious_count - 1) * 10
    } else if compound_count > 0 {
        (45 + (compound_count - 1) * 10).min(66)
    } else {
        0
    };
    base_score.max(floor).min(100)
}

/// Serper (web search for the social presence check) is only called
/// when SERPER_ENABLED is set to "true" / "1". Default: off. Shared
/// with the website check (data_collection/websites/mod.rs), which runs the
/// same search.
pub(crate) fn serper_enabled() -> bool {
    std::env::var("SERPER_ENABLED")
        .map(|v| matches!(v.trim().to_ascii_lowercase().as_str(), "true" | "1" | "yes"))
        .unwrap_or(false)
}

/// Clean-ups that apply to EVERY B2B platform (Alibaba, ExportHub,
/// TradeWheel, B2Brazil, B2BMap, ThomasNet, Kompass, Wholesale Central and any added
/// later), done once here instead of in each scraper:
/// - a price with no number in it ("Depends", "Negotiable", "Contact
///   us") is not a price, so it is not counted as provided;
/// - "<br />" typed into a seller's text is removed (the line break
///   itself is kept).
fn clean_b2b_listing(mut listing: B2bListingProfile) -> B2bListingProfile {
    listing.unit_price = listing.unit_price.filter(|p| has_number(p));
    listing.fob_price = listing.fob_price.filter(|p| has_number(p));
    listing.description = listing.description.map(|d| remove_typed_line_breaks(&d));
    listing
}

fn clean_b2b_supplier(mut supplier: B2bSupplierProfile) -> B2bSupplierProfile {
    supplier.company_description = supplier
        .company_description
        .map(|d| remove_typed_line_breaks(&d))
        .filter(|d| !d.is_empty());
    supplier
}

/// True when the text holds at least one digit ("36 - 40 USD").
fn has_number(text: &str) -> bool {
    text.chars().any(|c| c.is_ascii_digit())
}

/// "First.<br />\n<br />\nSecond." -> "First.\n\nSecond." - typed tags
/// become line breaks, and blank lines are kept to at most one.
fn remove_typed_line_breaks(text: &str) -> String {
    let mut out = text.to_string();
    for tag in ["<br />", "<br/>", "<br>", "<BR />", "<BR/>", "<BR>"] {
        out = out.replace(tag, "\n");
    }
    let mut lines: Vec<&str> = Vec::new();
    for line in out.lines().map(str::trim_end) {
        if line.trim().is_empty() && lines.last().is_some_and(|l| l.trim().is_empty()) {
            continue;
        }
        lines.push(line);
    }
    lines.join("\n").trim().to_string()
}

/// What Claude sees as the price: the unit price and, when the listing
/// also shows one, the FOB price. TradeWheel often shows the real
/// per-unit price ("60 - 80 USD / Carat") only in the FOB line.
fn price_for_claude(listing: &B2bListingProfile) -> String {
    let unit = listing
        .unit_price
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let fob = listing
        .fob_price
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let price = match (unit, fob) {
        (Some(u), Some(f)) if u != f => format!("{u} (FOB price: {f})"),
        (Some(u), _) => u.to_string(),
        (None, Some(f)) => format!("FOB price: {f}"),
        (None, None) => String::new(),
    };
    // The delivery terms belong with the price, so Claude never says
    // "Incoterms are not stated" when the listing gives them.
    let price = match listing
        .incoterms
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        Some(terms) if !price.is_empty() => format!("{price} (Incoterms: {terms})"),
        _ => price,
    };
    // Wholesale Central shows prices only to signed-in buyers, and
    // Safely does not use a hidden price - so Claude is told why there
    // is none, instead of "Not provided".
    if price.is_empty()
        && standards::b2b().platform_has(PRICES_FOR_SIGNED_IN, &listing.source_platform)
    {
        return PRICE_HIDDEN_FOR_CLAUDE.to_string();
    }
    price
}

/// What Claude sees as the price on the "prices_for_signed_in"
/// platforms (b2b.json).
const PRICE_HIDDEN_FOR_CLAUDE: &str =
    "Hidden - this platform shows prices only to signed-in buyers, so the price cannot be judged";

/// What Claude sees as the product when the buyer scanned a supplier's
/// own page (many products), so it does not judge a product that was
/// never scanned.
const SUPPLIER_PAGE_PRODUCT_FOR_CLAUDE: &str = "None - the buyer is on the supplier's own page, which lists many products, so no single product was scanned";

/// The scan - takes the already-fetched supplier page (analyze.rs
/// fetches it first, so it can pick the seller record by company),
/// calls Claude with B2B due-diligence questions, and builds the
/// signals and the score.
pub async fn build_b2b_analysis_path(
    pool: &Pool<Postgres>,
    request: &AnalyzeRequest,
    fraud_count: i64,
    seller_id: Uuid,
    known_seller_handle: Option<&str>,
    known_join_date: Option<NaiveDate>,
    supplier: B2bSupplierProfile,
    listing: B2bListingProfile,
    record: Option<SupplierRecord>,
) -> Result<
    (
        Vec<Signal>,
        i16,
        String,
        B2bSupplierProfile,
        B2bListingProfile,
        Vec<PlatformCheckResult>,
    ),
    AnalyzeError,
> {
    // Same clean-up for every platform (see clean_b2b_listing).
    let supplier = clean_b2b_supplier(supplier);
    let listing = clean_b2b_listing(listing);

    let mut signals = Vec::new();

    if let Some(memory_signal) = build_network_memory_signal(pool, seller_id).await {
        signals.push(memory_signal);
    }

    if let Some(domain_signal) = build_domain_signal(
        request.domain_check_status.as_deref(),
        request.domain_check_real_name.as_deref(),
        request.domain_check_real_domain.as_deref(),
        request.domain_check_current_domain.as_deref(),
        request.domain_check_current_html.as_deref(),
        request.domain_check_real_html.as_deref(),
    ) {
        signals.push(domain_signal);
    }

    let (supplier, website_signal) =
        resolve_supplier_website(supplier, request.seller_website.as_deref());
    signals.push(website_signal);

    let supplier = resolve_supplier_phone(supplier, request.seller_phone.as_deref());
    let supplier = resolve_supplier_contact_name(supplier, known_seller_handle);
    let supplier = resolve_supplier_year(supplier, known_join_date);

    let price_text = price_for_claude(&listing);
    let supplier_page = is_supplier_page_scan(&listing);
    let (no_title, no_description) = if supplier_page {
        (
            SUPPLIER_PAGE_PRODUCT_FOR_CLAUDE,
            SUPPLIER_PAGE_PRODUCT_FOR_CLAUDE,
        )
    } else {
        ("Unknown", "None provided")
    };

    let claude_result = call_b2b_claude(CallB2bClaudeArguments {
        platform: &request.platform,
        company_name: supplier.company_name.as_deref().unwrap_or("Unknown"),
        year_established: supplier.year_established.as_deref().unwrap_or("Unknown"),
        platform_verified: supplier.platform_verified_badge,
        employee_count: supplier.employee_count.as_deref().unwrap_or("Unknown"),
        company_description: supplier.company_description.as_deref().unwrap_or(""),
        contact_name: supplier.contact_name.as_deref().unwrap_or(""),
        contact_phone: supplier.contact_phone.as_deref().unwrap_or(""),
        website_url: supplier.website_url.as_deref().unwrap_or(""),
        product_title: listing.title.as_deref().unwrap_or(no_title),
        product_description: listing.description.as_deref().unwrap_or(no_description),
        image_urls: &listing.image_urls,
        language: request.language.as_deref().unwrap_or("en"),
        unit_price: &price_text,
        minimum_order_quantity: listing.minimum_order_quantity.as_deref().unwrap_or(""),
        payment_type: listing.payment_type.as_deref().unwrap_or(""),
    })
    .await
    .map_err(|e| AnalyzeError::ClaudeAnalysisFailed(e.to_string()))?;

    signals.extend(build_b2b_claude_signals(&claude_result));
    // Always warn about Western Union / MoneyGram / crypto / gift cards
    // in the listing's payment methods, even when Claude did not flag them.
    apply_risky_payment_note(&mut signals, listing.payment_type.as_deref());
    // No price on the listing: the price card reads "Not listed", not "Normal".
    apply_missing_price_note(&mut signals, &listing);
    // No photos on the listing: the photo card reads "Not provided", not
    // "Not verified" (there was nothing to check).
    apply_no_photos_note(&mut signals, &listing);
    // A supplier's own page (Wholesale Central): no single product, so
    // the product cards ask the buyer to open a product instead.
    apply_supplier_page_note(&mut signals, &listing);
    signals.push(build_b2b_verification_signal(&supplier));
    signals.push(build_b2b_company_age_signal(&supplier));
    // Age vs size: its own card on every scan (Dec 10).
    signals.push(build_b2b_age_size_signal(&supplier));
    // The platform's own record (Alibaba: on-site check, paid
    // membership, years on Alibaba, orders, rating). Corrects the two
    // cards above and adds "Seller track record". None elsewhere.
    apply_supplier_record(&mut signals, record.as_ref());
    // What the company lists about itself: scam-bait products ("Product
    // range") and copied or outdated certificates ("Certificates").
    apply_supplier_claims(&mut signals, record.as_ref(), &supplier, &listing);
    signals.push(build_b2b_transparency_signal(&supplier));
    signals.push(build_b2b_listing_completeness_signal(&listing));
    // Social presence search runs on Serper, which costs credits. It is
    // OFF unless SERPER_ENABLED=true is set in the environment, so a
    // scan never calls Serper by accident. When off, the "Social
    // presence check" card says "Not checked".
    // False when the search is off or did not answer: "Online reviews"
    // then says "Not checked", not "Not found".
    let mut searched = serper_enabled();
    let social_candidates = if serper_enabled() {
        // The supplier's name on the platform (short legal form first),
        // and its own website address next to scam words when it has one.
        let site = supplier_site_domain(supplier.website_url.as_deref());
        match social_presence_search(
            &search_names(None, supplier.company_name.as_deref()),
            site.as_deref(),
            supplier.contact_name.as_deref(),
            supplier.country.as_deref(),
            supplier.contact_phone.as_deref(),
            &request.platform,
        )
        .await
        {
            Ok((social_presence_signal, social_candidates)) => {
                signals.push(social_presence_signal);
                social_candidates
            }
            // The web search is down: the scan still finishes (Dec 30).
            Err(e) => {
                eprintln!("Safely: social presence search skipped: {e}");
                searched = false;
                signals.push(search_down_signal());
                Vec::new()
            }
        }
    } else {
        // Search switched off: the card still shows (Dec 10), so every
        // scan has all its cards.
        signals.push(Signal {
            label: "Social presence check".to_string(),
            sub: "The web search was switched off for this scan, so Facebook, LinkedIn and the other sites were not searched.".to_string(),
            value: "Not checked".to_string(),
            signal_type: "info".to_string(),
            category: "external_intelligence".to_string(),
            check_type: "existence".to_string(),
        });
        Vec::new()
    };
    // The supplier's own website, when it has one: the same checks a
    // website check runs on it.
    // - email protection (SPF/DMARC): a sentence on "Seller website check";
    // - Google's list of dangerous sites (only with WEB_RISK_API_KEY);
    // - its page on Trustpilot / Sitejabber, found by the website address
    //   (review sites list a company by domain, not by legal name).
    let mut social_candidates = social_candidates;
    if let Some(domain) = supplier_site_domain(supplier.website_url.as_deref()) {
        let web_risk = web_risk_key();
        let (protection, threats, reviews) = tokio::join!(
            email_protection(&domain),
            async {
                match &web_risk {
                    Some(key) => {
                        let home = [format!("https://{domain}/")];
                        web_risk_threats(&home, key).await
                    }
                    None => None,
                }
            },
            async {
                if searched {
                    domain_review_pages(&domain).await
                } else {
                    None
                }
            },
        );
        if let Some(level) = protection
            && let Some(card) = signals
                .iter_mut()
                .find(|s| s.label == "Seller website check")
        {
            // "…was found: https://www.acme.com/" has no full stop.
            let before = card.sub.trim().trim_end_matches('.');
            card.sub = format!("{before}. {}", email_protection_note(&domain, level));
        }
        if let Some(threats) = &threats {
            let mut lists = safe_browsing_card(&domain, threats);
            if threats.is_empty() {
                let days = lookup(&domain).await.ok().and_then(|a| a.age_days);
                if let Some((value, sub)) = too_new_to_tell(&domain, days) {
                    lists.value = value;
                    lists.sub = sub;
                    lists.signal_type = "info".to_string();
                }
            }
            signals.push(lists);
        }
        if let Some(pages) = reviews.filter(|p| p.found) {
            merge_review_pages(&mut social_candidates, pages);
            // Worked out again, so it never says "No presence found" next
            // to a Trustpilot page.
            if let Some(card) = signals
                .iter_mut()
                .find(|s| s.label == "Social presence check")
            {
                *card = social_presence_signal(&social_candidates);
            }
        }
    }
    // The star rating on Trustpilot, Sitejabber... (osint.rs).
    // It also says when the review page is for another website.
    let own_site = supplier_site_domain(supplier.website_url.as_deref());
    // Always shown (Dec 10): "Not found" when no rating was found.
    signals.push(
        online_reviews_signal_for(&social_candidates, own_site.as_deref())
            .unwrap_or_else(|| no_online_reviews_signal(searched)),
    );
    // The listing showed no website, but the web search above may have
    // found the company's own site ("goldensteelmill.com").
    let found_links: Vec<(&str, &str)> = social_candidates
        .iter()
        .flat_map(|r| {
            r.candidates
                .iter()
                .map(|c| (c.url.as_str(), c.title.as_str()))
        })
        .collect();
    apply_found_website(&mut signals, supplier.company_name.as_deref(), &found_links);
    // No social pages is normal for a supplier the platform already
    // proves is real (orders, reviews, a company check).
    soften_no_presence(&mut signals);
    // Outside records (sanctions lists, later company registers): the
    // same checker the website check uses.
    let facts = SellerFacts {
        company_name: supplier.company_name.clone(),
        country: supplier.country.clone(),
        // Not a Facebook page: facebook.com's age and traffic say nothing
        // about the supplier (Strong Metal Design, Nov 30).
        website: supplier
            .website_url
            .clone()
            .filter(|url| social_site_name(url).is_none()),
        // Numbers the scraper wrote into the description (Kompass:
        // "Registration number: ...", "VAT number: ...").
        company_numbers: supplier
            .company_description
            .as_deref()
            .map(company_numbers_in)
            .unwrap_or_default(),
        about: supplier.company_description.clone(),
    };
    signals.extend(check_outside_records(&facts).await);
    // "Sanctions lists" and "Website history" on every scan, "Not
    // checked" when there was nothing to check.
    add_fixed_records(&mut signals, &facts);
    keep_enabled_cards(&mut signals);
    // For "Watch this supplier": the same checks again later (watch.rs).
    remember_seller_facts(pool, seller_id, &facts).await;

    let risk_score = b2b_score_from_signals(&signals, fraud_count);

    let overall_risk_notes = claude_result.overall_risk_notes.clone();
    Ok((
        signals,
        risk_score.min(100),
        overall_risk_notes,
        supplier,
        listing,
        social_candidates,
    ))
}

#[cfg(test)]
mod b2b_score_tests {
    use super::{b2b_risk_score, info_points, warning_points};
    use crate::models::analysis::Signal;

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
    fn strong_warnings_count_more_than_weak_ones() {
        assert_eq!(
            warning_points(&sig("Price analysis", "suspiciously low", "caution")),
            25
        );
        assert_eq!(
            warning_points(&sig("Contact info", "Not confirmed", "caution")),
            25
        );
        assert_eq!(
            warning_points(&sig("Platform verification", "Unverified", "caution")),
            10
        );
        assert_eq!(
            warning_points(&sig(
                "Listing completeness",
                "0/9 fields provided",
                "caution"
            )),
            10
        );
        assert_eq!(
            warning_points(&sig("Account age", "Not provided", "caution")),
            10
        );
        assert_eq!(
            warning_points(&sig("Account age", "Founded this year", "caution")),
            15
        );
        assert_eq!(
            warning_points(&sig("Listing detail", "Vague", "caution")),
            15
        );
        assert_eq!(
            warning_points(&sig(
                "Social presence check",
                crate::services::features::osint::SCAM_MENTIONS_FOUND,
                "caution"
            )),
            25
        );
        assert_eq!(
            warning_points(&sig(
                "Social presence check",
                "No presence found",
                "caution"
            )),
            15
        );
    }

    #[test]
    fn only_warnings_add_points() {
        assert_eq!(warning_points(&sig("Price analysis", "normal", "good")), 0);
        assert_eq!(
            warning_points(&sig("Account age", "Not provided", "info")),
            0
        );
        assert_eq!(warning_points(&sig("Domain check", "Suspicious", "bad")), 0);
    }

    #[test]
    fn a_too_cheap_price_and_a_vague_listing_now_reach_moderate() {
        let total: i16 = [
            sig("Price analysis", "suspiciously low", "caution"),
            sig("Listing detail", "Vague", "caution"),
        ]
        .iter()
        .map(warning_points)
        .sum();
        assert_eq!(total, 40, "was 30 (Low) when every warning counted 15");
        assert!(total >= 34);
    }

    #[test]
    fn info_cards_add_a_little_but_never_leave_low_risk() {
        let info = |n: usize| -> Vec<Signal> {
            (0..n)
                .map(|_| sig("Image authenticity", "not verified", "info"))
                .collect()
        };
        assert_eq!(info_points(&info(0)), 0);
        assert_eq!(info_points(&info(1)), 5);
        assert_eq!(info_points(&info(3)), 15);
        assert_eq!(info_points(&info(9)), 15, "capped, so still Low risk");
        let mixed = vec![
            sig("Price analysis", "normal", "good"),
            sig("Account age", "Not provided", "caution"),
            sig("Image authenticity", "not verified", "info"),
        ];
        assert_eq!(info_points(&mixed), 5, "only info cards count");
        // "Not in the register" is information that never adds points.
        let mut register = sig("Company register (GLEIF)", "Not in the register", "info");
        register.category =
            crate::services::data_collection::public_records::OUTSIDE_RECORDS.to_string();
        assert_eq!(info_points(&[register]), 0);
        // Not checked / nothing to check adds nothing (Dec 30).
        let unchecked = vec![
            sig("Social presence check", "Not checked", "info"),
            sig("Online reviews", "Not checked", "info"),
            sig("Image authenticity", "Not checked", "info"),
            sig("Price analysis", "Not listed", "info"),
            sig("Image authenticity", "Not provided", "info"),
            sig("Company age vs size", "Not shown on this platform", "info"),
        ];
        assert_eq!(info_points(&unchecked), 0);
        // A real mild concern still adds its points.
        assert_eq!(
            info_points(&[sig(
                "Advance payment request",
                "Risky option listed",
                "info"
            )]),
            5
        );
    }

    #[test]
    fn no_serious_factor_keeps_the_warning_score() {
        assert_eq!(b2b_risk_score(15, 0, 0), 15);
        assert_eq!(b2b_risk_score(60, 0, 0), 60);
    }

    #[test]
    fn serious_factors_reach_the_high_band() {
        assert_eq!(b2b_risk_score(15, 1, 0), 67);
        assert_eq!(b2b_risk_score(60, 3, 0), 87);
        assert_eq!(b2b_risk_score(90, 1, 0), 90);
        assert_eq!(b2b_risk_score(100, 6, 0), 100);
        assert_eq!(
            b2b_risk_score(15, 1, 1),
            67,
            "serious wins over a pattern match"
        );
    }

    #[test]
    fn pattern_matches_reach_the_caution_band_but_not_high() {
        assert_eq!(b2b_risk_score(30, 0, 1), 45);
        assert_eq!(b2b_risk_score(30, 0, 2), 55);
        assert_eq!(b2b_risk_score(30, 0, 5), 66);
        assert_eq!(
            b2b_risk_score(75, 0, 1),
            75,
            "a higher warning score is kept"
        );
    }

    /// The dashboard's "What adds to the score" must add up to the real
    /// score, for every kind of scan.
    #[test]
    fn score_parts_add_up_to_the_score() {
        use super::{b2b_score_from_signals, score_parts};
        use crate::services::data_collection::websites::website_score_from_signals;
        let cases: Vec<(Vec<Signal>, i64)> = vec![
            (vec![sig("Price analysis", "normal", "good")], 0),
            (
                vec![
                    sig("Price analysis", "suspiciously low", "caution"),
                    sig("Listing detail", "Vague", "caution"),
                    sig("Image authenticity", "not verified", "info"),
                ],
                0,
            ),
            (
                (0..5)
                    .map(|_| sig("Image authenticity", "not verified", "info"))
                    .collect(),
                1,
            ),
            (vec![sig("Domain check", "Suspicious", "bad")], 3),
            (
                vec![
                    sig("Account age", "Not provided", "caution"),
                    sig("Contact info", "Not confirmed", "caution"),
                    sig("Platform verification", "Unverified", "caution"),
                ],
                2,
            ),
        ];
        for (signals, reports) in cases {
            let parts = score_parts(&signals, reports, false);
            assert_eq!(
                parts["total"],
                b2b_score_from_signals(&signals, reports),
                "{signals:?}"
            );
            let parts = score_parts(&signals, reports, true);
            assert_eq!(
                parts["total"],
                website_score_from_signals(&signals, reports),
                "{signals:?}"
            );
        }
        // Each warning is its own line with its points; notes are one line.
        let parts = score_parts(
            &[
                sig("Price analysis", "suspiciously low", "caution"),
                sig("Image authenticity", "not verified", "info"),
            ],
            0,
            false,
        );
        assert_eq!(parts["items"][0]["label"], "Price analysis");
        assert_eq!(parts["items"][0]["points"], 25);
        assert_eq!(parts["notes"]["count"], 1);
        assert_eq!(parts["notes"]["points"], 5);
    }
}

#[cfg(test)]
mod b2b_cleanup_tests {
    use super::*;

    #[test]
    fn word_only_prices_are_dropped_on_every_platform() {
        for platform in [
            "alibaba",
            "exporthub",
            "tradewheel",
            "b2brazil",
            "b2bmap",
            "thomasnet",
            "kompass",
            "wholesalecentral",
        ] {
            let listing = B2bListingProfile {
                unit_price: Some("Negotiable".into()),
                fob_price: Some("36 - 40 USD / Depends on the quantity".into()),
                source_platform: platform.into(),
                ..Default::default()
            };
            let l = clean_b2b_listing(listing);
            assert_eq!(l.unit_price, None, "{platform}");
            assert_eq!(
                l.fob_price.as_deref(),
                Some("36 - 40 USD / Depends on the quantity")
            );
        }
    }

    #[test]
    fn claude_is_told_why_a_wholesale_central_price_is_missing() {
        let listing = |platform: &str| B2bListingProfile {
            source_platform: platform.into(),
            ..Default::default()
        };
        assert_eq!(
            price_for_claude(&listing("wholesalecentral")),
            PRICE_HIDDEN_FOR_CLAUDE
        );
        assert_eq!(price_for_claude(&listing("alibaba")), "");
        let mut priced = listing("wholesalecentral");
        priced.unit_price = Some("US$ 5".into());
        assert_eq!(price_for_claude(&priced), "US$ 5");
    }

    #[test]
    fn typed_line_breaks_are_removed_everywhere() {
        let supplier = B2bSupplierProfile {
            company_description: Some("First.<br />\n<br />\n\nSecond.".into()),
            ..Default::default()
        };
        assert_eq!(
            clean_b2b_supplier(supplier).company_description.as_deref(),
            Some("First.\n\nSecond.")
        );
        let listing = B2bListingProfile {
            description: Some("A<br>B".into()),
            ..Default::default()
        };
        assert_eq!(
            clean_b2b_listing(listing).description.as_deref(),
            Some("A\nB")
        );
    }
}

#[cfg(test)]
mod supplier_site_tests {
    use super::supplier_site_domain;

    #[test]
    fn the_email_sentence_follows_a_full_stop() {
        let sub = "This supplier's website was found: https://www.fusion-inc.com/";
        let before = sub.trim().trim_end_matches('.');
        assert_eq!(
            format!("{before}. x"),
            "This supplier's website was found: https://www.fusion-inc.com/. x"
        );
    }

    #[test]
    fn only_the_suppliers_own_website_is_checked() {
        assert_eq!(
            supplier_site_domain(Some("https://www.acme-tools.com/about")).as_deref(),
            Some("acme-tools.com")
        );
        // A page on a marketplace is not the supplier's own website.
        assert_eq!(
            supplier_site_domain(Some("https://acme.en.alibaba.com/")),
            None
        );
        assert_eq!(
            supplier_site_domain(Some("https://www.alibaba.com/x")),
            None
        );
        assert_eq!(
            supplier_site_domain(Some("https://acme.en.made-in-china.com")),
            None
        );
        assert_eq!(supplier_site_domain(Some("not a website")), None);
        assert_eq!(
            supplier_site_domain(Some("https://www.facebook.com/MicajDurak")),
            None
        );
        assert_eq!(supplier_site_domain(None), None);
    }
}

#[cfg(test)]
mod b2b_company_age_tests {
    use super::b2b_company_age;
    use crate::models::analysis::Signal;

    fn age(value: &str) -> Signal {
        Signal {
            label: "Account age".to_string(),
            sub: String::new(),
            value: value.to_string(),
            signal_type: "good".to_string(),
            category: "company".to_string(),
            check_type: "anomaly".to_string(),
        }
    }

    #[test]
    fn uses_the_account_age_check_value() {
        assert_eq!(
            b2b_company_age(&[age("About 11 years")]).as_deref(),
            Some("About 11 years")
        );
        assert_eq!(
            b2b_company_age(&[age("Founded this year")]).as_deref(),
            Some("Founded this year")
        );
    }

    #[test]
    fn keeps_the_old_value_when_no_year_is_known() {
        assert_eq!(b2b_company_age(&[age("Not provided")]), None);
        assert_eq!(b2b_company_age(&[]), None);
    }
}

#[cfg(test)]
mod phone_tests {
    use super::looks_masked;

    #[test]
    fn an_extension_is_not_a_masked_number() {
        assert!(!looks_masked("+1 555 123 4567 x22"));
        assert!(!looks_masked("+1 (555) 123-4567 Ext. 4"));
        assert!(looks_masked("+848783xxxxx"));
        assert!(looks_masked("+55 35********"));
        assert!(looks_masked("+1 555 XXX XXXX"));
    }
}
