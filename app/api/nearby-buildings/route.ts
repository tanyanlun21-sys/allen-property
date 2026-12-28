import { NextResponse } from "next/server";
import { NEARBY_RADIUS_METERS } from "@/lib/nearby";

export async function POST(request: Request) {
  try {
    const { lat, lng } = await request.json();
    if (typeof lat !== "number" || typeof lng !== "number" ||
      !Number.isFinite(lat) || !Number.isFinite(lng) ||
      Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      return NextResponse.json({ error: "坐标无效" }, { status: 400 });
    }
    const query = `[out:json][timeout:25];(nwr["building"~"^(apartments|residential|condominium)$"](around:${NEARBY_RADIUS_METERS},${lat},${lng});nwr["landuse"="residential"]["name"](around:${NEARBY_RADIUS_METERS},${lat},${lng}););out center;`;
    const response = await fetch("https://overpass-api.de/api/interpreter", {
      method: "POST",
      body: new URLSearchParams({ data: query }),
      signal: AbortSignal.timeout(35000),
      cache: "no-store",
    });
    if (!response.ok) throw new Error("Map service unavailable");
    const data = await response.json();
    if (data.remark) throw new Error("Map service incomplete");
    const buildings = (data.elements ?? []).flatMap((item: {
      type: string; id: number; lat?: number; lon?: number;
      center?: { lat: number; lon: number }; tags?: Record<string, string>;
    }) => {
      const lat = item.lat ?? item.center?.lat;
      const lng = item.lon ?? item.center?.lon;
      const name = item.tags?.name;
      if (lat == null || lng == null || !name) return [];
      return [{ id: `osm-${item.type}-${item.id}`, name, lat, lng }];
    });
    return NextResponse.json({ buildings });
  } catch {
    return NextResponse.json({ error: "地图服务暂时无法查询，请稍后重试。" }, { status: 502 });
  }
}
