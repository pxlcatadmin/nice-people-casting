"use client";

import { useEffect, useRef } from "react";
import { PickBadge, type Pick } from "./ClientPicks";
import { NewDot } from "./NewDot";
import { StatusBadge } from "./StatusControls";
import type { Sort, SortKey } from "./list";
import { ageFrom, experienceLabel, fullName, instagramHandle, type Submission } from "./model";

const TH = "whitespace-nowrap px-3 py-2.5 text-left text-xs font-medium text-neutral-500 first:pl-0 last:pr-0";
const TD = "px-3 py-3 align-middle first:pl-0 last:pr-0";

/**
 * The table. Headers sort (click again to flip, a third time to go back to
 * newest first). The name opens the person. On phones it's a short list:
 * name, age, height and status.
 */
export function ApplicantTable({
  list,
  selected,
  onToggle,
  onToggleAll,
  onOpen,
  isNew,
  picksFor,
  sort,
  onSort,
  flash = null,
}: {
  list: Submission[];
  selected: Set<string>;
  onToggle: (id: string, index: number, range: boolean) => void;
  onToggleAll: () => void;
  onOpen: (index: number) => void;
  isNew: (s: Submission) => boolean;
  picksFor: (id: string) => Pick[] | undefined;
  sort: Sort;
  onSort: (key: SortKey) => void;
  /** The person you just came back from, highlighted for a moment. */
  flash?: { id: string; phase: "on" | "fade" } | null;
}) {
  const allSelected = list.length > 0 && list.every((s) => selected.has(s.id));
  const someSelected = !allSelected && list.some((s) => selected.has(s.id));
  const allRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (allRef.current) allRef.current.indeterminate = someSelected;
  }, [someSelected]);

  const header = (key: SortKey, label: string, className = "") => {
    const active = sort?.key === key;
    return (
      <th
        scope="col"
        aria-sort={active ? (sort!.dir === "asc" ? "ascending" : "descending") : undefined}
        className={`${TH} ${className}`}
      >
        <button
          type="button"
          onClick={() => onSort(key)}
          className={`-mx-1 inline-flex items-center gap-1 rounded px-1 py-0.5 hover:text-nice-black ${
            active ? "text-nice-black" : ""
          }`}
        >
          {label}
          <span aria-hidden="true" className={`w-3 text-xs ${active ? "" : "opacity-0"}`}>
            {active && sort!.dir === "desc" ? "↓" : "↑"}
          </span>
        </button>
      </th>
    );
  };

  return (
    <div className="max-lg:overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="lg:sticky lg:top-[var(--chrome)] lg:z-10">
          <tr className="border-b border-nice-border bg-white text-left">
            <th scope="col" className={`${TH} w-8`}>
              <input
                ref={allRef}
                type="checkbox"
                checked={allSelected}
                onChange={onToggleAll}
                aria-label={allSelected ? "Clear selection" : `Select all ${list.length}`}
                className="size-4 cursor-pointer accent-black align-middle"
              />
            </th>
            {header("name", "Name")}
            <th scope="col" className={`${TH} hidden xl:table-cell`}>
              Instagram
            </th>
            {header("age", "Age", "hidden sm:table-cell")}
            {header("height", "Height", "hidden sm:table-cell")}
            <th scope="col" className={`${TH} hidden lg:table-cell`}>
              Measurements
            </th>
            {header("experience", "Experience", "hidden md:table-cell")}
            <th scope="col" className={`${TH} hidden lg:table-cell`}>
              Digis
            </th>
            <th scope="col" className={`${TH} hidden lg:table-cell`}>
              Portfolio
            </th>
            {header("status", "Status", "w-px")}
          </tr>
        </thead>
        <tbody>
          {list.map((s, idx) => {
            const name = fullName(s);
            const handle = instagramHandle(s.instagram);
            const age = ageFrom(s.date_of_birth);
            const isSelected = selected.has(s.id);
            return (
              <tr
                key={s.id}
                data-card={s.id}
                className={`border-b border-nice-border transition-colors ${
                  isSelected
                    ? "bg-neutral-50"
                    : flash?.id === s.id
                      ? flash.phase === "on"
                        ? "bg-neutral-100"
                        : "duration-1000 hover:bg-neutral-50"
                      : "hover:bg-neutral-50"
                }`}
              >
                <td className={`${TD} w-8`}>
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={() => {}}
                    onClick={(e) => onToggle(s.id, idx, e.shiftKey)}
                    aria-label={`Select ${name}`}
                    className="size-4 cursor-pointer accent-black align-middle max-sm:size-5"
                  />
                </td>
                <td className={`${TD} max-w-0 sm:max-w-none`}>
                  <button
                    type="button"
                    onClick={() => onOpen(idx)}
                    className="flex min-w-0 max-w-full items-center gap-1.5 rounded text-left font-medium text-nice-black hover:underline hover:decoration-neutral-300 hover:underline-offset-4"
                  >
                    {isNew(s) && <NewDot />}
                    <span className="truncate">{name}</span>
                    <PickBadge picks={picksFor(s.id)} compact />
                  </button>
                  {/* Phones: age, height and Instagram under the name instead of in columns. */}
                  <span className="block truncate text-xs text-neutral-500 sm:hidden">
                    {[age !== null ? `${age}` : null, s.height_cm ? `${s.height_cm}cm` : null, handle ? `@${handle}` : null]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                  {handle && <span className="hidden truncate text-xs text-neutral-500 sm:block xl:hidden">@{handle}</span>}
                </td>
                <td className={`${TD} hidden max-w-48 xl:table-cell`}>
                  {handle ? (
                    <a
                      href={`https://instagram.com/${handle}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block truncate text-neutral-600 hover:text-nice-black hover:underline"
                    >
                      @{handle}
                      <span className="sr-only"> (opens in a new tab)</span>
                    </a>
                  ) : (
                    <span className="text-neutral-400">–</span>
                  )}
                </td>
                <td className={`${TD} hidden whitespace-nowrap tabular-nums text-neutral-600 sm:table-cell`}>{age ?? "–"}</td>
                <td className={`${TD} hidden whitespace-nowrap tabular-nums text-neutral-600 sm:table-cell`}>
                  {s.height_cm ? `${s.height_cm}cm` : "–"}
                </td>
                <td className={`${TD} hidden whitespace-nowrap tabular-nums text-neutral-600 lg:table-cell`}>
                  {[s.bust_cm && `B${s.bust_cm}`, s.waist_cm && `W${s.waist_cm}`, s.hips_cm && `H${s.hips_cm}`]
                    .filter(Boolean)
                    .join(" / ") || "–"}
                </td>
                <td className={`${TD} hidden whitespace-nowrap text-neutral-600 md:table-cell`}>
                  {experienceLabel(s.experience_level) || "–"}
                </td>
                <td className={`${TD} hidden tabular-nums text-neutral-600 lg:table-cell`}>{(s.digis || []).length}</td>
                <td className={`${TD} hidden tabular-nums text-neutral-600 lg:table-cell`}>{(s.portfolio || []).length}</td>
                <td className={`${TD} w-px whitespace-nowrap`}>
                  <StatusBadge status={s.status} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
