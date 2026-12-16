//! Outside companies Safely asks to verify one thing, each with its own
//! on/off switch (its key in .env; no key: the card says "Not checked").
//!
//! - ipqs: email fraud history (IPQualityScore, IPQS_API_KEY).
//!
//! Later: Twilio (phone type), Plaid (bank account), Smarty (US address),
//! Middesk (business and EIN), Stripe Identity (driver's license).
pub mod ipqs;
