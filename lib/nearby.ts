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
