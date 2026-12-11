//! Banking niche: banks and payment companies checking the merchants
//! they onboard (KYB and KYC). Merchants are checked with the same
//! onboarding engine as vendors (niches/manufacturing/vendors.rs,
//! onboarding_checks with kind = "merchant"); this folder holds what
//! only merchants need.
//!
//! - `merchant_checks`: the EIN and the owner on the sanctions lists.
//!
//! Next: the USPS address check, business registers, documents
//! (driver's license, proof of address, merchant statements).
//! Standards: backend/standards/banking/.
pub mod merchant_checks;
