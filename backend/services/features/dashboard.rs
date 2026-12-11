use sqlx::{Error, Pool, Postgres, query, query_scalar};
use uuid::Uuid;

/// When someone deletes their account, this removes everything that's genuinely,
/// only theirs — but keeps their fraud reports, analyses and "Go ahead / Walk
/// away" choices around (just disconnected from their name),
/// so deleting your account doesn't quietly weaken protection for everyone else.
///
/// It starts a transaction, gets their email first, since it's needed later,
/// disconnects their analyses from their identity, without deleting them and
/// does the exact same thing for their fraud reports and their "Go ahead /
/// Walk away" choices (outcomes), genuinely deletes their sessions and
/// deletes their magic links, matched by email, not user ID.
/// It finally deletes the actual account row itself and commits by making
/// everything above genuinely permanent, all at once.
pub async fn delete_user_account(pool: &Pool<Postgres>, user_id: Uuid) -> Result<(), Error> {
    let mut tx = pool.begin().await?;

    let email: String = query_scalar("SELECT email FROM users WHERE id = $1")
        .bind(user_id)
        .fetch_one(&mut *tx)
        .await?;

    query("UPDATE analysis SET user_id = NULL WHERE user_id = $1")
        .bind(user_id)
        .execute(&mut *tx)
        .await?;

    query("UPDATE fraud_reports SET user_id = NULL WHERE user_id = $1")
        .bind(user_id)
        .execute(&mut *tx)
        .await?;

    // Their "Go ahead / Walk away" choices are kept the same way - which
    // scan, which choice, when - but no longer linked to them
    // (migrations/0010_outcomes.sql allows a choice with no user). Before,
    // that table needed a user on every row, so deleting an account that
    // had ever pressed one of those buttons failed ("Could not delete your
    // account").
    query("UPDATE outcomes SET user_id = NULL WHERE user_id = $1")
        .bind(user_id)
        .execute(&mut *tx)
        .await?;

    query("DELETE FROM sessions WHERE user_id = $1")
        .bind(user_id)
        .execute(&mut *tx)
        .await?;

    query("DELETE FROM magic_links WHERE email = $1")
        .bind(&email)
        .execute(&mut *tx)
        .await?;

    query("DELETE FROM users WHERE id = $1")
        .bind(user_id)
        .execute(&mut *tx)
        .await?;

    tx.commit().await?;

    Ok(())
}

/// It disconnects a user's Google account from their Safely account
/// the exact opposite of link_google_account.
///
/// It updates the user's row, clearing their Google connection and returns success,
/// with nothing meaningful inside it
pub async fn unlink_google_account(pool: &Pool<Postgres>, user_id: Uuid) -> Result<(), Error> {
    query("UPDATE users SET google_id = NULL WHERE id = $1")
        .bind(user_id)
        .execute(pool)
        .await?;

    Ok(())
}

/// What an account checks: "suppliers" (Vendors, Watched suppliers) or
/// "merchants" (banks and payment companies: Merchants). Chosen once in
/// Settings; until then the dashboard asks for it.
pub const CHECKS_FOR_CHOICES: [&str; 2] = ["suppliers", "merchants"];

/// The choice as saved, or None for anything else.
pub fn clean_checks_for(text: &str) -> Option<&'static str> {
    let text = text.trim().to_lowercase();
    CHECKS_FOR_CHOICES.into_iter().find(|c| *c == text)
}

/// Safely's own people see both Vendors and Merchants, for demos.
/// SAFELY_ADMIN_EMAILS holds their emails, separated by commas.
pub fn is_admin(email: &str) -> bool {
    let list = std::env::var("SAFELY_ADMIN_EMAILS").unwrap_or_default();
    admin_in(&list, email)
}

fn admin_in(list: &str, email: &str) -> bool {
    let email = email.trim().to_lowercase();
    !email.is_empty() && list.split(',').any(|e| e.trim().to_lowercase() == email)
}

/// The account's own saved choice (None = not chosen yet).
pub async fn own_checks_for(pool: &Pool<Postgres>, user_id: Uuid) -> Result<Option<String>, Error> {
    let choice: Option<Option<String>> = query_scalar("SELECT checks_for FROM users WHERE id = $1")
        .bind(user_id)
        .fetch_optional(pool)
        .await?;
    Ok(choice.flatten())
}

/// Saves the account's choice.
pub async fn set_checks_for(
    pool: &Pool<Postgres>,
    user_id: Uuid,
    choice: &str,
) -> Result<(), Error> {
    query("UPDATE users SET checks_for = $1 WHERE id = $2")
        .bind(choice)
        .bind(user_id)
        .execute(pool)
        .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_two_choices_are_kept() {
        assert_eq!(clean_checks_for("suppliers"), Some("suppliers"));
        assert_eq!(clean_checks_for(" Merchants "), Some("merchants"));
        assert_eq!(clean_checks_for("banking"), None);
        assert_eq!(clean_checks_for(""), None);
    }

    #[test]
    fn admins_come_from_the_list() {
        let list = "bilal@safely.sh, Team@Safely.sh";
        assert!(admin_in(list, "bilal@safely.sh"));
        assert!(admin_in(list, "team@safely.sh"));
        assert!(!admin_in(list, "someone@bank.com"));
        assert!(!admin_in("", "bilal@safely.sh"));
        assert!(!admin_in(list, ""));
    }
}
