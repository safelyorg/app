use axum::extract::Request;
use axum::http::{HeaderValue, Method, Uri, header};
use axum::middleware::{self, Next};
use axum::response::Response;
use axum::serve;
use axum::{Router, response::Redirect, routing::get};
use backend::db::{bootstrap::run_grants, connection::load_pool};
use backend::routes::{
    analyze, auth, billing, dashboard, dashboard_pages, fraud_reports, outcomes, platform_domains,
    reviews, subscribe, tool_api, tools, vendors,
};
use backend::services::features::vendors::start_vendor_scheduler;
use backend::services::features::watch::start_watch_scheduler;
use backend::services::trust_engine::scraper_client::warn_if_scraperapi_key_missing;
use dotenvy::dotenv;
use sqlx::{Pool, Postgres};
use tokio::net::TcpListener;
use tower_http::{
    cors::{Any, CorsLayer},
    services::{ServeDir, ServeFile},
    set_header::SetResponseHeaderLayer,
};

async fn setup_database() -> Pool<Postgres> {
    let admin_pool = load_pool("ADMIN_URL").await;
    let app_pool = load_pool("APP_URL").await;

    sqlx::migrate!("../migrations")
        .run(&admin_pool)
        .await
        .expect("migration expected");

    run_grants(&admin_pool).await;

    app_pool
}

/// Builds the CORS rules. It lets the requests come from any site (needed
/// for the browser extension), but only allows the specific methods
/// and headers this app actually uses.
fn build_cors_layer() -> CorsLayer {
    CorsLayer::new()
        .allow_origin(Any)
        .allow_methods([Method::GET, Method::POST, Method::PATCH, Method::DELETE])
        .allow_headers([header::CONTENT_TYPE, header::AUTHORIZATION])
}

/// The "page not found" page. Any address that does not exist gets
/// this page with a real 404 status, so Google does not index it.
const NOT_FOUND_FILE: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../site/templates/404.html");

/// How long browsers (and Cloudflare) may keep a public file.
///
/// - A CSS or JS file with a version in its address (ui.css?v=20261217b)
///   never changes: a new version gets a new address. So it is kept for
///   a year and the browser does not even ask again. This is the big
///   speed win for a second visit.
/// - Pictures and fonts: one day.
/// - Pages and everything else: 10 minutes, as before.
///
/// Rule for the future: when you change a CSS or JS file, change its ?v=
/// in the pages too (that was already the rule), or visitors keep the
/// old file.
fn cache_rule(uri: &Uri) -> &'static str {
    let path = uri.path();
    let versioned = uri
        .query()
        .is_some_and(|q| q.split('&').any(|p| p.starts_with("v=")));
    if versioned && (path.starts_with("/css/") || path.starts_with("/js/")) {
        "public, max-age=31536000, immutable"
    } else if path.starts_with("/images/") || path.starts_with("/fonts/") {
        "public, max-age=86400"
    } else {
        "public, max-age=600"
    }
}

/// Puts `cache_rule` on every public answer that worked. A missing file
/// (404) keeps the short time.
async fn set_cache_time(req: Request, next: Next) -> Response {
    let rule = cache_rule(req.uri());
    let mut res = next.run(req).await;
    if res.status().is_success() {
        res.headers_mut()
            .insert(header::CACHE_CONTROL, HeaderValue::from_static(rule));
    }
    res
}

fn build_router(app_pool: Pool<Postgres>) -> Router {
    // API + dashboard: genuinely dynamic, often authenticated, per-user
    // data - this must never be cached by Cloudflare or the browser.
    let dynamic_routes = Router::new()
        .merge(analyze::analyze_routes())
        .merge(fraud_reports::fraud_reports_routes())
        .merge(auth::auth_routes())
        .merge(dashboard::dashboard_routes())
        .merge(billing::billing_routes())
        .merge(subscribe::subscribe_routes())
        .merge(outcomes::outcomes_routes())
        .merge(platform_domains::platform_domains_routes())
        .merge(reviews::reviews_routes())
        // The free tools' lookups, like /api/v1/tools/domain-age
        .merge(tool_api::tool_api_routes())
        // Vendor checks: the buyer's list and the vendor's own form at
        // /v/<link> (routes/vendors.rs).
        .merge(vendors::vendors_routes())
        // History, My Reports, Settings and one result's own page
        // (routes/dashboard_pages.rs).
        .merge(dashboard_pages::dashboard_pages_routes())
        .layer(SetResponseHeaderLayer::overriding(
            header::CACHE_CONTROL,
            HeaderValue::from_static("no-cache, no-store, must-revalidate"),
        ));

    // Public marketing pages + static extension files: safe, genuinely
    // cacheable content - a real Cache-Control here (instead of the
    // no-store above) is what lets Cloudflare's Cache Rule actually
    // hold and serve these from its edge, instead of round-tripping
    // to the origin on every single visit.
    let public_routes = Router::new()
        // The /tools list, each /tools/<name> tool page and sitemap.xml
        .merge(tools::tools_routes())
        .nest_service(
            "/extension",
            ServeDir::new(concat!(env!("CARGO_MANIFEST_DIR"), "/../extension")),
        )
        .route_service(
            "/",
            ServeFile::new(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../site/templates/index.html"
            )),
        )
        .route_service(
            "/signin.html",
            ServeFile::new(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../site/templates/signin.html"
            )),
        )
        .route_service(
            "/subscribe",
            ServeFile::new(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../site/templates/subscribe.html"
            )),
        )
        .route_service(
            "/partners",
            ServeFile::new(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../site/templates/partners.html"
            )),
        )
        .route(
            "/vs-norton",
            get(|| async { Redirect::permanent("/#m-vs-norton") }),
        )
        .route(
            "/vs-manual-research",
            get(|| async { Redirect::permanent("/#m-vs-manual") }),
        )
        .route(
            "/vs-basic-reviews",
            get(|| async { Redirect::permanent("/#m-vs-reviews") }),
        )
        .route(
            "/vs-other-extensions",
            get(|| async { Redirect::permanent("/#m-vs-extensions") }),
        )
        .route_service(
            "/privacy",
            ServeFile::new(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../site/templates/privacy.html"
            )),
        )
        .route_service(
            "/terms",
            ServeFile::new(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../site/templates/terms.html"
            )),
        )
        // Landing page for ads (Facebook etc.): one goal, install the extension.
        .route_service(
            "/try",
            ServeFile::new(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../site/templates/try.html"
            )),
        )
        // Files in site/ (css, js, images). Anything else is not a real
        // page, so it gets the 404 page.
        .fallback_service(
            ServeDir::new(concat!(env!("CARGO_MANIFEST_DIR"), "/../site"))
                .append_index_html_on_directories(true)
                .not_found_service(ServeFile::new(NOT_FOUND_FILE)),
        )
        .layer(SetResponseHeaderLayer::overriding(
            header::CACHE_CONTROL,
            HeaderValue::from_static("public, max-age=600"),
        ))
        // Longer times for versioned CSS/JS and for pictures (cache_rule).
        .layer(middleware::from_fn(set_cache_time));

    dynamic_routes
        .merge(public_routes)
        .layer(build_cors_layer())
        .with_state(app_pool)
}

async fn run_server(app: Router) {
    let listener = TcpListener::bind("0.0.0.0:3000")
        .await
        .expect("should have a tcp listener binding");

    println!("Server running on port: 3000");
    serve(listener, app).await.expect("expected to serve");
}

#[tokio::main]
async fn main() {
    dotenv().ok();
    // Prints a clear warning if SCRAPERAPI_KEY is missing from .env.
    warn_if_scraperapi_key_missing();
    let app_pool = setup_database().await;
    // "Watch this supplier": checks run in the background (watch.rs).
    start_watch_scheduler(app_pool.clone());
    // Vendor checks: reminders, closed links and waiting checks (vendors.rs).
    start_vendor_scheduler(app_pool.clone());
    let app = build_router(app_pool);
    run_server(app).await;
}
