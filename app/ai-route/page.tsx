"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { distanceMeters, parsePoint, NEARBY_RADIUS_METERS, type Point, type NearbyUnit } from "@/lib/nearby";
import { buildTenantText } from "@/lib/tenantTemplate";
import { rm } from "@/lib/money";
import { bedroomLabel } from "@/lib/listingOptions";

type Listing = {
  id: string; condo_name: string; area: string | null; type: string; status: string;
  price: number | null; bedrooms: string | number | null; sqft: number | null;
  bathrooms: number | null; carparks: number | null; furnish: string | null;
  available_from: string | null;
  raw_text?: string | null;
};
type Saved = { points: Record<string, Point>; units: NearbyUnit[] };
const empty: Saved = { points: {}, units: [] };
const field = "w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-white";
const button = "rounded-xl bg-cyan-700 px-4 py-2 text-sm font-semibold text-white hover:bg-cyan-600 disabled:opacity-50";
function keyFor(x: Listing) {
  return JSON.stringify([x.condo_name.trim().toLowerCase(), (x.area ?? "").trim().toLowerCase()]);
}
function available(x: Listing) {
  return x.type === "rent" && !["closed", "inactive", "booked"].includes(x.status.toLowerCase());
}

export default function AiRoutePage() {
  const [listings, setListings] = useState<Listing[]>([]);
  const [saved, setSaved] = useState<Saved>(empty);
  const [storageKey, setStorageKey] = useState("");
  const [selected, setSelected] = useState("");
  const [coordinate, setCoordinate] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [budget, setBudget] = useState("");
  const [rooms, setRooms] = useState("");
  const [tenant, setTenant] = useState("");
  const [name, setName] = useState("");
  const [unitPoint, setUnitPoint] = useState("");
  const [price, setPrice] = useState("");
  const [bedrooms, setBedrooms] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [adText, setAdText] = useState("");
  const [shareText, setShareText] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const { data: auth } = await supabase.auth.getUser();
        if (!auth.user) { window.location.href = "/"; return; }
        const key = "ai-route-v1-" + auth.user.id;
        let stored: Saved = empty;
        try {
          const raw = localStorage.getItem(key);
          if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed.points && Array.isArray(parsed.units)) stored = parsed;
          }
        } catch { /* start with empty data */ }
        const { data, error } = await supabase.from("listings")
          .select("id,condo_name,area,type,status,price,bedrooms,sqft,bathrooms,carparks,furnish,available_from,raw_text")
          .eq("user_id", auth.user.id).order("condo_name");
        if (error) throw new Error(error.message);
        if (!active) return;
        const rows = (data ?? []) as Listing[];
        setListings(rows); setSaved(stored); setStorageKey(key);
        setSelected(rows[0]?.id ?? "");
      } catch (e) {
        if (active) setNotice(e instanceof Error ? e.message : "房源读取失败");
      } finally { if (active) setLoading(false); }
    }
    load();
    return () => { active = false; };
  }, []);

  function save(next: Saved) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
      setSaved(next);
      return true;
    } catch { setNotice("浏览器无法保存资料，请检查本地储存空间。"); return false; }
  }
  const origin = listings.find(x => x.id === selected);
  const points = useMemo(() => {
    const result = { ...saved.points };
    for (const listing of listings) {
      const key = keyFor(listing);
      const embedded = parsePoint(listing.raw_text ?? "");
      if (!result[key] && embedded) result[key] = embedded;
    }
    return result;
  }, [saved.points, listings]);
  const point = origin ? points[keyFor(origin)] : undefined;
  const options = useMemo(() => {
    if (!origin || !point) return [];
    const own = listings.filter(x => x.id !== origin.id && available(x)).flatMap(x => {
      const p = points[keyFor(x)];
      return p ? [{ id: x.id, name: x.condo_name, ...p, price: x.price, bedrooms: x.bedrooms, source: "own" as const, listing: x }] : [];
    });
    const external = saved.units.filter(x => x.source !== "map" ||
      x.name.trim().toLowerCase() !== origin.condo_name.trim().toLowerCase())
      .map(x => ({ ...x, listing: undefined }));
    return [...own, ...external].map(x => ({ ...x, distance: distanceMeters(point, x) }))
      .filter(x => x.distance <= NEARBY_RADIUS_METERS && (!budget || (x.price != null && x.price <= Number(budget))) &&
        (!rooms || String(x.bedrooms) === rooms))
      .sort((a, b) => Number(b.price != null && b.bedrooms != null) - Number(a.price != null && a.bedrooms != null) || a.distance - b.distance);
  }, [origin, point, points, listings, saved, budget, rooms]);

  function saveOrigin() {
    const p = parsePoint(coordinate);
    if (!origin || !p) { setNotice("请输入有效的纬度、经度，或包含坐标的 Google Maps 链接。"); return; }
    if (save({ ...saved, points: { ...saved.points, [keyFor(origin)]: p } })) {
      setCoordinate(""); setNotice("已保存此公寓的坐标，同名同地区房源会共用坐标。");
    }
  }
  async function scan() {
    if (!point) return;
    setScanning(true); setNotice("");
    try {
      const res = await fetch("/api/nearby-buildings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(point) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "地图查询失败");
      const found: NearbyUnit[] = (data.buildings ?? []).map((b: { id: string; name: string; lat: number; lng: number }) =>
        ({ ...b, price: null, bedrooms: null, source: "map" }));
      const merged = new Map(saved.units.map(x => [x.id, x]));
      for (const b of found) if (!merged.has(b.id)) merged.set(b.id, b);
      if (save({ ...saved, units: [...merged.values()] })) setNotice("地图查询完成，找到 " + found.length + " 个有名称的建筑记录。价格及房数需自行补充。");
    } catch (e) { setNotice(e instanceof Error ? e.message : "地图查询失败，请稍后重试。"); }
    finally { setScanning(false); }
  }
  function saveUnit() {
    const p = editing ? saved.units.find(x => x.id === editing) : parsePoint(unitPoint);
    if (!name.trim() || !p || (price && (!Number.isFinite(Number(price)) || Number(price) <= 0))) {
      setNotice("请填写名称、有效坐标和有效租金。"); return;
    }
    const old = saved.units.find(x => x.id === editing);
    const unit: NearbyUnit = { id: editing ?? "manual-" + crypto.randomUUID(), name: name.trim(), lat: p.lat, lng: p.lng,
      price: price ? Number(price) : null, bedrooms: bedrooms || null, source: old?.source ?? "manual" };
    if (save({ ...saved, units: [...saved.units.filter(x => x.id !== unit.id), unit] })) {
      setName(""); setUnitPoint(""); setPrice(""); setBedrooms(""); setEditing(null); setAdText(""); setNotice("附近房源资料已保存。");
    }
  }
  function readAd() {
    const lines = adText.split("\n").map(x => x.trim()).filter(Boolean);
    if (!lines.length) { setNotice("请先贴上房源广告。"); return; }
    const rent = adText.match(/RM\s*([\d,]+(?:\.\d+)?)/i);
    const room = adText.match(/(\d+)\s*(?:bedrooms?|beds?|房间|房|R\b)/i);
    setEditing(null);
    setName(lines[0]);
    setPrice(rent?.[1]?.replace(/,/g, "") ?? "");
    setBedrooms(room?.[1] ?? "");
    const p = parsePoint(adText);
    setUnitPoint(p ? p.lat + ", " + p.lng : "");
    setNotice("已提取广告资料，请检查名称、租金和房数，并填写坐标后保存。");
  }
  function recommend(x: typeof options[number]) {
    const detail = x.listing ? buildTenantText({ ...x.listing, condo_name: x.name }) :
      [x.name, "Rent: " + (x.price != null ? rm(x.price) : "待确认"), "Bedrooms: " + (x.bedrooms ?? "待确认")].join("\n");
    setShareText((tenant.trim() ? "Hi " + tenant.trim() + ",\n" : "Hi,\n") +
      "Here is another option near " + origin?.condo_name + " (" + Math.round(x.distance) + " m):\n\n" + detail);
  }

  return <main className="mx-auto max-w-6xl space-y-5 px-4 py-6 text-zinc-100">
    <section className="rounded-3xl border border-cyan-800/60 bg-gradient-to-br from-slate-900 to-zinc-950 p-6">
      <p className="text-xs font-semibold tracking-widest text-cyan-300">PROPERTY MATCHING</p>
      <h1 className="mt-2 text-3xl font-bold">AI 路线 · 附近房源</h1>
      <p className="mt-2 text-sm text-zinc-400">分析每个公寓 2 公里内的租赁选择，按预算、房数和距离筛选后推荐给租客。</p>
    </section>
    {notice && <p role="status" className="rounded-xl bg-zinc-800 p-3 text-sm">{notice}</p>}
    {loading ? <p>正在读取房源…</p> : <>
      <section className="space-y-3 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5">
        <h2 className="text-xl font-semibold">1. 选择我的 Unit</h2>
        <select className={field} value={selected} onChange={e => { setSelected(e.target.value); setCoordinate(""); setShareText(""); }}>
          <option value="">请选择房源</option>
          {listings.map(x => <option key={x.id} value={x.id}>{x.condo_name} · {x.area ?? "地区未填"} · {x.price != null ? rm(x.price) : "价格未填"}</option>)}
        </select>
        {!listings.length && <Link className="text-cyan-300" href="/listings/new">先新增房源</Link>}
        {origin && <>
          <p className="text-sm text-zinc-400">{point ? "已定位：" + point.lat + ", " + point.lng : "此公寓尚未定位。请在 Google Maps 复制含坐标的链接，或输入纬度, 经度。"}</p>
          <div className="flex flex-wrap gap-2">
            <input className={field + " min-w-48 flex-1"} placeholder="例如 3.139, 101.687 或 Google Maps 链接" value={coordinate} onChange={e => setCoordinate(e.target.value)} />
            <button className={button} onClick={saveOrigin}>保存坐标</button>
          </div>
          <a className="text-sm text-cyan-300 underline" target="_blank" rel="noreferrer" href={"https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(origin.condo_name + " " + (origin.area ?? ""))}>在 Google Maps 查找公寓</a>
          <div><button className={button} disabled={!point || scanning} onClick={scan}>{scanning ? "正在查询…" : "查找 2 公里内的建筑"}</button></div>
          <p className="text-xs text-zinc-400">地图查询使用 OpenStreetMap 数据，建筑记录不代表正在出租。距离为直线距离。</p>
        </>}
      </section>
      <section className="space-y-3 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5">
        <h2 className="text-xl font-semibold">2. 附近推荐</h2>
        <p className="text-xs text-zinc-400">我的租赁房源中有 {listings.filter(x => available(x) && !points[keyFor(x)]).length} 条尚未定位。定位后会自动纳入距离比较。</p>
        <div className="grid gap-3 sm:grid-cols-3">
          <input className={field} type="number" min="0" placeholder="最高月租 RM（不限留空）" value={budget} onChange={e => setBudget(e.target.value)} />
          <input className={field} type="number" min="0" placeholder="所需房数（不限留空）" value={rooms} onChange={e => setRooms(e.target.value)} />
          <input className={field} placeholder="租客姓名（选填）" value={tenant} onChange={e => setTenant(e.target.value)} />
        </div>
        {!point && <p className="text-sm text-zinc-400">请先为所选公寓保存坐标。</p>}
        {point && !options.length && <p className="text-sm text-zinc-400">暂无符合条件的记录。可查询地图、补充附近房源，或放宽筛选。</p>}
        {options.map(x => <article key={x.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-700 bg-zinc-950 p-4">
          <div>
            <h3 className="font-semibold">{x.listing
              ? <Link className="text-cyan-300 underline-offset-4 hover:underline" href={"/listings/" + encodeURIComponent(x.listing.id)}>{x.name}</Link>
              : x.name}</h3>
            <p className="text-sm text-zinc-300">{x.price != null ? rm(x.price) : "租金待确认"} · {x.bedrooms != null
              ? bedroomLabel(x.bedrooms) === "Studio" ? "Studio" : bedroomLabel(x.bedrooms) + " 房"
              : "房数待确认"}{x.listing?.furnish && " · " + (/^full/i.test(x.listing.furnish) ? "Fully" : /^part/i.test(x.listing.furnish) ? "Partial" : x.listing.furnish)} · {Math.round(x.distance)} m</p>
            <p className="text-xs text-zinc-400">{x.source === "own" ? "我的房源" : x.source === "map" ? "地图建筑记录" : "手动录入"}</p>
            {x.price != null && origin?.price != null && <p className="text-xs text-cyan-300">
              {x.price === origin.price ? "与所选房源同价" : "比所选房源" + (x.price < origin.price ? "低 " : "高 ") + rm(Math.abs(x.price - origin.price))}
            </p>}
          </div>
          <div className="flex gap-2">
            {x.source !== "own" && <button className="rounded-xl border border-zinc-600 px-3 py-2 text-sm" onClick={() => {
              setEditing(x.id); setName(x.name); setPrice(x.price?.toString() ?? ""); setBedrooms(x.bedrooms?.toString() ?? "");
              document.getElementById("unit-editor")?.scrollIntoView({ behavior: "smooth" });
            }}>补充资料</button>}
            <button className={button} onClick={() => recommend(x)}>准备推荐</button>
          </div>
        </article>)}
        {shareText && <div className="space-y-3 rounded-xl border border-cyan-800 p-4">
          <h3 className="font-semibold">租客推荐讯息</h3>
          <textarea className={field} rows={9} value={shareText} onChange={e => setShareText(e.target.value)} />
          <div className="flex flex-wrap gap-2">
            <button className={button} onClick={async () => { try { await navigator.clipboard.writeText(shareText); setNotice("讯息已复制。"); } catch { setNotice("无法自动复制，请选取讯息手动复制。"); } }}>复制讯息</button>
            <a className={button} target="_blank" rel="noreferrer" href={"https://wa.me/?text=" + encodeURIComponent(shareText)}>打开 WhatsApp</a>
          </div>
        </div>}
      </section>
      <section id="unit-editor" className="space-y-3 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5">
        <h2 className="text-xl font-semibold">{editing ? "补充附近资料" : "3. 手动新增附近房源"}</h2>
        {!editing && <div className="space-y-2">
          <textarea className={field} rows={3} placeholder="贴上房源广告，第一行填写公寓名称" value={adText} onChange={e => setAdText(e.target.value)} />
          <button className={button} onClick={readAd}>分析广告资料</button>
        </div>}
        <input className={field} placeholder="公寓 / Unit 名称" value={name} onChange={e => setName(e.target.value)} />
        {!editing && <input className={field} placeholder="坐标或含坐标的 Google Maps 链接" value={unitPoint} onChange={e => setUnitPoint(e.target.value)} />}
        <div className="grid gap-3 sm:grid-cols-2">
          <input className={field} type="number" min="1" placeholder="月租 RM" value={price} onChange={e => setPrice(e.target.value)} />
          <input className={field} type="number" min="0" placeholder="房间数" value={bedrooms} onChange={e => setBedrooms(e.target.value)} />
        </div>
        <div className="flex gap-2"><button className={button} onClick={saveUnit}>保存资料</button>
          {editing && <button className="px-3 text-sm" onClick={() => { setEditing(null); setName(""); setPrice(""); setBedrooms(""); }}>取消</button>}</div>
        <p className="text-xs text-zinc-400">坐标和补充资料储存在此浏览器。推荐以已有资料和距离排序，租金及房数需核实。地图数据 <a className="underline" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a>。</p>
      </section>
    </>}
  </main>;
}
