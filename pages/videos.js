import Head from "next/head";
import { useEffect, useMemo, useState } from "react";
import Icon from "../components/Icon";
import { SkeletonGrid, VideoCard } from "../components/Cards";
import { CHANNELS, SCHOOL_CATEGORIES, YOUTUBE_CATEGORIES, channelUrl } from "../lib/catalog";
import { browserTimeZone } from "../lib/schoolHours";
import { useVideos } from "../lib/useVideos";
import { schoolHoursNow, useYouTubeFeed } from "../lib/useYouTube";
import { YouTubeAttribution } from "../components/YouTubeLogo";

const CHANNEL = CHANNELS[0];
const CHANNEL_CHIP = "channel";
const POPULAR = { id: "", label: "Popular" };

// The categories the server offers right now: only those YouTube currently
// has a chart for (they vary by country), or the school-hours shelves.
const categoryCache = new Map();
function useCategories() {
  const mode = typeof window !== "undefined" && schoolHoursNow() ? "s" : "o";
  const [categories, setCategories] = useState(categoryCache.get(mode) || []);
  useEffect(() => {
    if (categoryCache.has(mode)) {
      setCategories(categoryCache.get(mode));
      return undefined;
    }
    let active = true;
    const search = new URLSearchParams({ feed: "categories", m: mode });
    const zone = browserTimeZone();
    if (zone) search.set("tz", zone);
    fetch("/api/youtube?" + search.toString())
      .then((response) => (response.ok ? response.json() : null))
      .then((body) => {
        const labels = new Map([...YOUTUBE_CATEGORIES, ...SCHOOL_CATEGORIES].map((category) => [category.id, category.label]));
        const found = (body?.categories || [])
          .filter((category) => category && labels.has(category.id))
          .map((category) => ({ id: category.id, label: labels.get(category.id) }));
        // Only a real answer is kept for the session; a failure is retried next visit.
        if (found.length) categoryCache.set(mode, found);
        if (active) setCategories(found);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [mode]);
  return categories;
}

export default function VideosPage() {
  const [chip, setChip] = useState("");
  const categories = useCategories();
  // A chip from before a school-hours switch falls back to Popular.
  const chipGone = chip && chip !== CHANNEL_CHIP && categories.length > 0 && !categories.some((item) => item.id === chip);
  useEffect(() => {
    if (chipGone) setChip("");
  }, [chipGone]);
  const chips = [POPULAR, ...categories, ...(CHANNEL ? [{ id: CHANNEL_CHIP, label: CHANNEL.name }] : [])];
  const ownVideos = useVideos();
  const onChannel = chip === CHANNEL_CHIP;
  const feed = useYouTubeFeed("videos", { category: chip }, { enabled: !onChannel });

  const ownLong = useMemo(() => ownVideos.filter((video) => !video.short), [ownVideos]);
  // Before the API key is set up (or if YouTube is unavailable) the page
  // shows the channel's uploads instead of an empty grid.
  const youtubeOff = feed.configured === false || (Boolean(feed.error) && !feed.videos.length && !feed.loading);
  const showChannel = onChannel || youtubeOff;
  const list = showChannel ? ownLong : feed.videos.filter((video) => !video.short);
  const label = showChannel ? (CHANNEL ? CHANNEL.name : "Videos") : chips.find((item) => item.id === chip)?.label || "Popular";

  return (
    <>
      <Head>
        <title>Videos - DigitBox</title>
        <meta name="description" content="Popular videos across gaming, music, movies and more, plus uploads from the DigitBox channel." />
        <meta name="robots" content="noindex,follow" />
      </Head>

      <div className="hub-page">
        {feed.configured !== false && (
          <div className="hub-chips" role="tablist" aria-label="Video categories">
            {chips.map((item) => (
              <button
                key={item.id || "popular"}
                type="button"
                role="tab"
                aria-selected={chip === item.id}
                className={"hub-chip" + (chip === item.id ? " is-active" : "")}
                onClick={() => setChip(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
        )}

        <div className="hub-page-head">
          <div>
            <span className="hub-kicker">VIDEOS</span>
            <h1>{label}</h1>
            <p>{showChannel ? "Uploads from DigitBox's own channel." : "What's popular on YouTube right now."}</p>
          </div>
          <div className="hub-shelf-actions">
            <YouTubeAttribution href={showChannel && CHANNEL ? channelUrl(CHANNEL.id) : undefined} />
            {showChannel && CHANNEL && (
              <a className="hub-pill-btn is-inverse" href={channelUrl(CHANNEL.id) + "?sub_confirmation=1"} target="_blank" rel="noopener noreferrer">
                Subscribe
              </a>
            )}
          </div>
        </div>

        {!showChannel && feed.loading && !feed.videos.length ? (
          <SkeletonGrid count={12} />
        ) : list.length === 0 ? (
          <div className="hub-empty"><Icon name="videos" /><h3>Nothing here right now</h3><p>Try another category.</p></div>
        ) : (
          <>
            <div className="hub-grid">{list.map((video) => <VideoCard key={video.key} video={video} />)}</div>
            {!showChannel && feed.hasMore && (
              <div className="hub-more">
                <button type="button" className="hub-pill-btn" onClick={feed.loadMore} disabled={feed.loading}>
                  {feed.loading ? "Loading…" : "Show more"}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
}
