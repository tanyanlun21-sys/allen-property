import type { Point } from "@/lib/nearby";

export type SearchPlace = Point & { id: string; name: string; kind: "rail" | "place"; railType?: "metro" | "lrt" | "ktm" | "rail" | "monorail" | "erl" | "brt"; line?: string; code?: string; status?: string };
export type SearchListing = {
  id: string; condo_name: string; area: string | null; type: string; status: string;
  price: number | null; bedrooms: string | number | null; furnish: string | null;
};
export function normalizeText(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, " ").trim().replace(/\s+/g, " ");
}
export function matchesSearchArea(area: string | null, requested: string) {
  const actual = normalizeText(area ?? "");
  const target = normalizeText(requested);
  return !!target && (" " + actual + " ").includes(" " + target + " ");
}
export function resolveSearchArea(input: string, explicit: string, listings: Pick<SearchListing, "area" | "condo_name">[]) {
  const firstLine = input.trim().split(/[\r\n,，]/)[0].trim()
    .replace(/\s+\d+\s*(?:房|bedrooms?\b|rooms?\b|br\b).*$/i, "")
    .replace(/\s+area$/i, "").trim();
  const first = normalizeText(firstLine);
  const names = listings.map(x => normalizeText(x.condo_name));
  // A standalone location line is a constraint even if no listing has that area.
  if (/^[a-z][a-z .'-]{1,59}$/i.test(firstLine) &&
    !/\b(?:near|nearby|close|around|dekat|berhampiran|budget|bajet|move|tenancy|fully|partial|room|bedroom|mrt|lrt|ktm|find|looking|need|want)\b/i.test(firstLine) &&
    !names.includes(first)) return firstLine;
  if (explicit.trim() && normalizeText(explicit) && (" " + normalizeText(input) + " ").includes(" " + normalizeText(explicit) + " ")) return explicit.trim();
  const query = " " + normalizeText(input) + " ";
  const areas = [...new Set(listings.map(x => x.area?.trim() ?? "").filter(a => normalizeText(a).length > 0))];
  return areas.filter(a => query.includes(" " + normalizeText(a) + " ") ||
    /[\u4e00-\u9fff]/.test(a) && query.includes(normalizeText(a)))
    .sort((a, b) => normalizeText(b).length - normalizeText(a).length)[0] ?? "";
}
function parseMoveIn(input: string, today = new Date()) {
  const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  const monthYear = input.match(/\b(?:move|movie|moving)(?:[- ]?in)\s*[:\-]?\s*(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s*(20\d{2}|\d{2})\b/i);
  if (monthYear) {
    const month = months.indexOf(monthYear[1].slice(0, 3).toLowerCase()) + 1;
    const year = Number(monthYear[2]) + (monthYear[2].length === 2 ? 2000 : 0);
    return year + "-" + String(month).padStart(2, "0");
  }
  const match = input.match(/\b(?:move|movie|moving|move[- ]?in|movie[- ]?in)\s*(?:in)?\s*[:\-]?\s*(\d{1,2})(?:st|nd|rd|th)?\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?:\s+(20\d{2}))?/i);
  if (!match) return null;
  const month = months.indexOf(match[2].slice(0, 3).toLowerCase());
  const day = Number(match[1]);
  let year = match[3] ? Number(match[3]) : today.getFullYear();
  let date = new Date(year, month, day);
  const startToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  if (!match[3] && date < startToday) date = new Date(++year, month, day);
  if (date.getFullYear() !== year || date.getMonth() !== month || date.getDate() !== day) return null;
  return year + "-" + String(month + 1).padStart(2, "0") + "-" + String(day).padStart(2, "0");
}
function parseBudgetRange(input: string) {
  const amount = "(?:\\d{1,3}(?:,\\d{3})+|\\d+(?:\\.\\d+)?)";
  const range = new RegExp("(?<![\\w.,])(?:RM\\s*|MYR\\s*)?(" + amount + ")\\s*(k)?\\s*(?:[-–—~～]|to\\b|至|到)\\s*(?:RM\\s*|MYR\\s*)?(" + amount + ")\\s*(k)?(?![\\w.]|,\\d)", "gi");
  const value = (n: string, k: string | undefined) => Number(n.replace(/,/g, "")) * (k ? 1000 : 1);
  for (const match of input.matchAll(range)) {
    const first = value(match[1], match[2] || (match[4] && Number(match[1]) < 100 ? "k" : undefined));
    const second = value(match[3], match[4]);
    if (first < 100 || second < 100 || first > 1000000 || second > 1000000) continue;
    return { min: Math.min(first, second), max: Math.max(first, second) };
  }
  return null;
}
export function parsePropertyQuery(input: string) {
  const budgetRange = parseBudgetRange(input);
  const roomRange = input.match(/(?<!\d)(\d{1,2})\s*[-–—~～至到]\s*(\d{1,2})\s*(?:房|bedrooms?\b|rooms?\b|beds?\b|br\b|bilik\b)/i)
    ?? input.match(/(?<!\d)(\d{1,2})\s+to\s+(\d{1,2})\s*(?:房|bedrooms?\b|rooms?\b|beds?\b|br\b|bilik\b)/i);
  const budgetMatch = input.match(/(?:RM|MYR)\s*([\d,]+(?:\.\d+)?)\s*(k)?/i) ??
    input.match(/\b(?:budget|bajet|under|below|up to|max(?:imum)?)\s*[:\-–]?\s*(?:RM|MYR)?\s*([\d,]+(?:\.\d+)?)\s*(k)?/i) ??
    input.match(/(?:预算|不超过|低于)\s*[:\-：]?\s*([\d,]+(?:\.\d+)?)\s*(k)?/i);
  const roomMatch = input.match(/(\d+)\s*(?:房|bedrooms?\b|rooms?\b|beds?\b|br\b|bilik\b)/i);
  const walkMatch = input.match(/(\d+)\s*(?:分钟|minutes?\b|mins?\b)/i);
  const stationMatch = input.match(/\b(MRT|LRT|KTM|MONORAIL|ERL|BRT)[ \t]+([a-z][a-z0-9]*(?:[ \t]+[a-z0-9]+){0,3})/i);
  const stop = /\b(?:near|within|walk|walking|station|stations|fully|partial|budget|below|under|for|with|rent|mrt|lrt|ktm)\b/i;
  const stationName = stationMatch?.[2].split(stop)[0].trim() ?? "";
  const nearMatch = input.match(/(?:靠近|接近|walking distance (?:to|from)\s+|close to\s+|next to\s+|around\s+|near(?:by)?\s+|dekat\s+|berhampiran\s+|berdekatan\s+(?:dengan\s+)?|sekitar\s+)([^，,。;；\n]+)/i) ??
    input.match(/(?:在)?([^，,。;；\n]{2,60}?)附近(?:的)?(?:房源|单位|公寓|房子)?/i);
  const nearName = nearMatch?.[1].split(/\s+(?:walk|walking|RM|MYR|fully|partial|within|budget|bajet|under|below|with|for|move|\d+\s*(?:rooms?|bedrooms?|bilik))\b|走路|步行|附近|预算|房/i)[0]
    .replace(/^(?:我想找|想找|帮我找|找|looking for|find)\s*/i, "").trim() ?? "";
  const transit = /\b(?:mrt|lrt|ktm|monorail|erl|brt|train|rail|subway|klia (?:transit|ekspres)|(?:kelana jaya|ampang|sri petaling|kajang|putrajaya|shah alam|sunway) line)\b|地铁|火车站|车站|捷运/i.test(input);
  const people = input.match(/\b(\d+)\s*(?:people|persons?|pax)\b/i);
  const tenancy = input.match(/\btenancy\s*[:\-–]?\s*(\d+)\s*(years?|months?)\b/i);
  const area = input.match(/^([a-z][a-z .'-]{1,60}?)\s+area\b/im)?.[1].trim() ?? "";
  return {
    budget: budgetRange?.max ?? (budgetMatch ? Number(budgetMatch[1].replace(/,/g, "")) * (budgetMatch[2] ? 1000 : 1) : null),
    budgetMin: budgetRange?.min ?? null,
    rooms: roomRange ? Math.max(Number(roomRange[1]), Number(roomRange[2])) : /studio|单间|套房/i.test(input) ? 0 : roomMatch ? Number(roomMatch[1]) : null,
    roomsMin: roomRange ? Math.min(Number(roomRange[1]), Number(roomRange[2])) : null,
    furnish: /fully|full furnished|全配/i.test(input) ? "fully" : /partial|半配/i.test(input) ? "partial" : null,
    walkMinutes: walkMatch ? Number(walkMatch[1]) : null,
    moveIn: parseMoveIn(input),
    people: people ? Number(people[1]) : null,
    tenancyMonths: tenancy ? Number(tenancy[1]) * (/^year/i.test(tenancy[2]) ? 12 : 1) : null,
    area,
    station: stationName ? (stationMatch![1] + " " + stationName) : "",
    nearName, transit,
  };
}
