import stations from "@/lib/data/klang-valley-rail.json";
import { distanceMeters, NEARBY_RADIUS_METERS, type Point } from "@/lib/nearby";
import { matchesSearchArea, normalizeText, type SearchPlace } from "@/lib/propertySearch";

type AreaListing = { area: string | null; point?: Point };

export function findRailPlaces(text: string, station: string, area: string, listings: AreaListing[]): SearchPlace[] {
  const requestedTypes = new Set<string>();
  for (const match of Array.from(text.matchAll(/\b(mrt|lrt|ktm|monorail|erl|brt)\b/gi))) requestedTypes.add(match[1].toUpperCase());
  const name = normalizeText(station.replace(/^(MRT|LRT|KTM|MONORAIL|ERL|BRT)\s*/i, ""));
  const normalized = " " + normalizeText(text) + " ";
  const namedLines = Array.from(new Set(stations.map(s => s.line)))
    .filter(line => normalized.includes(" " + normalizeText(line) + " "));
  const areaPoints = area ? listings.flatMap(x => x.point && matchesSearchArea(x.area, area) ? [x.point] : []) : [];
  const areaName = normalizeText(area);
  return stations.filter(s => {
    if (s.status === "suspended" && !name.includes("skypark")) return false;
    if (requestedTypes.size && !requestedTypes.has(s.type.toUpperCase())) return false;
    if (namedLines.length && !namedLines.includes(s.line)) return false;
    if (name && !(" " + normalizeText(s.name + " " + s.code + " " + s.line) + " ").includes(name)) return false;
    if (area && areaPoints.length && !areaPoints.some(p => distanceMeters(p, s) <= NEARBY_RADIUS_METERS)) return false;
    if (area && !areaPoints.length && !normalizeText(s.name + " " + s.line).includes(areaName)) return false;
    return true;
  }).map(s => ({
    id: s.id, name: s.name, lat: s.lat, lng: s.lng, kind: "rail" as const,
    line: s.line, code: s.code, status: s.status,
    railType: (s.type === "MRT" ? "metro" : s.type.toLowerCase()) as SearchPlace["railType"],
  }));
}
