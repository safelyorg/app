//! Safely's services, in four groups:
//!
//! - `features`: what the handlers call directly - one file per thing a
//!   user can do (scan, sign in, pay, report, see history...), used by
//!   every niche.
//! - `niches`: the checks for one kind of customer, one folder per niche
//!   (manufacturing: supplier checks; banking: merchant and message
//!   checks). Each niche picks the sources and standards it needs.
//! - `shared`: helpers the features use but no handler calls on its own
//!   (Claude, WHOIS, ScraperAPI, evidence, confidence...).
//! - `sources`: where Safely reads sellers from, one folder per kind of
//!   source (B2B marketplaces, sellers' own websites, social media,
//!   company databases). Shared by every niche.
//!
//! To add a file: if it checks something only one niche needs, put it in
//! that niche's folder; if every niche or a handler uses it, put it in
//! `features`; if only other services use it, put it in `shared`; if it
//! reads a kind of seller page, put it in the matching `sources` folder.
pub mod features;
pub mod niches;
pub mod shared;
pub mod sources;
