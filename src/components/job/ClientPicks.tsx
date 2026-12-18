/** One client's heart on a person, with the note they left (if any). */
export type Pick = { client: string; note: string };

function who(picks: Pick[]) {
  return picks.length === 1 ? picks[0].client : `${picks.length} clients`;
}

/** "♥ Picked by Sarah". Compact: just the heart (the words go to screen readers and the tooltip). */
export function PickBadge({ picks, compact = false, className = "" }: { picks?: Pick[]; compact?: boolean; className?: string }) {
  if (!picks || picks.length === 0) return null;
  const label = `Picked by ${who(picks)}`;
  return (
    <span className={`badge badge-neutral gap-1 ${className}`} title={label}>
      <span aria-hidden="true" className="text-red-500">
        ♥
      </span>
      {compact ? <span className="sr-only">{label}</span> : label}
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
          <span className="whitespace-pre-line text-neutral-800">“{p.note.trim()}”</span>
        </li>
      ))}
    </ul>
  );
}
