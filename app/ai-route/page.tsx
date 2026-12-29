"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { distanceMeters, googleMapsPlace, parsePoint, NEARBY_RADIUS_METERS, type NearbyUnit } from "@/lib/nearby";
import { buildTenantText } from "@/lib/tenantTemplate";
import { rm } from "@/lib/money";
import { bedroomLabel } from "@/lib/listingOptions";
import PropertyAssistant from "@/components/PropertyAssistant";
import UnitPicker from "@/components/UnitPicker";
import { emptyRouteSaved, loadRouteLocations, readLocalRoute, saveRouteLocations, type RouteSaved } from "@/lib/routeLocations";

type Listing = {
  id: string; condo_name: string; area: string | null; type: string; status: string;
  price: number | null; bedrooms: string | number | null; sqft: number | null;
  bathrooms: number | null; carparks: number | null; furnish: string | null;
  available_from: string | null;
  raw_text?: string | null;
};
type Saved = RouteSaved;
const empty: Saved = emptyRouteSaved;
const field = "w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-white";
const button = "rounded-xl bg-cyan-700 px-4 py-2 text-sm font-semibold text-white hover:bg-cyan-600 disabled:opacity-50";
function keyFor(x: Listing) {
  return JSON.stringify([x.condo_name.trim().toLowerCase(), (x.area ?? "").trim().toLowerCase()]);
}
function unavailableStatus(x: Listing) {
  return ["closed", "inactive", "booked", "rented", "leased", "tenanted"].includes((x.status ?? "").trim().toLowerCase());
}
function available(x: Listing) {
  return x.type === "rent" && !unavailableStatus(x);
}
function furnishCategory(value?: string | null) {
  const text = (value ?? "").trim().toLowerCase();
  return text.startsWith("full") ? "Fully" : text.startsWith("part") ? "Partial" : "";
}
function statusRank(x?: Listing) {
  if (!x) return 1;
  if (unavailableStatus(x)) return 3;
  return (x.status ?? "").trim().toLowerCase() === "available" ? 0 : 2;
}

export default function AiRoutePage() {
  const [listings, setListings] = useState<Listing[]>([]);
  const [saved, setSaved] = useState<Saved>(empty);
  const [storageKey, setStorageKey] = useState("");
  const [userId, setUserId] = useState("");
  const [syncState, setSyncState] = useState<"synced" | "local" | "syncing">("local");
  const syncing = useRef(false);
  const [selected, setSelected] = useState("");
  const [mode, setMode] = useState<"ai" | "unit">("ai");
  const [aiInputTarget, setAiInputTarget] = useState<HTMLDivElement | null>(null);
  const [coordinate, setCoordinate] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [budget, setBudget] = useState("");
  const [rooms, setRooms] = useState("");
  const [furnish, setFurnish] = useState("");
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [bedrooms, setBedrooms] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [unlocatedSearch, setUnlocatedSearch] = useState("");
  const [locating, setLocating] = useState<string | null>(null);
  const [locationInput, setLocationInput] = useState("");
  const [shareText, setShareText] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const { data: auth } = await supabase.auth.getUser();
        if (!auth.user) { window.location.href = "/"; return; }
        const key = "ai-route-v1-" + auth.user.id;
        let stored: Saved = readLocalRoute(key);
        const rows: Listing[] = [];
        const pageSize = 1000;
        for (let start = 0; ;) {
          const { data, error } = await supabase.from("listings")
            .select("id,condo_name,area,type,status,price,bedrooms,sqft,bathrooms,carparks,furnish,available_from,raw_text")
            .eq("user_id", auth.user.id).order("condo_name").order("id").range(start, start + pageSize - 1);
          if (error) throw new Error(error.message);
          const page = (data ?? []) as Listing[];
          rows.push(...page);
          if (!page.length || !active) break;
          start += page.length;
        }
        let synced = false;
        try { stored = await loadRouteLocations(auth.user.id, key); synced = true; }
        catch { /* Keep the original browser data until account sync is available. */ }
        if (!active) return;
        setListings(rows); setSaved(stored); setStorageKey(key); setUserId(auth.user.id);
        setSyncState(synced ? "synced" : "local");
      } catch (e) {
        if (active) setNotice(e instanceof Error ? e.message : "房源读取失败");
      } finally { if (active) setLoading(false); }
    }
    load();
    return () => { active = false; };
  }, []);

  async function save(next: Saved) {
    if (!userId || !storageKey) return false;
    if (syncing.current) { setNotice("正在同步定位，请稍后再保存。"); return false; }
    syncing.current = true;
    setSyncState("syncing");
    try {
      await saveRouteLocations(userId, storageKey, saved, next);
      setSaved(next);
      setSyncState("synced");
      return true;
    } catch {
      setSaved(readLocalRoute(storageKey));
      setSyncState("local");
      setNotice("资料已保留在此浏览器，系统会自动重试同步。");
      return false;
    } finally { syncing.current = false; }
  }
  useEffect(() => {
    if (!userId || !storageKey) return;
    let active = true;
    async function refresh() {
      if (syncing.current || !active) return;
      syncing.current = true;
      try {
        const next = await loadRouteLocations(userId, storageKey);
        if (active) { setSaved(next); setSyncState("synced"); }
      } catch {
        if (active) setSyncState("local");
      } finally { syncing.current = false; }
    }
    const whenVisible = () => { if (document.visibilityState === "visible") void refresh(); };
    window.addEventListener("focus", whenVisible);
    window.addEventListener("online", whenVisible);
    document.addEventListener("visibilitychange", whenVisible);
    const timer = window.setInterval(whenVisible, 120000);
    return () => {
      active = false;
      window.removeEventListener("focus", whenVisible);
      window.removeEventListener("online", whenVisible);
      document.removeEventListener("visibilitychange", whenVisible);
      window.clearInterval(timer);
    };
  }, [userId, storageKey]);
  const origin = listings.find(x => x.id === selected);
  const points = useMemo(() => {
    const result = { ...saved.points };
    for (const listing of listings) {
      const key = keyFor(listing);
      const raw = listing.raw_text ?? "";
      const embedded = googleMapsPlace(raw)?.point ?? parsePoint(raw);
      if (!result[key] && embedded) result[key] = embedded;
    }
    return result;
  }, [saved.points, listings]);
  const locatedCount = listings.filter(x => !!points[keyFor(x)]).length;
  const point = origin ? points[keyFor(origin)] : undefined;
  const options = useMemo(() => {
    if (!origin || !point) return [];
    const own = listings.filter(x => x.id !== origin.id).flatMap(x => {
      const p = points[keyFor(x)];
      return p ? [{ id: x.id, name: x.condo_name, ...p, price: x.price, bedrooms: x.bedrooms, source: "own" as const, listing: x }] : [];
    });
    const external = saved.units.filter(x => x.source !== "map" ||
      x.name.trim().toLowerCase() !== origin.condo_name.trim().toLowerCase())
      .map(x => ({ ...x, listing: undefined }));
    return [...own, ...external].map(x => ({ ...x, distance: distanceMeters(point, x) }))
      .filter(x => x.distance <= NEARBY_RADIUS_METERS && (!budget || (x.price != null && x.price <= Number(budget))) &&
        (!rooms || String(x.bedrooms) === rooms) && (!furnish || furnishCategory(x.listing?.furnish) === furnish))
      .sort((a, b) => statusRank(a.listing) - statusRank(b.listing) ||
        Number(b.price != null && b.bedrooms != null) - Number(a.price != null && a.bedrooms != null) || a.distance - b.distance);
  }, [origin, point, points, listings, saved, budget, rooms, furnish]);

  async function saveOrigin() {
    const p = googleMapsPlace(coordinate)?.point ?? parsePoint(coordinate);
    if (!origin || !p) { setNotice("请输入有效的纬度、经度，或包含坐标的 Google Maps 链接。"); return; }
    if (await save({ ...saved, points: { ...saved.points, [keyFor(origin)]: p } })) {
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
      if (await save({ ...saved, units: [...merged.values()] })) setNotice("地图查询完成，找到 " + found.length + " 个有名称的建筑记录。价格及房数需自行补充。");
    } catch (e) { setNotice(e instanceof Error ? e.message : "地图查询失败，请稍后重试。"); }
    finally { setScanning(false); }
  }
  async function saveUnit() {
    const p = saved.units.find(x => x.id === editing);
    if (!name.trim() || !p || (price && (!Number.isFinite(Number(price)) || Number(price) <= 0))) {
      setNotice("请填写名称、有效坐标和有效租金。"); return;
    }
    const old = saved.units.find(x => x.id === editing);
    const unit: NearbyUnit = { id: p.id, name: name.trim(), lat: p.lat, lng: p.lng,
      price: price ? Number(price) : null, bedrooms: bedrooms || null, source: old?.source ?? "manual" };
    if (await save({ ...saved, units: [...saved.units.filter(x => x.id !== unit.id), unit] })) {
      setName(""); setPrice(""); setBedrooms(""); setEditing(null); setNotice("附近房源资料已保存。");
    }
  }
  async function saveListingLocation() {
    const listing = listings.find(x => x.id === locating);
    const p = googleMapsPlace(locationInput)?.point ?? parsePoint(locationInput);
    if (!listing || !p) { setNotice("请输入有效坐标或含坐标的 Google Maps 链接。"); return; }
    if (await save({ ...saved, points: { ...saved.points, [keyFor(listing)]: p } })) {
      setLocating(null); setLocationInput(""); setNotice("定位已保存，符合距离及状态条件的房源会自动显示。");
    }
  }
  function recommend(x: typeof options[number]) {
    const detail = x.listing ? buildTenantText({ ...x.listing, condo_name: x.name }) :
      [x.name, "Rent: " + (x.price != null ? rm(x.price) : "待确认"), "Bedrooms: " + (x.bedrooms ?? "待确认")].join("\n");
    setShareText("Hi,\n" +
      "Here is another option near " + origin?.condo_name + " (" + Math.round(x.distance) + " m):\n\n" + detail);
  }

  return <main className="mx-auto max-w-6xl space-y-5 px-4 py-6 text-zinc-100">
    <section className="rounded-3xl border border-cyan-800/60 bg-gradient-to-br from-slate-900 to-zinc-950 p-6">
      <p className="text-xs font-semibold tracking-widest text-cyan-300">PROPERTY MATCHING</p>
      <h1 className="mt-2 text-3xl font-bold">AI 路线 · 附近房源</h1>
      <p className="mt-2 text-sm text-zinc-400">分析每个公寓 {NEARBY_RADIUS_METERS / 1000} 公里内的租赁选择，按预算、房数和距离筛选后推荐给租客。</p>
    </section>
    {notice && <p role="status" className="rounded-xl bg-zinc-800 p-3 text-sm">{notice}</p>}
    {!loading && syncState === "local" && <p role="status" className="text-sm text-amber-300">账号定位暂时无法同步，网络恢复后会自动重试。</p>}
    {loading ? <p>正在读取房源…</p> : <>
      <section className="space-y-3 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5">
        <h2 className="text-xl font-semibold">1. 搜索房源</h2>
        <div className="flex gap-2" aria-label="搜索方式">
          <button type="button" aria-pressed={mode === "ai"} className={mode === "ai" ? button : "rounded-xl border border-zinc-700 px-4 py-2 text-sm"} onClick={() => setMode("ai")}>AI 房源助手</button>
          <button type="button" aria-pressed={mode === "unit"} className={mode === "unit" ? button : "rounded-xl border border-zinc-700 px-4 py-2 text-sm"} onClick={() => setMode("unit")}>Unit 搜索</button>
        </div>
        <p className="text-sm text-zinc-400">{mode === "ai" ? "输入租客需求，搜索符合条件的房源。" : "输入公寓名称或地区，选择 Unit 查看附近房源。"}</p>
        <div ref={setAiInputTarget} hidden={mode !== "ai"} className="space-y-4" />
        {mode === "unit" && <UnitPicker value={selected} options={listings.map(x => ({
          id: x.id, name: x.condo_name, area: x.area ?? "地区未填",
          price: x.price != null ? rm(x.price) : "价格未填", located: !!points[keyFor(x)],
        }))} onChange={id => { setSelected(id); setCoordinate(""); setShareText(""); }} />}
      </section>
      <section className="space-y-3 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5">
        <h2 className="text-xl font-semibold">2. 房源结果</h2>
        <PropertyAssistant listings={listings.map(x => ({ ...x, point: points[keyFor(x)] }))} inputTarget={aiInputTarget} active={mode === "ai"} />
        {mode === "unit" && <div className="space-y-3">
        {!listings.length && <Link className="text-cyan-300" href="/listings/new">先新增房源</Link>}
        {origin && <>
          <p className="text-sm text-zinc-400">{point ? "已定位：" + point.lat + ", " + point.lng : "此公寓尚未定位。请在 Google Maps 复制含坐标的链接，或输入纬度, 经度。"}</p>
          <div className="flex flex-wrap gap-2">
            <input className={field + " min-w-48 flex-1"} placeholder="例如 3.139, 101.687 或 Google Maps 链接" value={coordinate} onChange={e => setCoordinate(e.target.value)} />
            <button className={button} onClick={saveOrigin}>保存坐标</button>
          </div>
          <a className="text-sm text-cyan-300 underline" target="_blank" rel="noreferrer" href={"https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(origin.condo_name + " " + (origin.area ?? ""))}>在 Google Maps 查找公寓</a>
          <div><button className={button} disabled={!point || scanning} onClick={scan}>{scanning ? "正在查询…" : "查找 " + NEARBY_RADIUS_METERS / 1000 + " 公里内的建筑"}</button></div>
          <p className="text-xs text-zinc-400">地图查询使用 OpenStreetMap 数据，建筑记录不代表正在出租。距离为直线距离。</p>
        </>}
        <details className="rounded-xl border border-zinc-700 p-3">
          <summary className="cursor-pointer text-sm text-zinc-300">检查房源定位 · 共 {listings.length} 条 · 已定位 {locatedCount} 条 · {listings.length - locatedCount} 条尚未定位</summary>
          <div className="mt-3 space-y-2">
            <p className="text-xs text-zinc-400">这里只显示尚未定位的房源。已定位房源可通过 Unit 搜索选择后修改坐标。</p>
            {listings.length > 0 && !listings.some(x => points[keyFor(x)]) &&
              <p className="text-xs text-amber-300">目前没有找到已保存的定位。若之前在电脑定位，请用原来的浏览器、网站地址和账号打开此页，系统会自动上传旧定位。</p>}
            <input className={field} placeholder="搜索公寓名称，例如 Casa Indah 2" value={unlocatedSearch} onChange={e => setUnlocatedSearch(e.target.value)} />
            {!listings.some(x => !points[keyFor(x)] && (x.condo_name + " " + (x.area ?? "")).toLowerCase().includes(unlocatedSearch.trim().toLowerCase())) &&
              <p className="text-sm text-zinc-400">没有符合条件的未定位房源。</p>}
            {listings.filter(x => !points[keyFor(x)] && (x.condo_name + " " + (x.area ?? "")).toLowerCase().includes(unlocatedSearch.trim().toLowerCase())).map(x =>
              <div key={x.id} className="space-y-2 rounded-lg bg-zinc-950 p-3">
                <div className="flex flex-wrap items-center gap-3 text-sm">
                  <Link className="text-cyan-300 hover:underline" href={"/listings/" + encodeURIComponent(x.id)}>{x.condo_name}</Link>
                  <span className="text-zinc-400">{x.area ?? ""}</span>
                  <span className="text-zinc-400">{x.type} · {x.status} · {points[keyFor(x)] && point
                    ? Math.round(distanceMeters(point, points[keyFor(x)])) + " m" : points[keyFor(x)] ? "已定位" : "未定位"}</span>
                  <button className={button} onClick={() => { setLocating(x.id); setLocationInput(""); }}>{points[keyFor(x)] ? "修改定位" : "定位"}</button>
                </div>
                {locating === x.id && <div className="flex flex-wrap gap-2">
                  <a className="text-sm text-cyan-300 underline" target="_blank" rel="noreferrer" href={"https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(x.condo_name + " " + (x.area ?? ""))}>Google Maps</a>
                  <input className={field + " flex-1"} placeholder="坐标或 Google Maps 链接" value={locationInput} onChange={e => setLocationInput(e.target.value)} />
                  <button className={button} onClick={saveListingLocation}>保存坐标</button>
                </div>}
              </div>)}
          </div>
        </details>
        <div className="grid gap-3 sm:grid-cols-3">
          <input className={field} type="number" min="0" placeholder="最高月租 RM（不限留空）" value={budget} onChange={e => setBudget(e.target.value)} />
          <input className={field} type="number" min="0" placeholder="所需房数（不限留空）" value={rooms} onChange={e => setRooms(e.target.value)} />
          <select className={field} style={furnish ? undefined : { color: "#a1a1aa" }} aria-label="家具配置" value={furnish} onChange={e => setFurnish(e.target.value)}>
            <option value="" style={{ color: "#a1a1aa", backgroundColor: "#09090b" }}>家具配置不限</option>
            <option value="Fully">Fully</option>
            <option value="Partial">Partial</option>
          </select>
        </div>
        {!origin && <p className="text-sm text-zinc-400">请在上方输入名称或地区，选择一个 Unit。</p>}
        {origin && !point && <p className="text-sm text-zinc-400">请先为所选公寓保存坐标。</p>}
        {point && !options.length && <p className="text-sm text-zinc-400">暂无符合条件的记录。可查询地图、补充附近房源，或放宽筛选。</p>}
        {options.map(x => <article key={x.id} className={"flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-700 bg-zinc-950 p-4" + (x.listing && unavailableStatus(x.listing) ? " grayscale opacity-55" : "")}>
          <div>
            <h3 className="font-semibold">{x.listing
              ? <Link className="text-cyan-300 underline-offset-4 hover:underline" href={"/listings/" + encodeURIComponent(x.listing.id)}>{x.name}</Link>
              : x.name}</h3>
            <p className="text-sm text-zinc-300">{x.price != null ? rm(x.price) : "租金待确认"} · {x.bedrooms != null
              ? bedroomLabel(x.bedrooms) === "Studio" ? "Studio" : bedroomLabel(x.bedrooms) + " 房"
              : "房数待确认"}{x.listing?.furnish && " · " + (/^full/i.test(x.listing.furnish) ? "Fully" : /^part/i.test(x.listing.furnish) ? "Partial" : x.listing.furnish)} · {Math.round(x.distance)} m</p>
            <p className="text-xs text-zinc-400">{x.source === "own" ? "我的房源 · " + x.listing?.type + " · " + x.listing?.status : x.source === "map" ? "地图建筑记录" : "手动录入"}</p>
            {x.price != null && origin?.price != null && <p className="text-xs text-cyan-300">
              {x.price === origin.price ? "与所选房源同价" : "比所选房源" + (x.price < origin.price ? "低 " : "高 ") + rm(Math.abs(x.price - origin.price))}
            </p>}
          </div>
          <div className="flex gap-2">
            {x.source !== "own" && <button className="rounded-xl border border-zinc-600 px-3 py-2 text-sm" onClick={() => {
              setEditing(x.id); setName(x.name); setPrice(x.price?.toString() ?? ""); setBedrooms(x.bedrooms?.toString() ?? "");
              requestAnimationFrame(() => document.getElementById("unit-editor")?.scrollIntoView({ behavior: "smooth" }));
            }}>补充资料</button>}
            <button className={button} disabled={!!x.listing && !available(x.listing)} onClick={() => recommend(x)}>{x.listing && !available(x.listing) ? "不可租赁推荐" : "准备推荐"}</button>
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
        </div>}
      </section>
      {editing && <section id="unit-editor" className="space-y-3 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5">
        <h2 className="text-xl font-semibold">补充附近资料</h2>
        <input className={field} placeholder="公寓 / Unit 名称" value={name} onChange={e => setName(e.target.value)} />
        <div className="grid gap-3 sm:grid-cols-2">
          <input className={field} type="number" min="1" placeholder="月租 RM" value={price} onChange={e => setPrice(e.target.value)} />
          <input className={field} type="number" min="0" placeholder="房间数" value={bedrooms} onChange={e => setBedrooms(e.target.value)} />
        </div>
        <div className="flex gap-2"><button className={button} onClick={saveUnit}>保存资料</button>
          {editing && <button className="px-3 text-sm" onClick={() => { setEditing(null); setName(""); setPrice(""); setBedrooms(""); }}>取消</button>}</div>
        <p className="text-xs text-zinc-400">坐标和补充资料储存在此浏览器。推荐以已有资料和距离排序，租金及房数需核实。地图数据 <a className="underline" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a>。</p>
      </section>}
    </>}
  </main>;
}
