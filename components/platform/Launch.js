import Link from "next/link";
import Icon from "../Icon";

// The DigitBox 3.0 launch: a release section on the home page and a
// compact launch banner at the top of Community.

const FEATURES = [
  { icon: "studio", title: "Studio", text: "Build games in your browser with a visual level editor, code and an AI helper. Publish when you're ready.", href: "/studio", cta: "Start building" },
  { icon: "community", title: "Community", text: "Share what you're making, post releases and cheer on other creators.", href: "/community", cta: "Join in" },
  { icon: "play", title: "Community games", text: "Play games made by DigitBox creators, with cloud saves.", href: "/play", cta: "Play now" },
  { icon: "pro", title: "DigitBox VIP", text: "More storage, more AI, premium templates, scheduled releases and creator analytics.", href: "/vip", cta: "See VIP" },
];

export function LaunchSection() {
  return (
    <section className="dbx-launch" aria-labelledby="dbx-launch-title">
      <div className="dbx-launch-head">
        <span className="dbx-launch-tag"><span className="dbx-launch-dot" aria-hidden="true" /> NEW RELEASE · DIGITBOX 3.0</span>
        <h2 id="dbx-launch-title">Make games. Share them. Play what others build.</h2>
        <p>DigitBox is now a place to create, not just play. Everything below is free to start.</p>
        <div className="dbx-actions">
          <Link href="/studio" className="hub-pill-btn is-primary"><Icon name="studio" size={18} /> Open Studio</Link>
          <Link href="/changelog" className="hub-pill-btn">What's new <Icon name="chevron" size={16} /></Link>
        </div>
      </div>
      <div className="dbx-launch-grid">
        {FEATURES.map((f) => (
          <Link key={f.href} href={f.href} className="dbx-launch-card">
            <span className="dbx-launch-icon"><Icon name={f.icon} size={24} /></span>
            <strong>{f.title}</strong>
            <span>{f.text}</span>
            <em>{f.cta} <Icon name="chevron" size={14} /></em>
          </Link>
        ))}
      </div>
    </section>
  );
}

export function LaunchBanner() {
  return (
    <article className="pf-launch" aria-label="DigitBox 3.0 release">
      <div className="pf-launch-top">
        <span className="dbx-launch-tag"><span className="dbx-launch-dot" aria-hidden="true" /> RELEASE · DIGITBOX 3.0</span>
        <span className="pf-kind">Pinned</span>
      </div>
      <h2>Welcome to the new DigitBox Community</h2>
      <p>
        Build a game in <Link href="/studio">Studio</Link>, publish it to <Link href="/play">Community games</Link> and
        post it here as a release. Share progress, find new games and follow creators you like.
      </p>
      <div className="pf-launch-grid">
        {FEATURES.slice(0, 3).map((f) => (
          <Link key={f.href} href={f.href} className="pf-launch-chip"><Icon name={f.icon} size={18} /> {f.cta}</Link>
        ))}
      </div>
    </article>
  );
}
