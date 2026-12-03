// digitbox/lib/schoolHours.js
//
// School hours: weekdays from 8:15 AM to 3:00 PM in the visitor's own time
// zone. During them, the video feeds only carry content that passes
// lib/kidSafe.js (see pages/api/youtube.js). Shared by the server and the
// browser so both agree on when the switch happens.

export const SCHOOL_START_MINUTES = 8 * 60 + 15;
export const SCHOOL_END_MINUTES = 15 * 60;
// Used when the visitor's time zone isn't known.
export const DEFAULT_TIME_ZONE = "America/Los_Angeles";

const WEEKDAYS = new Set(["Mon", "Tue", "Wed", "Thu", "Fri"]);

export function isTimeZone(value) {
  if (typeof value !== "string" || !value || value.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

// { weekday: "Mon", minutes: minutes since local midnight } in timeZone.
function localTime(timeZone, now) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: isTimeZone(timeZone) ? timeZone : DEFAULT_TIME_ZONE,
    weekday: "short",
    hour: "numeric",
    minute: "numeric",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (type) => parts.find((part) => part.type === type)?.value || "";
  return { weekday: get("weekday"), minutes: (Number(get("hour")) % 24) * 60 + Number(get("minute")) };
}

export function isSchoolHours(timeZone, now = new Date()) {
  const { weekday, minutes } = localTime(timeZone, now);
  return WEEKDAYS.has(weekday) && minutes >= SCHOOL_START_MINUTES && minutes < SCHOOL_END_MINUTES;
}

// Seconds until the next 8:15 or 3:00 (at most a day), so a cached response
// never outlives the mode it was made in.
export function secondsUntilSwitch(timeZone, now = new Date()) {
  const { minutes } = localTime(timeZone, now);
  const next = [SCHOOL_START_MINUTES, SCHOOL_END_MINUTES, SCHOOL_START_MINUTES + 24 * 60].find((edge) => edge > minutes);
  return Math.max(60, (next - minutes) * 60 - now.getUTCSeconds());
}

// The browser's own time zone.
export function browserTimeZone() {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return isTimeZone(zone) ? zone : "";
  } catch {
    return "";
  }
}
