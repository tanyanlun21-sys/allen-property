import { supabase } from "@/lib/supabase";
import type { Point, NearbyUnit } from "@/lib/nearby";

export type RouteSaved = { points: Record<string, Point>; units: NearbyUnit[] };
type Entry = { user_id: string; kind: "point" | "unit"; item_key: string; data: Point | NearbyUnit };
export const emptyRouteSaved: RouteSaved = { points: {}, units: [] };

function entries(userId: string, saved: RouteSaved): Entry[] {
  return [
    ...Object.entries(saved.points).map(([key, data]) => ({ user_id: userId, kind: "point" as const, item_key: key, data })),
    ...saved.units.map(data => ({ user_id: userId, kind: "unit" as const, item_key: data.id, data })),
  ];
}
function entryKey(row: Entry) { return row.kind + ":" + row.item_key; }
function unpack(rows: Entry[]): RouteSaved {
  const result: RouteSaved = { points: {}, units: [] };
  for (const row of rows) {
    if (row.kind === "point") result.points[row.item_key] = row.data as Point;
    else if (row.kind === "unit") result.units.push(row.data as NearbyUnit);
  }
  return result;
}
export function readLocalRoute(key: string): RouteSaved {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed?.points && Array.isArray(parsed.units) ? parsed : emptyRouteSaved;
  } catch { return emptyRouteSaved; }
}
function pendingKey(key: string) { return key + "-pending"; }
function readPending(key: string): Entry[] {
  try {
    const value = JSON.parse(localStorage.getItem(pendingKey(key)) ?? "[]");
    return Array.isArray(value) ? value : [];
  } catch { return []; }
}
function writeLocal(key: string, saved: RouteSaved) {
  localStorage.setItem(key, JSON.stringify(saved));
}
async function upload(rows: Entry[], ignoreDuplicates: boolean) {
  for (let i = 0; i < rows.length; i += 200) {
    const { error } = await supabase.from("ai_route_locations").upsert(rows.slice(i, i + 200), {
      onConflict: "user_id,kind,item_key", ignoreDuplicates,
    });
    if (error) throw new Error(error.message);
  }
}
async function readCloud(userId: string): Promise<Entry[]> {
  const rows: Entry[] = [];
  for (let start = 0; ;) {
    const { data, error } = await supabase.from("ai_route_locations").select("user_id,kind,item_key,data")
      .eq("user_id", userId).order("kind").order("item_key").range(start, start + 999);
    if (error) throw new Error(error.message);
    const page = (data ?? []) as Entry[];
    rows.push(...page);
    if (!page.length) break;
    start += page.length;
  }
  return rows;
}
export async function loadRouteLocations(userId: string, key: string): Promise<RouteSaved> {
  let rows = await readCloud(userId);
  const existing = new Set(rows.map(entryKey));
  // Import browser-only locations without replacing newer account values.
  const missing = entries(userId, readLocalRoute(key)).filter(row => !existing.has(entryKey(row)));
  const pending = readPending(key);
  if (missing.length || pending.length) {
    await upload(missing, true);
    await upload(pending, false);
    rows = await readCloud(userId);
  }
  const saved = unpack(rows);
  writeLocal(key, saved);
  localStorage.removeItem(pendingKey(key));
  return saved;
}
export async function saveRouteLocations(userId: string, key: string, before: RouteSaved, next: RouteSaved) {
  const previous = new Map(entries(userId, before).map(row => [entryKey(row), JSON.stringify(row.data)]));
  const pending = new Map(readPending(key).map(row => [entryKey(row), row]));
  for (const row of entries(userId, next)) {
    if (previous.get(entryKey(row)) !== JSON.stringify(row.data)) pending.set(entryKey(row), row);
  }
  writeLocal(key, next);
  localStorage.setItem(pendingKey(key), JSON.stringify(Array.from(pending.values())));
  await upload(Array.from(pending.values()), false);
  localStorage.removeItem(pendingKey(key));
}
