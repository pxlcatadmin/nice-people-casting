/**
 * A 14px spinner in the current text colour, for inside buttons:
 *   <button className="btn btn-primary" disabled={saving}>{saving && <Spinner />} Save</button>
 * Hidden from screen readers unless you give it a label.
 */
export function Spinner({ className = "", label }: { className?: string; label?: string }) {
  return (
    <span role={label ? "status" : undefined} className={`inline-flex shrink-0 ${className}`}>
      <svg
        className="size-3.5 animate-spin motion-reduce:animate-[spin_1.5s_linear_infinite]"
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
        <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      </svg>
      {label && <span className="sr-only">{label}</span>}
    </span>
  );
}
