// The only place that reads meaning out of a LINE rename. It turns the owner's old naming habit into
// a draft that the owner confirms once; the confirmed values live in their own fields, and every
// other part of the system reads those fields. Never call this from anything that decides access.
//
// The owner's pattern: name, sign-up or renewal date, "x 2" for two years (no "x" is one year), "Lite" for Standard,
// #client (bought a private package), #purchased (used the service), #mem2024 / #memOct24 (when).
// The # words are LINE chat tags, not part of the name, and imports so far carry only the name. Without
// them the date may be a sign-up or a renewal, so the first day and past use stay unknown.
const MONTHS = Object.freeze({
  "มค": 1, "มกราคม": 1, "กพ": 2, "กุมภาพันธ์": 2, "มีค": 3, "มีนาคม": 3, "เมย": 4, "เมษ": 4, "เมษายน": 4,
  "พค": 5, "พฤษภาคม": 5, "มิย": 6, "มิถุนายน": 6, "กค": 7, "กรกฎาคม": 7, "สค": 8, "สิงหาคม": 8,
  "กย": 9, "กันยายน": 9, "ตค": 10, "ตุลาคม": 10, "พย": 11, "พฤศจิกายน": 11, "ธค": 12, "ธันวาคม": 12,
});
const ENGLISH = /(?<!\d)(\d{1,2})\s*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*(\d{4}|\d{2})(?!\d)/gi;
const TAG_MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
// The date the owner gave for VIP and SVIP members from before the system (21 Dec 2026).
const EARLIER_VIP_LAST_DAY = "2028-07-31";
const MAX_YEARS = 5;

const pad = value => String(value).padStart(2, "0");
const digits = value => String(value ?? "").replace(/[๐-๙]/g, digit => "๐๑๒๓๔๕๖๗๘๙".indexOf(digit));

// Two digits are a Buddhist year from 50 up (69 is 2569), else a western one (26 is 2026).
function westernYear(raw) {
  const year = Number(raw);
  if (raw.length <= 2) return year >= 50 ? year + 1957 : year + 2000;
  return year >= 2400 ? year - 543 : year;
}

function isoDay(year, month, day) {
  const at = new Date(Date.UTC(year, month - 1, day));
  return year >= 2015 && year <= 2040 && at.getUTCMonth() === month - 1 && at.getUTCDate() === day ? `${year}-${pad(month)}-${pad(day)}` : "";
}

// "โก้ 15 ธค 69 x 2" runs to 15 Dec 2571, the same day two years later.
function addYears(day, years) {
  const [year, month, date] = day.split("-").map(Number);
  return isoDay(year + years, month, date) || isoDay(year + years, month, date - 1);
}

function findDates(text) {
  const found = [];
  for (const match of text.matchAll(/(?<!\d)(\d{1,2})\s*([ก-๙][ก-๙.]*)\s*(\d{4}|\d{2})(?!\d)/gu)) {
    const month = MONTHS[match[2].replace(/\./g, "")];
    if (month) found.push({ text: match[0], day: isoDay(westernYear(match[3]), month, Number(match[1])) });
  }
  for (const match of text.matchAll(ENGLISH))
    found.push({ text: match[0], day: isoDay(westernYear(match[3]), TAG_MONTHS.indexOf(match[2].toLowerCase()) + 1, Number(match[1])) });
  for (const match of text.matchAll(/(?<![\d/.-])(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})(?![\d/.-])/g))
    found.push({ text: match[0], day: isoDay(westernYear(match[3]), Number(match[2]), Number(match[1])) });
  // A day and month without a year is still a date somebody has to complete.
  if (!found.length) for (const match of text.matchAll(/(?<!\d)\d{1,2}\s*([ก-๙][ก-๙.]*)/gu))
    if (MONTHS[match[1].replace(/\./g, "")]) found.push({ text: match[0], day: "" });
  // "15 กก 69": the month is misspelled.
  if (!found.length) for (const match of text.matchAll(/(?<!\d)\d{1,2}\s*[ก-๙][ก-๙.]{1,11}\s*\d{2}(?!\d)/gu)) found.push({ text: match[0], day: "" });
  return found;
}

function memberTags(tags) {
  return tags.map(tag => tag.match(/^#mem([a-z]{3})?[a-z]*(\d{4}|\d{2})$/i)).filter(Boolean).map(match => {
    const month = match[1] ? TAG_MONTHS.indexOf(match[1].toLowerCase()) + 1 : 0;
    return { year: westernYear(match[2]), month, bad: Boolean(match[1]) && !month };
  }).filter(tag => !tag.bad).sort((a, b) => a.year - b.year || a.month - b.month);
}

export function draftFromLineRename(rename) {
  // The chat export puts a running number before some names: "0123_name".
  const text = digits(rename).normalize("NFC").replace(/\s+/g, " ").trim().replace(/^\d{4}_\s*/, "");
  const tags = text.match(/#[\p{L}\p{M}\p{N}_]+/gu) || [], flags = [];
  let rest = text.replace(/#[\p{L}\p{M}\p{N}_]+/gu, " ");
  const take = pattern => { const match = rest.match(pattern); if (match) rest = rest.replace(match[0], " "); return match; };

  const dates = findDates(rest);
  for (const date of dates) rest = rest.replace(date.text, " ");
  if (dates.length > 1) flags.push("several_dates");
  else if (dates.length && !dates[0].day) flags.push("date_unreadable");
  const start = dates.length === 1 ? dates[0].day : "";

  const years = take(/\(?\s*(?<![A-Za-z])[x×*]\s*(\d{1,2})(?!\d)\s*(?:ปี)?\s*\)?|\(?\s*(?<!\d)(\d{1,2})\s*ปี(?![ก-๙])\s*\)?/iu);
  const times = Number(years?.[1] || years?.[2] || 0);
  const lite = Boolean(take(/(?<![A-Za-z])lite(?![A-Za-z])/i));
  const owner = take(/(?<![A-Za-z])(black\s*card|svip|vip)(?![A-Za-z])/i)?.[1].toLowerCase().replace(/\s+/g, "") || "";
  // Elite, MMD Member and Red Card are outside the owner's pattern: never guess Premium or a last day.
  const other = owner ? "" : take(/(?<![A-Za-z])(red\s*card|elite|(?:mmd\s*)?member)(?![A-Za-z])/i)?.[1].toLowerCase() || "";
  const has = name => tags.some(tag => tag.toLowerCase() === name), members = memberTags(tags);

  const level = owner ? (owner === "blackcard" ? "black_card" : owner)
    : other ? (other === "elite" ? "elite" : other.endsWith("member") ? "mmd_member" : "") : lite ? "standard" : start || dates.length || members.length || has("#client") ? "premium" : "";
  let lastDay = "";
  if (owner) {
    flags.push("owner_level");
    if (owner !== "blackcard") lastDay = EARLIER_VIP_LAST_DAY;
  } else if (other) flags.push("other_package");
  else if (level) {
    if (!start && !dates.length) flags.push("no_date");
    if (times > MAX_YEARS) flags.push("years_unclear");
    else if (start) {
      if (!times) flags.push("one_year_assumed");
      lastDay = addYears(start, times || 1);
    }
  }

  // The last #mem tag should be the sign-up or renewal that the date shows.
  // #mem2024 with #memOct24 means October 2024.
  const latest = members.at(-1), first = members.find(tag => tag.year === members[0].year && tag.month) || members[0];
  if (start && latest && (Number(start.slice(0, 4)) !== latest.year || (latest.month && Number(start.slice(5, 7)) !== latest.month))) flags.push("tag_date_mismatch");
  let joined = first ? start : "";
  if (first && !(start && first.year === Number(start.slice(0, 4)) && (!first.month || first.month === Number(start.slice(5, 7))))) {
    joined = first.month ? isoDay(first.year, first.month, 1) : "";
    if (start && joined > start) joined = "";
    flags.push("joined_day_unknown");
  }
  if (start && !first) flags.push("start_or_renewal");

  const name = rest.replace(/\s+/g, " ").replace(/^[\s\-–—|/,:;]+|[\s\-–—|/,:;]+$/gu, "").trim().slice(0, 120);
  if (!name) flags.push("no_name");
  else if (level && /(?<![\p{L}\p{M}\p{N}])\d+(?![\p{L}\p{M}\p{N}])/u.test(name)) flags.push("number_left");
  return { name, level, start, last_day: lastDay, joined: level ? joined : "", used_service: has("#purchased") || (tags.length ? false : null), flags };
}
