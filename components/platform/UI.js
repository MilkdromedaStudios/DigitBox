import Link from "next/link";
import { useState } from "react";
import Icon from "../Icon";
import { api, formatBytes } from "../../lib/platformClient";

export function PageHeader({ title, subtitle, icon, actions, children }) {
  return (
    <header className="pf-header">
      <div className="pf-header-text">
        <h1>
          {icon && <Icon name={icon} size={30} />}
          <span>{title}</span>
        </h1>
        {subtitle && <p>{subtitle}</p>}
        {children}
      </div>
      {actions && <div className="pf-header-actions">{actions}</div>}
    </header>
  );
}

export function SignInPrompt({ what = "continue" }) {
  return (
    <div className="pf-empty">
      <Icon name="login" size={36} />
      <h2>Sign in to {what}</h2>
      <p>A free DigitBox account is all you need.</p>
      <Link className="pf-btn pf-btn-primary" href="/login">Sign in or create an account</Link>
    </div>
  );
}

export function ErrorNote({ error, onRetry }) {
  if (!error) return null;
  const vip = error.code === "vip_required";
  return (
    <div className={"pf-note " + (vip ? "pf-note-vip" : "pf-note-error")} role="alert">
      <span>{error.message || String(error)}</span>
      {vip && <Link href="/vip" className="pf-btn pf-btn-small pf-btn-vip">See DigitBox VIP</Link>}
      {onRetry && <button type="button" className="pf-btn pf-btn-small" onClick={onRetry}>Try again</button>}
    </div>
  );
}

export function Loading({ label = "Loading…" }) {
  return <div className="pf-loading" role="status"><span className="pf-spinner" aria-hidden="true" />{label}</div>;
}

export function Empty({ icon = "info", title, children }) {
  return (
    <div className="pf-empty">
      <Icon name={icon} size={36} />
      <h2>{title}</h2>
      {children}
    </div>
  );
}

export function VipBadge({ small }) {
  return <span className={"pf-vip-badge" + (small ? " is-small" : "")} title="DigitBox VIP">VIP</span>;
}

export function AuthorName({ author, link = true }) {
  if (!author) return <span>DigitBox member</span>;
  const name = (
    <span className="pf-author" style={author.accent ? { color: author.accent } : undefined}>
      <span className="pf-avatar" aria-hidden="true">{(author.name || "?").slice(0, 1).toUpperCase()}</span>
      <span>{author.name}</span>
      {author.vip && <VipBadge small />}
    </span>
  );
  return link ? <Link href={"/creator/" + author.id} className="pf-author-link">{name}</Link> : name;
}

export function Meter({ label, used, limit, bytes }) {
  const pct = limit ? Math.min(100, Math.round((Number(used) / Number(limit)) * 100)) : 0;
  const fmt = (v) => (bytes ? formatBytes(v) : Number(v).toLocaleString());
  return (
    <div className="pf-meter">
      <div className="pf-meter-top">
        <span>{label}</span>
        <span>{fmt(used)} / {fmt(limit)}</span>
      </div>
      <div className="pf-meter-bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
        <span style={{ width: pct + "%" }} className={pct >= 90 ? "is-high" : ""} />
      </div>
    </div>
  );
}

const REASONS = [
  ["spam", "Spam or scam"],
  ["harassment", "Bullying or harassment"],
  ["inappropriate", "Inappropriate content"],
  ["personal_info", "Shares personal information"],
  ["self_harm", "Someone may be at risk"],
  ["cheating", "Cheating or exploits"],
  ["copyright", "Copied someone else's work"],
  ["other", "Something else"],
];

export function ReportButton({ targetType, targetId, signedIn }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("spam");
  const [details, setDetails] = useState("");
  const [state, setState] = useState({ busy: false, done: false, error: null });
  if (!signedIn) return null;
  const submit = async (event) => {
    event.preventDefault();
    setState({ busy: true, done: false, error: null });
    try {
      await api("/api/community/reports", { method: "POST", body: { targetType, targetId, reason, details } });
      setState({ busy: false, done: true, error: null });
    } catch (error) {
      setState({ busy: false, done: false, error });
    }
  };
  return (
    <>
      <button type="button" className="pf-btn pf-btn-ghost pf-btn-small" onClick={() => setOpen(true)}>
        <Icon name="flag" size={16} /> Report
      </button>
      {open && (
        <div className="pf-modal" role="dialog" aria-modal="true" aria-label="Report" onClick={(e) => e.target === e.currentTarget && setOpen(false)}>
          <form className="pf-modal-card" onSubmit={submit}>
            <h2>Report this {targetType}</h2>
            {state.done ? (
              <>
                <p>Thanks. Our moderators will review it. If someone is in danger, contact local emergency services.</p>
                <button type="button" className="pf-btn pf-btn-primary" onClick={() => setOpen(false)}>Done</button>
              </>
            ) : (
              <>
                <fieldset className="pf-radio-list">
                  <legend>What's wrong?</legend>
                  {REASONS.map(([value, label]) => (
                    <label key={value}>
                      <input type="radio" name="reason" value={value} checked={reason === value} onChange={() => setReason(value)} />
                      {label}
                    </label>
                  ))}
                </fieldset>
                <label className="pf-field">
                  <span>Details (optional)</span>
                  <textarea value={details} onChange={(e) => setDetails(e.target.value)} maxLength={1000} rows={3} />
                </label>
                <ErrorNote error={state.error} />
                <div className="pf-row-end">
                  <button type="button" className="pf-btn" onClick={() => setOpen(false)}>Cancel</button>
                  <button type="submit" className="pf-btn pf-btn-danger" disabled={state.busy}>{state.busy ? "Sending…" : "Send report"}</button>
                </div>
              </>
            )}
          </form>
        </div>
      )}
    </>
  );
}

export function Tabs({ tabs, value, onChange, label }) {
  return (
    <div className="pf-tabs" role="tablist" aria-label={label}>
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={value === tab.id}
          className={"pf-tab" + (value === tab.id ? " is-active" : "")}
          onClick={() => onChange(tab.id)}
        >
          {tab.icon && <Icon name={tab.icon} size={18} />}
          <span>{tab.label}</span>
          {tab.count ? <span className="pf-count">{tab.count}</span> : null}
        </button>
      ))}
    </div>
  );
}
