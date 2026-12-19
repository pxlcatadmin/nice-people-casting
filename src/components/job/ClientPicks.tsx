/**
 * One client's heart on a person, with the note they left (if any). `current`
 * is false once that person is off the client links (moved back to New or
 * rejected): links show shortlisted and booked people only, so the client
 * can't see them any more.
 */
export type Pick = { client: string; note: string; current: boolean };

function who(picks: Pick[]) {
  return picks.length === 1 ? picks[0].client : `${picks.length} clients`;
}

/**
 * "♥ Picked by Sarah". Compact: just the heart (the words go to screen readers
 * and the tooltip). Picks from before someone left the shortlist still show,
 * greyed out as "Picked earlier", so the numbers match the Share modal while
 * the client's choice isn't forgotten.
 */
export function PickBadge({ picks, compact = false, className = "" }: { picks?: Pick[]; compact?: boolean; className?: string }) {
  if (!picks || picks.length === 0) return null;
  const current = picks.filter((p) => p.current);
  const earlier = current.length === 0;
  const shown = earlier ? picks : current;
  const label = earlier ? `Picked earlier by ${who(shown)}` : `Picked by ${who(shown)}`;
  const title = earlier
    ? `${label}. They're off the shortlist now, so ${shown.length === 1 ? "the client" : "clients"} can't see them.`
    : label;
  return (
    <span className={`badge badge-neutral gap-1 ${earlier ? "text-neutral-500" : ""} ${className}`} title={title}>
      <span aria-hidden="true" className={earlier ? "text-neutral-400" : "text-red-500"}>
        ♥
      </span>
      {compact ? <span className="sr-only">{label}</span> : <span className="min-w-0 truncate">{label}</span>}
    </span>
  );
}

/** What the clients wrote when they picked this person. */
export function PickNotes({ picks }: { picks?: Pick[] }) {
  const withNotes = (picks ?? []).filter((p) => p.note.trim());
  if (withNotes.length === 0) return null;
  return (
    <ul className="mt-3 space-y-1.5 rounded-xl bg-neutral-50 px-3 py-2.5 text-sm">
      {withNotes.map((p, i) => (
        <li key={i} className="break-words">
          <span className="text-neutral-500">{p.client}:</span>{" "}
          <span className={`whitespace-pre-line ${p.current ? "text-neutral-800" : "text-neutral-500"}`}>“{p.note.trim()}”</span>
        </li>
      ))}
    </ul>
  );
}
