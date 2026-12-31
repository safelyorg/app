let settingsLoaded = false;
// The /me request already on its way. Opening Settings and "pageshow" can
// both ask at once; this makes the second one wait for the first instead
// of loading everything twice.
let settingsLoading: Promise<void> | null = null;

// One /me answer for the whole page: Settings and the menu choice
// (checks_for) both read it. Saving the choice updates it.
let meAnswer: Promise<{ status: number; data: any }> | null = null;

function fetchMe(): Promise<{ status: number; data: any }> {
  if (!meAnswer) {
    meAnswer = fetch(API_BASE + "/me", {
      headers: (window as any).safelyAuth.authHeader(),
    })
      .then(async (res) => ({ status: res.status, data: res.ok ? await res.json() : null }))
      .catch((e) => {
        meAnswer = null;
        throw e;
      });
  }
  return meAnswer;
}

async function loadSettingsData(): Promise<void> {
  if (settingsLoaded) return;
  if (settingsLoading) return settingsLoading;
  settingsLoading = fetchSettingsData();
  try {
    await settingsLoading;
  } finally {
    settingsLoading = null;
  }
}

async function fetchSettingsData(): Promise<void> {
  const loading = document.getElementById("settings-loading");
  const body = document.getElementById("settings-body");
  if (!loading || !body) return;

  // The Team card (team.ts) loads at the same time as /me, not after it.
  // The History dropdown already loaded its list (team_history.ts).
  loadTeam(false);

  try {
    const me = await fetchMe();
    if (me.status === 401) {
      (window as any).safelyAuth.logout();
      return;
    }
    if (!me.data) {
      meAnswer = null;
      loading.textContent = t("dash.settings.load_failed", "Could not load account settings.");
      return;
    }

    const data = me.data;
    applyChecksFor(data);
    (document.getElementById("settings-email") as HTMLElement).textContent =
      data.email || t("dash.common.unknown", "Unknown");
    (document.getElementById("settings-name") as HTMLElement).textContent =
      data.name || t("dash.settings.default_user", "User");
    updateSidebarUserName(data.name);
    updateAvatar(data.has_avatar);
    (document.getElementById("settings-signin-method") as HTMLElement).textContent =
      data.signed_in_with === "google"
        ? "Google"
        : t("dash.settings.email_magic_link", "Email magic link");
    setGoogleButtonState(data.google_linked);
    (document.getElementById("settings-created") as HTMLElement).textContent = formatDate(
      data.created_at,
    );
    (document.getElementById("settings-last-login") as HTMLElement).textContent = data.last_login_at
      ? formatDate(data.last_login_at)
      : t("dash.common.unknown", "Unknown");

    loading.classList.add("hidden");
    body.classList.remove("hidden");
    settingsLoaded = true;
  } catch (e) {
    console.error("Safely: failed to load settings", e);
    loading.textContent = "Could not load account settings.";
  }
}

function toggleProfileEdit(showEdit: boolean): void {
  const editBtn = document.getElementById("profile-edit-btn");
  const actions = document.getElementById("profile-edit-actions");
  const nameDisplay = document.getElementById("settings-name");
  const nameInput = document.getElementById("settings-name-input") as HTMLInputElement | null;
  const avatarOverlay = document.getElementById("avatar-edit-overlay");
  const errorEl = document.getElementById("settings-name-error");

  if (!editBtn || !actions || !nameDisplay || !nameInput) return;

  if (showEdit) {
    nameInput.value = nameDisplay.textContent === "User" ? "" : (nameDisplay.textContent || "");
    editBtn.classList.add("hidden");
    actions.classList.remove("hidden");
    actions.classList.add("flex");
    nameDisplay.classList.add("hidden");
    nameInput.classList.remove("hidden");
    if (avatarOverlay) {
      avatarOverlay.classList.remove("hidden");
      avatarOverlay.classList.add("flex");
    }
    if (errorEl) errorEl.classList.add("hidden");
    nameInput.focus();
  } else {
    editBtn.classList.remove("hidden");
    actions.classList.add("hidden");
    actions.classList.remove("flex");
    nameDisplay.classList.remove("hidden");
    nameInput.classList.add("hidden");
    if (avatarOverlay) {
      avatarOverlay.classList.add("hidden");
      avatarOverlay.classList.remove("flex");
    }
  }
}

async function saveProfileEdit(): Promise<void> {
  const input = document.getElementById("settings-name-input") as HTMLInputElement;
  const errorEl = document.getElementById("settings-name-error") as HTMLElement;
  const saveBtn = document.getElementById("profile-save-btn") as HTMLButtonElement;
  const newName = input.value.trim();
  const currentName = (document.getElementById("settings-name") as HTMLElement).textContent;

  errorEl.classList.add("hidden");

  if (!newName) {
    errorEl.textContent = t("dash.settings.name_empty_error", "Name cannot be empty.");
    errorEl.classList.remove("hidden");
    return;
  }
  if (newName === currentName) {
    toggleProfileEdit(false);
    return;
  }

  const originalText = saveBtn.textContent;
  saveBtn.disabled = true;
  saveBtn.textContent = t("dash.common.saving", "Saving...");

  try {
    const res = await fetch(API_BASE + "/me", {
      method: "PATCH",
      headers: Object.assign(
        { "Content-Type": "application/json" },
        (window as any).safelyAuth.authHeader(),
      ),
      body: JSON.stringify({ name: newName }),
    });
    if (res.status === 401) {
      (window as any).safelyAuth.logout();
      return;
    }
    if (!res.ok) {
      const errBody = await res.text();
      throw new Error(errBody || "Request failed");
    }
    (document.getElementById("settings-name") as HTMLElement).textContent = newName;
    updateSidebarUserName(newName);
    toggleProfileEdit(false);
  } catch (e) {
    errorEl.textContent = t("dash.common.save_failed", "Could not save. Please try again.");
    errorEl.classList.remove("hidden");
  } finally {
    saveBtn.disabled = false;
    saveBtn.textContent = originalText;
  }
}

function setGoogleButtonState(connected: boolean): void {
  const btn = document.getElementById("google-connect-btn") as HTMLButtonElement | null;
  if (!btn) return;

  btn.dataset.connected = connected ? "true" : "false";
  btn.disabled = false;

  if (connected) {
    btn.textContent = t("dash.settings.connected", "Connected");
    btn.classList.remove("hover:bg-surface3");
  } else {
    btn.textContent = t("dash.settings.connect", "Connect");
    btn.classList.add("hover:bg-surface3");
    btn.classList.remove("border-coral", "text-coral");
  }
}

function wireGoogleButtonHover(): void {
  const btn = document.getElementById("google-connect-btn") as HTMLElement | null;
  if (!btn) return;

  btn.addEventListener("mouseenter", () => {
    if (btn.dataset.connected === "true") {
      btn.textContent = t("dash.settings.disconnect", "Disconnect");
      btn.classList.add("border-coral", "text-coral");
    }
  });
  btn.addEventListener("mouseleave", () => {
    if (btn.dataset.connected === "true") {
      btn.textContent = t("dash.settings.connected", "Connected");
      btn.classList.remove("border-coral", "text-coral");
    }
  });
}

async function handleGoogleButtonClick(): Promise<void> {
  const btn = document.getElementById("google-connect-btn") as HTMLButtonElement | null;
  if (!btn) return;

  if (btn.dataset.connected === "true") {
    btn.disabled = true;
    try {
      const res = await fetch(API_BASE + "/me/google/disconnect", {
        method: "POST",
        headers: (window as any).safelyAuth.authHeader(),
      });
      if (res.status === 401) {
        (window as any).safelyAuth.logout();
        return;
      }
      if (!res.ok) throw new Error("Failed to disconnect");

      setGoogleButtonState(false);
      const signinMethodEl = document.getElementById("settings-signin-method");
      if (signinMethodEl) signinMethodEl.textContent = t("dash.settings.email_magic_link", "Email magic link");
      const statusEl = document.getElementById("google-status-message");
      if (statusEl) {
        statusEl.textContent = t(
          "dash.settings.google_disconnected",
          "Google disconnected. You can sign in using your email magic link.",
        );
        statusEl.classList.remove("hidden");
      }
    } catch (e) {
      alert(t("dash.settings.google_disconnect_failed", "Could not disconnect Google. Please try again."));
      btn.disabled = false;
    }
  } else {
    const token = (window as any).safelyAuth.getToken();
    window.location.href = API_BASE + "/auth/google/connect?session=" + encodeURIComponent(token);
  }
}

function checkGoogleConnectResult(): void {
  const params = new URLSearchParams(window.location.search);
  const error = params.get("error");
  const connected = params.get("google_connected");

  if (error === "google_already_linked") {
    alert(t("dash.settings.google_already_linked", "That Google account is already connected to a different Safely account."));
  } else if (error === "google_email_mismatch") {
    alert(
      t(
        "dash.settings.google_email_mismatch",
        "That Google account uses a different email address than your Safely account. Please connect a Google account that uses the same email address.",
      ),
    );
  } else if (error === "session_expired") {
    alert(t("dash.settings.session_expired", "Your session expired - please log in again and retry connecting Google."));
  } else if (connected === "1") {
    // Nothing to alert here - the Settings fetch that already ran (or
    // will run) picks up the new state naturally via google_linked.
  }

  if (error || connected) {
    const url = new URL(window.location.href);
    url.searchParams.delete("error");
    url.searchParams.delete("google_connected");
    history.replaceState(null, "", url.pathname + url.hash);
  }
}

// ── Appearance: Light (default) or Dark ──
// The choice is saved in this browser (localStorage) and applied
// before the page draws, by the small script at the top of index.html.
const THEME_KEY = "safely_theme";

function currentTheme(): "light" | "dark" {
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

function showThemeChoice(): void {
  const theme = currentTheme();
  document.querySelectorAll<HTMLElement>(".theme-btn").forEach((btn) => {
    const on = btn.dataset.themeChoice === theme;
    btn.classList.toggle("is-active", on);
    btn.classList.toggle("text-ink", on);
    btn.classList.toggle("text-muted", !on);
    btn.setAttribute("aria-pressed", on ? "true" : "false");
  });
}

function setTheme(theme: "light" | "dark"): void {
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch (e) {
    // Saving can fail in a private window; the page still switches.
  }
  showThemeChoice();
}

function initThemeSwitch(): void {
  document.querySelectorAll<HTMLElement>(".theme-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      setTheme(btn.dataset.themeChoice === "dark" ? "dark" : "light");
    });
  });
  showThemeChoice();
}

// ------------------------------------------------------------------
// What the account checks: "suppliers" (Vendors, Watched suppliers) or
// "merchants" (Merchants). Chosen once in Settings. Until then a bar on
// top and a menu item ask for it. Team members follow the owner;
// Safely's admins see both. The CSS in index.html reads
// body[data-checks-for]: suppliers | merchants | both | none.
// ------------------------------------------------------------------

// The pages each state hides from the menu.
const HIDDEN_PAGES: Record<string, string[]> = {
  suppliers: ["view-merchants"],
  merchants: ["view-vendors", "view-watch"],
  none: ["view-vendors", "view-watch", "view-merchants"],
  both: [],
};

function checksForState(data: any): string {
  if (data && data.sees_both) return "both";
  if (data && (data.checks_for === "suppliers" || data.checks_for === "merchants")) {
    return data.checks_for;
  }
  return "none";
}

// The review form's examples follow the setup: a merchant account
// (a bank) checks merchants, everyone else checks suppliers.
function setReviewPlaceholders(): void {
  const merchants = document.body.dataset.checksFor === "merchants";
  const body = document.getElementById("review-body") as HTMLTextAreaElement | null;
  if (body) {
    body.placeholder = merchants
      ? t("dash.review.body_placeholder_merchant", "How did Safely help you check a merchant?")
      : t("dash.review.body_placeholder", "How did Safely help you check a supplier?");
  }
  const desc = document.getElementById("review-desc");
  if (desc) {
    desc.textContent = merchants
      ? t(
          "dash.review.desc_merchant",
          "Tell other banks and payment companies how Safely helped you. Approved reviews are shown on safely.sh.",
        )
      : t("dash.review.desc", "Tell other buyers how Safely helped you. Approved reviews are shown on safely.sh.");
  }
  const role = document.getElementById("review-role") as HTMLInputElement | null;
  if (role) {
    role.placeholder = merchants
      ? t("dash.review.role_placeholder_merchant", "e.g. Risk team · New York")
      : t("dash.review.role_placeholder", "e.g. Buyer · São Paulo");
  }
}
window.addEventListener("safely-i18n-ready", setReviewPlaceholders);

function applyChecksFor(data: any): void {
  const state = checksForState(data);
  document.body.dataset.checksFor = state;
  setReviewPlaceholders();

  // A hidden page that is open (for example /vendors after choosing
  // merchants) goes back to Home.
  const open = (HIDDEN_PAGES[state] || []).find((id) => {
    const radio = document.getElementById(id) as HTMLInputElement | null;
    return radio && radio.checked;
  });
  if (open) {
    const home = document.getElementById("view-home") as HTMLInputElement | null;
    if (home) {
      home.checked = true;
      home.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }

  const fromTeam = !!(data && data.checks_for_from_team);
  document.querySelectorAll<HTMLButtonElement>(".checks-option").forEach((btn) => {
    btn.setAttribute("aria-pressed", String(btn.dataset.choice === (data && data.checks_for)));
    btn.disabled = fromTeam;
    btn.classList.toggle("opacity-60", fromTeam);
    btn.classList.toggle("cursor-not-allowed", fromTeam);
  });
  const note = document.getElementById("checks-for-note");
  if (note) {
    note.textContent = fromTeam
      ? t("dash.settings.checks_from_team", "Your team owner chooses this.")
      : "";
    note.classList.toggle("hidden", !fromTeam);
  }
}

async function saveChecksFor(choice: string): Promise<void> {
  try {
    const res = await fetch(API_BASE + "/me/checks-for", {
      method: "PATCH",
      headers: {
        ...(window as any).safelyAuth.authHeader(),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ checks_for: choice }),
    });
    if (res.status === 401) {
      (window as any).safelyAuth.logout();
      return;
    }
    if (!res.ok) {
      showToast(t("dash.settings.checks_save_failed", "Could not save your choice. Try again."));
      return;
    }
    const me = meAnswer ? await meAnswer : null;
    const data = { ...((me && me.data) || {}), checks_for: choice };
    meAnswer = Promise.resolve({ status: 200, data });
    applyChecksFor(data);
    showToast(t("dash.settings.checks_saved", "Saved. The menu now shows your tools."));
  } catch (e) {
    console.error("Safely: failed to save the choice", e);
    showToast(t("dash.settings.checks_save_failed", "Could not save your choice. Try again."));
  }
}

// Called once when the dashboard opens (init.ts): sets the menu and
// wires the two choice buttons in Settings.
function initChecksFor(): void {
  document.querySelectorAll<HTMLButtonElement>(".checks-option").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (btn.disabled || !btn.dataset.choice) return;
      saveChecksFor(btn.dataset.choice);
    });
  });
  fetchMe()
    .then((me) => {
      if (me.data) applyChecksFor(me.data);
    })
    .catch((e) => console.error("Safely: failed to load the account", e));
}
