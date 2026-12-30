//! What the handlers call directly: one file per thing a user can do.
//! Each of these is used by at least one handler (backend/handlers).
//!
//! The manufacturing checks now live in services/niches/manufacturing/.
//! They are re-exported here so the old paths
//! (services::features::analysis and the others) keep working.
pub mod auth;
pub mod billing;
pub mod blogs;
pub mod chat_checks;
pub mod dashboard;
pub mod domain_age;
pub mod email;
pub mod fraud_reports;
pub mod google_oauth;
pub mod history;
pub mod listings;
pub mod lookalike;
pub mod meta_capi;
pub mod network_memory;
pub mod osint;
pub mod outcomes;
pub mod pdf_report;
pub mod results;
pub mod reviews;
pub mod sellers;
pub mod team;
pub mod team_history;
pub mod templates;
pub mod tools;
pub mod translation;

pub use crate::services::niches::manufacturing::{
    analysis, risk_factors, signals, vendor_checks, vendor_pdf, vendors, watch,
};
