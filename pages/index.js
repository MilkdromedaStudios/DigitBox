import Head from "next/head";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import Icon from "../components/Icon";
import { LaunchSection } from "../components/platform/Launch";
import { GameCard, SkeletonGrid } from "../components/Cards";
import { byFeature, likeKey } from "../lib/catalog";
import { useLikes } from "../lib/useLikes";
import { useGameCatalog } from "../lib/useHubProjects";
import { readHistory, HISTORY_UPDATED_EVENT } from "../lib/history";
import { GUIDES } from "../lib/guides";

export default function HomePage() {
  const [likes, toggleLike] = useLikes();
  const [history, setHistory] = useState([]);
  const [query, setQuery] = useState("");
  const { games, ready } = useGameCatalog();
  useEffect(() => {
    const refresh = () => setHistory(readHistory());
    refresh();
    window.addEventListener(HISTORY_UPDATED_EVENT, refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener(HISTORY_UPDATED_EVENT, refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);
  const featured = useMemo(() => byFeature(games).slice(0, 12), [games]);
  const recent = history.filter(item => item.key.startsWith("game:")).map(item => games.find(game => game.key === item.key)).filter(Boolean).slice(0, 6);
  const results = games.filter(game => (game.title + " " + game.genre).toLowerCase().includes(query.trim().toLowerCase())).slice(0, 24);
  const card = game => <GameCard key={game.key} game={game} liked={likes.includes(likeKey(game))} onToggleLike={toggleLike} />;
  return <>
    <Head><title>DigitBox — Your gaming universe</title><meta name="description" content="Play browser games, discover community Minecraft builds, and manage your game saves in one place." /></Head>
    <div className="hub-page dbx-launchpad">
      <section className="dbx-hero">
        <div className="dbx-hero-copy">
          <Link href="/studio" className="dbx-hero-new"><span className="dbx-launch-dot" aria-hidden="true"/> New in DigitBox 3.0: make your own games in Studio <Icon name="chevron" size={15}/></Link>
          <span className="dbx-eyebrow"><i/> DIGITBOX / PLAY</span>
          <h1>Your next<br/>adventure awaits.</h1>
          <p>Discover browser games, launch Minecraft builds, and pick up where you left off.</p>
          <div className="dbx-actions"><Link href="/games" className="hub-pill-btn is-primary"><Icon name="play" size={19}/> Explore games</Link><Link href="/projects/minecraft" className="hub-pill-btn">Minecraft <Icon name="chevron" size={17}/></Link></div>
        </div>
        <div className="dbx-hero-art" aria-hidden="true"><div className="dbx-orbit"/><Icon name="games" size={112} strokeWidth={1.2}/><span>PLAY • DISCOVER • REPEAT</span></div>
      </section>
      <LaunchSection />
      <div className="dbx-quick">
        {[["minecraft","Minecraft","Explore community builds","/projects/minecraft"],["roblox","Roblox","Discover experiences","/roblox"],["cloud","Save vault","Manage your local backups","/saves"],["grid","Apps","AI, videos and more","/misc"]].map(([icon,title,description,href]) => <Link key={href} href={href} className="dbx-quick-card"><span className="dbx-quick-icon"><Icon name={icon} size={26}/></span><div><strong>{title}</strong><small>{description}</small></div><Icon name="chevron" size={17}/></Link>)}
      </div>
      {recent.length > 0 && <section className="hub-shelf"><div className="hub-shelf-head"><div><h2><Icon name="history"/> Continue playing</h2><p className="hub-shelf-sub">Recently played on this device</p></div><Link href="/library#history" className="hub-pill-btn">History</Link></div><div className="hub-grid">{recent.map(card)}</div></section>}
      <section className="hub-shelf"><div className="hub-shelf-head"><div><h2><Icon name="games"/> Discover games</h2><p className="hub-shelf-sub">Find your next favorite.</p></div><Link href="/games" className="hub-pill-btn">All games <Icon name="chevron" size={16}/></Link></div>
        <label className="dbx-search"><Icon name="search" size={20}/><input type="search" aria-label="Find a game" placeholder="Search titles or genres" value={query} onChange={e=>setQuery(e.target.value)}/></label>
        {!ready ? <SkeletonGrid count={8}/> : <div className="hub-grid">{(query.trim()?results:featured).map(card)}</div>}
        {ready && query.trim() && !results.length && <p>No games match that search.</p>}
      </section>
      <section className="hub-shelf"><div className="hub-shelf-head"><div><h2><Icon name="posts"/> Player guides</h2><p className="hub-shelf-sub">Get more out of your games.</p></div><Link href="/guides" className="hub-pill-btn">All guides</Link></div><div className="hub-guide-grid">{GUIDES.slice(0,3).map(guide=><article className="hub-guide-card" key={guide.slug}><span className="hub-guide-meta">{guide.readingTime}</span><h3><Link href={"/guides/"+guide.slug}>{guide.title}</Link></h3><p>{guide.description}</p></article>)}</div></section>
      <section className="hub-banner"><span className="hub-banner-icon"><Icon name="pro" size={28}/></span><div><span className="hub-kicker">DIGITBOX VIP</span><h2>Create more. $1.99/month.</h2><p>More Studio storage and AI, premium templates, scheduled releases, creator analytics, the full Nexus Sidebar and Pro AI. Cancel anytime.</p></div><Link href="/vip" className="hub-pill-btn is-primary">Explore VIP</Link></section>
    </div>
  </>;
}
