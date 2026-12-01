import Head from "next/head";
import Link from "next/link";

export default function TermsPage() {
  return (
    <>
      <Head>
        <title>Terms of Use | DigitBox</title>
        <meta name="description" content="The terms for using DigitBox, including the YouTube Terms of Service that apply to videos." />
      </Head>

      <article className="section content-page">
        <p className="post-meta">DIGITBOX TERMS</p>
        <h1>Terms of use</h1>
        <p>
          These terms apply to digitbox.dev. By using DigitBox you agree to
          them and to the <Link href="/privacy" className="text-link">Privacy Policy</Link>.
          They were last updated on December 1, 2026.
        </p>

        <h2>Videos from YouTube</h2>
        <p>
          DigitBox uses YouTube API Services to show videos. By using DigitBox
          you agree to be bound by the{" "}
          <a className="text-link" href="https://www.youtube.com/t/terms" target="_blank" rel="noreferrer">
            YouTube Terms of Service
          </a>
          . Videos play in YouTube&apos;s own player, so YouTube&apos;s rules,
          content, and any ads it shows apply. DigitBox is not run by, endorsed
          by, or affiliated with YouTube or Google.
        </p>

        <h2>Games and other content</h2>
        <p>
          Cloud games are provided as they are, for fun. Some are made by
          other creators, who keep the credit and rights to their work. Game
          saves, likes, and history are kept in your own browser, so clearing
          it removes them.
        </p>

        <h2 id="minecraft">Minecraft builds</h2>
        <p>
          The Minecraft page is an unofficial launcher for community-made
          Eaglercraft builds. DigitBox is not affiliated with, endorsed by, or
          an official service of Mojang or Microsoft, and Minecraft is their
          trademark. Builds are made by other developers, who keep the credit
          and rights to their work. DigitBox can&apos;t promise any build will
          work on every device or keep your worlds, so back up anything you
          care about.
        </p>

        <h2 id="community-builds">Submitting a community build</h2>
        <p>When you submit a build from the Minecraft page, you confirm that:</p>
        <ul>
          <li>you made the build, or you have permission to share it, and sharing it doesn&apos;t break anyone else&apos;s license or rights;</li>
          <li>it is a working game build hosted in a public GitHub repository;</li>
          <li>it contains no malware, cryptocurrency miners, phishing, account or token stealers, hidden tracking, or code that attacks players or DigitBox;</li>
          <li>its name, description and content are suitable for a general audience and don&apos;t harass, impersonate or target anyone.</li>
        </ul>
        <p>
          You keep ownership of your build. By submitting it you let DigitBox
          list it, link to its source, and stream the version you submitted to
          players through the site. Every submission is reviewed before it
          appears, and DigitBox may decline, edit the listing details of, or
          remove any build at any time and for any reason, including after a
          copyright or safety complaint. Rights holders can ask for a build to
          be taken down by opening an issue on the{" "}
          <a className="text-link" href="https://github.com/MilkdromedaStudios/DigitBox/issues" target="_blank" rel="noreferrer">
            DigitBox GitHub repository
          </a>
          .
        </p>

        <h2>Accounts and DigitBox Pro</h2>
        <p>
          Keep your login details private. DigitBox Pro is a monthly
          subscription billed through Stripe. You can cancel anytime from your
          profile, and Pro stays active until the end of the paid period.
        </p>

        <h2>Using DigitBox fairly</h2>
        <p>
          Don&apos;t try to break, overload, or misuse the site or its accounts,
          and don&apos;t use it to harm or harass anyone. DigitBox may change or
          remove features at any time.
        </p>

        <div className="gallery-actions">
          <Link href="/" className="auth-btn action-btn">Back to DigitBox</Link>
          <Link href="/privacy" className="auth-btn action-btn">Privacy</Link>
        </div>
      </article>
    </>
  );
}
