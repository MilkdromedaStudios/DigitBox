import Head from "next/head";
import Link from "next/link";
import { useEffect, useState } from "react";
import { AuthorName, Empty, ErrorNote, Loading, PageHeader, SignInPrompt, Tabs } from "../../components/platform/UI";
import { api, formatBytes, timeAgo, useAccount, useApi } from "../../lib/platformClient";

const A = "/api/platform-admin";
const TABS = [
  { id: "overview", label: "Overview", icon: "chart" },
  { id: "users", label: "Users", icon: "user" },
  { id: "moderation", label: "Reports", icon: "flag" },
  { id: "posts", label: "Posts", icon: "community" },
  { id: "games", label: "Games", icon: "games" },
  { id: "projects", label: "Projects", icon: "studio" },
  { id: "support", label: "Support", icon: "support" },
  { id: "config", label: "VIP & quotas", icon: "pro" },
  { id: "events", label: "Events", icon: "history" },
  { id: "ai", label: "AI usage", icon: "ai" },
  { id: "storage", label: "Storage", icon: "cloud" },
  { id: "email", label: "Email", icon: "send" },
  { id: "audit", label: "Audit log", icon: "shield" },
];

const money = (n) => "$" + Number(n || 0).toFixed(2);

// Runs an admin action, then reloads. Errors surface through the returned state.
function useAction(reload) {
  const [state, setState] = useState({ busy: false, error: null, result: null });
  const run = async (path, body, method = "POST") => {
    setState({ busy: true, error: null, result: null });
    try {
      const result = await api(A + path, { method, body });
      setState({ busy: false, error: null, result });
      reload?.();
      return result;
    } catch (e) {
      setState({ busy: false, error: e, result: null });
      return null;
    }
  };
  return [state, run];
}

function Stat({ label, value }) {
  return <div className="ad-stat"><strong>{value}</strong><span>{label}</span></div>;
}

function Table({ head, children, empty }) {
  return (
    <div className="ad-table-wrap">
      <table className="ad-table">
        <thead><tr>{head.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
        <tbody>{children}</tbody>
      </table>
      {empty && <Empty title="Nothing here">{empty}</Empty>}
    </div>
  );
}

function Search({ onSearch, placeholder }) {
  const [q, setQ] = useState("");
  return (
    <form className="pf-search" onSubmit={(e) => { e.preventDefault(); onSearch(q.trim()); }} style={{ marginBottom: "0.7rem" }}>
      <input className="pf-input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
      <button type="submit" className="pf-btn pf-btn-small">Search</button>
    </form>
  );
}

// ---------------------------------------------------------------- tabs

function Overview() {
  const { data, loading, error, reload } = useApi(A + "/overview");
  if (loading && !data) return <Loading />;
  if (error) return <ErrorNote error={error} onRetry={reload} />;
  const { counts, storage, ai, email, costs, health } = data;
  const ok = (v) => <span className={v ? "ad-ok" : "ad-warn"}>{v ? "OK" : "Needs setup"}</span>;
  return (
    <>
      <div className="ad-stats">
        <Stat label="Accounts" value={counts.users.toLocaleString()} />
        <Stat label="New this week" value={counts.newUsers.toLocaleString()} />
        <Stat label="Studio projects" value={counts.projects.toLocaleString()} />
        <Stat label="Live games" value={counts.games.toLocaleString()} />
        <Stat label="Visible posts" value={counts.posts.toLocaleString()} />
        <Stat label="Open reports" value={counts.openReports} />
        <Stat label="Active tickets" value={`${counts.openTickets} (${counts.vipTickets} priority)`} />
        <Stat label="VIP subscriptions" value={counts.subscriptions} />
        <Stat label="VIP codes / grants" value={`${counts.vipCodes} / ${counts.vipGrants}`} />
        <Stat label="Studio storage" value={formatBytes(storage.bytes)} />
        <Stat label={`AI credits (${ai.month})`} value={`${ai.credits.toLocaleString()} · ${ai.requests} req`} />
        <Stat label="Emails (7 days)" value={Object.entries(email).map(([k, v]) => `${v} ${k.replace("_", " ")}`).join(", ") || "none"} />
      </div>
      <h2 className="pf-section-title">Estimated operating costs</h2>
      <div className="ad-stats">
        <Stat label="R2 storage / month" value={money(costs.storageMonthly)} />
        <Stat label="AI month to date" value={money(costs.aiMonthToDate)} />
        <Stat label="VIP revenue / month (est.)" value={money(costs.vipRevenueMonthly)} />
      </div>
      <p className="pf-hint">Estimates use the cost assumptions on the VIP & quotas tab (R2 ${costs.assumptions.r2StoragePerGbMonth}/GB-month after {costs.assumptions.r2FreeGb} GB free; ${costs.assumptions.aiCostPerCredit} per AI credit). Check your Cloudflare and AI provider bills for actual figures.</p>
      <h2 className="pf-section-title">System health</h2>
      <div className="ad-health">
        <div><span>Database schema</span><span className={health.schemaVersion >= health.latestSchema ? "ad-ok" : "ad-warn"}>v{health.schemaVersion} / v{health.latestSchema}</span></div>
        <div><span>Studio storage</span><span>{health.storageBackend} {ok(health.studioBucket)}</span></div>
        <div><span>Outbound email</span><span>{health.emailProvider} {ok(!health.emailProvider.startsWith("none"))}</span></div>
        <div><span>Support inbox notify</span>{ok(health.supportInbox)}</div>
        <div><span>AI provider key</span>{ok(health.aiConfigured)}</div>
        <div><span>Game run origin</span><span>{health.runOrigin}</span></div>
      </div>
      <p className="pf-hint">Checked {new Date(health.checkedAt).toLocaleString()}.</p>
    </>
  );
}

function Users() {
  const [q, setQ] = useState("");
  const [page, setPage] = useState(0);
  const { data, loading, error, reload } = useApi(`${A}/users?q=${encodeURIComponent(q)}&page=${page}`, [q, page]);
  const [state, run] = useAction(reload);
  const grant = (u) => {
    const days = window.prompt(`Grant VIP to ${u.name || u.email} for how many days? (0 = no expiry)`, "30");
    if (days === null) return;
    run(`/users/${u.id}/vip`, { days: Number(days), note: window.prompt("Note (optional)") || "" });
  };
  const suspend = (u) => {
    const days = window.prompt(`Suspend ${u.name || u.email} for how many days? (0 = lift suspension)`, "7");
    if (days === null) return;
    run(`/users/${u.id}/suspend`, { days: Number(days), reason: Number(days) ? window.prompt("Reason (shown to the user)") || "" : "" });
  };
  const age = (u) => {
    const group = window.prompt("Set age group: unknown, under13, teen or adult", u.ageGroup);
    if (group) run(`/users/${u.id}/age`, { ageGroup: group.trim() });
  };
  const purge = (u) => {
    const confirm = window.prompt(`This permanently deletes ALL Studio projects, games, posts, comments, media and saves for ${u.email}. Their sign-in account stays. Type the account id (${u.id}) to confirm.`);
    if (confirm) run(`/users/${u.id}/purge`, { confirm: confirm.trim() });
  };
  return (
    <>
      <Search onSearch={(v) => { setPage(0); setQ(v); }} placeholder="Search by email, name or id" />
      <ErrorNote error={error || state.error} />
      {loading && !data ? <Loading /> : (
        <Table head={["User", "Joined", "Plan", "Age", "Studio", "Actions"]}>
          {data?.users.map((u) => (
            <tr key={u.id}>
              <td><strong>{u.name || "—"}</strong><div className="pf-muted">{u.email}</div><div className="ad-json">{u.id}</div></td>
              <td>{new Date(u.createdAt).toLocaleDateString()}</td>
              <td>{u.vip ? "VIP · " + u.vipSources.join(", ") : "Free"}{u.suspendedUntil && u.suspendedUntil > Date.now() && <div className="ad-warn">Suspended until {new Date(u.suspendedUntil).toLocaleDateString()}</div>}</td>
              <td>{u.ageGroup}</td>
              <td className="num">{u.projects} · {formatBytes(u.storage)}</td>
              <td>
                <div className="ad-actions">
                  <button type="button" className="pf-btn pf-btn-small" onClick={() => grant(u)}>Grant VIP</button>
                  {u.vipSources.includes("admin_grant") && <button type="button" className="pf-btn pf-btn-small" onClick={() => run(`/users/${u.id}/vip`, { grant: false })}>Revoke grant</button>}
                  <button type="button" className="pf-btn pf-btn-small" onClick={() => suspend(u)}>Suspend</button>
                  <button type="button" className="pf-btn pf-btn-small" onClick={() => age(u)}>Age</button>
                  <Link className="pf-btn pf-btn-small" href={"/creator/" + u.id}>Page</Link>
                  <button type="button" className="pf-btn pf-btn-small pf-btn-danger" onClick={() => purge(u)}>Purge content</button>
                </div>
              </td>
            </tr>
          ))}
        </Table>
      )}
      <div className="pf-row-end">
        <button type="button" className="pf-btn pf-btn-small" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>Previous</button>
        <button type="button" className="pf-btn pf-btn-small" disabled={!data?.nextPage} onClick={() => setPage((p) => p + 1)}>Next</button>
      </div>
    </>
  );
}

function targetLink(r) {
  if (r.targetType === "post") return "/community/post/" + r.targetId;
  if (r.targetType === "comment" && r.target?.post_id) return "/community/post/" + r.target.post_id;
  if (r.targetType === "game" && r.target?.slug) return "/play/" + r.target.slug;
  if (r.targetType === "user") return "/creator/" + r.targetId;
  return null;
}

function Moderation() {
  const [status, setStatus] = useState("open");
  const { data, loading, error, reload } = useApi(`${A}/reports?status=${status}`, [status]);
  const [state, run] = useAction(reload);
  return (
    <>
      <div className="pf-chip-row" style={{ marginBottom: "0.7rem" }}>
        {["open", "resolved", "dismissed"].map((s) => <button key={s} type="button" className={"pf-chip" + (status === s ? " is-active" : "")} onClick={() => setStatus(s)}>{s}</button>)}
      </div>
      <ErrorNote error={error || state.error} />
      {loading && !data ? <Loading /> : (
        <Table head={["Reported", "Reason", "Content", "Actions"]} empty={data && !data.reports.length ? "No reports with this status." : null}>
          {data?.reports.map((r) => (
            <tr key={r.id}>
              <td>{r.targetType}<div className="pf-muted">{timeAgo(r.createdAt)}</div></td>
              <td><strong>{r.reason}</strong>{r.details && <div className="pf-muted">{r.details}</div>}</td>
              <td style={{ maxWidth: 380 }}>
                {r.target ? <><strong>{r.target.title}</strong><div className="pf-post-body pf-muted">{String(r.target.body || "").slice(0, 300)}</div><div className="pf-muted">status: {r.target.status || "—"}</div></> : <span className="pf-muted">Content no longer exists.</span>}
                {targetLink(r) && <Link href={targetLink(r)}>Open</Link>}
              </td>
              <td>
                {r.status === "open" ? (
                  <div className="ad-actions">
                    <button type="button" className="pf-btn pf-btn-small" onClick={() => run(`/reports/${r.id}`, { action: "dismiss" })}>Dismiss</button>
                    {r.targetType !== "user" && <button type="button" className="pf-btn pf-btn-small" onClick={() => run(`/reports/${r.id}`, { action: "hide" })}>Hide</button>}
                    {r.targetType !== "user" && <button type="button" className="pf-btn pf-btn-small pf-btn-danger" onClick={() => run(`/reports/${r.id}`, { action: "remove" })}>Remove</button>}
                    <button type="button" className="pf-btn pf-btn-small pf-btn-danger" onClick={() => { const days = window.prompt("Suspend the author for how many days?", "7"); if (days) run(`/reports/${r.id}`, { action: "suspend_author", days: Number(days) }); }}>Suspend author</button>
                  </div>
                ) : <span className="pf-muted">{r.action}</span>}
              </td>
            </tr>
          ))}
        </Table>
      )}
    </>
  );
}

function Posts() {
  const [status, setStatus] = useState("visible");
  const { data, loading, error, reload } = useApi(`${A}/posts?status=${status}`, [status]);
  const [state, run] = useAction(reload);
  return (
    <>
      <div className="pf-row-wrap" style={{ marginBottom: "0.7rem" }}>
        <div className="pf-chip-row">{["visible", "hidden", "removed"].map((s) => <button key={s} type="button" className={"pf-chip" + (status === s ? " is-active" : "")} onClick={() => setStatus(s)}>{s}</button>)}</div>
        <span className="pf-grow" />
        <Link className="pf-btn pf-btn-small pf-btn-primary" href="/community">Write an announcement</Link>
      </div>
      <ErrorNote error={error || state.error} />
      {loading && !data ? <Loading /> : (
        <Table head={["Post", "Author", "Engagement", "Actions"]} empty={data && !data.posts.length ? "No posts." : null}>
          {data?.posts.map((p) => (
            <tr key={p.id}>
              <td><Link href={"/community/post/" + p.id}><strong>{p.title || "(untitled)"}</strong></Link><div className="pf-muted">{p.kind} · {timeAgo(p.createdAt)}{p.pinned && " · pinned"}</div></td>
              <td><AuthorName author={p.author} /></td>
              <td className="num">{p.likes} likes · {p.comments} comments</td>
              <td>
                <div className="ad-actions">
                  <button type="button" className="pf-btn pf-btn-small" onClick={() => run(`/posts/${p.id}`, { pinned: !p.pinned })}>{p.pinned ? "Unpin" : "Pin"}</button>
                  {status !== "visible" && <button type="button" className="pf-btn pf-btn-small" onClick={() => run(`/posts/${p.id}`, { status: "visible" })}>Restore</button>}
                  {status !== "hidden" && <button type="button" className="pf-btn pf-btn-small" onClick={() => run(`/posts/${p.id}`, { status: "hidden" })}>Hide</button>}
                  {status !== "removed" && <button type="button" className="pf-btn pf-btn-small pf-btn-danger" onClick={() => run(`/posts/${p.id}`, { status: "removed" })}>Remove</button>}
                </div>
              </td>
            </tr>
          ))}
        </Table>
      )}
    </>
  );
}

function Games() {
  const [q, setQ] = useState("");
  const { data, loading, error, reload } = useApi(`${A}/games?q=${encodeURIComponent(q)}`, [q]);
  const [state, run] = useAction(reload);
  return (
    <>
      <Search onSearch={setQ} placeholder="Search games by title or address" />
      <ErrorNote error={error || state.error} />
      {loading && !data ? <Loading /> : (
        <Table head={["Game", "Creator", "Status", "Plays", "Actions"]} empty={data && !data.games.length ? "No games." : null}>
          {data?.games.map((g) => (
            <tr key={g.id}>
              <td><Link href={"/play/" + g.slug}><strong>{g.title}</strong></Link><div className="pf-muted">/{g.slug}{g.scheduledAt && ` · release ${new Date(g.scheduledAt).toLocaleString()}`}</div></td>
              <td><AuthorName author={g.owner} /></td>
              <td><span className={"pf-status-" + g.status}>{g.status}</span>{!g.live && g.status !== "removed" && <div className="pf-muted">no live build</div>}{g.featured && <div className="pf-kind">featured</div>}</td>
              <td className="num">{g.plays.toLocaleString()}</td>
              <td>
                <div className="ad-actions">
                  <button type="button" className="pf-btn pf-btn-small" onClick={() => run(`/games/${g.id}`, { featured: !g.featured })}>{g.featured ? "Unfeature" : "Feature"}</button>
                  {g.status === "removed" ? <button type="button" className="pf-btn pf-btn-small" onClick={() => run(`/games/${g.id}`, { restore: true })}>Restore (unpublished)</button> : (
                    <>
                      {g.status !== "unpublished" && <button type="button" className="pf-btn pf-btn-small" onClick={() => run(`/games/${g.id}`, { status: "unpublished" })}>Unpublish</button>}
                      <button type="button" className="pf-btn pf-btn-small pf-btn-danger" onClick={() => window.confirm("Remove this game? The creator can't republish it until you restore it.") && run(`/games/${g.id}`, { status: "removed" })}>Remove</button>
                    </>
                  )}
                </div>
              </td>
            </tr>
          ))}
        </Table>
      )}
    </>
  );
}

function Projects() {
  const [q, setQ] = useState("");
  const { data, loading, error } = useApi(`${A}/projects?q=${encodeURIComponent(q)}`, [q]);
  return (
    <>
      <Search onSearch={setQ} placeholder="Search projects by name" />
      <ErrorNote error={error} />
      {loading && !data ? <Loading /> : (
        <Table head={["Project", "Owner", "Files", "Updated"]} empty={data && !data.projects.length ? "No projects." : null}>
          {data?.projects.map((p) => (
            <tr key={p.id}>
              <td><Link href={"/studio/" + p.id}><strong>{p.name}</strong></Link><div className="pf-muted">{p.engine}</div></td>
              <td><AuthorName author={p.owner} /></td>
              <td className="num">{p.files} · {formatBytes(p.bytes)}</td>
              <td>{timeAgo(p.updatedAt)}</td>
            </tr>
          ))}
        </Table>
      )}
      <p className="pf-hint">Admins can open any project read-only. Every open is subject to the same API checks as other viewers.</p>
    </>
  );
}

function Support() {
  const [status, setStatus] = useState("active");
  const { data, loading, error, reload } = useApi(`${A}/tickets?status=${status}`, [status]);
  const [state, run] = useAction(reload);
  return (
    <>
      <div className="pf-chip-row" style={{ marginBottom: "0.7rem" }}>
        {["active", "open", "pending", "resolved", "closed"].map((s) => <button key={s} type="button" className={"pf-chip" + (status === s ? " is-active" : "")} onClick={() => setStatus(s)}>{s}</button>)}
      </div>
      <ErrorNote error={error || state.error} />
      {loading && !data ? <Loading /> : (
        <Table head={["Ticket", "Customer", "Status", "Updated", "Actions"]} empty={data && !data.tickets.length ? "No tickets with this status." : null}>
          {data?.tickets.map((t) => (
            <tr key={t.id}>
              <td><Link href={"/support/tickets/" + t.id}><strong>{t.subject}</strong></Link><div className="pf-muted">{t.category} · {t.source} · {t.id}</div></td>
              <td>{t.email || "—"}<div className="pf-muted">{t.userId ? "account" : "guest"}</div></td>
              <td><span className={"sp-status is-" + t.status}>{t.status}</span>{t.priority === "high" && <span className="sp-status is-high">priority</span>}{t.assignedTo && <div className="pf-muted">assigned</div>}</td>
              <td>{timeAgo(t.updatedAt)}</td>
              <td>
                <div className="ad-actions">
                  <Link className="pf-btn pf-btn-small pf-btn-primary" href={"/support/tickets/" + t.id}>Reply</Link>
                  <button type="button" className="pf-btn pf-btn-small" onClick={() => run(`/tickets/${t.id}/assign`, t.assignedTo ? { unassign: true } : {})}>{t.assignedTo ? "Unassign" : "Assign to me"}</button>
                  <button type="button" className="pf-btn pf-btn-small" onClick={() => run(`/tickets/${t.id}/assign`, { priority: t.priority === "high" ? "normal" : "high" })}>{t.priority === "high" ? "Normal priority" : "High priority"}</button>
                </div>
              </td>
            </tr>
          ))}
        </Table>
      )}
    </>
  );
}

const QUOTA_LABELS = {
  storageBytes: "Storage (MB)", maxUploadBytes: "Max upload (MB)", maxProjects: "Projects", maxPublishedGames: "Published games", versionsRetained: "Versions kept",
  aiCreditsMonthly: "AI credits / month", aiContextChars: "AI context chars", aiWholeProject: "Whole-project AI", collaboratorsPerProject: "Collaborators",
  testLinks: "Test links", collections: "Collections", analyticsDays: "Analytics days",
};
const MB_KEYS = new Set(["storageBytes", "maxUploadBytes"]);

function Config() {
  const { data, loading, error, reload } = useApi(A + "/config");
  const [state, run] = useAction(reload);
  const [quotas, setQuotas] = useState(null);
  const [costs, setCosts] = useState(null);
  const [terms, setTerms] = useState("");
  useEffect(() => {
    if (!data) return;
    setQuotas(data.quotas);
    setCosts(data.costs);
    setTerms(data.blockedTerms.join("\n"));
  }, [data]);
  if (loading && !data) return <Loading />;
  if (error) return <ErrorNote error={error} onRetry={reload} />;
  if (!quotas) return null;
  const setQ = (tier, key, value) => setQuotas((q) => ({ ...q, [tier]: { ...q[tier], [key]: value } }));
  const saveQuotas = (e) => {
    e.preventDefault();
    run("/config/quotas", quotas, "PUT");
  };
  return (
    <>
      <ErrorNote error={state.error} />
      {state.result && !state.busy && <div className="pf-note"><span>Saved.</span></div>}
      <h2 className="pf-section-title">Feature flags</h2>
      <p className="pf-hint">Kill-switches for features that cost money or need moderation. Admins can still use paused features to test them.</p>
      <Table head={["Feature", "State", "Audience", ""]}>
        {data.flags.map((f) => (
          <tr key={f.name}>
            <td><strong>{f.description}</strong><div className="ad-json">{f.name}</div></td>
            <td><span className={f.enabled ? "ad-ok" : "ad-warn"}>{f.enabled ? "On" : "Paused"}</span></td>
            <td>
              <select className="pf-input" value={f.audience || "all"} onChange={(e) => run(`/flags/${f.name}`, { enabled: f.enabled, audience: e.target.value }, "PUT")} aria-label={"Audience for " + f.name}>
                <option value="all">Everyone</option><option value="vip">VIP only</option><option value="admin">Admins only</option>
              </select>
            </td>
            <td><button type="button" className="pf-btn pf-btn-small" onClick={() => run(`/flags/${f.name}`, { enabled: !f.enabled, audience: f.audience || "all" }, "PUT")}>{f.enabled ? "Pause" : "Turn on"}</button></td>
          </tr>
        ))}
      </Table>

      <h2 className="pf-section-title">Plan quotas</h2>
      <p className="pf-hint">Enforced on the server for every request. Values are clamped to safe ranges. Lowering a limit never deletes anything; users above it just can't add more.</p>
      <form onSubmit={saveQuotas}>
        <Table head={["Limit", "Free", "VIP", "Allowed range"]}>
          {Object.keys(QUOTA_LABELS).map((key) => (
            <tr key={key}>
              <th scope="row">{QUOTA_LABELS[key]}</th>
              {["free", "vip"].map((tier) => (
                <td key={tier}>
                  {key === "aiWholeProject" ? (
                    <input type="checkbox" checked={Boolean(quotas[tier][key])} onChange={(e) => setQ(tier, key, e.target.checked)} aria-label={`${QUOTA_LABELS[key]} ${tier}`} />
                  ) : (
                    <input className="pf-input" type="number" min="0" value={MB_KEYS.has(key) ? Math.round(quotas[tier][key] / 1048576) : quotas[tier][key]}
                      onChange={(e) => setQ(tier, key, MB_KEYS.has(key) ? Number(e.target.value) * 1048576 : Number(e.target.value))} aria-label={`${QUOTA_LABELS[key]} ${tier}`} />
                  )}
                </td>
              ))}
              <td className="pf-muted">{data.limits[key] ? data.limits[key].map((v) => (MB_KEYS.has(key) ? formatBytes(v) : v.toLocaleString())).join(" – ") : "on / off"}</td>
            </tr>
          ))}
        </Table>
        <div className="pf-row-end">
          <button type="button" className="pf-btn" onClick={() => setQuotas(data.defaults)}>Reset to defaults</button>
          <button type="submit" className="pf-btn pf-btn-primary" disabled={state.busy}>Save quotas</button>
        </div>
      </form>

      <h2 className="pf-section-title">Cost assumptions</h2>
      <form className="ad-form-grid" onSubmit={(e) => { e.preventDefault(); run("/config/costs", costs, "PUT"); }}>
        {[["r2StoragePerGbMonth", "R2 $ per GB-month"], ["r2FreeGb", "R2 free GB"], ["aiCostPerCredit", "AI $ per credit"], ["vipMonthlyPrice", "VIP monthly price $"]].map(([key, label]) => (
          <label key={key} className="pf-field"><span>{label}</span><input type="number" step="any" min="0" value={costs[key]} onChange={(e) => setCosts((c) => ({ ...c, [key]: Number(e.target.value) }))} /></label>
        ))}
        <div className="pf-row-end"><button type="submit" className="pf-btn pf-btn-primary">Save costs</button></div>
      </form>

      <h2 className="pf-section-title">Blocked terms</h2>
      <p className="pf-hint">One per line. Added to the built-in list for posts, comments, bios, game titles and ticket subjects.</p>
      <form onSubmit={(e) => { e.preventDefault(); run("/config/blocked-terms", { terms: terms.split("\n").map((t) => t.trim()).filter(Boolean) }, "PUT"); }}>
        <textarea className="pf-input" rows={6} value={terms} onChange={(e) => setTerms(e.target.value)} aria-label="Blocked terms" />
        <div className="pf-row-end"><button type="submit" className="pf-btn pf-btn-primary">Save terms</button></div>
      </form>
    </>
  );
}

function Events() {
  const { data, loading, error, reload } = useApi(A + "/events");
  const [state, run] = useAction(reload);
  const [form, setForm] = useState({ title: "", description: "", startsAt: "", endsAt: "", vipOnly: false, featured: true });
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));
  const create = async (e) => {
    e.preventDefault();
    const r = await run("/events", { ...form, startsAt: new Date(form.startsAt).toISOString(), endsAt: new Date(form.endsAt).toISOString() });
    if (r) setForm({ title: "", description: "", startsAt: "", endsAt: "", vipOnly: false, featured: true });
  };
  return (
    <>
      <form className="pf-card" onSubmit={create} style={{ marginBottom: "1rem" }}>
        <h2>New community event</h2>
        <label className="pf-field"><span>Title</span><input value={form.title} onChange={set("title")} required minLength={3} maxLength={100} /></label>
        <label className="pf-field"><span>Description</span><textarea rows={3} value={form.description} onChange={set("description")} required maxLength={2000} /></label>
        <div className="ad-form-grid">
          <label className="pf-field"><span>Starts</span><input type="datetime-local" value={form.startsAt} onChange={set("startsAt")} required /></label>
          <label className="pf-field"><span>Ends</span><input type="datetime-local" value={form.endsAt} onChange={set("endsAt")} required /></label>
        </div>
        <div className="pf-row-wrap">
          <label className="pf-check"><input type="checkbox" checked={form.featured} onChange={set("featured")} /> Feature on Community</label>
          <label className="pf-check"><input type="checkbox" checked={form.vipOnly} onChange={set("vipOnly")} /> VIP-exclusive</label>
        </div>
        <ErrorNote error={state.error} />
        <div className="pf-row-end"><button type="submit" className="pf-btn pf-btn-primary" disabled={state.busy}>Create event</button></div>
      </form>
      <ErrorNote error={error} />
      {loading && !data ? <Loading /> : (
        <Table head={["Event", "When", "", ""]} empty={data && !data.events.length ? "No events yet." : null}>
          {data?.events.map((ev) => (
            <tr key={ev.id}>
              <td><strong>{ev.title}</strong><div className="pf-muted">{ev.description.slice(0, 160)}</div></td>
              <td>{new Date(ev.startsAt).toLocaleString()} – {new Date(ev.endsAt).toLocaleString()}</td>
              <td>{ev.vipOnly && <span className="pf-kind">VIP</span>} {ev.featured && <span className="pf-kind">featured</span>}</td>
              <td><button type="button" className="pf-btn pf-btn-small pf-btn-danger" onClick={() => window.confirm("Delete this event?") && run(`/events/${ev.id}`, undefined, "DELETE")}>Delete</button></td>
            </tr>
          ))}
        </Table>
      )}
    </>
  );
}

function AiUsage() {
  const { data, loading, error } = useApi(A + "/ai-usage");
  if (loading && !data) return <Loading />;
  if (error) return <ErrorNote error={error} />;
  return (
    <>
      <h2 className="pf-section-title">By month</h2>
      <Table head={["Month", "Credits", "Requests", "Est. cost"]} empty={!data.history.length ? "No Studio AI usage yet." : null}>
        {data.history.map((h) => <tr key={h.month}><td>{h.month}</td><td className="num">{h.credits.toLocaleString()}</td><td className="num">{h.requests.toLocaleString()}</td><td className="num">{money(h.cost)}</td></tr>)}
      </Table>
      <h2 className="pf-section-title">Top users in {data.month}</h2>
      <Table head={["User", "Credits", "Requests", "Input", "Est. cost"]} empty={!data.top.length ? "No usage this month." : null}>
        {data.top.map((r) => <tr key={r.user.id}><td><AuthorName author={r.user} /></td><td className="num">{r.credits}</td><td className="num">{r.requests}</td><td className="num">{(r.inputChars / 1000).toFixed(0)}k chars</td><td className="num">{money(r.cost)}</td></tr>)}
      </Table>
    </>
  );
}

function Storage() {
  const { data, loading, error, reload } = useApi(A + "/storage");
  const [state, run] = useAction(reload);
  return (
    <>
      <div className="pf-row-wrap" style={{ marginBottom: "0.7rem" }}>
        <button type="button" className="pf-btn pf-btn-primary pf-btn-small" disabled={state.busy} onClick={() => run("/storage/cleanup", {})}>{state.busy ? "Cleaning…" : "Clean up orphaned files"}</button>
        <span className="pf-hint">Deletes stored files no project, version, build or media item references (older than 1 hour), expired preview links and old rate-limit rows.</span>
      </div>
      <ErrorNote error={error || state.error} />
      {state.result && <div className="pf-note"><span>Checked {state.result.owners} creators: removed {state.result.deleted} files ({formatBytes(state.result.freed)}) and {state.result.expiredTokens} expired links.</span></div>}
      {loading && !data ? <Loading /> : (
        <Table head={["Creator", "Stored", "Files"]} empty={data && !data.top.length ? "Nothing stored yet." : null}>
          {data?.top.map((r) => <tr key={r.user.id}><td><AuthorName author={r.user} /></td><td className="num">{formatBytes(r.bytes)}</td><td className="num">{r.blobs}</td></tr>)}
        </Table>
      )}
    </>
  );
}

function Email() {
  const { data, loading, error, reload } = useApi(A + "/email");
  const [state, run] = useAction(reload);
  const [to, setTo] = useState("");
  return (
    <>
      <div className={"pf-note" + (data && !data.provider ? " pf-note-error" : "")}>
        <span>{data?.provider ? `Outbound email is sent through ${data.provider}.` : "No outbound email provider is configured, so replies and receipts are recorded here but not delivered. Set RESEND_API_KEY (with digitbox.dev verified in Resend) to enable sending. Inbound mail to support@digitbox.dev still creates tickets."}</span>
      </div>
      <form className="pf-search" onSubmit={(e) => { e.preventDefault(); run("/email/test", to ? { to } : {}); }}>
        <input className="pf-input" type="email" value={to} onChange={(e) => setTo(e.target.value)} placeholder="Send a test to (default: support inbox or you)" aria-label="Test recipient" />
        <button type="submit" className="pf-btn pf-btn-small" disabled={state.busy}>Send test</button>
      </form>
      <ErrorNote error={error || state.error} />
      {state.result && <div className="pf-note"><span>Test result: {state.result.status}{state.result.error ? " — " + state.result.error : ""}</span></div>}
      {loading && !data ? <Loading /> : (
        <Table head={["To", "Subject", "Status", "When"]} empty={data && !data.emails.length ? "No emails yet." : null}>
          {data?.emails.map((m) => (
            <tr key={m.id}>
              <td>{m.to_addr}</td>
              <td>{m.subject}{m.ref && <div className="ad-json">{m.ref}</div>}</td>
              <td><span className={m.status === "sent" ? "ad-ok" : "ad-warn"}>{m.status.replace("_", " ")}</span>{m.error && <div className="pf-muted">{m.error}</div>}</td>
              <td>{timeAgo(m.createdAt)}</td>
            </tr>
          ))}
        </Table>
      )}
    </>
  );
}

function Audit() {
  const [before, setBefore] = useState(null);
  const [pages, setPages] = useState([]);
  const { data, loading, error } = useApi(A + "/audit" + (before ? "?before=" + before : ""), [before]);
  const entries = data?.entries || [];
  return (
    <>
      <ErrorNote error={error} />
      {loading && !data ? <Loading /> : (
        <Table head={["When", "Who", "Action", "Target", "Details"]} empty={data && !entries.length ? "No audit entries." : null}>
          {entries.map((e) => (
            <tr key={e.id}>
              <td>{new Date(e.createdAt).toLocaleString()}</td>
              <td>{e.actor ? <AuthorName author={e.actor} /> : "system"}</td>
              <td><code>{e.action}</code></td>
              <td>{e.targetType}{e.targetId && <div className="ad-json">{e.targetId}</div>}</td>
              <td className="ad-json">{e.details ? JSON.stringify(e.details).slice(0, 300) : ""}</td>
            </tr>
          ))}
        </Table>
      )}
      <div className="pf-row-end">
        <button type="button" className="pf-btn pf-btn-small" disabled={!pages.length} onClick={() => { const prev = [...pages]; const b = prev.pop(); setPages(prev); setBefore(b ?? null); }}>Newer</button>
        <button type="button" className="pf-btn pf-btn-small" disabled={!data?.nextBefore} onClick={() => { setPages((p) => [...p, before]); setBefore(data.nextBefore); }}>Older</button>
      </div>
    </>
  );
}

const PANELS = { overview: Overview, users: Users, moderation: Moderation, posts: Posts, games: Games, projects: Projects, support: Support, config: Config, events: Events, ai: AiUsage, storage: Storage, email: Email, audit: Audit };

export default function PlatformAdmin() {
  const account = useAccount();
  const [tab, setTab] = useState("overview");
  const access = useApi(account.user ? A + "/overview" : null, [account.user?.id]);
  useEffect(() => {
    const read = () => {
      const hash = window.location.hash.replace("#", "");
      if (PANELS[hash]) setTab(hash);
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  const choose = (id) => {
    setTab(id);
    window.history.replaceState(null, "", "#" + id);
  };
  if (account.loading) return <Loading />;
  if (!account.user) return <SignInPrompt what="open the admin dashboard" />;
  if (access.loading && !access.data) return <Loading label="Checking admin access…" />;
  if (access.error) return <div className="pf-page"><ErrorNote error={access.error} /></div>;
  const Panel = PANELS[tab];
  const counts = access.data?.counts || {};
  const tabs = TABS.map((t) => ({ ...t, count: t.id === "moderation" ? counts.openReports : t.id === "support" ? counts.openTickets : 0 }));
  return (
    <div className="pf-page">
      <Head><title>Platform admin · DigitBox</title><meta name="robots" content="noindex" /></Head>
      <PageHeader title="Platform admin" icon="shield" subtitle="Every change made here is recorded in the audit log." actions={<Link className="pf-btn pf-btn-small" href="/admin">Other admin tools</Link>} />
      <Tabs tabs={tabs} value={tab} onChange={choose} label="Admin sections" />
      <Panel />
    </div>
  );
}
