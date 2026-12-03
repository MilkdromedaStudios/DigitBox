import Head from "next/head";
import Link from "next/link";
import Icon from "../../components/Icon";
import { GUIDES, getGuide } from "../../lib/guides";

// Guide text is plain strings; `backticks` mark inline code.
function Text({ children }) {
  return String(children)
    .split(/(`[^`]+`)/)
    .map((part, index) => (part.length > 2 && part.startsWith("`") && part.endsWith("`") ? <code key={index}>{part.slice(1, -1)}</code> : part));
}

export default function GuideArticlePage({ guide }) {
  return (
    <>
      <Head>
        <title>{guide.title + " | DigitBox Guides"}</title>
        <meta name="description" content={guide.description} />
        <meta name="robots" content="index,follow,max-image-preview:large" />
        <link rel="canonical" href={"https://digitbox.dev/guides/" + guide.slug} />
        <meta property="og:type" content="article" />
        <meta property="og:title" content={guide.title} />
        <meta property="og:description" content={guide.description} />
      </Head>
      <article className="section content-page hub-guide-article">
        <nav className="hub-guide-breadcrumb" aria-label="Breadcrumb">
          <Link href="/">Home</Link><span aria-hidden="true">/</span><Link href="/guides">Guides</Link>
        </nav>
        <p className="post-meta">{(guide.category === "games" ? "GAME GUIDE" : "DIGITBOX GUIDE") + " · " + guide.readingTime.toUpperCase()}</p>
        <h1>{guide.title}</h1>
        <p className="hub-guide-intro">{guide.intro}</p>
        <p className="hub-guide-reviewed">Last reviewed: {guide.updated}</p>
        {guide.play && (
          <Link className="hub-guide-play" href={guide.play.href}>
            <Icon name="games" size={18} /> {guide.play.label}
          </Link>
        )}
        <div className="hub-guide-body">
          {guide.sections.map((section) => (
            <section key={section.heading}>
              <h2>{section.heading}</h2>
              {(section.paragraphs || []).map((paragraph, index) => <p key={index}><Text>{paragraph}</Text></p>)}
              {section.code && (
                <pre className="hub-guide-code"><code>{section.code}</code></pre>
              )}
              {(section.after || []).map((paragraph, index) => <p key={"a" + index}><Text>{paragraph}</Text></p>)}
              {section.bullets && (
                <ul>{section.bullets.map((item) => <li key={item}><Text>{item}</Text></li>)}</ul>
              )}
            </section>
          ))}
        </div>
        <div className="hub-guide-related">
          {guide.play && <Link href={guide.play.href}><Icon name="games" size={17} /> {guide.play.label}</Link>}
          <Link href="/guides"><Icon name="posts" size={17} /> Browse all DigitBox guides</Link>
          <Link href="/games"><Icon name="games" size={17} /> Explore games</Link>
        </div>
      </article>
    </>
  );
}

export async function getStaticPaths() {
  return { paths: GUIDES.map((guide) => ({ params: { guide: guide.slug } })), fallback: false };
}

export async function getStaticProps({ params }) {
  const guide = getGuide(params.guide);
  return guide ? { props: { guide } } : { notFound: true };
}
