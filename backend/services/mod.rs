//! Safely's services, in five groups:
//!
//! - `features`: what the handlers call directly - one file per thing a
//!   user can do (scan, sign in, pay, report, see history...), used by
//!   every niche.
//! - `niches`: the checks for one kind of customer, one folder per niche
//!   (manufacturing: supplier checks; banking: merchant and message
//!   checks). Each niche picks the data and standards it needs and turns
//!   them into cards.
//! - `trust_engine`: what turns data into a result, used by every niche
//!   but called by no handler on its own (Claude, WHOIS, ScraperAPI,
//!   evidence, confidence, standards...).
//! - `data_collection`: where Safely gathers information, one folder per
//!   kind (marketplaces, sellers' own websites, social media, public
//!   records). Shared by every niche.
//!
//! - `verification_services`: the outside companies Safely asks to
//!   verify one thing, each with its own on/off switch (IPQualityScore:
//!   email fraud history. Later: Twilio: phone; Plaid: bank account;
//!   Smarty: US address; Middesk: business and EIN; Stripe: identity).
//!
//! To add a file: if it checks something only one niche needs, put it in
//! that niche's folder; if every niche or a handler uses it, put it in
//! `features`; if only other services use it, put it in `trust_engine`;
//! if it gathers information, put it in the matching `data_collection`
//! folder.
pub mod data_collection;
pub mod features;
pub mod niches;
pub mod trust_engine;
pub mod verification_services;
