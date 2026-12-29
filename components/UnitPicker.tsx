"use client";

import { useMemo, useRef, useState } from "react";

type UnitOption = { id: string; name: string; area: string; price: string; located: boolean };

export default function UnitPicker({ options, value, onChange }: {
  options: UnitOption[]; value: string; onChange: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const selected = options.find(x => x.id === value);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    const starts = options.filter(x => x.name.toLowerCase().startsWith(q));
    const rest = options.filter(x => !x.name.toLowerCase().startsWith(q) &&
      (x.name + " " + x.area).toLowerCase().includes(q));
    return [...starts, ...rest];
  }, [options, query]);
  const visible = filtered.slice(0, 100);
  const label = (x: UnitOption) => (x.located ? "✓ 已定位" : "○ 未定位") + " · " + x.name + " · " + x.area + " · " + x.price;
  function choose(x: UnitOption) {
    onChange(x.id); setOpen(false); setQuery(""); setActive(0);
  }
  function show() { setOpen(true); setQuery(""); setActive(0); }
  function move(index: number) {
    const next = Math.max(0, Math.min(index, visible.length - 1));
    setActive(next);
    document.getElementById("unit-option-" + next)?.scrollIntoView({ block: "nearest" });
  }
  return <div className="relative" onBlur={e => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false);
  }}>
    <div className="flex items-center rounded-xl border border-zinc-700 bg-zinc-950">
      <input ref={input} role="combobox" aria-label="搜索并选择我的 Unit" aria-expanded={open} aria-controls="unit-options"
        aria-autocomplete="list" aria-activedescendant={open && visible[active] ? "unit-option-" + active : undefined}
        className={"min-w-0 flex-1 bg-transparent px-3 py-2 text-sm outline-none " + (selected && !selected.located && !open ? "text-red-400" : "text-white")}
        value={open ? query : selected ? label(selected) : ""}
        placeholder={open && selected ? label(selected) : "输入公寓名称或地区"}
        onFocus={show} onClick={() => { if (!open) show(); }}
        onChange={e => { setQuery(e.target.value); setOpen(true); setActive(0); }}
        onKeyDown={e => {
          if (e.key === "Escape") { e.preventDefault(); setOpen(false); }
          else if (e.key === "ArrowDown") { e.preventDefault(); if (!open) show(); else move(active + 1); }
          else if (e.key === "ArrowUp") { e.preventDefault(); if (!open) show(); else move(active - 1); }
          else if (e.key === "Enter" && open && visible[active]) { e.preventDefault(); choose(visible[active]); }
        }} />
      <button type="button" aria-label={open ? "收起房源" : "展开房源"} className="px-3 py-2 text-zinc-300"
        onMouseDown={e => e.preventDefault()} onClick={() => {
          if (open) setOpen(false);
          else { input.current?.focus(); show(); }
        }}>{open ? "▴" : "▾"}</button>
    </div>
    {open && <div id="unit-options" role="listbox" className="absolute z-20 mt-1 max-h-64 w-full overflow-y-auto rounded-xl border border-zinc-700 bg-zinc-950 shadow-xl">
      {visible.map((x, i) => <button type="button" role="option" id={"unit-option-" + i} key={x.id}
        aria-selected={x.id === value} tabIndex={-1} onMouseDown={e => e.preventDefault()} onClick={() => choose(x)}
        className={"block w-full px-3 py-2 text-left text-sm " + (i === active ? "bg-zinc-800 " : "hover:bg-zinc-800 ") + (x.located ? "text-zinc-100" : "text-red-400")}>
        {label(x)}
      </button>)}
      {!visible.length && <p className="px-3 py-2 text-sm text-zinc-400">没有匹配的房源</p>}
      {filtered.length > visible.length && <p className="px-3 py-2 text-xs text-zinc-400">请继续输入以缩小范围</p>}
    </div>}
  </div>;
}
