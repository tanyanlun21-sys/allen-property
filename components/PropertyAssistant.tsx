"use client";

import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { distanceMeters, googleMapsPlace, NEARBY_RADIUS_METERS, parsePoint, type Point } from "@/lib/nearby";
import { matchesSearchArea, normalizeText, parsePropertyQuery, resolveSearchArea, type SearchListing, type SearchPlace } from "@/lib/propertySearch";
import { bedroomLabel } from "@/lib/listingOptions";
import { rm } from "@/lib/money";
import { buildTenantText } from "@/lib/tenantTemplate";

type Row = SearchListing & {
  point?: Point; sqft: number | null; bathrooms: number | null; carparks: number | null;
  available_from: string | null;
};
type Criteria = ReturnType<typeof parsePropertyQuery>;
type Search = { criteria: Criteria; area: string; direct: string; mode: "none" | "place" | "rail"; places: SearchPlace[] };
type Walk = { seconds: number | null; meters: number | null };
const inputClass = "w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-white";
const btn = "rounded-xl bg-cyan-700 px-4 py-2 text-sm font-semibold text-white hover:bg-cyan-600 disabled:opacity-50";

function inactive(x: Row) {
  return x.type !== "rent" || /^(inactive|closed|booked|rented|leased|tenanted)$/i.test(x.status.trim());
}
function walkLink(from: Point, to: Point) {
  return "https://www.google.com/maps/dir/?api=1&travelmode=walking&origin=" +
    encodeURIComponent(from.lat + "," + from.lng) + "&destination=" + encodeURIComponent(to.lat + "," + to.lng);
}

export default function PropertyAssistant({ listings, inputTarget, active }: {
  listings: Row[]; inputTarget: HTMLElement | null; active: boolean;
}) {
  const [text, setText] = useState("");
  const [search, setSearch] = useState<Search | null>(null);
  const [placeId, setPlaceId] = useState("");
  const [busy, setBusy] = useState(false);
  const [walking, setWalking] = useState(false);
  const [message, setMessage] = useState("");
  const [walks, setWalks] = useState<Record<string, Walk>>({});
  const [share, setShare] = useState("");
  const [parser, setParser] = useState<"basic" | "local">("basic");
  const [manual, setManual] = useState<{ criteria: Criteria; area: string; name: string } | null>(null);
  const [coordinates, setCoordinates] = useState("");
  const chosen = search?.places.find(p => p.id === placeId);

  function updateText(value: string) {
    setText(value); setSearch(null); setMessage(""); setShare(""); setWalks({}); setPlaceId(""); setManual(null); setCoordinates("");
  }

  async function runSearch() {
    if (!text.trim()) { setMessage("请先输入租客需求。"); return; }
    setBusy(true); setMessage(""); setWalks({}); setShare(""); setSearch(null); setPlaceId(""); setManual(null); setCoordinates("");
    const mapPlace = googleMapsPlace(text);
    if (mapPlace && !mapPlace.point) {
      setMessage("这个 Google Maps 链接没有直接显示坐标。请复制完整的地点链接，或在地图地点上复制经纬度后输入。");
      setManual({ criteria: parsePropertyQuery("near " + mapPlace.name), area: "", name: mapPlace.name });
      setBusy(false); return;
    }
    const queryText = mapPlace ? text.replace(mapPlace.url, mapPlace.name) : text;
    let criteria = parsePropertyQuery(queryText);
    setParser("basic");
    try {
      const response = await fetch("/api/interpret-property-query", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: queryText }),
      });
      const interpreted = await response.json();
      if (response.ok && interpreted.configured && interpreted.criteria) {
        criteria = interpreted.criteria as Criteria;
        setParser("local");
      } else if (!response.ok) {
        setMessage("本地 AI 暂时无法解析，已改用基础解析。请核对搜索条件。");
      }
    } catch {
      setMessage("本地 AI 连接失败，已改用基础解析。请核对搜索条件。");
    }
    const normalized = normalizeText(queryText);
    const areas = [...new Set(listings.map(x => x.area).filter((x): x is string => !!x && !!normalizeText(x)))]
      .filter(a => normalized.includes(normalizeText(a))).sort((a, b) => b.length - a.length);
    let area = resolveSearchArea(queryText, criteria.area, listings);
    let mode: Search["mode"] = "none";
    let places: SearchPlace[] = [];
    let direct = "";
    try {
      const near = normalizeText(criteria.nearName.replace(/的房源$|附近房源$|附近$|的单位$/g, "").trim());
      const nearArea = areas.find(a => normalizeText(a) === near);
      if (mapPlace?.point) {
        mode = "place";
        if (area && normalizeText(mapPlace.name).includes(normalizeText(area))) area = "";
        criteria = { ...criteria, nearName: mapPlace.name, transit: false, station: "" };
        places = [{ id: "google-maps", name: mapPlace.name, kind: "place", ...mapPlace.point }];
      } else if (criteria.transit) {
        mode = "rail";
        if (criteria.station && area && normalizeText(criteria.station).includes(normalizeText(area))) area = "";
        const name = criteria.station.replace(/^(MRT|LRT|KTM)\s+/i, "").trim();
        const res = await fetch("/api/property-places", {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "rail", query: name }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "车站查询失败");
        places = data.places;
        if (!name) {
          const wanted = new Set<string>();
          if (/\bmrt\b/i.test(text)) wanted.add("metro");
          if (/\blrt\b/i.test(text)) wanted.add("lrt");
          if (/\bktm\b/i.test(text)) wanted.add("ktm");
          if (wanted.size) places = places.filter(p => !p.railType || p.railType === "rail" || wanted.has(p.railType));
        }
      } else if (nearArea) {
        area = nearArea;
      } else if (near) {
        mode = "place";
        if (!criteria.area && area && near.includes(normalizeText(area))) area = "";
        const own = listings.find(x => normalizeText(x.condo_name) === near && x.point);
        if (own?.point) {
          places = [{ id: "listing-" + own.id, name: own.condo_name, ...own.point, kind: "place" }];
        } else {
          if (!criteria.area && area && near.includes(normalizeText(area))) area = "";
          try {
            const res = await fetch("/api/property-places", {
              method: "POST", headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ kind: "place", query: criteria.nearName }),
            });
            const data = await res.json();
            if (!res.ok || !data.places?.length) throw new Error("地点查询失败");
            places = data.places;
          } catch {
            setMessage("地图暂时无法找到该地点。你可以填写地点坐标继续搜索。");
            setManual({ criteria, area, name: criteria.nearName }); return;
          }
        }
        if (own && area && normalizeText(own.area ?? "") === normalizeText(area)) area = "";
      } else if (!area) {
        const named = listings.filter(x => normalized.includes(normalizeText(x.condo_name)))
          .sort((a, b) => b.condo_name.length - a.condo_name.length)[0];
        if (named) direct = normalizeText(named.condo_name);
      }
      if (criteria.walkMinutes != null && mode === "none") {
        setMessage("请提供要步行前往的车站或地点，例如「靠近 MRT Surian，走路 10 分钟」。"); return;
      }
      if (mode !== "none" && !places.length) {
        setMessage("没有找到该地点。地图查询目前覆盖巴生谷一带，可尝试完整英文名称。"); return;
      }
      if (mode === "none" && !area && !direct && criteria.budget == null &&
        criteria.rooms == null && !criteria.furnish) {
        setMessage("未识别搜索条件，请输入地区、楼盘、预算、房数或车站名称。"); return;
      }
      places = places.slice(0, 1000);
      setSearch({ criteria, area, direct, mode, places });
      // For a named destination, let the user confirm which matching place is intended.
      if (mode === "place" || criteria.station) setPlaceId(places[0]?.id ?? "");
    } catch (e) { setMessage(e instanceof Error ? e.message : "搜索失败，请重试。"); }
    finally { setBusy(false); }
  }

  function searchWithCoordinates() {
    if (!manual) return;
    const point = parsePoint(coordinates);
    if (!point) { setMessage("请输入有效坐标，例如 3.12345, 101.67890，或包含坐标的 Google Maps 链接。"); return; }
    const place: SearchPlace = { id: "manual", name: manual.name, kind: "place", ...point };
    setSearch({ criteria: manual.criteria, area: manual.area, direct: "", mode: "place", places: [place] });
    setPlaceId(place.id); setManual(null); setMessage("");
  }

  const results = useMemo(() => {
    if (!search) return [];
    const { criteria: c, area, direct, mode, places } = search;
    return listings.flatMap(x => {
      if (x.type !== "rent") return [];
      if (area && !matchesSearchArea(x.area, area)) return [];
      if (direct && normalizeText(x.condo_name) !== direct) return [];
      if (c.budget != null && (x.price == null || x.price > c.budget)) return [];
      if (c.budgetMin != null && (x.price == null || x.price < c.budgetMin)) return [];
      if (c.rooms != null) {
        const label = bedroomLabel(x.bedrooms);
        if (c.roomsMin != null) {
          const count = label === "Studio" ? 0 : Number(label);
          if (!label || !Number.isFinite(count) || count < c.roomsMin || count > c.rooms) return [];
        } else if (label !== (c.rooms === 0 ? "Studio" : String(c.rooms))) return [];
      }
      if (c.furnish && !(x.furnish ?? "").trim().toLowerCase().startsWith(c.furnish)) return [];
      if (c.moveIn && x.available_from && /^\d{4}-\d{2}-\d{2}/.test(x.available_from) &&
        x.available_from.slice(0, c.moveIn.length) > c.moveIn) return [];
      let destination = chosen;
      let distance: number | null = null;
      if (mode !== "none") {
        if (!x.point) return [];
        if (!destination && mode === "rail") {
          let nearest = Infinity;
          for (const p of places) {
            const d = distanceMeters(x.point, p);
            if (d < nearest) { nearest = d; destination = p; }
          }
        }
        if (!destination) return [];
        distance = distanceMeters(x.point, destination);
        if (distance > NEARBY_RADIUS_METERS) return [];
      }
      const walk = walks[x.id];
      if (c.walkMinutes != null && walk?.seconds != null && walk.seconds > c.walkMinutes * 60) return [];
      return [{ x, destination, distance, walk }];
    }).sort((a, b) => Number(inactive(a.x)) - Number(inactive(b.x)) ||
      (a.distance ?? 0) - (b.distance ?? 0) || a.x.condo_name.localeCompare(b.x.condo_name));
  }, [search, listings, chosen, walks]);

  async function checkWalking() {
    const candidates = results.filter(r => r.x.point && r.destination).slice(0, 20);
    if (!candidates.length) return;
    setWalking(true); setMessage("");
    try {
      const res = await fetch("/api/property-walking", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pairs: candidates.map(r => ({ from: r.x.point, to: r.destination })) }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "步行查询失败");
      if (!data.configured) {
        setMessage("尚未设置免费 HeiGIT 路线 API key。可用每条房源的 Google Maps 步行链接核实。"); return;
      }
      const next: Record<string, Walk> = {};
      candidates.forEach((r, i) => { next[r.x.id] = data.routes[i]; });
      setWalks(next);
      setMessage("已查询前 " + candidates.length + " 条候选房源的步行路线。未查到的路线仍需核实。");
    } catch (e) { setMessage(e instanceof Error ? e.message : "步行查询失败。"); }
    finally { setWalking(false); }
  }

  function prepare(x: Row) {
    setShare("Hi,\nHere is a property option for you:\n\n" + buildTenantText(x));
  }

  const input = <>
    <textarea className={inputClass} rows={5} value={text} disabled={busy} onChange={e => updateText(e.target.value)}
      placeholder={"Sentul Area\nNear Mrt\n3room\nbudget 1500\nmove in Jan27"} />
    <div className="flex flex-wrap gap-2">
      <button className={btn} disabled={busy} onClick={runSearch}>{busy ? "搜索中…" : "搜索房源"}</button>
      <button className="rounded-xl border border-zinc-700 px-3 py-2 text-sm" disabled={busy} onClick={() => updateText("Kota Damansara，RM 2500 以下，Fully，2 房")}>试用地区搜索</button>
      <button className="rounded-xl border border-zinc-700 px-3 py-2 text-sm" disabled={busy} onClick={() => updateText("靠近 1 Utama，RM 3000 以下")}>试用地点搜索</button>
      <button className="rounded-xl border border-zinc-700 px-3 py-2 text-sm" disabled={busy} onClick={() => updateText("Sentul Area\nNear Mrt\n3room\nbudget 1500\nmove in Jan27")}>试用租客需求</button>
    </div>
  </>;

  return <>
    {active && inputTarget && createPortal(input, inputTarget)}
    {active && <div className="space-y-4">
    {message && <p role="status" className="rounded-lg bg-zinc-800 p-3 text-sm">{message}</p>}
    {manual && <div className="space-y-2">
      <label className="block text-sm text-zinc-300">输入 {manual.name} 的坐标或包含坐标的 Google Maps 链接
        <input className={inputClass} value={coordinates} onChange={e => setCoordinates(e.target.value)} placeholder="纬度, 经度" />
      </label>
      <button className={btn} onClick={searchWithCoordinates}>用坐标搜索</button>
    </div>}
    {search && <div className="space-y-3">
      <p className="text-xs text-cyan-300">{parser === "local" ? "本地 AI 解析" : "基础解析"} · 请核对以下条件</p>
      <p className="text-sm text-zinc-400">匹配条件 · {search.area || "不限地区"} · {search.criteria.budgetMin != null && search.criteria.budget != null ? rm(search.criteria.budgetMin) + " – " + rm(search.criteria.budget) : search.criteria.budget != null ? rm(search.criteria.budget) : "不限预算"} · {search.criteria.roomsMin != null && search.criteria.rooms != null ? bedroomLabel(search.criteria.roomsMin) + "–" + bedroomLabel(search.criteria.rooms) + " 房" : search.criteria.rooms == null ? "不限房数" : bedroomLabel(search.criteria.rooms)} · {search.criteria.furnish || "不限家具"}</p>
      {(search.criteria.moveIn || search.criteria.people || search.criteria.tenancyMonths) && <p className="text-sm text-zinc-300">
        {[
          search.criteria.moveIn && "入住 " + search.criteria.moveIn + (search.criteria.moveIn.length === 7 ? "（具体日期待确认）" : ""),
          search.criteria.people && search.criteria.people + " 人",
          search.criteria.tenancyMonths && "租期 " + search.criteria.tenancyMonths + " 个月",
        ].filter(Boolean).join(" · ")}
      </p>}
      {(search.criteria.people || search.criteria.tenancyMonths) && <p className="text-xs text-zinc-400">入住人数及租期需向业主确认，现有房源资料没有对应的确认字段。</p>}
      {search.mode !== "none" && <>
        <p className="text-xs text-zinc-400">地点资料 © <a className="underline" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a></p>
        <label className="block text-sm text-zinc-300">{search.mode === "rail" ? "目标车站" : "目标地点"}
          <select className={inputClass} value={placeId} onChange={e => { setPlaceId(e.target.value); setWalks({}); setShare(""); }}>
            {search.mode === "rail" && !search.criteria.station && <option value="">每个房源最近的铁路站</option>}
            {search.places.slice(0, 100).map(p => <option key={p.id} value={p.id}>{p.name}{p.railType === "rail" ? " · 铁路类型待确认" : ""} · {p.lat.toFixed(4)}, {p.lng.toFixed(4)}</option>)}
          </select>
        </label>
        <button className={btn} disabled={walking || !results.length} onClick={checkWalking}>{walking ? "计算中…" : "用 HeiGIT 计算步行时间"}</button>
        <p className="text-xs text-zinc-400">未计算步行前显示 {NEARBY_RADIUS_METERS / 1000} 公里内的直线距离候选。步行查询会发送候选公寓和地点坐标到 HeiGIT，最多检查前 20 条。路线需要配置免费 API key。</p>
      </>}
      {search.criteria.walkMinutes != null && <p className="text-xs text-amber-300">步行目标 {search.criteria.walkMinutes} 分钟。尚未取得路线时间的结果仍列为待核实候选。</p>}
      {!results.length && <p className="text-sm text-zinc-400">没有符合条件的房源。附近搜索需要先保存公寓坐标。</p>}
      {results.slice(0, 100).map(({ x, destination, distance, walk }) => <article key={x.id} className={"space-y-1 rounded-xl border border-zinc-700 bg-zinc-950 p-4" + (inactive(x) ? " grayscale opacity-55" : "")}>
        <Link className="font-semibold text-cyan-300 hover:underline" href={"/listings/" + encodeURIComponent(x.id)}>{x.condo_name}</Link>
        <p className="text-sm text-zinc-300">{x.price != null ? rm(x.price) : "价格未填"} · {bedroomLabel(x.bedrooms)} · {x.furnish || "家具未填"} · {x.status}</p>
        {search.criteria.moveIn && !x.available_from && <p className="text-xs text-amber-300">入住日期需确认</p>}
        {destination && distance != null && <p className="text-sm text-zinc-400">{destination.name} · {Math.round(distance)} m 直线 · {walk?.seconds != null ? "步行约 " + Math.ceil(walk.seconds / 60) + " 分钟" : "步行待核实"}</p>}
        <div className="flex flex-wrap gap-3 pt-1">
          {x.point && destination && <a className="text-sm text-cyan-300 underline" target="_blank" rel="noreferrer" href={walkLink(x.point, destination)}>Google Maps 步行路线</a>}
          <button className={btn} disabled={inactive(x)} onClick={() => prepare(x)}>准备推荐</button>
        </div>
      </article>)}
      {results.length > 100 && <p className="text-sm text-zinc-400">显示前 100 条，请缩小搜索范围。</p>}
      {share && <div className="space-y-2">
        <textarea className={inputClass} rows={8} value={share} onChange={e => setShare(e.target.value)} />
        <a className={btn} target="_blank" rel="noreferrer" href={"https://wa.me/?text=" + encodeURIComponent(share)}>打开 WhatsApp</a>
      </div>}
    </div>}
    </div>}
  </>;
}
