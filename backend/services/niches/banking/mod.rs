//! Banking niche: banks and payment companies checking the merchants
//! they onboard (KYB and KYC). Merchants are checked with the same
//! onboarding engine as vendors (niches/manufacturing/vendors.rs,
//! onboarding_checks with kind = "merchant"); this folder holds what
//! only merchants need.
//!
//! - `merchant_checks`: the EIN and the owner on the sanctions lists.
//! - `driver_license`: the owner's US driver's license (front read by
//!   Claude, the barcode on the back read by Safely), Part 2 / KYC.
//!
//! - `proof_of_address`: a recent utility bill or bank statement (read
//!   by Claude), compared with the business and the owner.
//!
//! - `merchant_statements`: the last months' statements from the
//!   merchant's card processor (read by Claude): name, how recent,
//!   chargebacks and how much sales move.
//!
//! Standards: backend/standards/banking/.
pub mod driver_license;
pub mod merchant_checks;
pub mod merchant_statements;
pub mod proof_of_address;
