import { NextResponse } from "next/server";
import type { SearchPlace } from "@/lib/propertySearch";

const cache = new Map<string, { expires: number; places: SearchPlace[] }>();
const pending = new Map<string, Promise<SearchPlace[]>>();
const bounds = "(2.6,101.2,3.5,102.0)";

async function findPlaces(kind: "rail" | "place", query: string): Promise<SearchPlace[]> {
  const escaped = query.replace(/[.*+?^{}$()|[\]\\]/g, "\\$&");
  const nameFilter = query ? '["name"~' + JSON.stringify(escaped) + ',i]' : "";
  const selectors = kind === "rail"
    ? ['["railway"="station"]', '["railway"="halt"]']
    : ['["building"]', '["amenity"]', '["shop"="mall"]', '["leisure"]', '["office"]'];
  const dataQuery = "[out:json][timeout:25];(" +
    selectors.map(s => "nwr" + s + nameFilter + bounds + ";").join("") +
    ");out center 1000;";
  const res = await fetch("https://overpass-api.de/api/interpreter", {
    method: "POST", body: new URLSearchParams({ data: dataQuery }),
    signal: AbortSignal.timeout(35000), cache: "no-store",
  });
  if (!res.ok) throw new Error("Map service unavailable");
  const data = await res.json();
  if (data.remark) throw new Error("Incomplete map response");
  const seen = new Set<string>();
  return (data.elements ?? []).flatMap((x: {
    type: string; id: number; lat?: number; lon?: number;
    center?: { lat: number; lon: number }; tags?: Record<string, string>;
  }) => {
    const name = x.tags?.name;
    const lat = x.lat ?? x.center?.lat, lng = x.lon ?? x.center?.lon;
    if (!name || lat == null || lng == null) return [];
    const key = name.toLowerCase() + ":" + lat.toFixed(3) + ":" + lng.toFixed(3);
    if (seen.has(key)) return [];
    seen.add(key);
    const tags = x.tags ?? {};
    const label = [name, tags.network, tags.operator, tags.ref].join(" ");
    const railType = /\bKTM\b|komuter/i.test(label) ? "ktm" :
      /\bLRT\b/i.test(label) || tags.light_rail === "yes" || tags.station === "light_rail" ? "lrt" :
      /\bMRT\b/i.test(label) || tags.subway === "yes" || tags.station === "subway" ? "metro" : "rail";
    return [{ id: x.type + "-" + x.id, name, lat, lng, kind, ...(kind === "rail" ? { railType } : {}) }];
  });
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const kind = body.kind;
    const query = typeof body.query === "string" ? body.query.trim().slice(0, 80) : "";
    if ((kind !== "rail" && kind !== "place") || (kind === "place" && !query)) {
      return NextResponse.json({ error: "请填写地点名称。" }, { status: 400 });
    }
    const key = kind + ":" + query.toLowerCase();
    const hit = cache.get(key);
    if (hit && hit.expires > Date.now()) return NextResponse.json({ places: hit.places });
    let task = pending.get(key);
    if (!task) {
      task = findPlaces(kind, query);
      pending.set(key, task);
    }
    try {
      const places = await task;
      if (cache.size >= 100) cache.clear();
      cache.set(key, { places, expires: Date.now() + 3600000 });
      return NextResponse.json({ places });
    } finally { pending.delete(key); }
  } catch {
    return NextResponse.json({ error: "地图服务暂时无法查询，请稍后重试。" }, { status: 502 });
  }
}
