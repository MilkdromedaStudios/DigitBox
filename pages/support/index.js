import Head from "next/head";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Empty, ErrorNote, Loading, PageHeader, VipBadge } from "../../components/platform/UI";
import { api, timeAgo, useAccount, useApi } from "../../lib/platformClient";

const CATEGORIES = [
  ["bug", "Report a bug"],
  ["feature", "Request a feature"],
  ["account", "Account help"],
  ["billing", "Billing & VIP"],
  ["safety", "Safety concern"],
  ["other", "Something else"],
];

function StatusPill({ status, priority }) {
  return (
    <>
      <span className={"sp-status is-" + status}>{status}</span>
      {priority === "high" && <span className="sp-status is-high">priority</span>}
    </>
  );
}

function Faq() {
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setQuery(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q]);
  const { data, loading, error } = useApi("/api/support/faq" + (query ? "?q=" + encodeURIComponent(query) : ""), [query]);
  return (
    <section aria-label="Frequently asked questions">
      <h2 className="pf-section-title">Help articles</h2>
      <input className="pf-input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search help (e.g. publish, delete account, VIP)" aria-label="Search help articles" />
      <ErrorNote error={error} />
      {loading && !data ? <Loading /> : (
        <div className="sp-faq" style={{ marginTop: "0.6rem" }}>
          {data?.results.map((item) => (
            <details key={item.id}>
              <summary>{item.q}</summary>
              <p>{item.a}</p>
            </details>
          ))}
          {data && !data.results.length && <p className="pf-muted">No articles match. Open a ticket below and we'll help.</p>}
        </div>
      )}
    </section>
  );
}

function TicketForm({ user, onCreated }) {
  const [form, setForm] = useState({ category: "bug", subject: "", message: "", email: "", includeContext: true });
  const [state, setState] = useState({ busy: false, error: null, done: null });
  useEffect(() => {
    const hash = typeof window !== "undefined" ? window.location.hash.replace("#", "") : "";
    if (CATEGORIES.some(([id]) => id === hash)) setForm((f) => ({ ...f, category: hash }));
  }, []);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));
  const submit = async (event) => {
    event.preventDefault();
    setState({ busy: true, error: null, done: null });
    try {
      const context = form.includeContext && (form.category === "bug" || form.category === "account")
        ? { page: document.referrer ? new URL(document.referrer).pathname : "", browser: navigator.userAgent.slice(0, 200), screen: `${window.screen.width}x${window.screen.height}`, language: navigator.language }
        : undefined;
      const r = await api("/api/support/tickets", { method: "POST", body: { category: form.category, subject: form.subject, message: form.message, email: user ? undefined : form.email, context } });
      setState({ busy: false, error: null, done: r });
      setForm((f) => ({ ...f, subject: "", message: "" }));
      onCreated?.();
    } catch (e) {
      setState({ busy: false, error: e, done: null });
    }
  };
  return (
    <section className="pf-card" id="contact" aria-label="Contact support">
      <h2>Contact support</h2>
      {user?.vip && <p className="pf-hint"><VipBadge small /> VIP requests go to the front of the queue.</p>}
      <form onSubmit={submit}>
        <div className="pf-chip-row" role="radiogroup" aria-label="Category" style={{ marginBottom: "0.7rem" }}>
          {CATEGORIES.map(([id, label]) => (
            <button key={id} type="button" role="radio" aria-checked={form.category === id} className={"pf-chip" + (form.category === id ? " is-active" : "")} onClick={() => setForm((f) => ({ ...f, category: id }))}>{label}</button>
          ))}
        </div>
        {form.category === "safety" && <div className="pf-note pf-note-error"><span>If someone is in immediate danger, contact local emergency services first. Safety reports are reviewed with priority.</span></div>}
        {!user && <label className="pf-field"><span>Your email (so we can reply)</span><input type="email" value={form.email} onChange={set("email")} required maxLength={254} autoComplete="email" /></label>}
        <label className="pf-field"><span>Subject</span><input value={form.subject} onChange={set("subject")} required minLength={4} maxLength={120} /></label>
        <label className="pf-field"><span>{form.category === "bug" ? "What happened, and what did you expect?" : form.category === "feature" ? "What would you like, and why?" : "How can we help?"}</span><textarea rows={6} value={form.message} onChange={set("message")} required minLength={10} maxLength={8000} /></label>
        {(form.category === "bug" || form.category === "account") && <label className="pf-check"><input type="checkbox" checked={form.includeContext} onChange={set("includeContext")} /> Include my browser and screen size to help diagnose the problem</label>}
        <p className="pf-hint">Please don't send passwords or payment card numbers. Staff will never ask for them.</p>
        <ErrorNote error={state.error} />
        {state.done && (
          <div className="pf-note">
            <span>
              Ticket {state.done.ticket.id} opened.{" "}
              {state.done.email.receipt === "sent" ? "We emailed you a receipt." : "We couldn't send an email receipt right now, but your ticket is saved."}
              {user && <> <Link href={"/support/tickets/" + state.done.ticket.id}>Track it here</Link>.</>}
            </span>
          </div>
        )}
        <div className="pf-row-end"><button type="submit" className="pf-btn pf-btn-primary" disabled={state.busy}>{state.busy ? "Sending…" : "Send"}</button></div>
      </form>
      <p className="pf-hint">You can also email <a href="mailto:support@digitbox.dev">support@digitbox.dev</a>.</p>
    </section>
  );
}

function MyTickets({ reloadKey }) {
  const { data, loading, error } = useApi("/api/support/tickets", [reloadKey]);
  return (
    <section className="pf-card" aria-label="Your tickets">
      <h2>Your tickets</h2>
      <ErrorNote error={error} />
      {loading && !data ? <Loading /> : data?.tickets.length ? (
        <ul className="st-list">
          {data.tickets.map((t) => (
            <li key={t.id}>
              <div><Link href={"/support/tickets/" + t.id}><strong>{t.subject}</strong></Link><span className="pf-muted">{t.category} · updated {timeAgo(t.updatedAt)}</span></div>
              <span><StatusPill status={t.status} priority={t.priority} /></span>
            </li>
          ))}
        </ul>
      ) : <Empty icon="support" title="No tickets yet">When you contact support, your conversations appear here.</Empty>}
    </section>
  );
}

export default function SupportPage() {
  const account = useAccount();
  const [reloadKey, setReloadKey] = useState(0);
  return (
    <div className="pf-page">
      <Head><title>Support · DigitBox</title><meta name="description" content="DigitBox help articles, bug reports, feature requests, account and billing help." /></Head>
      <PageHeader title="Support Center" icon="support" subtitle="Search help articles, report a bug, request a feature, or get help with your account and billing." />
      <div className="pf-layout">
        <div className="pf-col-main">
          <Faq />
          {!account.loading && <TicketForm user={account.user} onCreated={() => setReloadKey((k) => k + 1)} />}
        </div>
        <aside className="pf-col-side">
          {account.user ? <MyTickets reloadKey={reloadKey} /> : !account.loading && (
            <section className="pf-card"><h2>Track tickets</h2><p className="pf-muted">Sign in to see your tickets and replies here. Without an account we reply by email.</p><Link className="pf-btn pf-btn-small" href="/login">Sign in</Link></section>
          )}
          <section className="pf-card">
            <h2>Quick links</h2>
            <ul className="pf-muted">
              <li><Link href="/vip">VIP membership & billing</Link></li>
              <li><Link href="/profile">Account settings & deletion</Link></li>
              <li><Link href="/community">Community rules</Link></li>
              <li><Link href="/privacy">Privacy policy</Link></li>
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}
