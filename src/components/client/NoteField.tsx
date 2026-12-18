"use client";

export type NoteStatus = "idle" | "saving" | "saved" | "error";

/**
 * The client's note about one person. Controlled by the page, which saves it
 * as they type (after a short pause), when they leave the field, move to
 * another person, close the view or leave the page.
 *
 * Escape leaves the field (and saves) instead of closing the person view.
 */
export function NoteField({
  id,
  firstName,
  value,
  status,
  onChange,
  onCommit,
  onRetry,
  className = "",
  idPrefix = "note",
}: {
  id: string;
  firstName: string;
  value: string;
  status: NoteStatus;
  onChange: (value: string) => void;
  /** Save now: called on blur and Escape. */
  onCommit: () => void;
  onRetry: () => void;
  className?: string;
  /** Keeps element ids unique when the same person's note shows in two places. */
  idPrefix?: string;
}) {
  const fieldId = `${idPrefix}-${id}`;
  const statusId = `${fieldId}-status`;

  return (
    <div className={className}>
      <label htmlFor={fieldId} className="label">
        Note for Nice People
      </label>
      <textarea
        id={fieldId}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onCommit}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            e.currentTarget.blur();
          }
        }}
        placeholder={`Anything we should know about ${firstName}?`}
        rows={3}
        maxLength={2000}
        aria-describedby={statusId}
        aria-invalid={status === "error" ? "true" : undefined}
        className="field resize-none"
      />
      <p id={statusId} aria-live="polite" className="mt-1.5 min-h-4 text-xs text-neutral-500">
        {status === "saving" && "Saving…"}
        {status === "saved" && "Saved"}
        {status === "error" && (
          <span className="text-red-600">
            Couldn&apos;t save your note.{" "}
            <button
              type="button"
              onClick={onRetry}
              className="font-medium text-nice-black underline underline-offset-2"
            >
              Try again
            </button>
          </span>
        )}
      </p>
    </div>
  );
}
