import { NextResponse } from "next/server";
import type { Point } from "@/lib/nearby";

function validPoint(p: Point) {
  return p && Number.isFinite(p.lat) && Number.isFinite(p.lng) &&
    Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180;
}

export async function POST(request: Request) {
  try {
    const { pairs } = await request.json() as { pairs: { from: Point; to: Point }[] };
    if (!Array.isArray(pairs) || !pairs.length || pairs.length > 20 ||
      !pairs.every(p => validPoint(p.from) && validPoint(p.to))) {
      return NextResponse.json({ error: "路线坐标无效。" }, { status: 400 });
    }
    const key = process.env.ORS_API_KEY;
    if (!key) return NextResponse.json({ configured: false, routes: [] });
    const locations = [
      ...pairs.map(p => [p.from.lng, p.from.lat]),
      ...pairs.map(p => [p.to.lng, p.to.lat]),
    ];
    const sources = pairs.map((_, i) => String(i));
    const destinations = pairs.map((_, i) => String(i + pairs.length));
    const res = await fetch("https://api.heigit.org/openrouteservice/v2/matrix/foot-walking", {
      method: "POST",
      headers: { Authorization: key, "Content-Type": "application/json" },
      body: JSON.stringify({ locations, sources, destinations, metrics: ["duration", "distance"] }),
      signal: AbortSignal.timeout(30000), cache: "no-store",
    });
    if (!res.ok) throw new Error("Route service unavailable");
    const data = await res.json();
    return NextResponse.json({
      configured: true,
      routes: pairs.map((_, i) => ({
        seconds: data.durations?.[i]?.[i] ?? null,
        meters: data.distances?.[i]?.[i] ?? null,
      })),
    });
  } catch {
    return NextResponse.json({ error: "步行路线服务暂时无法查询，请稍后重试。" }, { status: 502 });
  }
}
