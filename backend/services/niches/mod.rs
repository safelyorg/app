//! Safely's niches: one folder per kind of customer. Each niche decides
//! which sources it reads and which standards it scores with.
//!
//! - `manufacturing`: checking suppliers before paying them (B2B
//!   marketplaces, sellers' own websites, vendor forms). Reads the public
//!   web widely, so it takes longer.
//! - `banking`: checking merchants and messages for banks (KYC, KYB,
//!   address checks). Checks mostly what the customer gives, so it is
//!   quick. Not built yet.
pub mod banking;
pub mod manufacturing;
