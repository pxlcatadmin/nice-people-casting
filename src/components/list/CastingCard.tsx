"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { IconButton } from "@/components/ui/IconButton";
import { Menu, type MenuItem, type MenuTriggerProps } from "@/components/ui/Menu";
import { mergeConfig } from "./assetConfig";
import { formatDate, isPastDate, plural, submissionCount, type ListJob } from "./types";

export function DotsIcon() {
  return (
    <svg className="size-4" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <circle cx="8" cy="3" r="1.5" />
      <circle cx="8" cy="8" r="1.5" />
      <circle cx="8" cy="13" r="1.5" />
    </svg>
  );
}

function ChevronIcon() {
  return (
    <svg className="size-3 text-neutral-500" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 6l4 4 4-4" />
    </svg>
  );
}

function CheckIcon({ className = "" }: { className?: string }) {
  return (
    <svg className={`size-3.5 ${className}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
    </svg>
  );
}

function LinkIcon() {
  return (
    <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1"
      />
    </svg>
  );
}

/** A menu row with a tick on the current choice. */
function choice(label: string, current: boolean): ReactNode {
  return (
    <span className="flex items-center gap-2">
      <span className="flex w-3.5 justify-center">{current && <CheckIcon />}</span>
      {label}
      {current && <span className="sr-only">(current)</span>}
    </span>
  );
}

/**
 * A small button that shows a setting (dot + word) and opens a menu to change it.
 * Looks like a button, not a badge, because it is one.
 */
function SettingButton({ props, dot, children, label }: { props: MenuTriggerProps; dot: string; children: ReactNode; label: string }) {
  return (
    <button {...props} aria-label={label} className="btn btn-secondary btn-sm gap-1.5 pr-2.5 pl-3">
      <span aria-hidden="true" className={`size-1.5 shrink-0 rounded-full ${dot}`} />
      {children}
      <ChevronIcon />
    </button>
  );
}

/*
 * One casting in the list. The whole card opens the casting (the title link is
 * stretched over it); the buttons sit above that link.
 *
 * Phone:                          Desktop (sm and up):
 *   title ............... ⋮         title ....... Copy link  Open ▾  Public ▾  ⋮
 *   /slug · Shoot date · tags       /slug · Shoot date · tags
 *   36 submissions · 12 new         36 submissions · 12 new
 *   Open ▾  Public ▾ ... Copy link
 */
const GRID =
  "grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1fr)_auto_auto] " +
  "[grid-template-areas:'title_menu'_'meta_meta'_'stats_stats'_'actions_actions'] " +
  "sm:[grid-template-areas:'title_actions_menu'_'meta_meta_meta'_'stats_stats_stats']";

export function CastingCard({
  job,
  isNew,
  highlighted,
  copied,
  onCopy,
  onSetStatus,
  onSetVisibility,
  onEdit,
  onDuplicate,
  onDelete,
  onOpen,
}: {
  job: ListJob;
  /** Submissions have come in since this casting was last opened. */
  isNew: boolean;
  /** Just created: draw the eye to it for a moment. */
  highlighted: boolean;
  copied: boolean;
  onCopy: (from: "button" | "menu") => void;
  onSetStatus: (status: "open" | "closed") => void;
  onSetVisibility: (visibility: "public" | "private") => void;
  onEdit: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  /** Called as the casting is opened (to remember where the list was scrolled to). */
  onOpen: () => void;
}) {
  const isReg = job.type === "registration";
  const count = submissionCount(job);
  const config = mergeConfig(job.asset_config);
  const visibility = job.visibility === "private" ? "private" : "public";
  const open = job.status === "open";
  // What the form asks for. A registration's form is fixed, so it gets none.
  const asks = isReg
    ? []
    : ([
        config.digis.enabled && "Digitals",
        config.portfolio.enabled && "Portfolio",
        config.self_tape.enabled && "Self tape",
        config.previous_work.enabled && "Previous work",
      ].filter(Boolean) as string[]);
  const shootPast = job.shoot_date ? isPastDate(job.shoot_date) : false;
  const stats = job.stats;

  // Registrations are signed, not applied for, so they're worded that way.
  const words = isReg
    ? { close: "Close signing", reopen: "Reopen signing", openHint: "Can be signed", closedHint: "Can't be signed", what: "can be signed" }
    : {
        close: "Close applications",
        reopen: "Reopen applications",
        openHint: "Taking applications",
        closedHint: "Not taking any",
        what: "takes applications",
      };

  const menuItems: MenuItem[] = [
    { label: "Edit", onSelect: onEdit },
    ...(isReg ? [] : [{ label: "Duplicate", onSelect: onDuplicate }]),
    { label: "Copy link", onSelect: () => onCopy("menu") },
    {
      label: "Open public page",
      hint: "↗",
      onSelect: () => window.open(`/${job.slug}`, "_blank", "noopener,noreferrer"),
    },
    "divider",
    { label: open ? words.close : words.reopen, onSelect: () => onSetStatus(open ? "closed" : "open") },
    ...(isReg
      ? []
      : [
          {
            label: visibility === "public" ? "Make private" : "Make public",
            onSelect: () => onSetVisibility(visibility === "public" ? "private" : "public"),
          },
        ]),
    "divider",
    { label: "Delete…", onSelect: onDelete, danger: true },
  ];

  // Closed castings step back a little (lighter text, still readable); their controls
  // stay full strength. Colour, not opacity: opacity would lift these rows above the
  // card's link and stop clicks on them from opening the casting.

  return (
    <article
      id={`casting-${job.id}`}
      className={`card card-hover relative scroll-mt-24 gap-x-2 p-4 sm:gap-x-3 sm:p-5 ${GRID} ${
        highlighted ? "border-neutral-400 shadow-md" : ""
      }`}
    >
      <h2
        className={`[grid-area:title] flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 self-center text-[15px] font-medium leading-6 ${
          open ? "text-nice-black" : "text-neutral-600"
        }`}
      >
        <Link
          href={`/admin/${job.id}`}
          onClick={onOpen}
          className="min-w-0 break-words outline-none after:absolute after:inset-0 after:rounded-xl after:content-[''] focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-nice-black"
        >
          {job.title}
          {isNew && <span className="sr-only">, new submissions since you last opened it</span>}
        </Link>
        {isReg && <span className="badge badge-neutral">Registration</span>}
        {isNew && (
          <span aria-hidden="true" className="inline-flex items-center gap-1 text-xs font-medium text-nice-black">
            <span className="size-1.5 rounded-full bg-nice-black" />
            New
          </span>
        )}
      </h2>

      <div className="[grid-area:meta] mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-neutral-500">
        <span className="min-w-0 max-w-full truncate" title={`/${job.slug}`}>
          /{job.slug}
        </span>
        {job.shoot_date && (
          <>
            <span aria-hidden="true">·</span>
            <span className="whitespace-nowrap">
              {shootPast ? `Shot ${formatDate(job.shoot_date)}` : `Shoot: ${formatDate(job.shoot_date)}`}
            </span>
          </>
        )}
        {(asks.length > 0 || job.brief_url) && (
          <span className="flex flex-wrap gap-1">
            {asks.length > 0 && <span className="sr-only">Asks for:</span>}
            {asks.map((tag) => (
              <span key={tag} className="badge badge-neutral">
                {tag}
              </span>
            ))}
            {job.brief_url && (
              <span className="badge badge-neutral">
                <span className="sr-only">{asks.length > 0 ? ". Has a " : "Has a "}</span>
                PDF brief
              </span>
            )}
          </span>
        )}
      </div>

      <p
        className={`[grid-area:stats] mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] ${
          open ? "text-neutral-600" : "text-neutral-500"
        }`}
      >
        {isReg ? (
          count > 0 ? (
            <span className="badge badge-green">Signed</span>
          ) : (
            <span>Not signed yet</span>
          )
        ) : (
          <>
            <span className="whitespace-nowrap">
              <span className={`font-medium tabular-nums ${open ? "text-nice-black" : "text-neutral-600"}`}>{count}</span> submission{count !== 1 ? "s" : ""}
            </span>
            {stats && count > 0 && (
              <>
                {stats.new > 0 && <Stat>{stats.new} new</Stat>}
                {stats.shortlisted > 0 && <Stat>{stats.shortlisted} shortlisted</Stat>}
                {stats.booked > 0 && <Stat>{stats.booked} booked</Stat>}
              </>
            )}
            {!!job.active_links && <Stat>{plural(job.active_links, "client link")} live</Stat>}
          </>
        )}
      </p>

      <div className="[grid-area:actions] relative z-10 mt-3 flex flex-wrap items-center gap-1.5 sm:mt-0 sm:flex-nowrap sm:self-start">
        <button
          type="button"
          onClick={() => onCopy("button")}
          aria-label={copied ? "Link copied" : `Copy link to ${job.title}`}
          className="btn btn-secondary btn-sm order-last ml-auto px-3 sm:order-first sm:ml-0 sm:mr-1.5"
        >
          {copied ? <CheckIcon className="text-green-700" /> : <LinkIcon />}
          <span className="max-[379px]:sr-only">{copied ? "Copied" : "Copy link"}</span>
        </button>
        <Menu
          align="start"
          label={`${isReg ? "Signing" : "Applications"} for ${job.title}`}
          items={[
            { label: choice("Open", open), hint: words.openHint, onSelect: () => !open && onSetStatus("open") },
            { label: choice("Closed", !open), hint: words.closedHint, onSelect: () => open && onSetStatus("closed") },
          ]}
          trigger={(props) => (
            <SettingButton
              props={props}
              dot={open ? "bg-green-600" : "bg-neutral-400"}
              label={`${open ? "Open" : "Closed"}. Change whether ${job.title} ${words.what}`}
            >
              {open ? "Open" : "Closed"}
            </SettingButton>
          )}
        />
        {!isReg && (
          <Menu
            align="start"
            label={`Who can see ${job.title}`}
            items={[
              {
                label: choice("Public", visibility === "public"),
                hint: "On /castings",
                onSelect: () => visibility !== "public" && onSetVisibility("public"),
              },
              {
                label: choice("Private", visibility === "private"),
                hint: "Link only",
                onSelect: () => visibility !== "private" && onSetVisibility("private"),
              },
            ]}
            trigger={(props) => (
              <SettingButton
                props={props}
                dot={visibility === "public" ? "bg-blue-600" : "bg-purple-600"}
                label={`${visibility === "public" ? "Public" : "Private"}. Change who can see ${job.title}`}
              >
                {visibility === "public" ? "Public" : "Private"}
              </SettingButton>
            )}
          />
        )}
      </div>

      <div className="[grid-area:menu] relative z-10 -mr-1.5 -mt-1 self-start sm:-mt-0.5">
        <Menu
          label={`Actions for ${job.title}`}
          items={menuItems}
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

function Stat({ children }: { children: ReactNode }) {
  return (
    <>
      <span aria-hidden="true" className="text-neutral-400">
        ·
      </span>
      <span className="whitespace-nowrap">{children}</span>
    </>
  );
}
