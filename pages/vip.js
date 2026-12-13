import Head from "next/head";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ErrorNote, Loading, Meter, PageHeader, SignInPrompt, VipBadge } from "../components/platform/UI";
import { openBillingPortal, redeemVipCode, startBillingCheckout } from "../lib/billing";
import { api, formatBytes, useAccount, useApi } from "../lib/platformClient";

const COMPARE_ROWS = [
  ["storageBytes", "Studio storage", "bytes"],
  ["maxUploadBytes", "Largest upload", "bytes"],
  ["maxProjects", "Projects"],
  ["maxPublishedGames", "Published games"],
  ["versionsRetained", "Versions kept per project"],
  ["collaboratorsPerProject", "Collaborators per project"],
  ["testLinks", "Private test links"],
  ["aiCreditsMonthly", "AI credits per month"],
  ["aiContextChars", "AI project context (characters)"],
  ["aiWholeProject", "Whole-project AI editing", "bool"],
  ["analyticsDays", "Analytics history (days)"],
  ["collections", "Game collections"],
];

function show(value, kind) {
  if (kind === "bytes") return formatBytes(value);
  if (kind === "bool") return value ? "Yes" : "—";
  return Number(value).toLocaleString();
}

function sourceLabel(source) {
  return { subscription: "Subscription", vip_code: "VIP code", admin_grant: "Granted by DigitBox", staff: "Staff account" }[source] || source;
}

function Membership({ data, onChanged }) {
  const m = data.membership;
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState(null);
  const [code, setCode] = useState("");
  const go = async (kind) => {
    setBusy(kind);
    setMessage(null);
    try {
      const result = kind === "portal" ? await openBillingPortal() : await startBillingCheckout("monthly");
      window.location.assign(result.url);
    } catch (e) {
      setMessage(e);
      setBusy("");
    }
  };
  const redeem = async (event) => {
    event.preventDefault();
    setBusy("code");
    setMessage(null);
    try {
      const result = await redeemVipCode(code.trim());
      setCode("");
      setMessage({ ok: result.permanent ? "Permanent VIP unlocked!" : "VIP code redeemed!" });
      onChanged();
    } catch (e) {
      setMessage(e);
    } finally {
      setBusy("");
    }
  };
  const until = m.currentPeriodEnd || m.promoExpiresAt || m.grantExpiresAt;
  return (
    <section className="vip-hero" aria-label="Membership">
      <h2>{m.vip ? <>You're a DigitBox VIP <VipBadge /></> : "You're on the free plan"}</h2>
      {m.vip ? (
        <p className="pf-muted">
          {m.sources.map(sourceLabel).join(" + ")}
          {m.subscriptionStatus && ` · ${m.subscriptionStatus.replace("_", " ")}`}
          {until ? ` · ${m.cancelAtPeriodEnd ? "ends" : "renews or expires"} ${new Date(until).toLocaleDateString()}` : m.sources.includes("vip_code") ? " · no expiry" : ""}
        </p>
      ) : (
        <p className="pf-muted">Everything you need to create, publish, play and join the community is free. VIP adds room to grow and power tools.</p>
      )}
      <div className="pf-row-wrap">
        {m.sources.includes("subscription") ? (
          <button type="button" className="pf-btn" onClick={() => go("portal")} disabled={Boolean(busy)}>{busy === "portal" ? "Opening…" : "Manage subscription"}</button>
        ) : !m.sources.includes("staff") && (
          <button type="button" className="pf-btn pf-btn-vip" onClick={() => go("checkout")} disabled={Boolean(busy)}>{busy === "checkout" ? "Opening checkout…" : m.vip ? "Subscribe monthly" : "Get VIP"}</button>
        )}
        <form className="pf-row-wrap" onSubmit={redeem}>
          <input className="pf-input" value={code} onChange={(e) => setCode(e.target.value)} placeholder="Have a VIP code?" aria-label="VIP code" maxLength={64} />
          <button type="submit" className="pf-btn pf-btn-small" disabled={!code.trim() || Boolean(busy)}>Redeem</button>
        </form>
      </div>
      {message?.ok ? <div className="pf-note"><span>{message.ok}</span></div> : <ErrorNote error={message} />}
      <p className="pf-hint">Payments are handled by Stripe. Cancelling keeps VIP until the end of the paid period; your projects and games are never deleted when VIP ends (you just can't go over the free limits until you're back under them).</p>
    </section>
  );
}

function Usage({ data }) {
  const { usage, quotas } = data;
  return (
    <section className="pf-card" aria-label="Usage">
      <h2>Your usage</h2>
      <Meter label="Studio storage" used={usage.storageBytes} limit={quotas.storageBytes} bytes />
      <Meter label="Projects" used={usage.projects} limit={quotas.maxProjects} />
      <Meter label="Published games" used={usage.publishedGames} limit={quotas.maxPublishedGames} />
      <Meter label="AI credits this month" used={usage.aiCredits} limit={quotas.aiCreditsMonthly} />
      <Meter label="Active test links" used={usage.testLinks} limit={quotas.testLinks} />
      <Meter label="Game collections" used={usage.collections} limit={quotas.collections} />
      <p className="pf-hint">{usage.aiRequests} AI request{usage.aiRequests === 1 ? "" : "s"} this month. Credits reset {new Date(data.aiResetsAt).toLocaleDateString()}.</p>
    </section>
  );
}

function ProfileSettings({ vip }) {
  const me = useApi("/api/community/me");
  const [form, setForm] = useState(null);
  const [state, setState] = useState({ busy: false, error: null, saved: false });
  useEffect(() => {
    if (me.data) setForm({ showVipBadge: me.data.profile.showVipBadge, accent: me.data.profile.theme?.accent || "#8b5cf6", banner: me.data.profile.theme?.banner || "" });
  }, [me.data]);
  if (!form) return <section className="pf-card" id="profile"><Loading /></section>;
  const save = async (event) => {
    event.preventDefault();
    setState({ busy: true, error: null, saved: false });
    try {
      const body = { showVipBadge: form.showVipBadge };
      if (vip) body.theme = { accent: form.accent, banner: form.banner };
      await api("/api/community/me", { method: "PUT", body });
      setState({ busy: false, error: null, saved: true });
    } catch (e) {
      setState({ busy: false, error: e, saved: false });
    }
  };
  return (
    <section className="pf-card" id="profile" aria-label="Creator page">
      <h2>Your creator page</h2>
      <form onSubmit={save}>
        <label className="pf-check"><input type="checkbox" checked={form.showVipBadge} disabled={!vip} onChange={(e) => setForm({ ...form, showVipBadge: e.target.checked })} /> Show the VIP badge next to my name</label>
        <fieldset className="st-vip-box" disabled={!vip}>
          <legend>Custom theme {!vip && <VipBadge small />}</legend>
          <label className="pf-field pf-inline"><span>Accent colour</span><input type="color" value={form.accent} onChange={(e) => setForm({ ...form, accent: e.target.value })} /></label>
          <label className="pf-field"><span>Banner text</span><input value={form.banner} maxLength={80} onChange={(e) => setForm({ ...form, banner: e.target.value })} placeholder="Shown at the top of your creator page" /></label>
        </fieldset>
        <ErrorNote error={state.error} />
        {state.saved && <div className="pf-note"><span>Saved. <Link href={"/creator/" + me.data.id}>View your creator page</Link></span></div>}
        <div className="pf-row-end"><button type="submit" className="pf-btn pf-btn-primary" disabled={state.busy || !vip}>Save</button></div>
      </form>
      <p className="pf-hint">Bio, privacy and age settings are on the <Link href="/community">Community</Link> page and are free for everyone.</p>
    </section>
  );
}

export default function VipPage() {
  const account = useAccount();
  const { data, loading, error, reload } = useApi(account.user ? "/api/vip/status" : null, [account.user?.id]);
  return (
    <div className="pf-page">
      <Head><title>DigitBox VIP</title><meta name="description" content="Your DigitBox VIP membership, benefits, storage, AI credits and quotas." /></Head>
      <PageHeader title="DigitBox VIP" icon="pro" subtitle="Membership, benefits, storage, AI credits and quotas in one place." />
      {account.loading || loading ? <Loading /> : !account.user ? <SignInPrompt what="see your VIP membership" /> : error ? <ErrorNote error={error} onRetry={reload} /> : data && (
        <>
          <Membership data={data} onChanged={reload} />
          <div className="vip-grid">
            <Usage data={data} />
            <ProfileSettings vip={data.membership.vip} />
          </div>
          <h2 className="pf-section-title">Benefits</h2>
          <div className="vip-benefits">
            {data.benefits.map((group) => (
              <div key={group.group} className={"vip-benefit" + (data.membership.vip ? " is-on" : "")}>
                <strong>{group.group} {data.membership.vip && <VipBadge small />}</strong>
                <ul className="pf-muted">{group.items.map((item) => <li key={item}>{item}</li>)}</ul>
              </div>
            ))}
          </div>
          <h2 className="pf-section-title">Free vs VIP</h2>
          <div className="pf-card vip-table-wrap">
            <table className="vip-table">
              <thead><tr><th scope="col">Limit</th><th scope="col">Free</th><th scope="col">VIP</th></tr></thead>
              <tbody>
                {COMPARE_ROWS.map(([key, label, kind]) => (
                  <tr key={key}><th scope="row">{label}</th><td>{show(data.compare.free[key], kind)}</td><td>{show(data.compare.vip[key], kind)}</td></tr>
                ))}
              </tbody>
            </table>
            <p className="pf-hint">Safety and privacy tools (reporting, blocking content, account deletion, age protections, support) are free for everyone. Limits are set by DigitBox based on running costs and may change.</p>
          </div>
        </>
      )}
    </div>
  );
}
