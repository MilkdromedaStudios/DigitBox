import Head from "next/head";
import Link from "next/link";
import { useEffect, useState } from "react";
import Icon from "../../components/Icon";
import { AuthorName, Empty, ErrorNote, Loading, PageHeader, Tabs } from "../../components/platform/UI";
import { api } from "../../lib/platformClient";

export default function PlayIndex() {
  const [sort, setSort] = useState("new");
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [state, setState] = useState({ loading: true, games: [], next: null, error: null });

  const load = async (page = 0) => {
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const r = await api(`/api/play/games?sort=${sort}&page=${page}${search ? "&q=" + encodeURIComponent(search) : ""}`);
      setState((s) => ({ loading: false, games: page ? [...s.games, ...r.games] : r.games, next: r.nextPage, error: null }));
    } catch (error) {
      setState((s) => ({ ...s, loading: false, error }));
    }
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(0); }, [sort, search]);

  return (
    <div className="pf-page">
      <Head><title>Community games · DigitBox</title></Head>
      <PageHeader
        icon="games"
        title="Community games"
        subtitle="Games made by DigitBox creators in Studio. Every game runs in a secure sandbox."
        actions={<Link href="/studio" className="pf-btn pf-btn-primary"><Icon name="plus" size={18} /> Make a game</Link>}
      />
      <div className="pf-toolbar">
        <Tabs tabs={[{ id: "new", label: "New" }, { id: "popular", label: "Popular" }]} value={sort} onChange={setSort} label="Sort games" />
        <form className="pf-search" onSubmit={(e) => { e.preventDefault(); setSearch(query.trim()); }}>
          <input className="pf-input" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search games" aria-label="Search games" maxLength={60} />
          <button type="submit" className="pf-btn pf-btn-small" aria-label="Search"><Icon name="search" size={16} /></button>
        </form>
      </div>
      <ErrorNote error={state.error} onRetry={() => load(0)} />
      <div className="pf-game-grid">
        {state.games.map((g) => (
          <article key={g.id} className={"pf-card pf-game-card" + (g.featured ? " is-featured" : "")} style={g.theme?.accent ? { "--game-accent": g.theme.accent } : undefined}>
            <Link href={"/play/" + g.slug} className="pf-game-cover" aria-label={"Play " + g.title}>
              {g.theme?.coverMediaId ? <img src={"/api/media/" + g.theme.coverMediaId} alt="" loading="lazy" /> : <span>{g.title.slice(0, 1)}</span>}
            </Link>
            <h3><Link href={"/play/" + g.slug}>{g.title}</Link></h3>
            <div className="pf-post-meta"><AuthorName author={g.creator} /> <span className="pf-dot">·</span> <span>{g.plays.toLocaleString()} plays</span></div>
            {g.featured && <span className="pf-kind">Featured</span>}
          </article>
        ))}
      </div>
      {state.loading && <Loading />}
      {!state.loading && !state.games.length && !state.error && (
        <Empty icon="games" title="No games yet"><p>Publish the first one from <Link href="/studio">Studio</Link>.</p></Empty>
      )}
      {state.next !== null && !state.loading && <button type="button" className="pf-btn pf-load-more" onClick={() => load(state.next)}>Load more</button>}
    </div>
  );
}
