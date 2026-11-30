"use client";

import { Search } from "lucide-react";
import { useMemo, useState } from "react";

export type ItemMultiSelectOption = {
  id: string;
  name: string;
  group: string;
  price: number;
};

type ItemMultiSelectProps = {
  options: ItemMultiSelectOption[];
  selectedIds: string[];
  onChange: (ids: string[]) => void;
  emptyMessage?: string;
};

/**
 * Searchable, category-grouped checkbox list for picking specific services or
 * products for a membership plan. No existing multi-select component covers
 * grouped checkboxes (`SearchableCombobox` is single-select only).
 */
export function ItemMultiSelect({ options, selectedIds, onChange, emptyMessage = "No items found." }: ItemMultiSelectProps) {
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return options;
    return options.filter(
      (option) => option.name.toLowerCase().includes(normalized) || option.group.toLowerCase().includes(normalized),
    );
  }, [options, query]);

  const grouped = useMemo(() => {
    const groups = new Map<string, ItemMultiSelectOption[]>();
    for (const option of filtered) {
      const list = groups.get(option.group);
      if (list) {
        list.push(option);
      } else {
        groups.set(option.group, [option]);
      }
    }
    return [...groups.entries()];
  }, [filtered]);

  const selected = new Set(selectedIds);

  function toggle(id: string) {
    if (selected.has(id)) {
      onChange(selectedIds.filter((value) => value !== id));
    } else {
      onChange([...selectedIds, id]);
    }
  }

  return (
    <div className="rounded-xl border border-[var(--border)]">
      <div className="flex items-center gap-2 border-b border-[var(--border)] px-3 py-2">
        <Search className="h-4 w-4 shrink-0 text-slate-400" />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search..."
          className="h-7 w-full text-sm outline-none"
        />
        <span className="shrink-0 text-xs font-medium text-[var(--muted)]">{selectedIds.length} selected</span>
      </div>

      <div className="max-h-56 overflow-y-auto py-1">
        {grouped.length === 0 ? (
          <p className="px-3 py-3 text-sm text-slate-400">{emptyMessage}</p>
        ) : (
          grouped.map(([group, groupOptions]) => (
            <div key={group}>
              <p className="px-3 pb-1 pt-2 text-xs font-semibold uppercase tracking-[0.08em] text-slate-400">{group}</p>
              {groupOptions.map((option) => (
                <label
                  key={option.id}
                  className="flex cursor-pointer items-center justify-between gap-2 px-3 py-1.5 text-sm hover:bg-slate-50"
                >
                  <span className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={selected.has(option.id)}
                      onChange={() => toggle(option.id)}
                      className="h-4 w-4"
                    />
                    {option.name}
                  </span>
                  <span className="text-xs text-slate-400">₹{option.price}</span>
                </label>
              ))}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
