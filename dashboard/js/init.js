"use strict";
document.addEventListener("DOMContentLoaded", async () => {
    checkGoogleConnectResult();
    initThemeSwitch();
    if (window.safelyAuth && window.safelyAuth.getToken()) {
        initChecksFor();
        loadDashboardData();
        // Opened at a result's own address (/dashboard/alibaba/<id>): show
        // that result. Signed out, the sign-in page shows instead.
        const resultId = resultIdFromAddress(window.location.pathname);
        if (resultId)
            openDetail(resultId);
    }
    // Event delegation for history row clicks - works correctly however
    // the rows were inserted, since the listener lives on the parent.
    const historyRowsBody = document.getElementById("history-rows");
    if (historyRowsBody) {
        historyRowsBody.addEventListener("click", (e) => {
            const target = e.target;
            // The tick box (history.ts) does not open the check.
            if (target.closest(".ck-pick"))
                return;
            const row = target.closest(".history-row");
            if (row)
                openDetail(row.dataset.id);
        });
    }
    // Updates the "Checked" stat count right after HTMX finishes
    // inserting the real rows - the rows don't exist yet until then.
    document.body.addEventListener("htmx:afterSwap", (event) => {
        if (event.target.id === "history-rows" || event.target.id === "report-rows") {
            if (event.target.id === "history-rows")
                addCheckPicks();
            renderStats();
        }
    });
    // The Checks and Scam reports rows come from the server as HTML. If
    // that fails, the grey loading shapes give way to a short message
    // instead of staying for ever.
    const listFailed = (target) => {
        if (!target || (target.id !== "history-rows" && target.id !== "report-rows"))
            return;
        const cols = target.id === "history-rows" ? 7 : 5;
        target.innerHTML =
            '<tr><td colspan="' +
                cols +
                '" class="ck-empty">' +
                t("dash.watch.load_failed", "Could not load the list. Please refresh the page.") +
                "</td></tr>";
    };
    document.body.addEventListener("htmx:responseError", (e) => listFailed(e.detail && e.detail.target));
    document.body.addEventListener("htmx:sendError", (e) => listFailed(e.detail && e.detail.target));
    // If htmx itself did not load (file missing, blocked), the two lists
    // are fetched here instead, with the same sign-in.
    if (typeof window.htmx === "undefined") {
        const auth = window.safelyAuth;
        [
            ["history-rows", "/history/html"],
            ["report-rows", "/reports/html"],
        ].forEach(([id, path]) => {
            const target = document.getElementById(id);
            if (!target || !auth || !auth.getToken())
                return;
            fetch(API_BASE + path, { headers: auth.authHeader() })
                .then((res) => (res.ok ? res.text() : Promise.reject(new Error("status " + res.status))))
                .then((html) => {
                target.innerHTML = html;
                if (id === "history-rows")
                    addCheckPicks();
                renderStats();
            })
                .catch((err) => {
                console.error("Safely: could not load " + path, err);
                listFailed(target);
            });
        });
    }
    const closeBtn = document.getElementById("detail-close");
    if (closeBtn) {
        closeBtn.addEventListener("click", closeDetailPanel);
    }
    const navHistory = document.getElementById("view-history");
    const navReports = document.getElementById("view-reports");
    const navSettings = document.getElementById("view-settings");
    if (navHistory) {
        navHistory.addEventListener("change", closeDetailPanel);
        navHistory.addEventListener("click", closeDetailPanel);
    }
    if (navReports) {
        navReports.addEventListener("change", closeDetailPanel);
        navReports.addEventListener("click", closeDetailPanel);
    }
    if (navSettings) {
        navSettings.addEventListener("change", closeDetailPanel);
        navSettings.addEventListener("click", closeDetailPanel);
        navSettings.addEventListener("change", () => {
            if (!settingsLoaded)
                loadSettingsData();
        });
        if (navSettings.checked && !settingsLoaded) {
            loadSettingsData();
        }
    }
    const mobileToggle = document.getElementById("mobile-nav-toggle");
    if (mobileToggle) {
        [navHistory, navReports, navSettings, document.getElementById("view-merchants")].forEach((input) => {
            if (input) {
                input.addEventListener("change", () => {
                    mobileToggle.checked = false;
                });
            }
        });
    }
    window.addEventListener("pageshow", () => {
        const settingsRadio = document.getElementById("view-settings");
        if (settingsRadio && settingsRadio.checked && !settingsLoaded) {
            loadSettingsData();
        }
    });
    const settingsLink = document.getElementById("account-settings-link");
    if (settingsLink) {
        settingsLink.addEventListener("click", () => {
            const menu = document.getElementById("account-menu");
            if (menu)
                menu.open = false;
        });
    }
    const profileEditBtn = document.getElementById("profile-edit-btn");
    if (profileEditBtn) {
        profileEditBtn.addEventListener("click", () => toggleProfileEdit(true));
    }
    const profileCancelBtn = document.getElementById("profile-cancel-btn");
    if (profileCancelBtn) {
        profileCancelBtn.addEventListener("click", () => toggleProfileEdit(false));
    }
    const profileSaveBtn = document.getElementById("profile-save-btn");
    if (profileSaveBtn) {
        profileSaveBtn.addEventListener("click", saveProfileEdit);
    }
    const nameInput = document.getElementById("settings-name-input");
    if (nameInput) {
        nameInput.addEventListener("keydown", (e) => {
            if (e.key === "Enter")
                saveProfileEdit();
            if (e.key === "Escape")
                toggleProfileEdit(false);
        });
    }
    // ============================================================
    // Delete account
    // ============================================================
    const deleteBtn = document.getElementById("delete-account-btn");
    const deleteConfirmBox = document.getElementById("delete-account-confirm");
    const deleteConfirmEmailEl = document.getElementById("delete-confirm-email");
    const deleteConfirmInput = document.getElementById("delete-confirm-input");
    const deleteConfirmBtn = document.getElementById("delete-confirm-btn");
    const deleteCancelBtn = document.getElementById("delete-cancel-btn");
    const deleteConfirmError = document.getElementById("delete-confirm-error");
    if (deleteBtn && deleteConfirmBox) {
        deleteBtn.addEventListener("click", () => {
            const emailEl = document.getElementById("settings-email");
            const accountEmail = emailEl ? emailEl.textContent : "";
            if (deleteConfirmEmailEl)
                deleteConfirmEmailEl.textContent = accountEmail;
            if (deleteConfirmInput)
                deleteConfirmInput.value = "";
            if (deleteConfirmBtn)
                deleteConfirmBtn.disabled = true;
            if (deleteConfirmError)
                deleteConfirmError.classList.add("hidden");
            deleteConfirmBox.classList.remove("hidden");
            if (deleteConfirmInput)
                deleteConfirmInput.focus();
        });
    }
    if (deleteCancelBtn && deleteConfirmBox) {
        deleteCancelBtn.addEventListener("click", () => {
            deleteConfirmBox.classList.add("hidden");
        });
    }
    if (deleteConfirmInput && deleteConfirmBtn) {
        deleteConfirmInput.addEventListener("input", () => {
            const emailEl = document.getElementById("settings-email");
            const accountEmail = emailEl ? (emailEl.textContent || "").trim().toLowerCase() : "";
            const typed = deleteConfirmInput.value.trim().toLowerCase();
            deleteConfirmBtn.disabled = !(typed && typed === accountEmail);
        });
    }
    if (deleteConfirmBtn) {
        deleteConfirmBtn.addEventListener("click", async () => {
            deleteConfirmBtn.disabled = true;
            const originalText = deleteConfirmBtn.textContent;
            deleteConfirmBtn.textContent = "Deleting...";
            try {
                const res = await fetch(API_BASE + "/me", {
                    method: "DELETE",
                    headers: window.safelyAuth.authHeader(),
                });
                if (res.status === 401) {
                    window.safelyAuth.logout();
                    return;
                }
                if (!res.ok)
                    throw new Error("Failed to delete account");
                window.safelyAuth.clearToken();
                window.location.href = "/?account_deleted=1";
            }
            catch (e) {
                if (deleteConfirmError) {
                    deleteConfirmError.textContent = "Could not delete your account. Please try again.";
                    deleteConfirmError.classList.remove("hidden");
                }
                deleteConfirmBtn.disabled = false;
                deleteConfirmBtn.textContent = originalText;
            }
        });
    }
    const googleConnectBtn = document.getElementById("google-connect-btn");
    if (googleConnectBtn) {
        wireGoogleButtonHover();
        googleConnectBtn.addEventListener("click", handleGoogleButtonClick);
    }
    // Creem product IDs: { Team, TeamYearly, Enterprise, EnterpriseYearly }.
    // A yearly ID is null until it's set up on the server.
    let productIds = {};
    async function loadProductIds() {
        try {
            const res = await fetch(API_BASE + "/billing/product-ids");
            if (!res.ok)
                return;
            productIds = await res.json();
        }
        catch (e) {
            console.error("Safely: failed to load product IDs", e);
        }
    }
    // Only "Continue" needs these, so the rest of the page doesn't wait for
    // them: the plan card loads at the same time.
    let productIdsReady = loadProductIds();
    // ============================================================
    // Plan & Billing - inline expanding section
    // ============================================================
    const planBillingToggle = document.getElementById("plan-billing-toggle");
    const planBillingExpanded = document.getElementById("plan-billing-expanded");
    const planBillingChevron = document.getElementById("plan-billing-chevron");
    const continueBtn = document.getElementById("plan-continue-btn");
    const cancelSubBtn = document.getElementById("cancel-subscription-btn");
    const cancelSubConfirm = document.getElementById("cancel-sub-confirm");
    const currentPlanBadge = document.getElementById("current-plan-badge");
    const cancelSubArea = document.getElementById("cancel-subscription-area");
    let selectedPlanName = null;
    let selectedInterval = "month";
    let realSubscriptionStatus = null;
    let realSubscriptionPlan = null;
    let realSubscriptionInterval = null;
    // Canceled for the end of the period: when the plan ends (else null).
    let realCancelAt = null;
    // The plan and billing picked right before Creem checkout, kept for the
    // Meta Pixel "Subscribe" event when the buyer comes back.
    const CHECKOUT_PICK_KEY = "safely_checkout_pick";
    // What each paid plan costs (USD), the same prices the plan picker
    // shows. Null for a plan or billing this list does not know.
    const PLAN_PRICES_USD = {
        Team: { month: 200, year: 1440 },
        Enterprise: { month: 500, year: 3600 },
    };
    function planPriceUsd(plan, interval) {
        const prices = PLAN_PRICES_USD[plan];
        if (!prices)
            return null;
        return prices[interval === "year" ? "year" : "month"] ?? null;
    }
    const intervalNote = document.getElementById("plan-interval-note");
    function productIdFor(plan, interval) {
        return productIds[interval === "year" ? plan + "Yearly" : plan] || null;
    }
    function planLabel(plan, interval) {
        const name = plan === "Enterprise" ? t("dash.plan.enterprise", "Enterprise") : t("dash.plan.team", "Team");
        if (!interval)
            return name;
        return interval === "year"
            ? name + " · " + t("dash.plan.yearly", "Yearly")
            : name + " · " + t("dash.plan.monthly", "Monthly");
    }
    // Ticks the plan the user is on - only while its billing (monthly or
    // yearly) is the one shown - or the plan they just picked.
    function renderChecks() {
        document.querySelectorAll(".plan-option").forEach((opt) => {
            const check = opt.querySelector(".plan-check");
            if (!check)
                return;
            const plan = opt.dataset.plan;
            const on = selectedPlanName
                ? plan === selectedPlanName
                : plan === realSubscriptionPlan && selectedInterval === realSubscriptionInterval;
            check.classList.toggle("hidden", !on);
        });
    }
    // The line under the plans when moving between monthly and yearly.
    function renderIntervalNote() {
        if (!intervalNote)
            return;
        let text = "";
        if (realSubscriptionPlan && realSubscriptionInterval === "month" && selectedInterval === "year") {
            text = t("dash.plan.note_to_yearly", "Your yearly plan starts as soon as you pay, and your monthly plan ends automatically. The rest of the current month isn't refunded.");
        }
        else if (realSubscriptionPlan && realSubscriptionInterval === "year" && selectedInterval === "month") {
            text = t("dash.plan.note_to_monthly", "To move a yearly plan to monthly billing, email help@safely.sh.");
        }
        intervalNote.textContent = text;
        intervalNote.classList.toggle("hidden", !text);
    }
    // Monthly / Yearly switch: swaps the prices and clears the pick.
    function setBillingInterval(interval) {
        selectedInterval = interval;
        selectedPlanName = null;
        if (continueBtn)
            continueBtn.disabled = true;
        document.querySelectorAll(".billing-interval-btn").forEach((btn) => {
            const on = btn.dataset.interval === interval;
            btn.classList.toggle("bg-surface3", on);
            btn.classList.toggle("text-ink", on);
            btn.classList.toggle("text-muted", !on);
        });
        document.querySelectorAll(".plan-desc").forEach((el) => {
            const key = interval === "year" ? el.dataset.i18nYear : el.dataset.i18nMonth;
            const fallback = (interval === "year" ? el.dataset.textYear : el.dataset.textMonth) || "";
            if (key)
                el.setAttribute("data-i18n", key);
            el.textContent = key ? t(key, fallback) : fallback;
        });
        renderChecks();
        renderIntervalNote();
    }
    document.querySelectorAll(".billing-interval-btn").forEach((btn) => {
        btn.addEventListener("click", () => setBillingInterval(btn.dataset.interval));
    });
    setBillingInterval("month");
    function togglePlanSection(show) {
        if (!planBillingExpanded)
            return;
        planBillingExpanded.style.maxHeight = show ? "600px" : "0";
        if (planBillingChevron) {
            planBillingChevron.style.transform = show ? "rotate(180deg)" : "";
        }
    }
    if (planBillingToggle) {
        planBillingToggle.addEventListener("click", () => {
            const isCurrentlyOpen = planBillingExpanded.style.maxHeight &&
                planBillingExpanded.style.maxHeight !== "0px" &&
                planBillingExpanded.style.maxHeight !== "0";
            togglePlanSection(!isCurrentlyOpen);
        });
    }
    // "2026-11-01" or a full timestamp -> "Nov 1". Built from the date
    // parts, so a UTC date never shows as the day before in local time.
    function formatShortDate(value) {
        if (!value)
            return "";
        const p = value.slice(0, 10).split("-").map((n) => parseInt(n, 10));
        if (p.length !== 3 || p.some((n) => isNaN(n)))
            return "";
        return new Date(p[0], p[1] - 1, p[2]).toLocaleDateString("en-US", {
            month: "short",
            day: "numeric",
            year: "numeric",
        });
    }
    // The bar under the plan name: "37 of 5 scans used · resets Nov 1".
    function renderUsage(usage) {
        const box = document.getElementById("current-plan-usage");
        const bar = document.getElementById("current-plan-usage-bar");
        const text = document.getElementById("current-plan-usage-text");
        if (!box || !bar || !text)
            return;
        if (!usage) {
            box.classList.add("hidden");
            return;
        }
        const resets = formatShortDate(usage.resets_on);
        if (usage.limit === null) {
            bar.style.width = "100%";
            text.textContent = t("dash.settings.usage_unlimited", "{used} scans this month · unlimited").replace("{used}", String(usage.used));
        }
        else {
            const pct = usage.limit > 0 ? Math.min(100, (usage.used / usage.limit) * 100) : 100;
            bar.style.width = pct + "%";
            bar.classList.toggle("bg-coral", pct >= 100);
            bar.classList.toggle("bg-brand", pct < 100);
            let line = t("dash.settings.usage_text", "{used} of {limit} scans used")
                .replace("{used}", String(usage.used))
                .replace("{limit}", String(usage.limit));
            if (resets)
                line += " · " + t("dash.settings.resets_on", "resets") + " " + resets;
            text.textContent = line;
        }
        box.classList.remove("hidden");
    }
    // Shows either the active paid plan, or the Free plan (everyone
    // without an active paid plan is on Free: 5 scans a month).
    function renderPlan(planName, interval, periodEnd, scheduledPlan, cancelAt = null) {
        const isPaid = !!planName;
        const nameEl = document.getElementById("current-plan-name");
        const priceEl = document.getElementById("current-plan-price");
        if (isPaid) {
            if (nameEl)
                nameEl.textContent = planLabel(planName, interval);
            if (priceEl) {
                const renews = formatShortDate(periodEnd);
                const ends = formatShortDate(cancelAt);
                let line = ends
                    ? t("dash.settings.ends_on", "Ends on") + " " + ends
                    : renews
                        ? t("dash.settings.renews_at", "Renews at") + " " + renews
                        : "";
                // A downgrade waiting for the renewal (e.g. Enterprise -> Team).
                if (scheduledPlan && scheduledPlan !== planName) {
                    line +=
                        (line ? " · " : "") +
                            t("dash.settings.then_switches_to", "then switches to") +
                            " " +
                            planLabel(scheduledPlan, interval);
                }
                priceEl.textContent = line;
            }
            if (currentPlanBadge) {
                currentPlanBadge.classList.remove("hidden");
                currentPlanBadge.textContent = t("dash.settings.active_badge", "Active");
            }
        }
        else {
            if (nameEl)
                nameEl.textContent = t("dash.settings.free_plan", "Free plan");
            if (priceEl)
                priceEl.textContent = t("dash.settings.free_desc", "5 free scans every month");
            if (currentPlanBadge)
                currentPlanBadge.classList.add("hidden");
        }
        // Ending plan: "Keep my plan" instead of "Cancel subscription".
        const ending = isPaid && !!cancelAt;
        if (cancelSubArea)
            cancelSubArea.classList.toggle("hidden", !isPaid || ending);
        // "Manage card": only for someone who pays for their own plan.
        const manageCardArea = document.getElementById("manage-card-area");
        if (manageCardArea)
            manageCardArea.classList.toggle("hidden", !isPaid);
        const resumeArea = document.getElementById("resume-subscription-area");
        if (resumeArea)
            resumeArea.classList.toggle("hidden", !ending);
        const resumeText = document.getElementById("resume-subscription-text");
        if (resumeText && ending) {
            resumeText.textContent = t("dash.settings.ending_text", "Your plan is canceled. It stays active until {date}, then your account moves to the Free plan.").replace("{date}", formatShortDate(cancelAt));
        }
        // Open the switch on the billing the user already has.
        setBillingInterval(isPaid && interval === "year" ? "year" : "month");
    }
    // "Team" + "Shared by owner@company.com": the plan a team member uses.
    function renderSharedPlan(shared) {
        const nameEl = document.getElementById("current-plan-name");
        const priceEl = document.getElementById("current-plan-price");
        if (nameEl)
            nameEl.textContent = planLabel(shared.plan, null);
        if (priceEl) {
            let line = t("dash.team.shared_by", "Shared by {email}").replace("{email}", shared.owner_email);
            // The owner canceled it: it still works until this day.
            if (shared.cancel_at) {
                line += " · " + t("dash.settings.ends_on", "Ends on") + " " + formatShortDate(shared.cancel_at);
            }
            priceEl.textContent = line;
        }
        if (currentPlanBadge) {
            currentPlanBadge.classList.remove("hidden");
            currentPlanBadge.textContent = t("dash.settings.active_badge", "Active");
        }
    }
    async function loadRealSubscriptionStatus() {
        try {
            const res = await fetch(API_BASE + "/billing/subscription-status", {
                headers: window.safelyAuth.authHeader(),
            });
            if (!res.ok)
                return;
            const data = await res.json();
            realSubscriptionStatus = data.status;
            realSubscriptionPlan = data.status === "active" ? data.plan_name : null;
            realCancelAt = realSubscriptionPlan ? data.cancel_at || null : null;
            realSubscriptionInterval = realSubscriptionPlan
                ? data.billing_interval === "year"
                    ? "year"
                    : "month"
                : null;
            renderPlan(realSubscriptionPlan, realSubscriptionInterval, data.current_period_end, realSubscriptionPlan ? data.scheduled_plan_name || null : null, realCancelAt);
            renderUsage(data.usage || null);
            // A team member without their own plan uses the team owner's plan.
            if (!realSubscriptionPlan && data.shared_plan)
                renderSharedPlan(data.shared_plan);
        }
        catch (e) {
            console.error("Safely: failed to load subscription status", e);
        }
    }
    loadRealSubscriptionStatus();
    // The Team card (team.ts) calls this after leaving a team, so the
    // plan shown here changes at once, without a refresh.
    window.safelyReloadPlan = loadRealSubscriptionStatus;
    const billingParams = new URLSearchParams(window.location.search);
    if (billingParams.get("manage_billing") === "1") {
        document.getElementById("view-settings").checked = true;
        if (!settingsLoaded)
            loadSettingsData();
        togglePlanSection(true);
        // Settings has its own address now, so a refresh stays on it.
        history.replaceState(null, "", dashboardAddressFor("view-settings"));
    }
    // Detect a successful checkout redirect, show a friendly
    // confirmation, then clean Creem's appended parameters out of the
    // URL bar - purely cosmetic, nothing here is trusted for security.
    const checkoutParams = new URLSearchParams(window.location.search);
    if (checkoutParams.get("checkout") === "success") {
        history.replaceState(null, "", window.location.pathname);
        loadRealSubscriptionStatus().then(() => {
            showToast(t("dash.toast.sub_active", "Welcome! Your subscription is now active."));
            trackPurchase();
        });
    }
    document.querySelectorAll(".plan-option").forEach((opt) => {
        opt.addEventListener("click", () => {
            selectedPlanName = opt.dataset.plan;
            renderChecks();
            if (continueBtn)
                continueBtn.disabled = false;
        });
    });
    // Tells the Meta Pixel about a paid plan bought through checkout.
    // The plan comes from the subscription status, or - if Creem's
    // confirmation has not reached Safely yet - from the plan picked just
    // before checkout. Sent once: the "checkout=success" mark is removed
    // from the address and the saved pick is cleared.
    // Only "Subscribe" is sent from here. The "Purchase" (with the real
    // amount paid) is sent by the server from Creem's webhook (backend
    // meta_capi.rs). Creem does not put the order id in the address after a
    // subscription checkout, so a Purchase here could not be matched to the
    // server's one and Meta would count every payment twice.
    function trackPurchase() {
        let plan = realSubscriptionPlan;
        let interval = realSubscriptionInterval;
        try {
            const picked = sessionStorage.getItem(CHECKOUT_PICK_KEY);
            sessionStorage.removeItem(CHECKOUT_PICK_KEY);
            if (!plan && picked) {
                const parsed = JSON.parse(picked);
                plan = parsed.plan || null;
                interval = parsed.interval || null;
            }
        }
        catch (e) {
            // Storage blocked: only the subscription status is used.
        }
        const value = plan ? planPriceUsd(plan, interval) : null;
        const fbq = window.fbq;
        if (value === null || typeof fbq !== "function")
            return;
        fbq("track", "Subscribe", { value, currency: "USD" });
    }
    async function startCheckout(productId) {
        const res = await fetch(API_BASE + "/billing/checkout", {
            method: "POST",
            headers: Object.assign({ "Content-Type": "application/json" }, window.safelyAuth.authHeader()),
            body: JSON.stringify({ product_id: productId }),
        });
        if (res.status === 401) {
            window.safelyAuth.logout();
            return;
        }
        if (!res.ok)
            throw new Error("Checkout creation failed");
        const data = await res.json();
        window.location.href = data.checkout_url;
    }
    if (continueBtn) {
        continueBtn.addEventListener("click", async () => {
            if (!selectedPlanName)
                return;
            const plan = selectedPlanName;
            const interval = selectedInterval;
            const label = planLabel(plan, interval);
            await productIdsReady;
            if (!Object.keys(productIds).length) {
                // The first try failed (network): try once more.
                productIdsReady = loadProductIds();
                await productIdsReady;
            }
            const productId = productIdFor(plan, interval);
            if (!productId) {
                showToast(label + " " + t("dash.toast.not_available", "isn't available yet - check back soon."));
                return;
            }
            const isActive = realSubscriptionStatus === "active" && !!realSubscriptionPlan;
            if (isActive && realSubscriptionPlan === plan && realSubscriptionInterval === interval) {
                showToast(t("dash.toast.already_subscribed", "You're already subscribed to") + " " + label + ".");
                return;
            }
            if (isActive && realSubscriptionInterval === "year" && interval === "month") {
                showToast(t("dash.plan.note_to_monthly", "To move a yearly plan to monthly billing, email help@safely.sh."));
                return;
            }
            const originalText = continueBtn.textContent;
            continueBtn.disabled = true;
            // Same billing (monthly -> monthly, yearly -> yearly): change the
            // plan in place. Monthly -> yearly, or no plan yet: checkout.
            if (isActive && realSubscriptionInterval === interval) {
                continueBtn.textContent = t("dash.common.updating", "Updating...");
                try {
                    const res = await fetch(API_BASE + "/billing/change-plan", {
                        method: "POST",
                        headers: Object.assign({ "Content-Type": "application/json" }, window.safelyAuth.authHeader()),
                        body: JSON.stringify({ product_id: productId }),
                    });
                    if (res.status === 401) {
                        window.safelyAuth.logout();
                        return;
                    }
                    if (res.status === 409) {
                        // The plan is set to end: keep it first, then change it.
                        showToast(t("dash.toast.plan_ending_keep_first", "Your plan is set to end. Choose Keep my plan first, then change it."));
                        return;
                    }
                    if (!res.ok)
                        throw new Error("Plan change failed");
                    const data = await res.json();
                    if (data.applied === "immediately") {
                        showToast(t("dash.toast.upgraded", "You've been upgraded to") + " " + label + ".");
                    }
                    else {
                        showToast(t("dash.toast.switch_at_period_end", "You'll switch to") + " " + label + " " + t("dash.toast.when_period_ends", "when your current period ends."));
                    }
                    await loadRealSubscriptionStatus();
                    togglePlanSection(false);
                }
                catch (e) {
                    showToast(t("dash.toast.plan_update_failed", "Couldn't update your plan. Please try again."));
                }
                finally {
                    continueBtn.disabled = false;
                    continueBtn.textContent = originalText;
                }
                return;
            }
            continueBtn.textContent = t("dash.common.redirecting", "Redirecting...");
            try {
                // Remembered for the Meta Pixel "Subscribe" event after checkout.
                try {
                    sessionStorage.setItem(CHECKOUT_PICK_KEY, JSON.stringify({ plan, interval }));
                }
                catch (e) {
                    // Storage blocked: the subscription status is used instead.
                }
                await startCheckout(productId);
            }
            catch (e) {
                console.error("Safely: failed to start checkout", e);
                showToast(t("dash.toast.checkout_failed", "Couldn't start checkout. Please try again."));
                continueBtn.disabled = false;
                continueBtn.textContent = originalText;
            }
        });
    }
    function toggleCancelConfirm(show) {
        if (!cancelSubConfirm)
            return;
        cancelSubConfirm.style.maxHeight = show ? "200px" : "0";
    }
    if (cancelSubBtn) {
        cancelSubBtn.addEventListener("click", () => {
            const isActive = realSubscriptionStatus === "active";
            if (!isActive) {
                showToast(t("dash.toast.no_sub_to_cancel", "You don't have an active subscription to cancel."));
                return;
            }
            toggleCancelConfirm(true);
        });
    }
    const cancelSubConfirmNo = document.getElementById("cancel-sub-confirm-no");
    if (cancelSubConfirmNo) {
        cancelSubConfirmNo.addEventListener("click", () => toggleCancelConfirm(false));
    }
    const cancelSubConfirmYes = document.getElementById("cancel-sub-confirm-yes");
    if (cancelSubConfirmYes) {
        cancelSubConfirmYes.addEventListener("click", async () => {
            const originalText = cancelSubConfirmYes.textContent;
            cancelSubConfirmYes.disabled = true;
            cancelSubConfirmYes.textContent = t("dash.common.canceling", "Canceling...");
            try {
                const res = await fetch(API_BASE + "/billing/cancel-subscription", {
                    method: "POST",
                    headers: window.safelyAuth.authHeader(),
                });
                if (res.status === 401) {
                    window.safelyAuth.logout();
                    return;
                }
                if (!res.ok)
                    throw new Error("Cancel failed");
                // The plan stays active until the end of the paid period; the
                // card now says when it ends, with "Keep my plan".
                const done = await res.json().catch(() => ({}));
                await loadRealSubscriptionStatus();
                toggleCancelConfirm(false);
                togglePlanSection(false);
                const ends = formatShortDate(done && done.cancel_at ? done.cancel_at : realCancelAt);
                showToast(ends
                    ? t("dash.toast.sub_canceled_until", "Your plan is canceled. It stays active until {date}.").replace("{date}", ends)
                    : t("dash.toast.sub_canceled", "Your subscription has been canceled."));
            }
            catch (e) {
                showToast(t("dash.toast.cancel_failed", "Couldn't cancel your subscription. Please try again."));
                cancelSubConfirmYes.disabled = false;
                cancelSubConfirmYes.textContent = originalText;
            }
        });
    }
    // "Keep my plan": undoes a cancellation that has not happened yet.
    const resumeBtn = document.getElementById("resume-subscription-btn");
    if (resumeBtn) {
        resumeBtn.addEventListener("click", async () => {
            const originalText = resumeBtn.textContent;
            resumeBtn.disabled = true;
            resumeBtn.textContent = t("dash.common.updating", "Updating...");
            try {
                const res = await fetch(API_BASE + "/billing/resume-subscription", {
                    method: "POST",
                    headers: window.safelyAuth.authHeader(),
                });
                if (res.status === 401) {
                    window.safelyAuth.logout();
                    return;
                }
                if (!res.ok)
                    throw new Error("Resume failed");
                await loadRealSubscriptionStatus();
                showToast(t("dash.toast.plan_kept", "Your plan will keep going. Nothing changes."));
            }
            catch (e) {
                showToast(t("dash.toast.plan_keep_failed", "Couldn't keep your plan. Please try again."));
            }
            finally {
                resumeBtn.disabled = false;
                resumeBtn.textContent = originalText;
            }
        });
    }
    // "Manage card": opens Creem's page for the card that pays for the plan
    // and the extra seats (the server asks Creem for the link).
    const manageCardBtn = document.getElementById("manage-card-btn");
    if (manageCardBtn) {
        manageCardBtn.addEventListener("click", async () => {
            manageCardBtn.disabled = true;
            try {
                const res = await fetch(API_BASE + "/billing/manage-card", {
                    method: "POST",
                    headers: window.safelyAuth.authHeader(),
                });
                if (res.status === 401) {
                    window.safelyAuth.logout();
                    return;
                }
                const data = await res.json().catch(() => ({}));
                if (!res.ok || !data.url)
                    throw new Error("No card page");
                window.location.href = data.url;
            }
            catch (e) {
                showToast(t("dash.toast.manage_card_failed", "Couldn't open the card page. Please try again."));
                manageCardBtn.disabled = false;
            }
        });
    }
    // ============================================================
    // Terms & Privacy modal
    // ============================================================
    const termsBtn = document.getElementById("terms-privacy-btn");
    const termsModal = document.getElementById("terms-privacy-modal");
    const termsClose = document.getElementById("terms-privacy-close");
    const termsBackdrop = document.getElementById("terms-privacy-backdrop");
    function toggleTermsModal(show) {
        if (!termsModal)
            return;
        termsModal.classList.toggle("hidden", !show);
        termsModal.classList.toggle("flex", show);
    }
    if (termsBtn)
        termsBtn.addEventListener("click", () => toggleTermsModal(true));
    if (termsClose)
        termsClose.addEventListener("click", () => toggleTermsModal(false));
    if (termsBackdrop)
        termsBackdrop.addEventListener("click", () => toggleTermsModal(false));
    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape")
            toggleTermsModal(false);
    });
    const avatarInput = document.getElementById("settings-avatar-input");
    if (avatarInput) {
        avatarInput.addEventListener("change", (e) => {
            const target = e.target;
            const file = target.files && target.files[0];
            if (file)
                uploadAvatar(file);
        });
    }
    const searchBox = document.getElementById("search-box");
    if (searchBox) {
        searchBox.addEventListener("input", (e) => {
            const target = e.target;
            const q = target.value.trim().toLowerCase();
            document.querySelectorAll("#history-rows tr").forEach((tr) => {
                const haystack = tr.getAttribute("data-search") || "";
                tr.setAttribute("data-search-hidden", q && haystack.indexOf(q) === -1 ? "true" : "false");
            });
        });
    }
    document.addEventListener("click", (e) => {
        const menu = document.getElementById("account-menu");
        if (menu && menu.open && !menu.contains(e.target)) {
            menu.open = false;
        }
    });
});
