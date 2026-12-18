"use client";

import type { ToastTone } from "@/components/ui/UIProvider";

export type Notice = {
  message: string;
  tone?: ToastTone;
  action?: { label: string; onClick: () => void };
};

/**
 * A short message with an optional action, shown in place (under a button, in
 * the phone bar) instead of as a toast that would cover the controls. Same
 * look as the note field's "Couldn't save your note. Try again".
 *
 * Put it inside an element with aria-live="polite" that is always there.
 */
export function InlineNotice({ notice, className = "" }: { notice: Notice; className?: string }) {
  return (
    <p className={`text-xs ${className}`}>
      <span className={notice.tone === "error" ? "text-red-600" : "text-neutral-600"}>{notice.message}</span>
      {notice.action && (
        <>
          {" "}
          <button
            type="button"
            onClick={notice.action.onClick}
            // Taller to tap than it looks.
            className="-my-2 py-2 font-medium text-nice-black underline underline-offset-2"
          >
            {notice.action.label}
          </button>
        </>
      )}
    </p>
  );
}
