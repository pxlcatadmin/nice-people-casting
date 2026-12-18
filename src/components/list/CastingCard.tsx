"use client";

import Link from "next/link";
import { IconButton } from "@/components/ui/IconButton";
import { Menu } from "@/components/ui/Menu";
import { mergeConfig } from "./assetConfig";
import { formatDate, submissionCount, type ListJob } from "./types";

export function DotsIcon() {
  return (
    <svg className="size-4" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <circle cx="8" cy="3" r="1.5" />
      <circle cx="8" cy="8" r="1.5" />
      <circle cx="8" cy="13" r="1.5" />
    </svg>
  );
}

/*
 * One casting in the list. The whole card opens the casting (the title link is
 * stretched over it); the buttons sit above that link.
 *
 * Phone:                          Desktop (sm and up):
 *   title ............... ⋮         title ........ Copy link  Public  Open  ⋮
 *   /slug · Shoot date · tags       /slug · Shoot date · tags
 *   36 submissions                  36 submissions
 *   Public  Open ...... Copy link
 */
const GRID =
  "grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1fr)_auto_auto] " +
  "[grid-template-areas:'title_menu'_'meta_meta'_'stats_stats'_'actions_actions'] " +
  "sm:[grid-template-areas:'title_actions_menu'_'meta_meta_meta'_'stats_stats_stats']";

export function CastingCard({
  job,
  copied,
  onCopy,
  onToggleStatus,
  onToggleVisibility,
  onEdit,
  onDelete,
}: {
  job: ListJob;
  copied: boolean;
  onCopy: () => void;
  onToggleStatus: () => void;
  onToggleVisibility: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const count = submissionCount(job);
  const config = mergeConfig(job.asset_config);
  const visibility = job.visibility || "public";
  const tags = [
    config.digis?.enabled && "Digis",
    config.portfolio?.enabled && "Portfolio",
    config.self_tape?.enabled && "Self tape",
    job.brief_url && "Brief",
  ].filter(Boolean) as string[];

  return (
    <article className={`card card-hover relative gap-x-2 p-4 sm:gap-x-3 sm:p-5 ${GRID}`}>
      <h2 className="[grid-area:title] flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 self-center text-[15px] font-medium leading-6 text-nice-black">
        <Link
          href={`/admin/${job.id}`}
          className="min-w-0 break-words outline-none after:absolute after:inset-0 after:rounded-xl after:content-[''] focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-nice-black"
        >
          {job.title}
        </Link>
        {job.type === "registration" && <span className="badge badge-blue">Registration</span>}
      </h2>

      <div className="[grid-area:meta] mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-neutral-500">
        <span className="min-w-0 max-w-full truncate" title={`/${job.slug}`}>
          /{job.slug}
        </span>
        {job.shoot_date && (
          <>
            <span aria-hidden="true">·</span>
            <span className="whitespace-nowrap">Shoot: {formatDate(job.shoot_date)}</span>
          </>
        )}
        {tags.length > 0 && (
          <span className="flex flex-wrap gap-1">
            {tags.map((tag) => (
              <span key={tag} className="badge badge-neutral">
                {tag}
              </span>
            ))}
          </span>
        )}
      </div>

      <p className="[grid-area:stats] mt-3 whitespace-nowrap text-[13px] text-neutral-600">
        <span className="font-medium tabular-nums text-nice-black">{count}</span> submission{count !== 1 ? "s" : ""}
      </p>

      <div className="[grid-area:actions] relative z-10 mt-3 flex flex-wrap items-center gap-1.5 sm:mt-0 sm:flex-nowrap sm:self-start">
        <button
          type="button"
          onClick={onCopy}
          className="btn btn-secondary btn-sm order-last ml-auto sm:order-first sm:ml-0 sm:mr-1.5"
        >
          {copied ? (
            <>
              <svg className="size-3.5 text-green-700" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
              </svg>
              Copied
            </>
          ) : (
            <>
              <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
              </svg>
              Copy link
            </>
          )}
        </button>
        <button
          type="button"
          onClick={onToggleVisibility}
          title={visibility === "public"
            ? "Public — visible on /castings. Click to move to Private."
            : "Private — visible only on /castings/private. Click to make Public."}
          className={`h-7 rounded-full px-2.5 text-xs font-medium ${
            visibility === "public"
              ? "bg-blue-50 text-blue-600 hover:bg-blue-100"
              : "bg-purple-50 text-purple-700 hover:bg-purple-100"
          }`}
        >
          {visibility === "public" ? "Public" : "Private"}
        </button>
        <button
          type="button"
          onClick={onToggleStatus}
          title={job.status === "open" ? "Click to mark inactive" : "Click to mark active"}
          className={`h-7 rounded-full px-2.5 text-xs font-medium ${
            job.status === "open"
              ? "bg-green-50 text-green-600 hover:bg-green-100"
              : "bg-gray-100 text-gray-500 hover:bg-gray-200"
          }`}
        >
          {job.status === "open" ? "Active" : "Inactive"}
        </button>
      </div>

      <div className="[grid-area:menu] relative z-10 -mr-1.5 -mt-1 self-start sm:-mt-0.5">
        <Menu
          label={`Actions for ${job.title}`}
          items={[
            { label: "Edit", onSelect: onEdit },
            { label: "Delete", onSelect: onDelete, danger: true },
          ]}
          trigger={(props) => (
            <IconButton {...props} aria-label={`More actions for ${job.title}`}>
              <DotsIcon />
            </IconButton>
          )}
        />
      </div>
    </article>
  );
}
