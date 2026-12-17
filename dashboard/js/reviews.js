"use strict";
// "Your review" card in Settings: the signed-in user writes one review.
// The form has no photo: the account photo is used, so a review can
// only be sent once the account has a photo (checked here and on the
// server, which copies the account photo onto the review).
// It shows "Going live soon" until it is approved (scripts/reviews.sh),
// then "Live on safely.sh".
const REVIEW_MIN_CHARS = 20;
const REVIEW_MAX_CHARS = 600;
document.addEventListener("DOMContentLoaded", () => {
    const card = document.getElementById("review-card");
    if (!card)
        return;
    const statusEl = document.getElementById("review-status");
    const starButtons = Array.from(document.querySelectorAll(".review-star"));
    const nameInput = document.getElementById("review-name");
    const roleInput = document.getElementById("review-role");
    const bodyInput = document.getElementById("review-body");
    const counterEl = document.getElementById("review-counter");
    const consentInput = document.getElementById("review-consent");
    const errorEl = document.getElementById("review-error");
    const successEl = document.getElementById("review-success");
    const submitBtn = document.getElementById("review-submit");
    let rating = 0;
    let loaded = false;
    function authHeader() {
        return window.safelyAuth.authHeader();
    }
    function showError(message) {
        errorEl.textContent = message;
        errorEl.classList.remove("hidden");
        successEl.classList.add("hidden");
    }
    function clearMessages() {
        errorEl.classList.add("hidden");
        successEl.classList.add("hidden");
    }
    function renderStars() {
        starButtons.forEach((btn) => {
            const on = Number(btn.dataset.value) <= rating;
            btn.classList.toggle("text-amber", on);
            btn.classList.toggle("text-surface3", !on);
            btn.setAttribute("aria-pressed", on ? "true" : "false");
        });
    }
    function renderCounter() {
        const n = bodyInput.value.trim().length;
        counterEl.textContent = n + "/" + REVIEW_MAX_CHARS;
        counterEl.classList.toggle("text-coral", n > REVIEW_MAX_CHARS);
    }
    function renderStatus(status) {
        statusEl.className =
            "flex-shrink-0 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide";
        if (status === "approved") {
            statusEl.classList.add("bg-mint/10", "text-mint");
            statusEl.textContent = t("dash.review.status_live", "Live on safely.sh");
        }
        else if (status === "pending") {
            statusEl.classList.add("bg-brand/10", "text-brand");
            statusEl.textContent = t("dash.review.status_soon", "Going live soon");
        }
        else if (status === "rejected") {
            statusEl.classList.add("bg-coral/10", "text-coral");
            statusEl.textContent = t("dash.review.status_rejected", "Not approved");
        }
        else {
            statusEl.classList.add("hidden");
            statusEl.textContent = "";
        }
        submitBtn.textContent = status
            ? t("dash.review.update", "Update review")
            : t("dash.review.submit", "Submit review");
    }
    function fill(review) {
        if (review) {
            nameInput.value = review.display_name;
            roleInput.value = review.role || "";
            bodyInput.value = review.body;
            rating = review.rating;
            consentInput.checked = true;
        }
        else if (!nameInput.value) {
            const accountName = document.getElementById("settings-name");
            nameInput.value = accountName ? (accountName.textContent || "").trim() : "";
        }
        renderStars();
        renderCounter();
        renderStatus(review ? review.status : null);
    }
    async function loadMyReview() {
        if (loaded)
            return;
        const auth = window.safelyAuth;
        if (!auth || !auth.getToken())
            return;
        loaded = true;
        try {
            const res = await fetch(API_BASE + "/reviews/mine", { headers: authHeader() });
            if (res.status === 401) {
                auth.logout();
                return;
            }
            if (!res.ok)
                throw new Error("load failed");
            const data = await res.json();
            fill(data.review || null);
        }
        catch (e) {
            loaded = false;
            console.error("Safely: failed to load your review", e);
        }
    }
    // Loaded when Settings opens (that's where the card is).
    const settingsRadio = document.getElementById("view-settings");
    if (settingsRadio) {
        settingsRadio.addEventListener("change", loadMyReview);
        if (settingsRadio.checked)
            loadMyReview();
    }
    window.addEventListener("pageshow", () => {
        if (settingsRadio && settingsRadio.checked)
            loadMyReview();
    });
    starButtons.forEach((btn) => {
        btn.addEventListener("click", () => {
            rating = Number(btn.dataset.value);
            renderStars();
            clearMessages();
        });
    });
    bodyInput.addEventListener("input", renderCounter);
    submitBtn.addEventListener("click", async () => {
        clearMessages();
        const body = bodyInput.value.trim();
        if (!accountHasAvatar) {
            showError(t("dash.review.err_account_photo", "Please add your account photo first (Account, at the top of Settings). It is shown with your review."));
            return;
        }
        if (rating < 1) {
            showError(t("dash.review.err_rating", "Please choose 1 to 5 stars."));
            return;
        }
        if (!nameInput.value.trim()) {
            showError(t("dash.review.err_name", "Please enter your name."));
            return;
        }
        if (body.length < REVIEW_MIN_CHARS) {
            showError(t("dash.review.err_short", "Please write at least 20 characters."));
            return;
        }
        if (body.length > REVIEW_MAX_CHARS) {
            showError(t("dash.review.err_long", "Your review can be at most 600 characters."));
            return;
        }
        if (!consentInput.checked) {
            showError(t("dash.review.err_consent", "Please allow Safely to show your review, name and photo."));
            return;
        }
        const originalText = submitBtn.textContent;
        submitBtn.disabled = true;
        submitBtn.textContent = t("dash.review.saving", "Saving...");
        try {
            const res = await fetch(API_BASE + "/reviews", {
                method: "POST",
                headers: Object.assign({ "Content-Type": "application/json" }, authHeader()),
                body: JSON.stringify({
                    display_name: nameInput.value.trim(),
                    role: roleInput.value.trim() || null,
                    rating,
                    body,
                    consent: true,
                }),
            });
            if (res.status === 401) {
                window.safelyAuth.logout();
                return;
            }
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                showError(data.error || t("dash.review.err_save", "Could not save your review. Please try again."));
                return;
            }
            fill(data);
            successEl.textContent = t("dash.review.saved", "Thank you! Your review will be live on safely.sh soon.");
            successEl.classList.remove("hidden");
        }
        catch (e) {
            console.error("Safely: failed to save review", e);
            showError(t("dash.review.err_save", "Could not save your review. Please try again."));
        }
        finally {
            submitBtn.disabled = false;
            if (submitBtn.textContent === t("dash.review.saving", "Saving...")) {
                submitBtn.textContent = originalText;
            }
        }
    });
});
