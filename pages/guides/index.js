import Head from "next/head";
import Link from "next/link";
import Icon from "../../components/Icon";
import { GUIDES } from "../../lib/guides";

const GROUPS = [
  { id: "games", title: "Game guides", sub: "Beginner guides, tips and the ideas behind the games." },
  { id: "help", title: "DigitBox help", sub: "How DigitBox features work, their limits, and what to try when something goes wrong." },
];

function GuideCard({ guide }) {
  return (
    <article className="hub-guide-card">
      <span className="hub-guide-meta">{guide.readingTime} · Reviewed {guide.updated}</span>
      <h3><Link href={"/guides/" + guide.slug}>{guide.title}</Link></h3>
      <p>{guide.description}</p>
      <Link className="hub-guide-link" href={"/guides/" + guide.slug}>
        Read guide <Icon name="chevron" size={16} />
      </Link>
    </article>
  );
}

export default function GuidesIndexPage() {
  return (
    <>
      <Head>
        <title>Guides and Help - DigitBox</title>
        <meta name="description" content="Original DigitBox guides: beginner guides to Elevator Saga, shapez, A Dark Room and Sandspiel, learning to code with games, and help with game saves, the browser and troubleshooting." />
        <link rel="canonical" href="https://digitbox.dev/guides" />
      </Head>
      <div className="hub-page">
        <header className="hub-page-head">
          <div>
            <span className="hub-kicker">DIGITBOX GUIDES</span>
            <h1>Guides and practical help</h1>
            <p>Beginner guides to the games on DigitBox, written and tested by us, plus clear explanations of how DigitBox works and what to try when something goes wrong.</p>
          </div>
        </header>
        {GROUPS.map((group) => (
          <section key={group.id} aria-labelledby={"guides-" + group.id}>
            <h2 id={"guides-" + group.id} className="hub-guide-section-title">{group.title}</h2>
            <p className="hub-guide-note">{group.sub}</p>
            <div className="hub-guide-grid">
              {GUIDES.filter((guide) => guide.category === group.id).map((guide) => <GuideCard key={guide.slug} guide={guide} />)}
            </div>
          </section>
        ))}
        <p className="hub-guide-note">These guides describe DigitBox's current features and known limitations. The game catalogue and upstream projects can change independently, so check a game's own source information when compatibility matters.</p>
      </div>
    </>
  );
}
