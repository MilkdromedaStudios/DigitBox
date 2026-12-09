import Head from "next/head";
import Link from "next/link";
import { useRouter } from "next/router";
import { useMemo, useState } from "react";
import Icon from "../components/Icon";
import { CatalogCard, SkeletonGrid } from "../components/Cards";
import { CHANNELS, channelUrl, likeKey, searchCatalog } from "../lib/catalog";
import { useAllGames } from "../lib/useHubProjects";
import { useLikes } from "../lib/useLikes";
import { useVideos } from "../lib/useVideos";
import { useYouTubeFeed } from "../lib/useYouTube";
import { YouTubeAttribution } from "../components/YouTubeLogo";
import { Cards as RobloxCards, useRobloxSearch } from "../components/RobloxParts";
import { readPlaceId, rememberSavedGame } from "../lib/robloxLinks";

const FILTERS = [
  ["all", "All"],
  ["video", "Videos"],
  ["short", "Shorts"],
  ["game", "Games"],
  ["roblox", "Roblox"],
  ["post", "Posts"],
];

// Every YouTube results page is a 100-unit search; three pages is plenty.
const MAX_YOUTUBE_RESULTS = 60;
const CHANNEL = CHANNELS[0];

export default function SearchPage() {
  const router = useRouter();
  const ownVideos = useVideos();
  const [likes, toggleLike] = useLikes();
  const [kind, setKind] = useState("all");
  const query = typeof router.query.q === "string" ? router.query.q.trim() : "";
  const youtube = useYouTubeFeed("search", { q: query }, { enabled: Boolean(query) });

  // YouTube's policies don't allow other content to be mixed into YouTube
  // results, so DigitBox's games and posts, and the channel's own uploads,
  // each get their own section.
  const allGames = useAllGames();
  const matches = useMemo(() => searchCatalog(query, ownVideos, allGames), [query, ownVideos, allGames]);
  const local = matches.filter((item) => item.kind !== "video");
  const localShown = kind === "all" ? local : local.filter((item) => item.kind === kind);
  const ownMatches = matches.filter((item) => item.kind === "video");
  const youtubeTab = kind === "all" || kind === "video" || kind === "short";
  // Videos and Shorts tabs filter YouTube's list; its order is kept as ranked.
  const videoFilter = (video) => (kind === "short" ? video.short : kind === "video" ? !video.short : true);
  // The channel's own matches come from DigitBox's list, not YouTube search, so
  // they get their own section and YouTube's results stay as YouTube ranked them.
  const ownShown = youtubeTab ? ownMatches.filter(videoFilter) : [];
  const youtubeShown = youtubeTab ? youtube.videos.filter(videoFilter) : [];
  const youtubeOn = youtube.configured !== false;
  // Roblox experiences from all of Roblox (all-ages only, /api/roblox/search).
  const robloxTab = kind === "all" || kind === "roblox";
  const [roblox, loadMoreRoblox] = useRobloxSearch(robloxTab ? query : "");
  const robloxShown = robloxTab ? roblox.games : [];
  // useRobloxSearch skips one-letter text and bare place IDs (e.g. "2048").
  const robloxActive = robloxTab && query.length >= 2 && !readPlaceId(query);
  const robloxPending = robloxActive && (roblox.status === "loading" || roblox.status === "idle");
  const total = localShown.length + ownShown.length + youtubeShown.length + robloxShown.length;
  // The YouTube and Roblox sections show their own loading and error states.
  const youtubePending = youtubeTab && (youtube.loading || (youtubeOn && youtube.error));

  function saveRoblox(game) {
    if (!likes.includes(game.key)) rememberSavedGame(game);
    toggleLike(game);
  }

  const card = (item) => (
    <CatalogCard key={item.key} item={item} layout="row" liked={likes.includes(likeKey(item))} onToggleLike={toggleLike} />
  );

  return (
    <>
      <Head>
        <title>{(query ? query + " - " : "") + "Search - DigitBox"}</title>
        <meta name="robots" content="noindex" />
      </Head>

      <div className="hub-page">
        <div className="hub-chips" role="tablist" aria-label="Filter results">
          {FILTERS.map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={kind === value}
              className={"hub-chip" + (kind === value ? " is-active" : "")}
              onClick={() => setKind(value)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="hub-page-head">
          <div>
            <span className="hub-kicker">SEARCH</span>
            <h1>{query ? "Results for “" + query + "”" : "Search DigitBox"}</h1>
          </div>
        </div>

        {!router.isReady ? null : !query ? (
          <div className="hub-empty"><Icon name="search" /><h3>What do you want to watch or play?</h3><p>Search YouTube videos and Shorts, games, Roblox experiences and posts using the bar at the top.</p></div>
        ) : (
          <>
            {localShown.length > 0 && (
              <section className="hub-shelf">
                <div className="hub-shelf-head"><h2><Icon name="home" />On DigitBox</h2></div>
                <div className="hub-list">{localShown.map(card)}</div>
              </section>
            )}

            {robloxActive && (
              <section className="hub-shelf">
                <div className="hub-shelf-head">
                  <h2><Icon name="roblox" />Roblox experiences</h2>
                  <Link className="hub-pill-btn" href={"/roblox?q=" + encodeURIComponent(query)}>Open Roblox</Link>
                </div>
                {robloxPending && !robloxShown.length ? (
                  <SkeletonGrid count={4} />
                ) : roblox.status === "error" && !robloxShown.length ? (
                  <p className="hub-count">Roblox search isn&apos;t answering right now. Try again in a moment.</p>
                ) : robloxShown.length ? (
                  <>
                    <RobloxCards games={kind === "all" ? robloxShown.slice(0, 8) : robloxShown} likes={likes} onSave={saveRoblox} />
                    {kind === "all" && robloxShown.length > 8 ? (
                      <div className="hub-more"><button type="button" className="hub-pill-btn" onClick={() => setKind("roblox")}>All Roblox results</button></div>
                    ) : kind === "roblox" && roblox.next ? (
                      <div className="hub-more">
                        <button type="button" className="hub-pill-btn" onClick={loadMoreRoblox} disabled={roblox.status === "more"}>
                          {roblox.status === "more" ? "Loading…" : "More results"}
                        </button>
                      </div>
                    ) : null}
                  </>
                ) : (
                  <p className="hub-count">No all-ages Roblox experiences matched.</p>
                )}
              </section>
            )}

            {ownShown.length > 0 && (
              <section className="hub-shelf">
                <div className="hub-shelf-head">
                  <h2><Icon name="user" />{CHANNEL ? "From " + CHANNEL.name : "From the DigitBox channel"}</h2>
                  {CHANNEL && <YouTubeAttribution href={channelUrl(CHANNEL.id)} label="Channel on" />}
                </div>
                <div className="hub-list">{ownShown.map(card)}</div>
              </section>
            )}

            {youtubeOn && youtubeTab && (
              <section className="hub-shelf">
                <div className="hub-shelf-head">
                  <h2><Icon name="videos" />From YouTube</h2>
                  <YouTubeAttribution href={"https://www.youtube.com/results?search_query=" + encodeURIComponent(query)} label="Results from" />
                </div>
                {youtube.loading && !youtubeShown.length ? (
                  <SkeletonGrid count={4} />
                ) : youtube.error && !youtubeShown.length ? (
                  <p className="hub-count">YouTube search isn&apos;t available right now. Try again in a little while.</p>
                ) : youtubeShown.length ? (
                  <>
                    <div className="hub-list">{youtubeShown.map(card)}</div>
                    {youtube.hasMore && youtube.videos.length < MAX_YOUTUBE_RESULTS && (
                      <div className="hub-more">
                        <button type="button" className="hub-pill-btn" onClick={youtube.loadMore} disabled={youtube.loading}>
                          {youtube.loading ? "Loading…" : "More results"}
                        </button>
                      </div>
                    )}
                  </>
                ) : (
                  <p className="hub-count">{kind === "short" ? "No YouTube Shorts matched." : "No YouTube videos matched."}</p>
                )}
              </section>
            )}

            {total === 0 && !youtubePending && !robloxPending && !(robloxActive && roblox.status === "error") && (
              <div className="hub-empty"><Icon name="search" /><h3>No results</h3><p>Try a different word, or check the spelling.</p></div>
            )}
          </>
        )}
      </div>
    </>
  );
}
