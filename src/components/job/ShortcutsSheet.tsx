"use client";

import { Modal } from "@/components/ui/Modal";

const GROUPS: { title: string; rows: [keys: string[][], what: string][] }[] = [
  {
    title: "Slideshow",
    rows: [
      [[["←"], ["→"]], "Previous / next person"],
      [[["J"], ["K"]], "Next / previous person"],
      [[["Home"], ["End"]], "First / last person"],
      [[["Esc"]], "Back to Grid or Table"],
      [[["Shift", "←"], ["Shift", "→"]], "Previous / next photo"],
      [[["S"]], "Shortlist"],
      [[["B"]], "Book"],
      [[["R"]], "Reject"],
      [[["N"]], "Back to new"],
    ],
  },
  {
    title: "Anywhere on this page",
    rows: [
      [[["/"]], "Search"],
      [[["Esc"]], "Clear the selection"],
      [[["?"]], "These shortcuts"],
    ],
  },
];

function Key({ k }: { k: string }) {
  return (
    <kbd className="inline-flex h-6 min-w-6 items-center justify-center rounded-md border border-nice-border bg-neutral-50 px-1.5 font-sans text-xs text-nice-black">
      {k}
    </kbd>
  );
}

export function ShortcutsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} title="Keyboard shortcuts" size="sm">
      <div className="space-y-5">
        {GROUPS.map((g) => (
          <section key={g.title}>
            <h3 className="mb-2 text-xs font-medium text-neutral-500">{g.title}</h3>
            <dl className="space-y-2">
              {g.rows.map(([combos, what]) => (
                <div key={what} className="flex items-center justify-between gap-4 text-sm">
                  <dt className="text-neutral-700">{what}</dt>
                  <dd className="flex shrink-0 items-center gap-1.5">
                    {combos.map((combo, i) => (
                      <span key={i} className="flex items-center gap-1">
                        {i > 0 && <span aria-hidden="true" className="text-xs text-neutral-400">/</span>}
                        {combo.map((k) => (
                          <Key key={k} k={k} />
                        ))}
                      </span>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
        <p className="hint">S, B and R a second time put the person back to new.</p>
      </div>
    </Modal>
  );
}
