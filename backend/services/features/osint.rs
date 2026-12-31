use crate::models::analysis::Signal;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::{collections::HashSet, env::var, sync::Arc};
use tokio::{sync::Semaphore, task::JoinSet};

#[derive(Debug)]
pub struct SellerIdentifiers {
    pub name: Option<String>,
    pub phone: Option<String>,
    pub email: Option<String>,
    pub website: Option<String>,
    pub location: Option<String>,
}

#[derive(Debug)]
pub struct OsintMatch {
    pub matched_identifiers: Vec<String>,
    pub confidence: String, // "strong", "weak", "none"
}

#[derive(Debug, Deserialize)]
pub struct SerperOrganicResult {
    pub title: String,
    pub link: String,
    pub snippet: Option<String>,
    /// The star rating Google shows under some results (review sites).
    /// Kept as raw JSON so a number written as text never breaks the
    /// whole answer; read with review_rating().
    #[serde(default)]
    pub rating: Option<serde_json::Value>,
    #[serde(default, rename = "ratingCount")]
    pub rating_count: Option<serde_json::Value>,
}

#[derive(Debug, Deserialize)]
pub struct SerperSearchResponse {
    #[serde(default)]
    pub organic: Vec<SerperOrganicResult>,
}

#[derive(Debug, Serialize, Clone)]
pub struct SocialCandidateLink {
    pub platform: String,
    pub title: String,
    pub url: String,
    /// Stars out of 5 and the number of reviews, when the result is a
    /// review site's page and Google shows them (see review_rating).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rating: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rating_count: Option<u64>,
}

/// Review sites whose star rating is read (out of 5).
pub const REVIEW_SITES: &[(&str, &str)] = &[
    ("trustpilot.com", "Trustpilot"),
    ("sitejabber.com", "Sitejabber"),
    ("reviews.io", "Reviews.io"),
    ("resellerratings.com", "ResellerRatings"),
];

/// The review site a page belongs to, or None.
pub fn review_site_name(url: &str) -> Option<&'static str> {
    let host = url
        .split("://")
        .nth(1)
        .unwrap_or(url)
        .split(['/', '?', '#'])
        .next()
        .unwrap_or("")
        .to_lowercase();
    REVIEW_SITES
        .iter()
        .find(|(domain, _)| host == *domain || host.ends_with(&format!(".{domain}")))
        .map(|(_, name)| *name)
}

/// A number from raw JSON: 4.2, "4.2", "4,2", "1,234".
fn json_number(value: &serde_json::Value) -> Option<f64> {
    match value {
        serde_json::Value::Number(n) => n.as_f64(),
        serde_json::Value::String(s) => {
            let t = s.trim();
            let t = if t.contains('.') || t.matches(',').count() != 1 || t.len() > 4 {
                t.replace(',', "")
            } else {
                t.replace(',', ".")
            };
            t.parse().ok()
        }
        _ => None,
    }
}

/// A count written with thousands marks: "1,234", "1.234", "812".
fn count_of(text: &str) -> Option<u64> {
    let digits: String = text.chars().filter(char::is_ascii_digit).collect();
    digits.parse().ok()
}

static STARS_OUT_OF_5: std::sync::LazyLock<regex::Regex> = std::sync::LazyLock::new(|| {
    regex::Regex::new(
        r"(?i)(?:trustscore\s*|rated\s*|rating:?\s*)?(\d(?:[.,]\d)?)\s*(?:/\s*5|out of 5|-star rating|stars? (?:out of 5|from))",
    )
    .expect("valid pattern")
});
static REVIEW_COUNT: std::sync::LazyLock<regex::Regex> = std::sync::LazyLock::new(|| {
    regex::Regex::new(
        r"(?i)(\d[\d,.]*)\s*(?:\+\s*)?(?:reviews|ratings|people have written|avaliações|opiniões)",
    )
    .expect("valid pattern")
});

/// Stars (out of 5) and number of reviews of a review site's result:
/// from Google's own rating fields when Serper gives them, otherwise
/// from the text ("Rated 1.3 / 5 · 812 reviews", "Do you agree with
/// Acme's 2-star rating? Check out what 812 people have written",
/// "4.2 stars from 120 reviews"). None when no rating is shown.
pub fn review_rating(r: &SerperOrganicResult) -> Option<(f64, Option<u64>)> {
    let text = format!("{} {}", r.title, r.snippet.as_deref().unwrap_or(""));
    let stars = r
        .rating
        .as_ref()
        .and_then(json_number)
        .or_else(|| {
            STARS_OUT_OF_5
                .captures(&text)
                .and_then(|c| c[1].replace(',', ".").parse().ok())
        })
        .filter(|s: &f64| (0.0..=5.0).contains(s))?;
    let count = r
        .rating_count
        .as_ref()
        .and_then(json_number)
        .map(|c| c as u64)
        .or_else(|| REVIEW_COUNT.captures(&text).and_then(|c| count_of(&c[1])));
    Some((stars, count))
}

/// The review-site page found by the website address: Trustpilot and
/// Sitejabber list a company under its domain (trustpilot.com/review/
/// linkhouse.net), whatever its legal name is. A website check's
/// company name is often the legal name ("Grupa KBR Chlewiński i
/// Kozłowski S.K.A." for linkhouse.net, Nov 28), which the review sites
/// do not use. One search. Only pages whose address holds the domain
/// count. None when the search could not run.
pub async fn domain_review_pages(domain: &str) -> Option<PlatformCheckResult> {
    let query = format!("(site:trustpilot.com OR site:sitejabber.com) \"{domain}\"");
    let response = run_serper_search(&query, Some("us")).await?;
    let candidates: Vec<SocialCandidateLink> = response
        .organic
        .iter()
        .take(5)
        .filter(|r| review_site_name(&r.link).is_some() && review_page_of(&r.link, domain))
        .map(|r| {
            let rating = review_rating(r);
            if let Some((stars, count)) = rating {
                eprintln!(
                    "Safely: review rating for {domain}: {stars} stars, {count:?} reviews ({})",
                    r.link
                );
            }
            SocialCandidateLink {
                platform: "Reviews".to_string(),
                title: r.title.clone(),
                url: r.link.clone(),
                rating: rating.map(|(s, _)| s),
                rating_count: rating.and_then(|(_, c)| c),
            }
        })
        .collect();
    Some(PlatformCheckResult {
        platform: "Reviews".to_string(),
        variant_searched: domain.to_string(),
        found: !candidates.is_empty(),
        candidates,
        scam_mention: false,
    })
}

/// Adds the review pages found by website address to the "Online
/// presence" rows: Trustpilot pages to the Trustpilot row, others to
/// the Reviews row (a new row when there is none), so the list does not
/// say "Not found on Trustpilot" next to a Trustpilot rating.
pub fn merge_review_pages(results: &mut Vec<PlatformCheckResult>, extra: PlatformCheckResult) {
    for mut page in extra.candidates {
        let row_name = if review_site_name(&page.url) == Some("Trustpilot") {
            "Trustpilot"
        } else {
            "Reviews"
        };
        page.platform = row_name.to_string();
        let row = match results
            .iter()
            .position(|r| r.platform == row_name && !r.scam_mention)
        {
            Some(i) => &mut results[i],
            None => {
                results.push(PlatformCheckResult {
                    platform: row_name.to_string(),
                    variant_searched: extra.variant_searched.clone(),
                    found: false,
                    candidates: Vec::new(),
                    scam_mention: false,
                });
                results.last_mut().expect("just pushed")
            }
        };
        if !row.candidates.iter().any(|c| c.url == page.url) {
            row.candidates.push(page);
        }
        row.found = true;
    }
}

/// True when a review-site address is the page of this domain
/// ("trustpilot.com/review/www.linkhouse.net", "sitejabber.com/reviews/
/// linkhouse.net"), not of "notlinkhouse.net".
fn review_page_of(url: &str, domain: &str) -> bool {
    let url = url.to_lowercase();
    let domain = domain.to_lowercase();
    let domain = domain.trim_start_matches("www.");
    ["/review/", "/reviews/"].iter().any(|part| {
        url.split(part).nth(1).is_some_and(|rest| {
            let page = rest.split(['/', '?', '#']).next().unwrap_or("");
            let page = page.trim_start_matches("www.");
            page == domain
        })
    })
}

/// Fewer reviews than this say too little to judge.
pub const MIN_REVIEWS_TO_JUDGE: u64 = 20;
/// Below this many stars (with enough reviews) is a warning.
pub const POOR_RATING_BELOW: f64 = 2.5;
/// This many stars or more (with enough reviews) is good.
pub const GOOD_RATING_FROM: f64 = 4.0;

/// The rating with the most reviews among the review-site pages found
/// (not the scam-word searches): (site, stars, reviews, page).
fn best_rating(
    results: &[PlatformCheckResult],
) -> Option<(&'static str, f64, Option<u64>, String)> {
    results
        .iter()
        .filter(|r| r.found && !r.scam_mention)
        .flat_map(|r| r.candidates.iter())
        .filter_map(|c| {
            let site = review_site_name(&c.url)?;
            // The review page itself, not page 6 of it.
            let page = c.url.split(['?', '#']).next().unwrap_or(&c.url).to_string();
            Some((site, c.rating?, c.rating_count, page))
        })
        // Most reviews first; on a tie, the first one found.
        .rev()
        .max_by_key(|(_, _, count, _)| count.unwrap_or(0))
}

/// "Trustpilot: 1.3 out of 5 from 812 reviews."
fn rating_words(site: &str, stars: f64, count: Option<u64>) -> String {
    match count {
        Some(n) => format!("{site}: {stars:.1} out of 5 from {n} reviews."),
        None => format!("{site}: {stars:.1} out of 5."),
    }
}

/// "Online reviews": the star rating on a review site (Trustpilot,
/// Sitejabber...) read from the search results. None when no rating
/// was found (the card is then not shown).
/// - 20+ reviews and under 2.5 stars: a warning, "Poor rating";
/// - 20+ reviews and 4+ stars: "Good rating";
/// - 20+ reviews in between: a note, "Mixed rating";
/// - fewer reviews (or no count): a note, "Few reviews".
/// The "Online reviews" card when no rating was found, so the card is
/// always shown (Dec 10). `searched`: false when the web search is off
/// (SERPER_ENABLED), then it says "Not checked" instead of "Not found".
/// "Social presence check" when the web search did not answer (Serper
/// down or out of credits). The scan goes on without it (Dec 30: before,
/// the whole scan failed).
pub fn search_down_signal() -> Signal {
    Signal {
        label: "Social presence check".into(),
        sub: "The web search did not answer for this scan, so Facebook, LinkedIn and the other sites were not searched. Scan again later to include it.".into(),
        value: "Not checked".into(),
        signal_type: "info".into(),
        category: "external_intelligence".into(),
        check_type: "existence".into(),
    }
}

pub fn no_online_reviews_signal(searched: bool) -> Signal {
    let (value, sub) = if searched {
        (
            "Not found",
            "No page with star ratings for this company was found on Trustpilot, Sitejabber, Reviews.io or ResellerRatings. Many real suppliers have none, but you cannot read what other buyers say.",
        )
    } else {
        (
            "Not checked",
            "Review sites were not searched for this scan.",
        )
    };
    Signal {
        label: "Online reviews".into(),
        sub: sub.into(),
        value: value.into(),
        signal_type: "info".into(),
        category: "external_intelligence".into(),
        check_type: "pattern".into(),
    }
}

pub fn online_reviews_signal(results: &[PlatformCheckResult]) -> Option<Signal> {
    online_reviews_signal_for(results, None)
}

/// The website a review page is about: "trustpilot.com/review/www.acme.com"
/// -> "acme.com". None for other pages.
pub fn review_page_domain(url: &str) -> Option<String> {
    let lower = url.to_lowercase();
    ["/review/", "/reviews/"].iter().find_map(|part| {
        let rest = lower.split(part).nth(1)?;
        let page = rest
            .split(['/', '?', '#'])
            .next()?
            .trim_start_matches("www.");
        page.contains('.').then(|| page.to_string())
    })
}

/// online_reviews_signal, and when the company's own website is known
/// and the review page is about another website, it says so
/// (SpiderHunts, Nov 30: its site is spiderhunts.com, the Trustpilot page
/// is spiderhuntstechnologies.com). The page was found by the company's
/// name, so it is usually the same company, but the buyer should check.
pub fn online_reviews_signal_for(
    results: &[PlatformCheckResult],
    own_domain: Option<&str>,
) -> Option<Signal> {
    let mut card = online_reviews_card(results)?;
    let own = own_domain.map(|d| d.trim().trim_start_matches("www.").to_lowercase());
    let page = card
        .sub
        .split_whitespace()
        .last()
        .and_then(review_page_domain);
    if let (Some(own), Some(page)) = (own, page)
        && !own.is_empty()
        && page != own
    {
        card.sub = format!(
            "{} This review page is for {page}, not {own} - check it is the same company.",
            card.sub
        );
    }
    Some(card)
}

/// Trustpilot pages found by another search (the "Reviews" search finds
/// them too) are shown in the Trustpilot row, so the list never says
/// "Not found on Trustpilot" next to a Trustpilot rating (SpiderHunts,
/// Nov 30).
pub fn show_trustpilot_pages_in_their_row(results: &mut Vec<PlatformCheckResult>) {
    let mut moved: Vec<SocialCandidateLink> = Vec::new();
    for row in results
        .iter_mut()
        .filter(|r| !r.scam_mention && r.platform != "Trustpilot" && !is_web_scam_row(&r.platform))
    {
        let (trustpilot, rest): (Vec<_>, Vec<_>) = row
            .candidates
            .drain(..)
            .partition(|c| review_site_name(&c.url) == Some("Trustpilot"));
        row.candidates = rest;
        row.found = !row.candidates.is_empty();
        moved.extend(trustpilot);
    }
    if moved.is_empty() {
        return;
    }
    let variant = results
        .first()
        .map(|r| r.variant_searched.clone())
        .unwrap_or_default();
    let row = match results
        .iter()
        .position(|r| r.platform == "Trustpilot" && !r.scam_mention)
    {
        Some(i) => &mut results[i],
        None => {
            results.push(PlatformCheckResult {
                platform: "Trustpilot".to_string(),
                variant_searched: variant,
                found: false,
                candidates: Vec::new(),
                scam_mention: false,
            });
            results.last_mut().expect("just pushed")
        }
    };
    for mut page in moved {
        page.platform = "Trustpilot".to_string();
        if !row.candidates.iter().any(|c| c.url == page.url) {
            row.candidates.push(page);
        }
    }
    row.found = !row.candidates.is_empty();
}

fn online_reviews_card(results: &[PlatformCheckResult]) -> Option<Signal> {
    let (site, stars, count, url) = best_rating(results)?;
    let words = rating_words(site, stars, count);
    let enough = count.is_some_and(|n| n >= MIN_REVIEWS_TO_JUDGE);
    let (value, kind, advice) = if !enough {
        (
            "Few reviews",
            "info",
            " That is too few reviews to judge the company.",
        )
    } else if stars < POOR_RATING_BELOW {
        (
            "Poor rating",
            "caution",
            " Many buyers are unhappy - read the recent reviews before you pay.",
        )
    } else if stars >= GOOD_RATING_FROM {
        ("Good rating", "good", "")
    } else {
        (
            "Mixed rating",
            "info",
            " Read the recent reviews to see what buyers complain about.",
        )
    };
    Some(Signal {
        label: "Online reviews".to_string(),
        sub: format!("{words}{advice} {url}"),
        value: value.to_string(),
        signal_type: kind.to_string(),
        category: "external_intelligence".to_string(),
        check_type: "pattern".to_string(),
    })
}

#[derive(Debug, Serialize, Clone)]
pub struct PlatformCheckResult {
    pub platform: String,
    pub variant_searched: String,
    pub found: bool,
    pub candidates: Vec<SocialCandidateLink>,
    /// True when this search looked for the company's name next to
    /// scam words ("golpe", "scam", "fraude"...). A result here is a
    /// warning, not proof the company exists.
    pub scam_mention: bool,
}

/// The "Social presence check" value when the company's name was found
/// online next to scam words. analysis.rs counts this warning more
/// than a plain "no presence found".
pub const SCAM_MENTIONS_FOUND: &str = "Scam mentions found";

/// The real, complete scam-word list, split into small, real groups
/// - each group becomes its OWN, separate Google search, so every
/// single word genuinely gets searched for, rather than cramming
/// everything into one query where Google might only weight the
/// first few terms.
const SCAM_WORD_SEARCH_GROUPS: &[&str] = &[
    "golpe OR scam OR fraude",
    "cuidado OR reclamação OR estelionato",
    "picareta OR enganou OR \"não recomendo\"",
    "\"não entregou\" OR sumiu OR processo",
    "polícia OR ripoff OR beware OR avoid OR scammed",
];

/// Words that show a search result really talks about a scam or a
/// complaint. A scam-word search only counts as a scam mention when the
/// result's own title or text contains one of these - Google often
/// returns pages that match only the company name. Weak words from the
/// searches ("processo", "avoid", "cuidado", "sumiu", "polícia") are
/// left out here: they appear in ordinary pages far too often.
const SCAM_PROOF_WORDS: &[&str] = &[
    "scam",
    "scammed",
    "scammer",
    "scammers",
    "fraud",
    "fraude",
    "fraudulent",
    "golpe",
    "golpista",
    "golpistas",
    "estelionato",
    "estelionatário",
    "picareta",
    "enganou",
    "ripoff",
    "rip-off",
    "beware",
    "reclamação",
    "reclamações",
];

/// Phrases (several words) with the same meaning.
const SCAM_PROOF_PHRASES: &[&str] = &[
    "não entregou",
    "nao entregou",
    "não recomendo",
    "nao recomendo",
    "rip off",
];

/// How many words may sit between the company's name and a scam word
/// for the result to count as talking about this company. A real
/// complaint puts them together ("X scam", "beware of X", "caí no golpe
/// da X"); a post that only has both somewhere in a long text (a sports
/// post where "golpe" means a hit) does not count.
const SCAM_WORD_MAX_GAP: usize = 6;

/// Row names of the whole-web scam searches. The extension (tabs/
/// intelligence.ts) and the dashboard (ts/detail_view.ts) show these in
/// their own "Scam warnings online" section, not in "Online presence" -
/// change the names there too.
pub const WEB_SCAM_SEARCH: &str = "Google search";
pub const COMPLAINT_SITES: &str = "Complaint sites";

/// Scam words for the whole-web search (not one site), in English and
/// Portuguese. Each group is its own search.
const WEB_SCAM_WORD_GROUPS: &[&str] = &[
    "scam OR scammer OR fraud OR fraudulent",
    "\"rip off\" OR ripoff OR beware OR complaint OR complaints",
    "golpe OR golpista OR fraude OR estelionato",
    "reclamação OR \"não entregou\" OR \"não recomendo\" OR picareta",
];

/// Sites where every page is a buyer's complaint.
const COMPLAINT_SITE_FILTER: &str = "(site:ripoffreport.com OR site:complaintsboard.com)";

/// Extra words that show a whole-web result is a complaint ("X
/// complaints" on ComplaintsBoard). Only used for the whole-web
/// searches; the social-site searches keep SCAM_PROOF_WORDS alone.
const WEB_EXTRA_PROOF_WORDS: &[&str] = &[
    "complaint",
    "complaints",
    "scams",
    "fraudster",
    "fraudsters",
];

/// "Is this site a scam?" checker sites write "scam" next to every
/// name they list, so their pages are never a warning about the
/// company.
const SCAM_CHECKER_SITES: &[&str] = &[
    "scamadviser.com",
    "scam-detector.com",
    "scamdoc.com",
    "scamminder.com",
    "gridinsoft.com",
    "webparanoid.com",
    "scamvoid.net",
    "isitlegit",
    "otrucking.com",
];
const SCAM_CHECKER_PHRASES: &[&str] = &[
    "scam or legit",
    "legit or scam",
    "legit or a scam",
    "check if site is",
    "is it a scam",
    // Fraud-check sites like otrucking.com. Not "legit?" on its own: a
    // real warning often asks "Is X legit? They never shipped".
    "fraud check",
    "scam check",
    "legit check",
];

/// True for a "Google search" / "Complaint sites" row.
pub fn is_web_scam_row(platform: &str) -> bool {
    platform == WEB_SCAM_SEARCH || platform == COMPLAINT_SITES
}

/// The whole-web scam searches for one company: its name next to each
/// group of WEB_SCAM_WORD_GROUPS anywhere on the web, and its name on
/// the complaint sites. Separate from build_osint_query_matrix, which
/// searches the social sites and stays as it is.
pub fn build_web_scam_queries(company_name: Option<&str>) -> Vec<(String, String, String)> {
    build_web_scam_queries_for(&variants_of(company_name))
}

/// build_web_scam_queries for names already chosen (see search_names),
/// or for a website address ("linkhouse.net"): only one company owns an
/// address, so it is the most exact search of all.
pub fn build_web_scam_queries_for(variants: &[String]) -> Vec<(String, String, String)> {
    let mut queries = Vec::new();
    for variant in variants {
        for group in WEB_SCAM_WORD_GROUPS {
            queries.push((
                WEB_SCAM_SEARCH.to_string(),
                format!("\"{variant}\" ({group})"),
                variant.clone(),
            ));
        }
        queries.push((
            COMPLAINT_SITES.to_string(),
            format!("\"{variant}\" {COMPLAINT_SITE_FILTER}"),
            variant.clone(),
        ));
    }
    queries
}

/// Court record sites (dockets). On them "complaint" is the legal word
/// for any lawsuit ("complaint with jury demand"), which every big
/// company has, so only real scam words count there ("fraud", "scam").
/// Happen Bank (LendingClub), Nov 28: two ordinary lawsuits were counted
/// as scam mentions.
const COURT_RECORD_SITES: &[&str] = &[
    "justia.com",
    "pacermonitor.com",
    "courtlistener.com",
    "unicourt.com",
    "casetext.com",
    "plainsite.org",
    "trellis.law",
    "pacer.gov",
    "uscourts.gov",
];

fn is_court_record_page(url: &str) -> bool {
    let url = url.to_lowercase();
    COURT_RECORD_SITES.iter().any(|s| url.contains(s))
}

/// True for a page of a "scam or legit?" checker site.
/// Safety advice, not a complaint: "recognize and avoid phishing and
/// other scams" (Apple's own help page counted as a scam mention for
/// "Apple Inc.", Dec 30). Only general advice wording: "how to protect
/// yourself from the Acme scam" is still a warning about Acme.
const SCAM_ADVICE_PHRASES: &[&str] = &[
    "recognize and avoid",
    "avoid scams",
    "avoid fraud",
    "avoiding scams",
    "how to avoid scams",
    "how to spot a scam",
    "how to spot scams",
    "how to recognize scams",
    "how to identify scams",
    "tips to avoid",
    "common scams",
    "other scams",
    "scam awareness",
    "report a scam",
    "report scams",
    "como evitar golpes",
    "dicas para evitar",
    "golpes comuns",
];

/// True when the text gives general advice about scams.
pub fn is_scam_advice(text: &str) -> bool {
    let text = text.to_lowercase();
    SCAM_ADVICE_PHRASES.iter().any(|p| text.contains(p))
}

/// True when the page is on the company's own website: a part of the
/// address is its name without the legal form ("support.apple.com" for
/// "Apple Inc.", "goldensteelmills.com" for "Golden Steel Mills"). A
/// company warning its own customers about scams is not a scam mention
/// (Dec 30).
pub fn is_company_own_page(url: &str, company: &str) -> bool {
    let Some(core) =
        crate::services::data_collection::public_records::sanctions::compared_name(company)
    else {
        return false;
    };
    let joined: String = core.chars().filter(|c| c.is_alphanumeric()).collect();
    let dashed = core.split_whitespace().collect::<Vec<_>>().join("-");
    let host = url
        .to_lowercase()
        .split("://")
        .last()
        .unwrap_or("")
        .split(['/', '?', '#', ':'])
        .next()
        .unwrap_or("")
        .to_string();
    host.split('.')
        .any(|label| label == joined || label == dashed)
}

fn is_scam_checker_page(url: &str, text: &str) -> bool {
    let url = url.to_lowercase();
    SCAM_CHECKER_SITES.iter().any(|s| url.contains(s))
        || SCAM_CHECKER_PHRASES.iter().any(|p| text.contains(p))
}

/// Lower-case words of a text, punctuation removed.
fn words_of(text: &str) -> Vec<String> {
    text.to_lowercase()
        .split(|c: char| !(c.is_alphanumeric() || c == '-'))
        .filter(|w| !w.is_empty())
        .map(str::to_string)
        .collect()
}

/// The words of a text as written (case kept), split like words_of.
fn words_as_written(text: &str) -> Vec<&str> {
    text.split(|c: char| !(c.is_alphanumeric() || c == '-'))
        .filter(|w| !w.is_empty())
        .collect()
}

/// Words that may stand right before the company's name without making
/// it another company's name ("beware of Fusion Inc", "review: Acme").
const NAME_LEAD_WORDS: &[&str] = &[
    "a",
    "an",
    "the",
    "of",
    "by",
    "from",
    "about",
    "against",
    "on",
    "at",
    "for",
    "to",
    "in",
    "with",
    "and",
    "or",
    "vs",
    "versus",
    "is",
    "are",
    "was",
    "were",
    "my",
    "our",
    "their",
    "avoid",
    "beware",
    "review",
    "reviews",
    "report",
    "reports",
    "complaint",
    "complaints",
    "lawsuit",
    "sued",
    "sues",
    "company",
    "supplier",
    "seller",
    "vendor",
    "factory",
    "re",
    "contra",
    "sobre",
    "da",
    "do",
    "de",
    "empresa",
    "fornecedor",
    "golpe",
    "scam",
    "fraud",
    "fraude",
    "warning",
    "alert",
    "why",
    "how",
    "what",
    "when",
    "who",
    "another",
    "new",
    "latest",
    "this",
    "that",
    "these",
    "those",
    "i",
    "we",
    "you",
    "they",
    "did",
    "does",
    "has",
    "have",
    "watch",
    "out",
    "stay",
    "away",
    "real",
    "fake",
    "true",
    "story",
    "stories",
    "customers",
    "customer",
    "buyers",
    "buyer",
    "victims",
    "warn",
    "warns",
    "exposed",
    "exposing",
];

/// True when the name at `start` is part of a longer name: the word
/// right before it is written with a capital and is not a small lead
/// word ("Talk Fusion, Inc." is not "Fusion, Inc."; ThomasNet, Nov 5).
fn inside_longer_name(written: &[&str], start: usize) -> bool {
    let Some(before) = start.checked_sub(1).and_then(|i| written.get(i)) else {
        return false;
    };
    before.chars().next().is_some_and(char::is_uppercase)
        && !NAME_LEAD_WORDS.contains(&before.to_lowercase().as_str())
}

/// Start positions of `needle` (a run of words) inside `words`.
fn word_run_positions(words: &[String], needle: &[String]) -> Vec<usize> {
    if needle.is_empty() || needle.len() > words.len() {
        return Vec::new();
    }
    (0..=words.len() - needle.len())
        .filter(|&i| words[i..i + needle.len()] == *needle)
        .collect()
}

/// Marks that join separate pieces of a search result: Google cuts a
/// snippet into pieces from different places on the page and joins them
/// with "...", and social sites separate parts with "·", "▻" or "|". A
/// scam word in one piece says nothing about a name in another.
const PIECE_BREAKS: &[&str] = &["...", "…", "·", "▻", "•", "|"];

/// True when the text mentions a scam or a complaint close to the
/// company's name (at most SCAM_WORD_MAX_GAP words away, before or
/// after it), inside the same piece of the text (see PIECE_BREAKS).
pub fn scam_word_near_name(text: &str, name: &str) -> bool {
    let mut pieces = vec![text.to_string()];
    for mark in PIECE_BREAKS {
        pieces = pieces
            .iter()
            .flat_map(|p| p.split(mark).map(str::to_string).collect::<Vec<_>>())
            .collect();
    }
    pieces
        .iter()
        .any(|piece| scam_word_near_name_in(piece, name, &[]))
}

/// scam_word_near_name for the whole-web searches: also counts the
/// complaint words of WEB_EXTRA_PROOF_WORDS.
fn web_scam_word_near_name(text: &str, name: &str) -> bool {
    let mut pieces = vec![text.to_string()];
    for mark in PIECE_BREAKS {
        pieces = pieces
            .iter()
            .flat_map(|p| p.split(mark).map(str::to_string).collect::<Vec<_>>())
            .collect();
    }
    pieces
        .iter()
        .any(|piece| scam_word_near_name_in(piece, name, WEB_EXTRA_PROOF_WORDS))
}

/// scam_word_near_name for one piece of text. `extra` adds words to
/// SCAM_PROOF_WORDS.
fn scam_word_near_name_in(text: &str, name: &str, extra: &[&str]) -> bool {
    let words = words_of(text);
    let written = words_as_written(text);
    let name_words = words_of(name);
    let name_starts: Vec<usize> = word_run_positions(&words, &name_words)
        .into_iter()
        .filter(|&i| written.len() != words.len() || !inside_longer_name(&written, i))
        .collect();
    if name_starts.is_empty() {
        return false;
    }
    // Every (start, end) word range holding a scam word or phrase.
    let mut scam_spans: Vec<(usize, usize)> = words
        .iter()
        .enumerate()
        .filter(|(_, w)| SCAM_PROOF_WORDS.contains(&w.as_str()) || extra.contains(&w.as_str()))
        .map(|(i, _)| (i, i))
        .collect();
    for phrase in SCAM_PROOF_PHRASES {
        let phrase_words = words_of(phrase);
        for start in word_run_positions(&words, &phrase_words) {
            scam_spans.push((start, start + phrase_words.len() - 1));
        }
    }
    // "never had complaints", "no fraud", "not a scam": the opposite of
    // a warning (Persy Booths' client story, Nov 6).
    scam_spans.retain(|&(start, _)| !negated_before(&words, start));
    name_starts.iter().any(|&name_start| {
        let name_end = name_start + name_words.len() - 1;
        scam_spans.iter().any(|&(start, end)| {
            // "Acme protects payphones from tampering and fraud", "Acme
            // fraud protection": the company guards against scams, it is
            // not one (Strong Metal Design, Nov 30). "Protect yourself
            // from the Acme scam" still counts: the word is before the
            // name.
            if start > name_end && protective_around(&words, name_end + 1, start, end) {
                return false;
            }
            let gap = if start > name_end {
                start - name_end - 1
            } else if name_start > end {
                name_start - end - 1
            } else {
                0
            };
            gap <= SCAM_WORD_MAX_GAP
        })
    })
}

/// Words that, just before a scam word, turn it around ("never had
/// complaints", "not a scam", "nenhuma reclamação"). Not "no": in
/// Portuguese "no" means "in the" ("caí no golpe" = "I fell for the
/// scam"), so it is only read as a negation before an English scam word
/// (ENGLISH_SCAM_WORDS: "no complaints", "no fraud").
const SCAM_NEGATIONS: &[&str] = &[
    "not", "never", "without", "zero", "nor", "neither", "isn", "wasn", "aren", "don", "didn",
    "doesn", "hasn", "haven", "weren", "won", "nao", "não", "nunca", "nenhum", "nenhuma", "sem",
];

/// The English scam words, before which "no" is a negation.
const ENGLISH_SCAM_WORDS: &[&str] = &[
    "scam",
    "scams",
    "scammed",
    "scammer",
    "scammers",
    "fraud",
    "fraudulent",
    "fraudster",
    "fraudsters",
    "complaint",
    "complaints",
    "ripoff",
    "rip-off",
];

/// True when one of the three words right before `at` is a negation.
fn negated_before(words: &[String], at: usize) -> bool {
    let english = words
        .get(at)
        .is_some_and(|w| ENGLISH_SCAM_WORDS.contains(&w.as_str()));
    words[at.saturating_sub(3)..at]
        .iter()
        .any(|w| SCAM_NEGATIONS.contains(&w.as_str()) || (english && w == "no"))
}

/// Words that, just before a scam word, mean guarding against it
/// ("protects ... from fraud", "anti-fraud", "prevents scams").
const PROTECTIVE_BEFORE: &[&str] = &[
    "protect",
    "protects",
    "protecting",
    "protected",
    "protection",
    "prevent",
    "prevents",
    "preventing",
    "prevention",
    "anti",
    "safeguard",
    "safeguards",
    "detect",
    "detects",
    "detecting",
    "detection",
    "resist",
    "resists",
    "resistant",
    "tamper",
    "tampering",
];

/// Words that, just after a scam word, mean the same ("fraud
/// protection", "scam detection", "fraud-proof").
const PROTECTIVE_AFTER: &[&str] = &[
    "protection",
    "prevention",
    "detection",
    "proof",
    "resistant",
    "resistance",
    "safeguards",
];

/// True when the scam word at start..=end is about guarding against
/// scams: a protective word up to 5 words before it (but not before
/// `from`, the word after the company's name), or right after it.
fn protective_around(words: &[String], from: usize, start: usize, end: usize) -> bool {
    words[start.saturating_sub(5).max(from)..start]
        .iter()
        .any(|w| PROTECTIVE_BEFORE.contains(&w.as_str()))
        || words
            .get(end + 1)
            .is_some_and(|w| PROTECTIVE_AFTER.contains(&w.as_str()))
}

/// Social sites and link pages. When a supplier gives one of these as
/// its "website" (Strong Metal Design gave facebook.com/MicajDurak,
/// Nov 30), it has no website of its own: checking facebook.com's email
/// protection, Trustpilot page (1.2 stars) or age says nothing about
/// the supplier.
const SOCIAL_SITES: &[(&str, &str)] = &[
    ("facebook.com", "Facebook"),
    ("fb.com", "Facebook"),
    ("fb.me", "Facebook"),
    ("instagram.com", "Instagram"),
    ("linkedin.com", "LinkedIn"),
    ("tiktok.com", "TikTok"),
    ("x.com", "X"),
    ("twitter.com", "X"),
    ("youtube.com", "YouTube"),
    ("youtu.be", "YouTube"),
    ("wa.me", "WhatsApp"),
    ("whatsapp.com", "WhatsApp"),
    ("t.me", "Telegram"),
    ("telegram.me", "Telegram"),
    ("linktr.ee", "Linktree"),
    ("vk.com", "VK"),
    ("pinterest.com", "Pinterest"),
];

/// "Facebook" for "https://m.facebook.com/acme" or "facebook.com". None
/// for a company's own website.
pub fn social_site_name(url_or_domain: &str) -> Option<&'static str> {
    let lower = url_or_domain.trim().to_lowercase();
    let rest = lower.split("://").last().unwrap_or("");
    let host = rest.split(['/', '?', '#', ':']).next().unwrap_or("");
    SOCIAL_SITES
        .iter()
        .find(|(site, _)| host == *site || host.ends_with(&format!(".{site}")))
        .map(|(_, name)| *name)
}

/// True when this query is one of the scam-word searches.
fn is_scam_word_query(query: &str) -> bool {
    SCAM_WORD_SEARCH_GROUPS
        .iter()
        .any(|group| query.contains(group))
}

pub fn score_identifier_match(seller: &SellerIdentifiers, found_text: &str) -> OsintMatch {
    let lower_text = found_text.to_lowercase();
    let mut matched = Vec::new();

    if let Some(name) = &seller.name {
        let lower_name = name.to_lowercase();
        let words: Vec<&str> = lower_name.split_whitespace().collect();
        let core_name = if words.len() >= 2 {
            format!("{} {}", words[0], words[1])
        } else {
            lower_name.clone()
        };
        if !lower_name.trim().is_empty()
            && (lower_text.contains(&lower_name) || lower_text.contains(&core_name))
        {
            matched.push("name".to_string());
        }
    }

    if let Some(phone) = &seller.phone {
        let digits_only: String = phone.chars().filter(|c| c.is_ascii_digit()).collect();
        if !digits_only.is_empty()
            && lower_text
                .replace(|c: char| !c.is_ascii_digit(), "")
                .contains(&digits_only)
        {
            matched.push("phone".to_string());
        }
    }

    if let Some(email) = &seller.email {
        if !email.trim().is_empty() && lower_text.contains(&email.to_lowercase()) {
            matched.push("email".to_string());
        }
    }

    if let Some(website) = &seller.website {
        if !website.trim().is_empty() && lower_text.contains(&website.to_lowercase()) {
            matched.push("website".to_string());
        }
    }

    if let Some(location) = &seller.location {
        let clean_loc = location
            .split(['/', '|'])
            .next()
            .map(|s| s.trim().to_lowercase())
            .unwrap_or_default();
        if !clean_loc.is_empty() && lower_text.contains(&clean_loc) {
            matched.push("location".to_string());
        }
    }

    const SCAM_WORDS: &[&str] = &[
        "golpe",
        "scam",
        "fraude",
        "cuidado",
        "reclamação",
        "estelionato",
        "picareta",
        "enganou",
        "não recomendo",
        "não entregou",
        "sumiu",
        "processo",
        "polícia",
        "ripoff",
        "beware",
        "avoid",
        "scammed",
    ];
    let contains_scam_language = SCAM_WORDS.iter().any(|w| lower_text.contains(w));
    if contains_scam_language {
        matched.push("scam_language".to_string());
    }

    let confidence = if matched.len() >= 2 {
        "strong"
    } else if matched.len() == 1 {
        "weak"
    } else {
        "none"
    };

    OsintMatch {
        matched_identifiers: matched,
        confidence: confidence.to_string(),
    }
}

/// Runs one, real, live search query against Serper's actual API,
/// with an optional country code (e.g. "br" for Brazil) to genuinely
/// match local, real results - without this, Serper may return
/// generic, less relevant results for the seller's actual region.
pub async fn run_serper_search(
    query: &str,
    country_code: Option<&str>,
) -> Option<SerperSearchResponse> {
    let api_key = var("SERPER_API_KEY").ok()?;
    let client = Client::new();
    let mut body = json!({ "q": query });
    if let Some(gl) = country_code {
        body["gl"] = json!(gl);
    }
    let response = client
        .post("https://google.serper.dev/search")
        .header("X-API-KEY", api_key)
        .header("Content-Type", "application/json")
        .json(&body)
        .send()
        .await
        .ok()?;
    if !response.status().is_success() {
        return None;
    }
    response.json::<SerperSearchResponse>().await.ok()
}

/// Confirms whether a real, found URL belongs to one of Safely's OWN,
/// already-scraped platforms - genuinely NOT independent OSINT
/// evidence, since a company's page existing on the same platform
/// it's already listed on proves nothing new. Reuses the same, real
/// config/platform_domains.json already powering the extension's
/// Domain check signal - one, single, shared source of truth.
fn is_own_platform_domain(url: &str) -> bool {
    crate::services::trust_engine::platform_config::get_all_platform_domains()
        .values()
        .any(|domain| url.contains(domain))
}

/// Legal endings of a company name ("Co., Ltd", "Inc", "GmbH",
/// "Ltda"...), lower case, without dots or commas.
const LEGAL_SUFFIXES: &[&str] = &[
    "co",
    "company",
    "ltd",
    "limited",
    "inc",
    "incorporated",
    "llc",
    "corp",
    "corporation",
    "gmbh",
    "ag",
    "kg",
    "pvt",
    "private",
    "plc",
    "sa",
    "sas",
    "srl",
    "spa",
    "bv",
    "nv",
    "ltda",
    "eireli",
    "me",
    "epp",
    "sdn",
    "bhd",
    "pte",
    "jsc",
    "oy",
    "ab",
    "as",
    // Poland ("S.K.A.", "Sp. z o.o."), Czechia, Hungary, the Balkans,
    // Russia, and partnerships.
    "ska",
    "sp",
    "oo",
    "sro",
    "kft",
    "doo",
    "ooo",
    "llp",
];

/// The company name without its legal ending: "Loyal Vina Co., Ltd" ->
/// "Loyal Vina". None when there is no legal ending, or when only one
/// word would be left ("Deva Inc" -> "Deva" is far too common).
fn name_without_legal_suffix(company_name: &str) -> Option<String> {
    let mut words: Vec<&str> = company_name.split_whitespace().collect();
    let original_len = words.len();
    while let Some(last) = words.last() {
        let bare: String = last
            .chars()
            .filter(|c| c.is_alphanumeric())
            .collect::<String>()
            .to_lowercase();
        if bare.is_empty() || LEGAL_SUFFIXES.contains(&bare.as_str()) {
            words.pop();
        } else {
            break;
        }
    }
    if words.len() == original_len || words.len() < 2 {
        return None;
    }
    let short = words.join(" ");
    let short = short.trim_end_matches([',', '.', '-']).trim().to_string();
    Some(short)
}

/// True when a name has only one real word once its legal ending is
/// left out: "Bernal", "Bernal, LLC", "Deva Inc". Such a word is often a
/// surname or an everyday word, so a search finds many other people and
/// companies with it (ThomasNet's "Bernal", Nov 10: a contractor, a court
/// case and politicians named Bernal, all counted as scam mentions).
fn is_single_word_name(name: &str) -> bool {
    words_of(name)
        .iter()
        .filter(|w| !LEGAL_SUFFIXES.contains(&w.as_str()))
        .count()
        <= 1
}

/// Clues that tie a search result to this seller and not to another one
/// with the same one-word name: the city of its address ("Rochester
/// Hills, MI" -> "rochester hills") and the last 7 digits of its phone.
fn identity_clues(location: Option<&str>, phone: Option<&str>) -> Vec<String> {
    let mut clues = Vec::new();
    if let Some(city) = location
        .and_then(|l| l.split([',', '/', '|']).next())
        .map(|c| c.trim().to_lowercase())
        .filter(|c| c.chars().filter(|ch| ch.is_alphabetic()).count() >= 3)
    {
        clues.push(city);
    }
    let digits: String = phone
        .unwrap_or_default()
        .chars()
        .filter(char::is_ascii_digit)
        .collect();
    if digits.len() >= 7 {
        clues.push(digits[digits.len() - 7..].to_string());
    }
    clues
}

/// True when a search result (title and text, lower case) holds one of
/// the clues. A phone clue is matched on the digits only, so "(888)
/// 703-7703" and "888.703.7703" both match.
fn has_identity_clue(haystack: &str, clues: &[String]) -> bool {
    let digits: String = haystack.chars().filter(char::is_ascii_digit).collect();
    clues.iter().any(|clue| {
        if clue.chars().all(|c| c.is_ascii_digit()) {
            digits.contains(clue.as_str())
        } else {
            haystack.contains(clue.as_str())
        }
    })
}

/// The names searched for: the full company name, and the same name
/// without its legal ending when it has one ("Loyal Vina Co., Ltd" ->
/// also "Loyal Vina"). Never a cut-down name like "Golden Steel" for
/// "Golden Steel Mills": that matched furniture shops, steel traders
/// and video games all over the world. Used by both the primary and
/// the location-fallback query builders below, so the two tiers always
/// search the exact same set of name variants.
/// The names searched for one company name (none when it is empty).
fn variants_of(company_name: Option<&str>) -> Vec<String> {
    company_name
        .filter(|n| !n.trim().is_empty())
        .map(build_name_variants)
        .unwrap_or_default()
}

/// The most names searched for one company. Each name costs about 40
/// searches (6 sites x 6 searches + reviews + the whole-web searches).
pub const MAX_SEARCH_NAMES: usize = 2;

/// The names a company is searched under, brand name FIRST: the name
/// buyers and review sites use ("Linkhouse"), then the legal name
/// without its ending ("Grupa KBR Chlewiński i Kozłowski" for "...
/// S.K.A."). The legal name is the backup, for companies known only by
/// it (most marketplace suppliers). The same name is never searched
/// twice ("Palmer Holland" and "Palmer Holland Inc" are one search), and
/// at most MAX_SEARCH_NAMES names are searched, so it costs no more than
/// before.
pub fn search_names(brand: Option<&str>, legal: Option<&str>) -> Vec<String> {
    let squash = |s: &str| -> String {
        s.chars()
            .filter(|c| c.is_alphanumeric())
            .flat_map(char::to_lowercase)
            .collect()
    };
    let mut names: Vec<String> = Vec::new();
    if let Some(b) = brand.map(str::trim).filter(|b| !b.is_empty()) {
        names.push(b.to_string());
    }
    if let Some(legal) = legal.map(str::trim).filter(|l| !l.is_empty()) {
        // The short legal name first ("Loyal Vina" for "Loyal Vina Co., Ltd").
        // When it is the brand name, it is not searched again.
        let variants = build_name_variants(legal);
        let already = variants
            .iter()
            .any(|v| names.iter().any(|n| squash(n) == squash(v)));
        if !already && let Some(first) = variants.into_iter().find(|v| !squash(v).is_empty()) {
            names.push(first);
        }
    }
    names.truncate(MAX_SEARCH_NAMES);
    names
}

fn build_name_variants(company_name: &str) -> Vec<String> {
    let full = company_name.trim().to_string();
    let mut variants: Vec<String> = Vec::new();
    if let Some(short) = name_without_legal_suffix(&full) {
        variants.push(short);
    }
    variants.push(full);
    variants.dedup();
    variants
}

/// TIER 1 - the real, name-ONLY matrix. Deliberately never combines
/// the company name with the location as a mandatory AND term inside
/// one query - a real company's own Facebook/LinkedIn page almost
/// never has its city+state indexed verbatim next to its name, so
/// forcing that combination silently throws away genuine matches
/// (confirmed on Deva Inc / ThomasNet: 0 of 40 checks found anything,
/// purely because every query required "Deva Inc" AND "Tustin, CA"
/// together). This tier runs for every listing, on every platform,
/// always - location is handled separately, as a fallback, below.
pub fn build_osint_query_matrix(
    company_name: Option<&str>,
    contact_name: Option<&str>,
    phone: Option<&str>,
) -> Vec<(String, String, String)> {
    build_osint_query_matrix_for(&variants_of(company_name), contact_name, phone)
}

/// build_osint_query_matrix for names already chosen (see search_names).
pub fn build_osint_query_matrix_for(
    variants: &[String],
    contact_name: Option<&str>,
    phone: Option<&str>,
) -> Vec<(String, String, String)> {
    let mut queries = Vec::new();
    if variants.is_empty() {
        return queries;
    }

    let platforms: Vec<(&str, &str)> = vec![
        ("Facebook", "site:facebook.com"),
        ("LinkedIn", "site:linkedin.com"),
        ("TikTok", "site:tiktok.com"),
        ("Instagram", "site:instagram.com"),
        ("Reddit", "site:reddit.com"),
        ("Trustpilot", "site:trustpilot.com"),
    ];

    for variant in variants {
        for (platform_label, site_filter) in &platforms {
            queries.push((
                platform_label.to_string(),
                format!("{} \"{}\"", site_filter, variant),
                variant.clone(),
            ));
            let phone_part = phone.map(|p| format!(" \"{}\"", p)).unwrap_or_default();
            for word_group in SCAM_WORD_SEARCH_GROUPS {
                queries.push((
                    platform_label.to_string(),
                    format!(
                        "{} \"{}\"{} ({})",
                        site_filter, variant, phone_part, word_group
                    ),
                    variant.clone(),
                ));
            }
        }
        queries.push((
            "Reviews".to_string(),
            format!(
                "\"{}\" reviews OR reclameaqui OR reclamação OR avaliação",
                variant
            ),
            variant.clone(),
        ));
    }

    // A real, strong, dedicated search for the individual contact
    // person, when their name and a genuine, unmasked phone number
    // are both available - the strongest possible combination. Kept
    // as-is: a phone number is a hard identifier, not a soft one
    // like a city name, so it's fine for this pairing to stay
    // mandatory.
    if let (Some(contact), Some(real_phone)) = (contact_name, phone) {
        if !contact.trim().is_empty() && !real_phone.trim().is_empty() {
            for (platform_label, site_filter) in &[
                ("Facebook", "site:facebook.com"),
                ("LinkedIn", "site:linkedin.com"),
            ] {
                queries.push((
                    format!("Contact ({})", platform_label),
                    format!("{} \"{}\" \"{}\"", site_filter, contact, real_phone),
                    contact.to_string(),
                ));
            }
            queries.push((
                "Contact (Web)".to_string(),
                format!("\"{}\" \"{}\"", contact, real_phone),
                contact.to_string(),
            ));
        }
    }

    queries
}

/// TIER 2 - the real location-FALLBACK matrix. Only ever built for
/// the specific (platform, variant) pairs Tier 1 genuinely came up
/// empty on - never run blind, since re-searching everything with
/// location attached would just reintroduce the same problem this
/// whole split exists to fix. Same platform list, same name variants
/// - the only difference is the location is now appended, used here
/// as a genuine disambiguation refinement, not a gate.
pub fn build_location_fallback_queries(
    company_name: &str,
    raw_location: &str,
    needed: &HashSet<(String, String)>,
) -> Vec<(String, String, String)> {
    build_location_fallback_queries_for(&build_name_variants(company_name), raw_location, needed)
}

/// build_location_fallback_queries for names already chosen.
fn build_location_fallback_queries_for(
    variants: &[String],
    raw_location: &str,
    needed: &HashSet<(String, String)>,
) -> Vec<(String, String, String)> {
    let mut queries = Vec::new();

    let clean_location = raw_location
        .split(['/', '|'])
        .next()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty());
    let Some(location) = clean_location else {
        return queries;
    };

    let platforms: Vec<(&str, &str)> = vec![
        ("Facebook", "site:facebook.com"),
        ("LinkedIn", "site:linkedin.com"),
        ("TikTok", "site:tiktok.com"),
        ("Instagram", "site:instagram.com"),
        ("Reddit", "site:reddit.com"),
        ("Trustpilot", "site:trustpilot.com"),
    ];

    for variant in variants {
        for (platform_label, site_filter) in &platforms {
            let key = (platform_label.to_string(), variant.clone());
            if !needed.contains(&key) {
                continue;
            }
            queries.push((
                platform_label.to_string(),
                format!("{} \"{}\" \"{}\"", site_filter, variant, location),
                variant.clone(),
            ));
        }
    }

    queries
}

/// Runs one batch of (platform, query, variant) jobs against Serper,
/// in parallel (bounded by a shared semaphore), and reports back a
/// PlatformCheckResult per job plus whether the underlying Serper
/// call itself succeeded - shared by both Tier 1 and Tier 2 so the
/// two tiers behave identically and failures are counted the same
/// way in both.
async fn run_query_batch(
    queries: Vec<(String, String, String)>,
    country_code: &str,
    clues: Arc<Vec<String>>,
) -> (Vec<PlatformCheckResult>, u32) {
    let semaphore = Arc::new(Semaphore::new(10));
    let mut join_set = JoinSet::new();
    for (platform_label, query, variant) in queries {
        let permit_holder = semaphore.clone();
        let country_code = country_code.to_string();
        let web_scam_row = is_web_scam_row(&platform_label);
        let scam_mention = web_scam_row || is_scam_word_query(&query);
        let clues = clues.clone();
        join_set.spawn(async move {
            let _permit = permit_holder.acquire().await.ok();
            let real_results = run_serper_search(&query, Some(&country_code)).await;
            let search_succeeded = real_results.is_some();
            let mut real_candidates = Vec::new();
            if let Some(response) = real_results {
                for r in response.organic.iter().take(5) {
                    if is_own_platform_domain(&r.link) {
                        continue;
                    }
                    let haystack = format!("{} {}", r.title, r.snippet.as_deref().unwrap_or(""))
                        .to_lowercase();
                    let variant_lower = variant.to_lowercase();
                    if !haystack.contains(&variant_lower) {
                        continue;
                    }
                    // A scam-word search only counts when the result
                    // itself talks about a scam or a complaint, close to
                    // the company's name.
                    if scam_mention {
                        // The company's own page, or general safety
                        // advice, is not a warning about the company.
                        if is_company_own_page(&r.link, &variant) || is_scam_advice(&haystack) {
                            eprintln!(
                                "Safely: scam mention skipped (company's own page or safety advice): {}",
                                r.link
                            );
                            continue;
                        }
                        let near = if web_scam_row && is_court_record_page(&r.link) {
                            scam_word_near_name(&haystack, &variant)
                        } else if web_scam_row {
                            !is_scam_checker_page(&r.link, &haystack)
                                && web_scam_word_near_name(&haystack, &variant)
                        } else {
                            scam_word_near_name(&haystack, &variant)
                        };
                        if !near {
                            continue;
                        }
                        // A one-word name ("Bernal") also belongs to many
                        // other people and companies: the result must name
                        // this seller's city or phone too.
                        if is_single_word_name(&variant) && !has_identity_clue(&haystack, &clues) {
                            eprintln!(
                                "Safely: scam mention skipped (one-word name \"{}\", no city or phone): {}",
                                variant, r.link
                            );
                            continue;
                        }
                        eprintln!(
                            "Safely: scam mention for \"{}\": {} | {}",
                            variant, r.link, haystack
                        );
                    }
                    let rating = if scam_mention || review_site_name(&r.link).is_none() {
                        None
                    } else {
                        review_rating(r)
                    };
                    if let Some((stars, count)) = rating {
                        eprintln!(
                            "Safely: review rating for \"{}\": {} stars, {:?} reviews ({})",
                            variant, stars, count, r.link
                        );
                    }
                    real_candidates.push(SocialCandidateLink {
                        platform: platform_label.clone(),
                        title: r.title.clone(),
                        url: r.link.clone(),
                        rating: rating.map(|(s, _)| s),
                        rating_count: rating.and_then(|(_, c)| c),
                    });
                }
            }
            (
                PlatformCheckResult {
                    platform: platform_label,
                    variant_searched: variant,
                    found: !real_candidates.is_empty(),
                    candidates: real_candidates,
                    scam_mention,
                },
                search_succeeded,
            )
        });
    }

    let mut results = Vec::new();
    let mut failures = 0u32;
    while let Some(joined) = join_set.join_next().await {
        if let Ok((result, search_succeeded)) = joined {
            if !search_succeeded {
                failures += 1;
            }
            results.push(result);
        }
    }
    (results, failures)
}

/// Watch suppliers (watch.rs): the same whole-web scam searches a scan
/// runs (build_web_scam_queries), with the same rules (scam word next
/// to the name, no scam-checker sites, a one-word name needs the city).
/// Returns the pages found, or None when the searches could not run (no
/// SERPER_API_KEY, or most of them failed), so a failure is never read
/// as "nothing new".
pub async fn web_scam_pages(
    company_name: &str,
    platform: &str,
    location: Option<&str>,
) -> Option<Vec<SocialCandidateLink>> {
    let queries = build_web_scam_queries(Some(company_name));
    if queries.is_empty() {
        return Some(Vec::new());
    }
    let total = queries.len();
    let country_code = match platform {
        "b2brazil" => "br",
        _ => "us",
    };
    let clues = Arc::new(identity_clues(location, None));
    let (results, failures) = run_query_batch(queries, country_code, clues).await;
    if failures as usize * 2 > total {
        return None;
    }
    let mut seen = HashSet::new();
    let mut pages = Vec::new();
    for result in results {
        for page in result.candidates {
            if seen.insert(page.url.clone()) {
                pages.push(page);
            }
        }
    }
    Some(pages)
}

/// The "Social presence check" card, from every search result:
/// - the company's name found next to scam words -> a warning,
///   "Scam mentions found" (counts more than other warnings);
/// - found on social networks / review sites -> information only,
///   "Candidates found";
/// - found nowhere -> a warning, "No presence found": a real company
///   usually leaves some trace online.
pub fn social_presence_signal(results: &[PlatformCheckResult]) -> Signal {
    let scam_hits = results.iter().filter(|r| r.found && r.scam_mention).count();
    let presence_hits = results
        .iter()
        .filter(|r| r.found && !r.scam_mention)
        .count();
    let presence_searches = results.iter().filter(|r| !r.scam_mention).count();

    let (value, signal_type, sub) = if scam_hits > 0 {
        (
            SCAM_MENTIONS_FOUND.to_string(),
            "caution",
            format!(
                "{} search(es) found this company's name next to words like \"scam\", \"golpe\" or \"fraude\". Open the links below and read them before paying - some may be about something else.",
                scam_hits
            ),
        )
    } else if presence_hits > 0 {
        (
            // Found online is good news, never points (Dec 30, as on
            // vendors' "Found online").
            "Candidates found".to_string(),
            "good",
            format!(
                "{} of {} platform checks found a real, candidate result.",
                presence_hits, presence_searches
            ),
        )
    } else {
        (
            "No presence found".to_string(),
            "caution",
            "This company was not found on Facebook, LinkedIn, Instagram, TikTok, Reddit, Trustpilot or review sites. A real company usually leaves some trace online.".to_string(),
        )
    };

    // The star rating on a review site, when one was read (Trustpilot,
    // Sitejabber...). Website checks also get their own "Online
    // reviews" card (websites/mod.rs).
    let sub = match best_rating(results) {
        Some((site, stars, count, _)) => format!("{sub} {}", rating_words(site, stars, count)),
        None => sub,
    };
    Signal {
        label: "Social presence check".to_string(),
        sub,
        value,
        signal_type: signal_type.to_string(),
        category: "external_intelligence".to_string(),
        check_type: "existence".to_string(),
    }
}

/// Runs the REAL, complete, two-tier matrix - every name variant
/// against every platform, name-only first, with location genuinely
/// held back and only spent on the specific platform+variant pairs
/// that came up empty - and reports back EVERY result, found or not,
/// so the final signal can honestly show exactly what was checked.
pub async fn build_social_presence_matrix(
    company_name: Option<&str>,
    contact_name: Option<&str>,
    location: Option<&str>,
    phone: Option<&str>,
    platform: &str,
) -> Result<(Signal, Vec<PlatformCheckResult>), String> {
    social_presence_search(
        &variants_of(company_name),
        None,
        contact_name,
        location,
        phone,
        platform,
    )
    .await
}

/// build_social_presence_matrix for names already chosen (search_names:
/// brand name first, legal name second), plus the whole-web scam
/// searches for the company's own website address when it has one
/// ("linkhouse.net" next to scam words).
pub async fn social_presence_search(
    names: &[String],
    website_domain: Option<&str>,
    contact_name: Option<&str>,
    location: Option<&str>,
    phone: Option<&str>,
    platform: &str,
) -> Result<(Signal, Vec<PlatformCheckResult>), String> {
    let mut primary_queries = build_osint_query_matrix_for(names, contact_name, phone);
    if primary_queries.is_empty() {
        return Ok((
            Signal {
                label: "Social presence check".to_string(),
                sub: "No company name was available to search with.".to_string(),
                value: "Not checked".to_string(),
                signal_type: "info".to_string(),
                category: "external_intelligence".to_string(),
                check_type: "existence".to_string(),
            },
            Vec::new(),
        ));
    }

    // Real, per-platform region for OSINT searches - a company
    // listed on a US-focused directory like ThomasNet should be
    // searched with US-region results, not Brazil's. Applies to
    // BOTH tiers, for every platform, not just ThomasNet.
    let country_code = match platform {
        "b2brazil" => "br",
        _ => "us",
    };

    // The whole-web scam searches run in the same batch.
    primary_queries.extend(build_web_scam_queries_for(names));
    if let Some(domain) = website_domain.map(str::trim).filter(|d| d.contains('.')) {
        primary_queries.extend(build_web_scam_queries_for(&[domain.to_lowercase()]));
    }
    let total_primary = primary_queries.len();
    let clues = Arc::new(identity_clues(location, phone));
    let (mut results, mut real_search_failures) =
        run_query_batch(primary_queries, country_code, clues.clone()).await;
    let mut total_queries = total_primary;

    // TIER 2 - only for the platform+variant pairs Tier 1 genuinely
    // found nothing on, and only when we actually have a location to
    // try. This is the real fallback: location refines an already-
    // empty result, it never gates the first attempt. Scam-word rows
    // are never retried - only the plain presence searches.
    let clean_location = location
        .and_then(|l| l.split(['/', '|']).next())
        .map(|s| s.trim())
        .filter(|s| !s.is_empty());

    if let (false, Some(loc)) = (names.is_empty(), clean_location) {
        let needed: HashSet<(String, String)> = results
            .iter()
            .filter(|r| !r.found && !r.scam_mention)
            .map(|r| (r.platform.clone(), r.variant_searched.clone()))
            .collect();

        if !needed.is_empty() {
            let fallback_queries = build_location_fallback_queries_for(names, loc, &needed);
            if !fallback_queries.is_empty() {
                total_queries += fallback_queries.len();
                let (fallback_results, fallback_failures) =
                    run_query_batch(fallback_queries, country_code, clues.clone()).await;
                real_search_failures += fallback_failures;

                // Merge: a Tier 2 hit fills in the matching Tier 1
                // presence row (same platform + same variant) instead
                // of adding a duplicate row.
                for fallback in fallback_results {
                    if !fallback.found {
                        continue;
                    }
                    if let Some(existing) = results.iter_mut().find(|r| {
                        !r.scam_mention
                            && r.platform == fallback.platform
                            && r.variant_searched == fallback.variant_searched
                    }) {
                        existing.found = true;
                        existing.candidates = fallback.candidates;
                    }
                }
            }
        }
    }

    let failure_rate = real_search_failures as f64 / total_queries.max(1) as f64;
    if failure_rate > 0.5 {
        eprintln!(
            "Safely: DEPENDENCY DOWN: Serper real failure rate {:.0}% ({}/{}) - likely SERPER_API_KEY exhausted or invalid",
            failure_rate * 100.0,
            real_search_failures,
            total_queries
        );
        return Err(
            "This check could not be completed right now - Serper appears to be down".to_string(),
        );
    }

    show_trustpilot_pages_in_their_row(&mut results);
    Ok((social_presence_signal(&results), results))
}

/// Fetches ONE, real, specific candidate link's actual page content,
/// and checks it against the seller's real, known identifiers - the
/// genuine, deep, on-demand verification step, only ever run for a
/// single link the user has deliberately chosen to check. Mirrors
/// check_b2b_page's real, existing fetch pattern - no separate proxy
/// service exists in this codebase.
pub async fn verify_social_link(
    url: &str,
    seller: &SellerIdentifiers,
) -> Result<OsintMatch, String> {
    let client = Client::new();
    let response = client
        .get(url)
        .send()
        .await
        .map_err(|e| format!("Could not reach the real, live page: {}", e))?;
    if !response.status().is_success() {
        return Err(format!(
            "The real, live page returned an unsuccessful status: {}",
            response.status()
        ));
    }
    let page_text = response
        .text()
        .await
        .map_err(|e| format!("Could not read the real, live page content: {}", e))?;

    Ok(score_identifier_match(seller, &page_text))
}

#[cfg(test)]
mod web_scam_tests {
    use super::*;

    fn result(title: &str, link: &str, snippet: &str) -> SerperOrganicResult {
        SerperOrganicResult {
            title: title.into(),
            link: link.into(),
            snippet: Some(snippet.into()),
            rating: None,
            rating_count: None,
        }
    }

    #[test]
    fn review_ratings_are_read_from_google_fields_or_the_text() {
        // Google's own fields, as numbers or as text.
        let mut r = result(
            "Acme Reviews",
            "https://www.trustpilot.com/review/acme.com",
            "",
        );
        r.rating = Some(serde_json::json!(1.3));
        r.rating_count = Some(serde_json::json!("1,234"));
        assert_eq!(review_rating(&r), Some((1.3, Some(1234))));
        // Trustpilot's own description.
        let r = result(
            "Acme Reviews | Read Customer Service Reviews of acme.com",
            "https://www.trustpilot.com/review/acme.com",
            "Do you agree with Acme's 2-star rating? Check out what 812 people have written so far, and share your own experience.",
        );
        assert_eq!(review_rating(&r), Some((2.0, Some(812))));
        // Sitejabber and "x / 5".
        let r = result(
            "Acme Reviews",
            "https://www.sitejabber.com/reviews/acme.com",
            "Acme has a consumer rating of 4.2 stars from 120 reviews",
        );
        assert_eq!(review_rating(&r), Some((4.2, Some(120))));
        let r = result(
            "Acme",
            "https://uk.trustpilot.com/review/acme.com",
            "TrustScore 4,6 / 5 · 3.456 avaliações",
        );
        assert_eq!(review_rating(&r), Some((4.6, Some(3456))));
        // No rating shown.
        let r = result(
            "Acme",
            "https://www.trustpilot.com/review/acme.com",
            "Acme sells shoes.",
        );
        assert_eq!(review_rating(&r), None);
        assert_eq!(
            review_site_name("https://uk.trustpilot.com/review/x"),
            Some("Trustpilot")
        );
        assert_eq!(review_site_name("https://nottrustpilot.com/x"), None);
    }

    fn found(url: &str, rating: Option<f64>, count: Option<u64>) -> PlatformCheckResult {
        PlatformCheckResult {
            platform: "Trustpilot".into(),
            variant_searched: "Acme".into(),
            found: true,
            candidates: vec![SocialCandidateLink {
                platform: "Trustpilot".into(),
                title: "Acme".into(),
                url: url.into(),
                rating,
                rating_count: count,
            }],
            scam_mention: false,
        }
    }

    #[test]
    fn an_ordinary_lawsuit_is_not_a_scam_mention() {
        // Real results (Happen Bank, Nov 28).
        let link = "https://dockets.justia.com/docket/california/casdce/3:2026cv05020/869608";
        let text = "larios v. happen bank, national association 3:2026cv05020 september 3, 2026, filing 1 complaint with jury demand against happen bank, national association ( filing fee $ 405";
        let name = "Happen Bank, National Association";
        assert!(is_court_record_page(link));
        assert!(is_court_record_page(
            "https://www.pacermonitor.com/public/case/66796078/Bingham_v_Happen_Bank"
        ));
        // On a court site only real scam words count.
        assert!(!scam_word_near_name(text, name));
        assert!(scam_word_near_name(
            "united states v. acme shop - wire fraud complaint against acme shop",
            "Acme Shop"
        ));
        // Elsewhere "complaints" still counts.
        assert!(web_scam_word_near_name(
            "acme shop complaints - complaintsboard",
            "Acme Shop"
        ));
        assert!(!is_court_record_page(
            "https://www.complaintsboard.com/acme"
        ));
    }

    #[test]
    fn a_review_page_is_found_by_its_website_address() {
        assert!(review_page_of(
            "https://www.trustpilot.com/review/linkhouse.net",
            "linkhouse.net"
        ));
        assert!(review_page_of(
            "https://pl.trustpilot.com/review/www.linkhouse.net?page=2",
            "linkhouse.net"
        ));
        assert!(review_page_of(
            "https://www.sitejabber.com/reviews/linkhouse.net",
            "www.linkhouse.net"
        ));
        assert!(!review_page_of(
            "https://www.trustpilot.com/review/notlinkhouse.net",
            "linkhouse.net"
        ));
        assert!(!review_page_of(
            "https://www.trustpilot.com/categories/seo",
            "linkhouse.net"
        ));
    }

    #[test]
    fn review_pages_join_the_online_presence_rows() {
        let empty = |platform: &str| PlatformCheckResult {
            platform: platform.into(),
            variant_searched: "Grupa KBR".into(),
            found: false,
            candidates: vec![],
            scam_mention: false,
        };
        let mut rows = vec![empty("Facebook"), empty("Trustpilot")];
        let mut extra = found(
            "https://www.trustpilot.com/review/linkhouse.net",
            Some(4.7),
            Some(152),
        );
        extra.candidates.push(SocialCandidateLink {
            platform: "Reviews".into(),
            title: "Linkhouse".into(),
            url: "https://www.sitejabber.com/reviews/linkhouse.net".into(),
            rating: None,
            rating_count: None,
        });
        merge_review_pages(&mut rows, extra);
        assert!(rows[1].found && rows[1].candidates.len() == 1);
        assert_eq!(rows[1].candidates[0].platform, "Trustpilot");
        assert!(!rows[0].found);
        // No Reviews row yet: one is added.
        assert_eq!(rows[2].platform, "Reviews");
        assert!(rows[2].found);
        // The card still reads the rating.
        assert_eq!(online_reviews_signal(&rows).unwrap().value, "Good rating");
    }

    #[test]
    fn trustpilot_pages_found_by_the_reviews_search_show_in_the_trustpilot_row() {
        // SpiderHunts (Nov 30): the rating came from the "Reviews" search.
        let mut reviews = found(
            "https://www.trustpilot.com/review/spiderhuntstechnologies.com",
            Some(4.5),
            Some(13),
        );
        reviews.platform = "Reviews".into();
        reviews.candidates.push(SocialCandidateLink {
            platform: "Reviews".into(),
            title: "Spiderhunts on Glassdoor".into(),
            url: "https://www.glassdoor.com/x".into(),
            rating: None,
            rating_count: None,
        });
        let empty_tp = PlatformCheckResult {
            platform: "Trustpilot".into(),
            variant_searched: "Acme".into(),
            found: false,
            candidates: vec![],
            scam_mention: false,
        };
        let mut rows = vec![reviews, empty_tp];
        show_trustpilot_pages_in_their_row(&mut rows);
        assert!(rows[1].found && rows[1].candidates.len() == 1);
        assert_eq!(rows[1].candidates[0].platform, "Trustpilot");
        assert_eq!(rows[0].candidates.len(), 1, "Glassdoor stays in Reviews");
        // The rating is still read.
        assert_eq!(online_reviews_signal(&rows).unwrap().value, "Few reviews");
    }

    #[test]
    fn a_review_page_for_another_website_is_pointed_out() {
        let rows = [found(
            "https://www.trustpilot.com/review/spiderhuntstechnologies.com",
            Some(4.5),
            Some(13),
        )];
        let c = online_reviews_signal_for(&rows, Some("spiderhunts.com")).unwrap();
        assert!(c.sub.ends_with(
            "This review page is for spiderhuntstechnologies.com, not spiderhunts.com - check it is the same company."
        ));
        let c = online_reviews_signal_for(&rows, Some("www.spiderhuntstechnologies.com")).unwrap();
        assert!(!c.sub.contains("check it is the same company"));
        assert!(
            !online_reviews_signal_for(&rows, None)
                .unwrap()
                .sub
                .contains("not ")
        );
        assert_eq!(
            review_page_domain("https://pl.trustpilot.com/review/www.Acme.com?page=2").as_deref(),
            Some("acme.com")
        );
        assert_eq!(
            review_page_domain("https://www.trustpilot.com/categories/seo"),
            None
        );
    }

    #[test]
    fn the_companys_own_page_and_safety_advice_are_not_scam_mentions() {
        assert!(is_company_own_page(
            "https://support.apple.com/en-us/102568",
            "Apple Inc."
        ));
        assert!(is_company_own_page(
            "https://www.goldensteelmills.com/scam-warning",
            "Golden Steel Mills"
        ));
        assert!(is_company_own_page(
            "https://golden-steel-mills.com/",
            "Golden Steel Mills Ltd"
        ));
        assert!(!is_company_own_page(
            "https://www.ripoffreport.com/report/apple-inc/nationwide",
            "Apple Inc."
        ));
        assert!(!is_company_own_page(
            "https://apple-refund-help.top/",
            "Apple Inc."
        ));
        assert!(is_scam_advice(
            "Recognize and avoid social engineering schemes ... other scams. copyright 2026 apple inc."
        ));
        // A warning about the company itself still counts.
        assert!(!is_scam_advice(
            "How to protect yourself from the Acme scam"
        ));
        assert!(!is_scam_advice(
            "Golden Steel Mills scam - they never delivered"
        ));
    }

    #[test]
    fn a_product_that_protects_from_fraud_is_not_a_scam_mention() {
        // Strong Metal Design (Nov 30), a payphone keypad page.
        let text = "why upgrade to a durable metal payphone keypad in 2025? strong metal design protects payphones from tampering and fraud, ensuring reliable service.";
        assert!(!scam_word_near_name(text, "Strong Metal Design"));
        assert!(!scam_word_near_name(
            "Acme fraud protection for shops",
            "Acme"
        ));
        assert!(!scam_word_near_name("Acme anti-fraud tools", "Acme"));
        // Real warnings still count.
        assert!(scam_word_near_name(
            "Acme is a scam, they took my money",
            "Acme"
        ));
        assert!(scam_word_near_name(
            "I lost money to Acme fraud last year",
            "Acme"
        ));
        assert!(scam_word_near_name(
            "How to protect yourself from the Acme scam",
            "Acme"
        ));
    }

    #[test]
    fn social_pages_are_not_a_website() {
        assert_eq!(
            social_site_name("https://www.facebook.com/MicajDurak"),
            Some("Facebook")
        );
        assert_eq!(social_site_name("m.facebook.com"), Some("Facebook"));
        assert_eq!(
            social_site_name("https://wa.me/38344530388"),
            Some("WhatsApp")
        );
        assert_eq!(
            social_site_name("https://www.linkedin.com/company/acme"),
            Some("LinkedIn")
        );
        assert_eq!(social_site_name("https://acme.com"), None);
        assert_eq!(social_site_name("https://box.com"), None);
        assert_eq!(social_site_name("https://notfacebook.com"), None);
    }

    #[test]
    fn no_rating_still_shows_the_online_reviews_card() {
        let c = no_online_reviews_signal(true);
        assert_eq!(
            (c.value.as_str(), c.signal_type.as_str()),
            ("Not found", "info")
        );
        assert_eq!(no_online_reviews_signal(false).value, "Not checked");
    }

    #[test]
    fn the_online_reviews_card() {
        let tp = "https://www.trustpilot.com/review/acme.com";
        let c = online_reviews_signal(&[found(tp, Some(1.3), Some(812))]).unwrap();
        assert_eq!(
            (c.value.as_str(), c.signal_type.as_str()),
            ("Poor rating", "caution")
        );
        assert!(c.sub.contains("Trustpilot: 1.3 out of 5 from 812 reviews."));
        let c = online_reviews_signal(&[found(tp, Some(4.5), Some(300))]).unwrap();
        assert_eq!(
            (c.value.as_str(), c.signal_type.as_str()),
            ("Good rating", "good")
        );
        assert_eq!(
            online_reviews_signal(&[found(tp, Some(3.1), Some(50))])
                .unwrap()
                .value,
            "Mixed rating"
        );
        assert_eq!(
            online_reviews_signal(&[found(tp, Some(1.0), Some(4))])
                .unwrap()
                .value,
            "Few reviews"
        );
        assert_eq!(
            online_reviews_signal(&[found(tp, Some(1.0), None)])
                .unwrap()
                .signal_type,
            "info"
        );
        // No rating, or not a review site: no card.
        assert!(online_reviews_signal(&[found(tp, None, None)]).is_none());
        assert!(
            online_reviews_signal(&[found("https://facebook.com/acme", Some(1.0), Some(900))])
                .is_none()
        );
        // The page link without "?page=6".
        let c = online_reviews_signal(&[found(
            "https://www.trustpilot.com/review/acme.com?page=6",
            Some(4.7),
            Some(15076),
        )])
        .unwrap();
        assert!(
            c.sub
                .ends_with("https://www.trustpilot.com/review/acme.com")
        );
        // The most-reviewed site wins.
        let c = online_reviews_signal(&[
            found(tp, Some(4.8), Some(10)),
            found(
                "https://www.sitejabber.com/reviews/acme.com",
                Some(1.5),
                Some(400),
            ),
        ])
        .unwrap();
        assert_eq!(c.value, "Poor rating");
        // The presence card says it too.
        let s = social_presence_signal(&[found(tp, Some(1.3), Some(812))]);
        assert!(
            s.sub
                .ends_with("Trustpilot: 1.3 out of 5 from 812 reviews.")
        );
    }

    #[test]
    fn web_scam_searches_cover_the_whole_web_and_the_complaint_sites() {
        let q = build_web_scam_queries(Some("Loyal Vina Co., Ltd"));
        // 2 name variants x (4 word groups + 1 complaint-site search).
        assert_eq!(q.len(), 10);
        assert!(q.iter().any(|(p, text, _)| p == WEB_SCAM_SEARCH
            && text == "\"Loyal Vina\" (golpe OR golpista OR fraude OR estelionato)"));
        assert!(
            q.iter()
                .any(|(p, text, _)| p == COMPLAINT_SITES && text.contains("site:ripoffreport.com"))
        );
        assert!(
            q.iter()
                .all(|(_, text, _)| !text.contains("site:facebook.com"))
        );
        assert!(build_web_scam_queries(None).is_empty());
        assert!(build_web_scam_queries(Some("  ")).is_empty());
    }

    #[test]
    fn the_brand_name_is_searched_first_and_the_legal_name_second() {
        // linkhouse.net (Nov 28): the legal name found nothing.
        assert_eq!(
            search_names(
                Some("Linkhouse"),
                Some("Grupa KBR Chlewiński i Kozłowski S.K.A.")
            ),
            vec![
                "Linkhouse".to_string(),
                "Grupa KBR Chlewiński i Kozłowski".to_string()
            ]
        );
        // The same name is searched once.
        assert_eq!(
            search_names(Some("Palmer Holland"), Some("Palmer Holland Inc")),
            vec!["Palmer Holland".to_string()]
        );
        // No brand: the legal name (short form first), as before.
        assert_eq!(
            search_names(None, Some("Loyal Vina Co., Ltd")),
            vec!["Loyal Vina".to_string()]
        );
        assert_eq!(search_names(Some("Acme"), None), vec!["Acme".to_string()]);
        assert!(search_names(Some(" "), None).is_empty());
        // The same queries as the name-only functions, per name.
        let names = search_names(Some("Linkhouse"), None);
        assert_eq!(build_osint_query_matrix_for(&names, None, None).len(), 37);
        let domain = build_web_scam_queries_for(&["linkhouse.net".to_string()]);
        assert_eq!(domain.len(), 5);
        assert!(domain[0].1.starts_with("\"linkhouse.net\" ("));
        // A website address is never a one-word name.
        assert!(!is_single_word_name("linkhouse.net"));
        assert!(web_scam_word_near_name(
            "linkhouse.net scam - avoid",
            "linkhouse.net"
        ));
    }

    #[test]
    fn the_social_site_searches_are_unchanged() {
        assert_eq!(
            build_osint_query_matrix(Some("Deva Inc"), None, None).len(),
            37
        );
        assert!(
            build_osint_query_matrix(Some("Deva Inc"), None, None)
                .iter()
                .all(|(p, _, _)| !is_web_scam_row(p))
        );
    }

    #[test]
    fn praise_with_a_negated_scam_word_is_not_a_scam_mention() {
        // Persy Booths' client story (Huckletree, Nov 6).
        assert!(!web_scam_word_near_name(
            "We've never had complaints about Persy Booths; they're a strong, reliable product.",
            "Persy Booths"
        ));
        assert!(!scam_word_near_name("Acme Ltd is not a scam", "Acme Ltd"));
        assert!(!scam_word_near_name("Acme Ltd isn't a scam", "Acme Ltd"));
        assert!(!scam_word_near_name("Acme Ltd: no fraud found", "Acme Ltd"));
        assert!(!scam_word_near_name("Acme Ltd nunca deu golpe", "Acme Ltd"));
        // Portuguese "no" is "in the", not "no": a real scam report.
        assert!(scam_word_near_name(
            "Caí no golpe da empresa Acme Ltd",
            "Acme Ltd"
        ));
        // A real warning still counts.
        assert!(web_scam_word_near_name(
            "Many complaints about Persy Booths deliveries",
            "Persy Booths"
        ));
        assert!(scam_word_near_name(
            "Acme Ltd is a scam, they never shipped",
            "Acme Ltd"
        ));
    }

    #[test]
    fn another_company_with_a_longer_name_is_not_a_scam_mention() {
        // ThomasNet, Nov 5: "Fusion, Inc." is not "Talk Fusion, Inc.".
        assert!(!web_scam_word_near_name(
            "Talk Fusion, Inc. class-action complaint filed in court",
            "Fusion, Inc."
        ));
        assert!(!scam_word_near_name("Talk Fusion scam exposed", "Fusion"));
        // The seller's own name next to a scam word still counts.
        assert!(scam_word_near_name(
            "Beware of Fusion, Inc. - a scam",
            "Fusion, Inc."
        ));
        assert!(scam_word_near_name(
            "Why Fusion Inc Scammed Me",
            "Fusion Inc"
        ));
        assert!(scam_word_near_name("fusion inc is a scam", "Fusion Inc"));
        assert!(web_scam_word_near_name(
            "Fusion, Inc. complaints",
            "Fusion, Inc."
        ));
    }

    #[test]
    fn complaint_words_count_only_on_the_web_searches() {
        let t = "palmer holland complaints - complaintsboard";
        assert!(web_scam_word_near_name(t, "Palmer Holland"));
        assert!(!scam_word_near_name(t, "Palmer Holland"));
        assert!(web_scam_word_near_name(
            "beware of acme shop, they never shipped",
            "Acme Shop"
        ));
        assert!(!web_scam_word_near_name(
            "acme shop new collection",
            "Acme Shop"
        ));
    }

    #[test]
    fn scam_checker_sites_are_not_warnings() {
        // Real result (Nov 3) that was wrongly counted as a scam mention.
        assert!(is_scam_checker_page(
            "https://otrucking.com/carrier/precision-wire-products-inc-dot-889973/",
            "precision wire products inc — commerce, ca is precision wire products inc legitimate? safety & fraud check."
        ));
        assert!(is_scam_checker_page(
            "https://example.org/x",
            "is acme legit? fraud check"
        ));
        // A real warning that asks "legit?" is still a warning.
        assert!(!is_scam_checker_page(
            "https://www.reddit.com/r/scams/acme",
            "is acme shop legit? they took my money and never shipped, total scam"
        ));
        assert!(!is_scam_checker_page(
            "https://forum.example.com/t/1",
            "is acme shop legitimate? beware, i was scammed"
        ));
        assert!(is_scam_checker_page(
            "https://www.scamadviser.com/check-website/acme.com",
            "acme.com reviews | check if site is scam or legit"
        ));
        assert!(is_scam_checker_page(
            "https://x.com/a",
            "is acme a scam or legit?"
        ));
        assert!(!is_scam_checker_page(
            "https://www.ripoffreport.com/reports/acme",
            "acme ripoff report: never delivered"
        ));
    }

    #[test]
    fn a_one_word_name_needs_the_city_or_phone_in_a_scam_result() {
        // ThomasNet's "Bernal" (Rochester Hills, MI), Nov 10.
        assert!(is_single_word_name("Bernal"));
        assert!(is_single_word_name("Bernal, LLC"));
        assert!(is_single_word_name("Deva Inc"));
        assert!(!is_single_word_name("Loyal Vina Co., Ltd"));
        assert!(!is_single_word_name("Bernal Rotary Systems"));

        let clues = identity_clues(Some("Rochester Hills, MI"), Some("(888) 703-7703"));
        assert_eq!(
            clues,
            vec!["rochester hills".to_string(), "7037703".to_string()]
        );
        // Other people named Bernal: no clue, so not a scam mention.
        assert!(!has_identity_clue(
            "warning signs of ivan bernal's remodeling contractor scam in san antonio",
            &clues
        ));
        assert!(!has_identity_clue(
            "open records request reveals multiple bernal complaints",
            &clues
        ));
        // About this company: its city or its phone.
        assert!(has_identity_clue(
            "bernal rochester hills scam report",
            &clues
        ));
        assert!(has_identity_clue(
            "beware bernal 888.703.7703 never shipped",
            &clues
        ));
        // No location and no phone: no clue can match.
        assert!(!has_identity_clue(
            "bernal scam",
            &identity_clues(None, None)
        ));
    }
}
