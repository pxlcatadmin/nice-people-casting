/** Small black dot: applied since your last visit to this casting. */
export function NewDot() {
  return (
    <span title="Applied since your last visit" className="inline-flex size-1.5 shrink-0 rounded-full bg-nice-black">
      <span className="sr-only">Applied since your last visit</span>
    </span>
  );
}
