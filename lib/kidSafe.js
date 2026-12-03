// digitbox/lib/kidSafe.js
//
// Which YouTube videos DigitBox shows. The Videos, Shorts, Search and Watch
// pages are for a young audience, so a video has to pass all of these:
//
//   1. Not age-restricted on YouTube.
//   2. Nothing sensitive in its title, tags, channel name or the start of its
//      description (BLOCKED_TERMS: mature games, horror, swearing, gambling,
//      drugs, adult content...).
//   3. About games: YouTube's Gaming category, a video its creator marked as
//      made for kids, or one that names a kid-friendly game (KID_GAMES, e.g.
//      Minecraft or Roblox) in a family-friendly category.
//
// Search also asks YouTube for safeSearch=strict (lib/youtube.js); this is
// the second line, applied to every video from every feed and lookup. Takes
// a raw videos.list item (snippet, status and contentDetails parts).
//
// The lists are deliberately cautious: a false positive just hides a video.

// Matched as whole words, case-insensitively. Keep entries lowercase.
export const BLOCKED_TERMS = [
  // Mature-rated games
  "gta", "gta 5", "gta v", "gta 6", "grand theft auto", "call of duty", "warzone", "mortal kombat",
  "resident evil", "the last of us", "dead by daylight", "outlast", "silent hill", "red dead",
  "cyberpunk 2077", "the callisto protocol", "dead space", "hitman", "manhunt", "postal",
  "scp", "skibidi",
  // Horror and violence
  "horror", "scary", "creepy", "creepypasta", "jumpscare", "jumpscares", "gore", "gory", "bloody",
  "murder", "murderer", "serial killer", "suicide", "self harm", "self-harm", "kill myself", "torture",
  "shooting", "massacre", "terrorist", "beheading",
  // Adult content
  "nsfw", "18+", "+18", "r18", "adult only", "adults only", "mature", "uncensored", "explicit",
  "sex", "sexy", "sexual", "porn", "nude", "nudes", "naked", "onlyfans", "thirst trap", "hentai",
  "condo", "condos", "oder", "e-date", "edate", "e-dating", "edating", "kissing",
  // Swearing
  "fuck", "fucking", "f*ck", "fck", "wtf", "shit", "sh*t", "bitch", "bastard", "dick", "pussy",
  "asshole", "damn",
  // Drugs, alcohol, gambling
  "drunk", "alcohol", "beer", "vodka", "drugs", "weed", "cocaine", "meth", "vape", "vaping",
  "smoking", "gambling", "casino", "slots", "betting", "stake.com", "roobet", "csgo case", "cs2 case",
  "case opening", "lootbox gambling",
];

// Kid-friendly games: a video that names one counts as gaming content even
// outside YouTube's Gaming category (many creators file under Entertainment).
export const KID_GAMES = [
  "minecraft", "eaglercraft", "roblox", "mario", "super mario", "pokemon", "pokémon", "kirby",
  "zelda", "animal crossing", "lego", "splatoon", "sonic", "pikmin", "yoshi", "donkey kong",
  "stardew", "terraria", "geometry dash", "among us", "rocket league", "toca boca",
];

// Families YouTube files kid-friendly gaming videos under, besides Gaming:
// Film & Animation, Pets & Animals, People & Blogs, Comedy, Entertainment,
// Education, Science & Technology.
const GAMING_CATEGORY = "20";
const FRIENDLY_CATEGORIES = new Set(["1", "15", "22", "23", "24", "27", "28"]);

const escape = (term) => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// Not inside another word: "class" never matches "ass", "scp" never "scpx".
const wordsPattern = (terms) => new RegExp("(?<![\\p{L}\\p{N}])(?:" + terms.map(escape).join("|") + ")(?![\\p{L}\\p{N}])", "iu");

const BLOCKED = wordsPattern(BLOCKED_TERMS);
const GAMES = wordsPattern(KID_GAMES);

// Long descriptions are mostly links and sponsor reads, which mention all
// sorts of things the video itself doesn't; the start says what it's about.
const DESCRIPTION_CHARS = 300;

function textOf(item) {
  const snippet = item.snippet || {};
  return [
    snippet.title,
    snippet.channelTitle,
    Array.isArray(snippet.tags) ? snippet.tags.join(" , ") : "",
    String(snippet.description || "").slice(0, DESCRIPTION_CHARS),
  ]
    .filter(Boolean)
    .join(" \n ")
    // Fullwidth and other compatibility letters read as their plain forms.
    .normalize("NFKC");
}

export function hasBlockedTerm(text) {
  return BLOCKED.test(String(text || "").normalize("NFKC"));
}

export function mentionsKidGame(text) {
  return GAMES.test(String(text || "").normalize("NFKC"));
}

// true when DigitBox may show this video (see the rules above).
export function isKidSafe(item) {
  if (!item || !item.snippet) return false;
  if (item.contentDetails?.contentRating?.ytRating === "ytAgeRestricted") return false;
  const text = textOf(item);
  if (hasBlockedTerm(text)) return false;
  const category = String(item.snippet.categoryId || "");
  if (item.status?.madeForKids === true) return true;
  if (category === GAMING_CATEGORY) return true;
  return FRIENDLY_CATEGORIES.has(category) && mentionsKidGame(text);
}
