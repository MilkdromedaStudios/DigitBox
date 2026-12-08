import { useEffect, useMemo, useState } from "react";
import {
  loadCloudProfile,
  uploadCloudAvatar,
  deleteCloudAvatar,
  changeCloudPassword,
  deleteCloudAccount,
} from "../lib/account";
import {
  loadBillingStatus,
  startBillingCheckout,
  openBillingPortal,
  redeemVipCode,
} from "../lib/billing";
import {
  DEFAULT_PROFILE_PREFS,
  THEME_PRESETS,
  readProfilePrefsFromCookie,
  saveProfilePrefsToCookie,
  sanitizeProfilePrefs,
} from "../lib/profilePreferences";

const FOUR_MB = 4 * 1024 * 1024;

function formatBillingDate(value) {
  const timestamp = Number(value || 0);
  if (!timestamp) return "";
  try {
    return new Intl.DateTimeFormat(undefined, { year: "numeric", month: "short", day: "numeric" }).format(new Date(timestamp));
  } catch (_) {
    return "";
  }
}

export default function ProfilePage() {
  const [prefs, setPrefs] = useState(DEFAULT_PROFILE_PREFS);
  const [account, setAccount] = useState(null);
  const [billing, setBilling] = useState(null);
  const [billingBusy, setBillingBusy] = useState("");
  const [billingError, setBillingError] = useState("");
  const [promoOpen, setPromoOpen] = useState(false);
  const [promoCode, setPromoCode] = useState("");
  const [promoBusy, setPromoBusy] = useState(false);
  const [promoError, setPromoError] = useState("");
  const [message, setMessage] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordMessage, setPasswordMessage] = useState("");
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteMessage, setDeleteMessage] = useState("");

  useEffect(() => {
    let mounted = true;
    let billingTimer = null;
    setPrefs(readProfilePrefsFromCookie());

    async function load() {
      const nextAccount = await loadCloudProfile().catch(() => null);
      if (!mounted) return;
      setAccount(nextAccount);
      if (!nextAccount) return;

      let billingResult = "";
      if (typeof window !== "undefined") {
        billingResult = new URLSearchParams(window.location.search).get("billing") || "";
        if (billingResult === "success") {
          setMessage("Payment received. Waiting for Stripe to confirm your DigitBox Pro subscription…");
        }
        if (billingResult === "cancelled") {
          setMessage("Checkout was cancelled. No subscription changes were made.");
        }
      }

      let nextBilling = null;
      try {
        nextBilling = await loadBillingStatus();
        if (mounted) setBillingError("");
      } catch (error) {
        if (mounted) setBillingError(error?.message || "Could not reach the DigitBox billing backend.");
      }
      if (!mounted) return;
      setBilling(nextBilling);

      // Stripe webhooks can arrive a moment after Checkout redirects back.
      // Poll briefly so Pro unlocks automatically without making the user reload.
      if (billingResult === "success" && !nextBilling?.entitlements?.features?.includes("nexus_pro")) {
        let attempts = 0;
        const poll = async () => {
          if (!mounted) return;
          attempts += 1;
          const refreshed = await loadBillingStatus().catch(() => null);
          if (!mounted) return;
          if (refreshed) setBilling(refreshed);
          const active = !!refreshed?.entitlements?.features?.includes("nexus_pro");
          if (active) {
            setMessage("DigitBox Pro is active. Welcome to VIP!");
            return;
          }
          if (attempts < 10) {
            billingTimer = window.setTimeout(poll, 2000);
          } else {
            setMessage("Payment was received, but Stripe confirmation is still pending. Refresh this page in a moment.");
          }
        };
        billingTimer = window.setTimeout(poll, 1500);
      }
    }

    load();
    return () => {
      mounted = false;
      if (billingTimer && typeof window !== "undefined") window.clearTimeout(billingTimer);
    };
  }, []);

  const previewName = useMemo(
    () => prefs.displayName || account?.displayName || "Player",
    [prefs.displayName, account]
  );

  const isOwner = !!account?.owner;
  const isPro = isOwner || !!billing?.entitlements?.features?.includes("nexus_pro");
  const subscriptionStatus = billing?.entitlements?.subscriptionStatus || "none";
  const renewalDate = formatBillingDate(billing?.entitlements?.currentPeriodEnd);
  const promoExpiryDate = formatBillingDate(billing?.entitlements?.promoExpiresAt);
  const promoActive = !!billing?.entitlements?.promoActive;
  const promoUsed = !!billing?.entitlements?.promoUsed;
  const paidSubscriptionActive = ["active", "trialing", "past_due"].includes(subscriptionStatus);

  function updateField(field, value) {
    const next = sanitizeProfilePrefs({ ...prefs, [field]: value });
    setPrefs(next);
    saveProfilePrefsToCookie(next);
  }

  async function refreshBilling() {
    try {
      const next = await loadBillingStatus();
      setBilling(next);
      setBillingError("");
      return next;
    } catch (error) {
      setBillingError(error?.message || "Could not reach the DigitBox billing backend.");
      return null;
    }
  }

  async function submitPromo(event) {
    event.preventDefault();
    if (promoBusy) return;
    setPromoError("");
    setPromoBusy(true);
    try {
      const result = await redeemVipCode(promoCode.trim());
      setPromoOpen(false);
      setPromoCode("");
      setMessage(result.permanent ? "Permanent VIP unlocked!" : "VIP code redeemed!");
      await refreshBilling();
    } catch (error) {
      setPromoError(error?.message || "Couldn't redeem your VIP code.");
    } finally {
      setPromoBusy(false);
    }
  }

  async function beginCheckout() {
    setMessage("");
    setBillingError("");

    if (isOwner) {
      setMessage("Owner accounts include DigitBox Pro at no charge.");
      return;
    }

    const configuration = billing?.configuration;
    if (configuration?.stripe === false) {
      setMessage("Stripe is not active on the deployed DigitBox backend. Check STRIPE_SECRET_KEY in the Cloudflare Pages production environment and redeploy.");
      return;
    }
    if (configuration?.monthly === false) {
      setMessage("The monthly Stripe Price ID is missing on the deployed backend. Check STRIPE_PRICE_ID_MONTHLY in Cloudflare Pages and redeploy.");
      return;
    }

    setBillingBusy("monthly");
    try {
      const result = await startBillingCheckout("monthly");
      window.location.assign(result.url);
    } catch (error) {
      if (error?.code === "subscription_exists") await refreshBilling();
      setMessage(error?.message || "Could not start Stripe Checkout.");
      setBillingBusy("");
    }
  }

  async function manageSubscription() {
    setBillingBusy("portal");
    setMessage("");
    try {
      const result = await openBillingPortal();
      window.location.assign(result.url);
    } catch (error) {
      setMessage(error?.message || "Could not open Stripe billing settings.");
      setBillingBusy("");
    }
  }

  async function submitPasswordChange(event) {
    event.preventDefault();
    if (passwordBusy) return;
    setPasswordBusy(true);
    setPasswordMessage("");
    try {
      await changeCloudPassword(currentPassword, newPassword);
      setCurrentPassword("");
      setNewPassword("");
      setPasswordMessage("Password changed. Other active sessions have been signed out.");
    } catch (error) {
      setPasswordMessage(error?.message || "Could not change your password.");
    } finally {
      setPasswordBusy(false);
    }
  }

  async function submitAccountDeletion(event) {
    event.preventDefault();
    if (deleteBusy || isOwner) return;
    const confirmed = window.confirm(
      "Permanently delete your DigitBox account and its associated account data? This cannot be undone."
    );
    if (!confirmed) return;
    setDeleteBusy(true);
    setDeleteMessage("");
    try {
      await deleteCloudAccount(deletePassword);
      window.location.assign("/login");
    } catch (error) {
      setDeleteMessage(error?.message || "Could not delete your account.");
      setDeleteBusy(false);
    }
  }

  async function handleAvatarUpload(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > FOUR_MB) return setMessage("Image is too large. Maximum size is 4MB.");
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      return setMessage("Please upload a PNG, JPG, or WebP image.");
    }

    if (account) {
      setMessage("Uploading profile image…");
      try {
        const result = await uploadCloudAvatar(file);
        setAccount((current) => ({ ...(current || {}), avatarUrl: result.avatarUrl, avatarVersion: result.avatarVersion }));
        updateField("avatarDataUrl", "");
        setMessage("Profile image synced to your DigitBox account.");
      } catch (error) {
        setMessage(error?.message || "Could not upload the profile image.");
      }
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === "string" ? reader.result : "";
      updateField("avatarDataUrl", dataUrl);
      setMessage("Profile image updated on this device. Sign in to sync it with Nexus.");
    };
    reader.readAsDataURL(file);
  }

  async function removeAvatar() {
    if (account) {
      try {
        await deleteCloudAvatar();
        setAccount((current) => ({ ...(current || {}), avatarUrl: "", avatarVersion: 0 }));
        setMessage("Profile image removed from your DigitBox account.");
      } catch (error) {
        setMessage(error?.message || "Could not remove the profile image.");
      }
    }
    updateField("avatarDataUrl", "");
  }

  return (
    <div className="content profile-liquid-page">
      <section className="section profile-account-card">
        <small className="post-meta">DIGITBOX ACCOUNT</small>
        <h1>{account ? account.displayName || "Player" : "Profile"}</h1>
        <p>{account ? account.email : "Log in to connect this profile to your DigitBox account."}</p>
        {account && (
          <div className="profile-account-flags">
            <span>{account.owner ? "♛ OWNER" : account.admin ? "◆ ADMIN" : "PLAYER"}</span>
            <span>{promoActive && !paidSubscriptionActive ? "VIP · PERMANENT PRO" : isPro ? "DIGITBOX PRO" : "FREE MEMBER"}</span>
          </div>
        )}
      </section>

      <section className="section" style={{ maxWidth: 760 }} id="digitbox-pro">
        <small className="post-meta">SUBSCRIPTION</small>
        <h2>DigitBox Pro</h2>
        <p>
          DigitBox Pro adds opt-in automatic cloud backups for supported isolated games in the <a href="/saves">Save Vault</a>, the full Nexus Sidebar and unlimited <a href="/ai">DigitBox AI</a>, including its Pro model. Free DigitBox members keep the same feature limits as Nexus Guest mode and a few DigitBox AI messages a day.
        </p>

        {!account ? (
          <p>Sign in to your DigitBox account before subscribing.</p>
        ) : isPro ? (
          <div className="profile-account-card" style={{ marginTop: 16 }}>
            <h3 style={{ marginTop: 0 }}>Pro is active</h3>
            {isOwner ? (
              <p>Owner access includes DigitBox Pro for free. No Stripe subscription is required.</p>
            ) : paidSubscriptionActive ? (
              <>
                {subscriptionStatus === "past_due" && (
                  <p>Your payment needs attention. Pro remains available while Stripe retries the payment.</p>
                )}
                {billing?.entitlements?.cancelAtPeriodEnd ? (
                  <p>Your subscription is set to cancel{renewalDate ? ` on ${renewalDate}` : " at the end of the paid period"}. Pro stays unlocked until then.</p>
                ) : renewalDate ? (
                  <p>Current paid period runs through {renewalDate}.</p>
                ) : null}
                <button type="button" className="btn-base" disabled={!!billingBusy} onClick={manageSubscription}>
                  {billingBusy === "portal" ? "Opening Stripe…" : "Manage subscription"}
                </button>
              </>
            ) : (
              <p>Your code-unlocked VIP access is permanent. No payment or auto-renewal.</p>
            )}
          </div>
        ) : (
          <div className="profile-account-card" style={{ marginTop: 16, maxWidth: 360 }}>
            <small className="post-meta">MONTHLY</small>
            <h3 style={{ margin: "8px 0" }}>$1.99 / month</h3>
            <p>Recurring monthly subscription. Cancel anytime; access continues through the paid period.</p>
            <button
              type="button"
              className="btn-base"
              disabled={!!billingBusy}
              onClick={beginCheckout}
            >
              {billingBusy === "monthly" ? "Opening Stripe…" : "Upgrade to Pro"}
            </button>
          </div>
        )}

        {account && !isOwner && !paidSubscriptionActive && (
          <div style={{ marginTop: 14 }}>
            {promoUsed ? (
              <small style={{ color: "var(--muted)" }}>
                {promoActive
                  ? "🎟️ Permanent VIP code active."
                  : "Your one-time VIP code has already been used."}
              </small>
            ) : (
              <button
                type="button"
                className="btn-base"
                style={{ fontSize: 12, padding: "5px 10px", minHeight: 0, borderRadius: 999 }}
                onClick={() => { setPromoError(""); setPromoOpen(true); }}
              >
                🎟️ Have a VIP code?
              </button>
            )}
          </div>
        )}

        {promoOpen && account && (
          <div
            role="presentation"
            onMouseDown={(event) => { if (event.target === event.currentTarget && !promoBusy) setPromoOpen(false); }}
            style={{ position: "fixed", inset: 0, zIndex: 1000, display: "grid", placeItems: "center", background: "rgba(0, 0, 0, 0.7)", padding: 16 }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="vip-code-title"
              style={{ width: "100%", maxWidth: 360, background: "var(--surface)", color: "var(--text)", border: "1px solid var(--border)", borderRadius: 16, padding: 22, boxShadow: "var(--shadow)" }}
            >
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                <h3 id="vip-code-title" style={{ margin: 0 }}>Redeem a VIP code</h3>
                <button type="button" aria-label="Close popup" disabled={promoBusy} onClick={() => setPromoOpen(false)} style={{ color: "var(--text)", background: "transparent", fontSize: 24, lineHeight: 1, border: 0, cursor: "pointer" }}>×</button>
              </div>
              <p style={{ margin: "12px 0", color: "var(--muted)", fontSize: 13 }}>Permanent DigitBox Pro access. One redemption per account, no auto-renewal.</p>
              <form onSubmit={submitPromo}>
                <label htmlFor="digitbox-vip-code" style={{ display: "block", fontSize: 13, marginBottom: 6 }}>VIP code</label>
                <input
                  id="digitbox-vip-code"
                  type="text"
                  autoComplete="off"
                  autoCapitalize="none"
                  autoFocus
                  maxLength={128}
                  required
                  disabled={promoBusy}
                  value={promoCode}
                  onChange={(event) => setPromoCode(event.target.value)}
                  placeholder="Enter your code"
                  style={{ display: "block", width: "100%", padding: "10px 12px", borderRadius: 8, border: "1px solid var(--border)", background: "var(--bg-elev)", color: "var(--text)" }}
                />
                {promoError && <p role="alert" style={{ color: "#fca5a5", fontSize: 13, margin: "10px 0 0" }}>{promoError}</p>}
                <button type="submit" className="btn-base" disabled={promoBusy} style={{ width: "100%", marginTop: 14 }}>
                  {promoBusy ? "Checking code…" : "Activate VIP"}
                </button>
              </form>
            </div>
          </div>
        )}

        {account && !isPro && billing?.configuration?.stripe === false && (
          <p style={{ marginTop: 12 }}>Billing is not active yet. The Stripe server key still needs to be added to the DigitBox Cloudflare environment.</p>
        )}
        {billingError && (
          <p style={{ marginTop: 12 }}><b>Billing connection error:</b> {billingError}</p>
        )}
        {message && (
          <p style={{ marginTop: 12 }}><b>Billing status:</b> {message}</p>
        )}
      </section>

      <section className="section">
        <h2>Profile preferences</h2>
        <p>Theme preferences are stored on this device. When you are signed in, your profile picture syncs with your DigitBox account and Nexus.</p>

        <form className="post-form" style={{ maxWidth: 680 }}>
          <label>
            Display nickname
            <input
              className="auth-input"
              value={prefs.displayName}
              onChange={(event) => updateField("displayName", event.target.value)}
              placeholder={account?.displayName || "Set a local nickname"}
              maxLength={32}
            />
          </label>

          <label>
            Public label
            <input
              className="auth-input"
              value={prefs.identityLabel}
              onChange={(event) => updateField("identityLabel", event.target.value)}
              placeholder="e.g. Builder, PvP Main, Coder"
              maxLength={48}
            />
          </label>

          <label>
            Profile image (max 4MB)
            <input className="auth-input" type="file" accept="image/png,image/jpeg,image/webp" onChange={handleAvatarUpload} />
            {(account?.avatarUrl || prefs.avatarDataUrl) && (
              <button type="button" className="btn-base" onClick={removeAvatar} style={{ marginTop: 8 }}>
                Remove profile image
              </button>
            )}
          </label>

          <div className="theme-row">
            <label>
              Theme
              <select className="auth-input" value={prefs.theme} onChange={(event) => updateField("theme", event.target.value)}>
                <option value="dark">Dark</option>
                <option value="light">Light</option>
              </select>
            </label>
            <label>
              Accent color
              <input className="auth-input" type="color" value={prefs.accentColor} onChange={(event) => updateField("accentColor", event.target.value)} />
            </label>
          </div>

          <div>
            <p style={{ marginBottom: 8 }}>Preset accents</p>
            <div className="theme-presets">
              {Object.entries(THEME_PRESETS).map(([key, color]) => (
                <button key={key} type="button" className="btn-base" onClick={() => updateField("accentColor", color)} style={{ borderColor: color }}>
                  {key}
                </button>
              ))}
            </div>
          </div>
        </form>
      </section>

      {account && (
        <section className="section" style={{ maxWidth: 680 }}>
          <h2>Account security</h2>
          <p>Change your password using your current password. Use at least 12 characters.</p>
          <form className="post-form" onSubmit={submitPasswordChange}>
            <label>
              Current password
              <input
                className="auth-input"
                type="password"
                autoComplete="current-password"
                minLength={1}
                maxLength={128}
                required
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)}
              />
            </label>
            <label>
              New password
              <input
                className="auth-input"
                type="password"
                autoComplete="new-password"
                minLength={12}
                maxLength={128}
                required
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
              />
            </label>
            <button className="btn-base" type="submit" disabled={passwordBusy}>
              {passwordBusy ? "Changing password…" : "Change password"}
            </button>
          </form>
          {passwordMessage && <p role="status">{passwordMessage}</p>}

          <div style={{ marginTop: 30, paddingTop: 22, borderTop: "1px solid var(--border)" }}>
            <h3>Delete account</h3>
            {isOwner ? (
              <p>The DigitBox owner account cannot be deleted.</p>
            ) : (
              <>
                <p>Permanently deletes your account and associated account data. This cannot be undone. You must enter your current password to confirm.</p>
                <form className="post-form" onSubmit={submitAccountDeletion}>
                  <label>
                    Current password
                    <input
                      className="auth-input"
                      type="password"
                      autoComplete="current-password"
                      minLength={1}
                      maxLength={128}
                      required
                      value={deletePassword}
                      onChange={(event) => setDeletePassword(event.target.value)}
                    />
                  </label>
                  <button className="btn-base" type="submit" disabled={deleteBusy}>
                    {deleteBusy ? "Deleting account…" : "Delete account"}
                  </button>
                </form>
                {deleteMessage && <p role="alert">{deleteMessage}</p>}
              </>
            )}
          </div>
        </section>
      )}

      <section className="section" style={{ maxWidth: 680 }}>
        <h3>Preview</h3>
        <div className="profile-box">
          <img
            src={account?.avatarUrl || prefs.avatarDataUrl || "https://ui-avatars.com/api/?name=" + encodeURIComponent(previewName) + "&background=14213d&color=eef7ff"}
            alt="Avatar preview"
            className="profile-avatar"
          />
          <div className="profile-text">
            <span className="profile-name">{previewName}</span>
            {(account?.owner || account?.admin || prefs.identityLabel) && (
              <span className="admin-badge">
                {account?.owner ? "OWNER" : account?.admin ? "ADMIN" : prefs.identityLabel}
              </span>
            )}
          </div>
        </div>
      </section>

    </div>
  );
}
