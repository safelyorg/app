//! Where Safely gathers information, one folder per kind. Each kind has
//! its own standards file in backend/standards/ (what it reads and
//! checks). Inside a kind, sources that belong to one country go in a
//! folder for that country (marketplaces/china/alibaba.rs); sources that
//! work for every country stay at the top of the kind's folder.
//!
//! - `marketplaces`: B2B marketplaces (Alibaba, TradeWheel, Global
//!   Sources...).
//! - `websites`: sellers' own shop websites.
//! - `social`: social media sellers (Facebook, WhatsApp, Instagram).
//! - `public_records`: official lists and registers (sanctions, GLEIF,
//!   SEC, SAM.gov, BBB, chambers, trade shows).
pub mod marketplaces;
pub mod public_records;
pub mod social;
pub mod websites;
