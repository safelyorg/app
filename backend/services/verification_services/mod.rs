//! Outside companies Safely asks to verify one thing, each with its own
//! on/off switch (its key in .env; no key: the card says "Not checked").
//!
//! - ipqs: email fraud history (IPQualityScore, IPQS_API_KEY).
//! - twilio: phone type (Twilio Lookup, TWILIO_ACCOUNT_SID and
//!   TWILIO_AUTH_TOKEN).
//!
//! Later: Plaid (bank account), Smarty (US address),
//! Middesk (business and EIN), Stripe Identity (driver's license).
pub mod ipqs;
pub mod twilio;
