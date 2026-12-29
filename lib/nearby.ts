export type Point = { lat: number; lng: number };
export const NEARBY_RADIUS_METERS = 2000;
export type NearbyUnit = Point & {
  id: string;
  name: string;
  price: number | null;
  bedrooms: string | number | null;
  source: "map" | "manual";
};

export function distanceMeters(a: Point, b: Point) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 6371000 * 2 * Math.asin(Math.sqrt(Math.min(1, h)));
}

export function parsePoint(input: string): Point | null {
  let value = input.trim();
  try { value = decodeURIComponent(value); } catch { /* use original */ }
  const match = value.match(/(?:^|@|[?&](?:q|query|ll)=)(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)(?=$|[,&#/\s])/);
  if (!match) return null;
  const lat = Number(match[1]), lng = Number(match[2]);
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

export function googleMapsPlace(input: string): { url: string; name: string; point: Point | null } | null {
  const links = input.match(/https?:\/\/[^\s<>"']+/gi) ?? [];
  for (const url of links) {
    try {
      const parsed = new URL(url);
      const host = parsed.hostname.toLowerCase();
      const short = host === "maps.app.goo.gl" || host === "goo.gl";
      const google = /(^|\.)google\.(?:com|com\.my)$/.test(host);
      if (!short && !(google && (parsed.pathname.startsWith("/maps") || host.startsWith("maps.")))) continue;
      let decoded = url;
      try { decoded = decodeURIComponent(url); } catch { /* Keep the original URL. */ }
      const pin = decoded.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
      const point = pin ? parsePoint(pin[1] + "," + pin[2]) : parsePoint(decoded);
      const slug = parsed.pathname.match(/\/place\/([^/]+)/)?.[1];
      let name = "Google Maps 地点";
      if (slug) {
        try { name = decodeURIComponent(slug).replace(/\+/g, " ").split(",")[0].trim() || name; } catch { /* Use the default name. */ }
      }
      return { url, name, point };
    } catch { /* Ignore malformed links. */ }
  }
  return null;
}
