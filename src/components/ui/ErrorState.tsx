/**
 * Inline "this part didn't load" message, for inside a page or panel.
 *   <ErrorState onRetry={load} />
 *   <ErrorState title="Couldn't load the photos." message="Check your connection." onRetry={reload} />
 */
export function ErrorState({
  title = "Couldn't load this.",
  message,
  onRetry,
  className = "",
}: {
  title?: string;
  message?: string;
  onRetry?: () => void;
  className?: string;
}) {
  return (
    <div role="alert" className={`flex flex-col items-center gap-3 px-6 py-12 text-center ${className}`}>
      <div>
        <p className="text-sm text-neutral-600">{title}</p>
        {message && <p className="mt-1 text-[13px] text-neutral-500">{message}</p>}
      </div>
      {onRetry && (
        <button type="button" onClick={onRetry} className="btn btn-secondary btn-sm">
          Try again
        </button>
      )}
    </div>
  );
}
