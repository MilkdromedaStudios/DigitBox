import Head from "next/head";
import Link from "next/link";
import { useRouter } from "next/router";
import { useState } from "react";
import Icon from "../../../components/Icon";
import { ErrorNote, Loading, SignInPrompt } from "../../../components/platform/UI";
import { api, timeAgo, useAccount, useApi } from "../../../lib/platformClient";

const AUTHOR = { user: "You", staff: "DigitBox Support", email: "Email", system: "Update" };

export default function TicketPage() {
  const router = useRouter();
  const { id } = router.query;
  const account = useAccount();
  const { data, loading, error, reload } = useApi(id && account.user ? "/api/support/tickets/" + encodeURIComponent(id) : null, [id, account.user?.id]);
  const [message, setMessage] = useState("");
  const [status, setStatus] = useState("pending");
  const [state, setState] = useState({ busy: false, error: null, note: "" });

  if (account.loading) return <Loading />;
  if (!account.user) return <SignInPrompt what="see this ticket" />;

  const send = async (event) => {
    event.preventDefault();
    setState({ busy: true, error: null, note: "" });
    try {
      const r = await api(`/api/support/tickets/${id}/messages`, { method: "POST", body: { message, status: data.staffView ? status : undefined } });
      setMessage("");
      setState({ busy: false, error: null, note: r.email ? (r.email === "sent" ? "Reply emailed to the customer." : `Reply saved; email ${r.email.replace("_", " ")}.`) : "" });
      reload();
    } catch (e) {
      setState({ busy: false, error: e, note: "" });
    }
  };
  const changeStatus = async (next) => {
    try {
      await api(`/api/support/tickets/${id}/status`, { method: "POST", body: { status: next } });
      reload();
    } catch (e) {
      setState({ busy: false, error: e, note: "" });
    }
  };

  const ticket = data?.ticket;
  return (
    <div className="pf-page pf-narrow">
      <Head><title>{ticket ? ticket.subject + " · " : ""}Support · DigitBox</title></Head>
      <Link href={data?.staffView ? "/admin/platform#support" : "/support"} className="pf-back"><Icon name="back" size={16} /> {data?.staffView ? "Support queue" : "Support Center"}</Link>
      <ErrorNote error={error} onRetry={reload} />
      {loading && !data && <Loading />}
      {ticket && (
        <>
          <header className="pf-header">
            <div className="pf-header-text">
              <h1>{ticket.subject}</h1>
              <p className="pf-row-wrap">
                <span className={"sp-status is-" + ticket.status}>{ticket.status}</span>
                {ticket.priority === "high" && <span className="sp-status is-high">priority</span>}
                <span className="pf-muted">{ticket.category} · {ticket.id} · opened {timeAgo(ticket.createdAt)} via {ticket.source}</span>
              </p>
              {data.staffView && <p className="pf-muted">Customer: {ticket.email || "no email"}{ticket.userId ? ` · account ${ticket.userId}` : " · guest"}</p>}
            </div>
            <div className="pf-header-actions">
              {ticket.status === "closed" || ticket.status === "resolved" ? (
                <button type="button" className="pf-btn pf-btn-small" onClick={() => changeStatus("open")}>Reopen</button>
              ) : (
                <button type="button" className="pf-btn pf-btn-small" onClick={() => changeStatus(data.staffView ? "resolved" : "closed")}>{data.staffView ? "Mark resolved" : "Close ticket"}</button>
              )}
            </div>
          </header>
          <div className="sp-thread">
            {data.messages.map((m) => (
              <article key={m.id} className={"sp-msg" + (m.author === "staff" ? " is-staff" : m.author === "system" ? " is-system" : "")}>
                <div className="sp-msg-meta"><strong>{m.author === "user" && !m.mine ? "Customer" : AUTHOR[m.author] || m.author}</strong><span>{new Date(m.createdAt).toLocaleString()}</span></div>
                <p className="pf-post-body">{m.body}</p>
              </article>
            ))}
          </div>
          {ticket.status !== "closed" || data.staffView ? (
            <form className="pf-card" onSubmit={send} style={{ marginTop: "1rem" }}>
              <label className="pf-field"><span>{data.staffView ? "Reply to customer (emailed to them)" : "Add a reply"}</span><textarea rows={5} value={message} onChange={(e) => setMessage(e.target.value)} required maxLength={8000} /></label>
              <ErrorNote error={state.error} />
              {state.note && <div className="pf-note"><span>{state.note}</span></div>}
              <div className="pf-row-end">
                {data.staffView && (
                  <label className="pf-field pf-inline"><span>Then set status</span>
                    <select value={status} onChange={(e) => setStatus(e.target.value)}>
                      <option value="pending">Waiting on customer</option>
                      <option value="open">Open</option>
                      <option value="resolved">Resolved</option>
                      <option value="closed">Closed</option>
                    </select>
                  </label>
                )}
                <button type="submit" className="pf-btn pf-btn-primary" disabled={state.busy}>{state.busy ? "Sending…" : "Send reply"}</button>
              </div>
            </form>
          ) : <p className="pf-muted">This ticket is closed. Reopen it to reply.</p>}
        </>
      )}
    </div>
  );
}
