# Shared UI

The look stays the same everywhere: white, near-black `#1a1a1a`, neutral greys,
small type, black pill buttons. These classes and components are how every page
gets that look the same way. Reach for them before writing new Tailwind.

The classes live in `src/app/globals.css` (`@layer components`). Tailwind classes
always win over them, so `btn btn-primary w-full` or `field h-12` work. Variant
prefixes don't work on them (`sm:btn-lg` does nothing): switch classes in JSX instead.

## Site-wide rules (already on, nothing to add)

- Keyboard focus: a 2px near-black ring on buttons and links, keyboard only.
  Don't add `focus:outline-none`.
- Fields get a soft grey ring on focus (text fields show it on a mouse click too).
  It sits under Tailwind, so a field's own classes win: `.field` turns its border black,
  an `aria-invalid` field stays red, and older fields keep their `focus:border-*`.
- The ring sits 2px outside the element, so a parent with `overflow-hidden` cuts it off
  (view switchers, photo strips, chips). Inside one, add `focus-visible:outline-offset-[-2px]`
  to the button or link, or use `.segmented` for view switchers.
- Buttons, selects, `summary` and `label[for]` show the hand cursor; disabled buttons show not-allowed.
- Buttons shrink slightly when pressed. Links don't.
- On phones every field is 16px so iPhone doesn't zoom in when you tap it.
- "Skip to content" appears for keyboard users on any page with an element `id="main"`.
  Give each page's main content `<main id="main">`.

## Text

| Use | Class |
| --- | --- |
| Primary text | `text-nice-black` |
| Secondary text | `text-neutral-600` |
| Muted (the lightest grey for anything someone needs to read) | `text-neutral-500` |
| Placeholders and disabled only, never information | `text-neutral-400` |
| Dividers and decoration only | `neutral-300` |
| Status | `text-green-700`, `text-amber-700`, `text-red-600` |

Use the `neutral-*` greys, not `gray-*`.

| Size | Use |
| --- | --- |
| 24px / 600 (`text-2xl font-semibold`) | Page title, one `h1` per page |
| 20px / 600 (`text-xl font-semibold`) | Section heading |
| 16px / 600 (`text-base font-semibold`) | Card or modal title |
| 14px (`text-sm`) | Body |
| 13px (`text-[13px]`) | Secondary |
| 12px (`text-xs`) | Meta, the smallest for anything readable |
| 11px | Badges only |

Corners: `rounded-full` for buttons and badges, `rounded-lg` for fields,
`rounded-xl` for cards and menus, `rounded-2xl` for modals and sheets.

## Buttons

```tsx
<button className="btn btn-primary">Save</button>
<button className="btn btn-secondary">Cancel</button>
<button className="btn btn-ghost">Edit</button>
<button className="btn btn-danger">Delete</button>
<Link href="/castings" className="btn btn-primary btn-lg">See open castings</Link>
```

| Size | Class | Use |
| --- | --- | --- |
| 40px | `btn-md` (default) | Most buttons |
| 44px | `btn-lg` | Public calls to action, phone forms |
| 32px | `btn-sm` | Toolbars: Copy link, Share, Export, Publish |
| 32px round | `btn-icon` | Icon only. Use `<IconButton>` |

`btn-sm` and `btn-icon` get a 40px tall tap area on phones without looking bigger.
For a busy state: `<button className="btn btn-primary" disabled={saving}>{saving && <Spinner />}Save</button>`.

```tsx
<IconButton aria-label="More actions for Summer Swim"><DotsIcon /></IconButton>
```

`aria-label` is required and becomes the tooltip.

## Fields

```tsx
<label htmlFor="title" className="label">Title</label>
<input id="title" className="field" />
<p className="hint mt-1.5">Shown to applicants.</p>
<p className="error-text mt-1.5">Add a title.</p>

<select className="field">...</select>          {/* custom chevron */}
<textarea className="field" rows={3} />
<input className="field field-sm" />            {/* 32px, for toolbars and tables */}
```

Always connect labels with `htmlFor` / `id`. Mark a field with an error with `aria-invalid="true"`.

## Badges, cards, segmented control, skeletons

```tsx
<span className="badge badge-neutral">Digis</span>     {/* also badge-green, -amber, -red, -blue */}
<div className="card p-4">...</div>
<a className="card card-hover block p-4">...</a>       {/* clickable card */}

<div className="segmented">
  <button aria-pressed={view === "grid"} onClick={...}>Grid</button>
  <button aria-pressed={view === "table"} onClick={...}>Table</button>
</div>                                                  {/* or data-active="true" on links */}

<Skeleton className="h-4 w-40" />
```

Badges are read-only. Anything clickable should look like a button, not a badge.

## Components

All in `src/components/ui/`.

### Toasts: `useToast()`

```tsx
const toast = useToast();
toast("Saved");
toast("Copied");
toast("Link created", { tone: "success" });
toast("Couldn't save. Try again.", { tone: "error" });
toast("Moved to Pending", { action: { label: "Undo", onClick: undo } });
```

Bottom centre, black pill, at most 3. Default 3.5s, 6s with an action. Click to dismiss.
Hovering, or keyboard focus on its button, holds it open; Escape closes it and focus goes
back where it was. Screen readers hear each toast once.

`toast()` returns an id, so a page can take a toast back: `toast.dismiss(id)`.

A bar fixed along the bottom of the screen lifts the toasts above it while it shows,
so they never cover its buttons:

```tsx
const [bar, setBar] = useState<HTMLDivElement | null>(null);
useToastOffset(bar);   // follows the bar's height; hidden bars (md:hidden on a computer) don't count
return <div ref={setBar} className="fixed inset-x-0 bottom-0 ...">...</div>;
```

Or `useToastOffset(80)` for a fixed distance in px. Don't move the toasts with a `<style>` of your own.

Toasts sit above the page and its bars, but under dialogs and menus, so a tap meant for a
dialog's Save or a menu item never lands on an Undo. A toast that was showing when a dialog or
menu opened waits behind it with its timer held, so the Undo is still there when it closes.
A toast raised while a dialog is open (the dialog's own "Copied", "Couldn't save") shows above
the dialog instead: at the top of the screen on phones, at the bottom on a computer.
`Modal` and `Menu` take care of this themselves. Anything else with `aria-modal="true"` added
to `<body>` (the client page's full-screen photos) holds the toasts too; to also show its own
toasts above it, it calls `useOverlay("dialog", open)` from `overlays.ts`.

### Confirmations: `useConfirm()`

Use instead of `window.confirm()`. Keep the sentences the page already uses.

```tsx
const confirm = useConfirm();
const ok = await confirm({
  title: "Delete this submission?",
  body: "This can't be undone.",
  confirmLabel: "Delete",
  danger: true,
});
if (!ok) return;
```

Escape cancels. For `danger` the focus starts on Cancel and Enter never confirms:
only a press of the red button does. Otherwise focus starts on the confirm button and
Enter confirms. Screen readers read the body with the title.

### Modal

```tsx
<Modal
  open={open}
  onClose={() => setOpen(false)}
  title="New callout"
  description="Optional one line under the title."
  size="sm"                       // sm (448px) | md (512px, default) | lg (672px)
  align="top"                     // optional: sits near the top on desktop (forms that grow)
  dismissible={!saving}           // false: Escape, backdrop and X stop closing it
  footer={<>
    <button className="btn btn-secondary" onClick={() => setOpen(false)}>Cancel</button>
    <button className="btn btn-primary" onClick={create}>Create</button>
  </>}
>
  ...fields...
</Modal>
```

Centred on desktop (or near the top with `align="top"`, for a long form whose
height changes as you fill it in), a bottom sheet on phones. The body scrolls, the footer stays.
Focus goes to `data-autofocus` (or `autoFocus`), else the first field. Tab stays
inside, and focus returns to the button that opened it.

### Menu

```tsx
<Menu
  label={`Actions for ${job.title}`}
  items={[
    { label: "Edit details", onSelect: edit },
    { label: "Make private", onSelect: makePrivate },
    "divider",
    { label: "Delete", onSelect: remove, danger: true },
  ]}
  trigger={(props) => (
    <IconButton {...props} aria-label={`More actions for ${job.title}`}><DotsIcon /></IconButton>
  )}
/>
```

Never clipped by a card, flips up near the bottom of the screen, arrow keys move
between items, Escape and outside clicks close it. A `hint` (grey text on the right) is
hidden from screen readers; for a real shortcut also pass `keyshortcuts: "E"`.

A menu of choices (Open / Closed, a sort order) gives every item a `checked`: the chosen
one gets a tick, and screen readers hear it as the selected option. Don't draw your own tick.

```tsx
items={[
  { label: "Open", checked: open, hint: "Taking applications", onSelect: () => setStatus("open") },
  { label: "Closed", checked: !open, hint: "Not taking any", onSelect: () => setStatus("closed") },
]}
```

### Loading and errors

- `<Skeleton className="..." />`: grey blocks shaped like the content. Render the real header straight away and skeletons under it.
- `<Spinner />`: 14px, for inside buttons.
- `<ErrorState onRetry={load} />`: "Couldn't load this." with a Try again button, for a part of a page.
- `<StatePage title message primary secondary logoHref />`: a whole page for not found, closed, expired or errors.
  Always give the person somewhere to go.

### AdminHeader

Every admin page uses it, so the tabs never move.

```tsx
<AdminHeader
  current="/admin"                 // which tab is active
  width="5xl"                      // the page body's width, for the subheader: 5xl lists, 6xl photo pages
  actions={<button className="btn btn-primary btn-sm">+ New callout</button>}
  subheader={<Breadcrumbs />}      // optional second row
/>
<main id="main" className="mx-auto max-w-5xl px-5 sm:px-6 py-8">...</main>
```

The logo, tabs and actions always use the 6xl width, so they sit in the same place on
every admin page; a 5xl page body sits inside it.

Logo and tabs fit on one row down to 320px wide (under 380px the "soon" tag is hidden
and the tabs are tighter); narrower than that the tabs scroll sideways.

## Tab titles

Every tab shows `<title> · Nice People`. With no title a tab says `Nice People Casting`.

```tsx
// Client page (most pages here):
import { usePageTitle } from "@/components/ui/usePageTitle";
usePageTitle(job?.title);              // "Summer Swim · Nice People"; null keeps the default

// Server page or layout:
export const metadata = { title: "Castings" };   // "Castings · Nice People"
```

Don't put a `<title>` element in a client page: Next's own title comes first in the
head, so it never shows.

## Keyboard shortcuts

Single-key shortcuts must not fire while typing or with a dialog open:

```ts
import { shouldIgnoreHotkey } from "@/lib/hotkeys";

function onKeyDown(e: KeyboardEvent) {
  if (shouldIgnoreHotkey(e)) return;
  ...
}
```
