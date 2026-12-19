# Design system

Bananasplit keeps Spliit's structure and flows and gives them its own identity. This palette is
"Split", signed off in bananasplit#62 on 2026-12-09: a lemon primary against violet ink, with cool
neutrals. The live reference is the dev-only style guide at `/dev/styleguide` (`npm run dev`;
`?mode=light|dark` shows one mode). It isn't in production builds. It ends with the real expense form (sample people, page theme): empty it shows the layout, submitted empty it shows the errors, and the split modes, the foreign-currency block and Advanced open from there.

## What we keep from Spliit, what changes

| Kept (structure)                                                        | Changed (identity)                                                  |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Group tabs: Expenses, Balances, Stats, Activity, Information, Settings  | Palette: lemon and violet ink instead of Spliit's neutral/green     |
| Expense rows with a category icon, date-group headings, amount on right | Logo: original banana mark and wordmark                             |
| Balance rows with a bar to the left (owes) or right (is owed)           | Typography: Outfit                                                  |
| Group cards, the expense form's field order, the settings layout        | Larger radius (1rem), round category badges, chips with icons       |
| Mobile-first single column, wider two-column layouts on desktop         | Explicit sign on coloured amounts, 44px touch targets, status chips |

## Tokens

All colour comes from CSS variables in `src/app.css`, defined in `:root` for light and `.dark` for
dark, and exposed to Tailwind through `@theme inline`. **Never use raw colours in components:**

- no hex values;
- no `rgb()`, `hsl()` or `oklch()`;
- no Tailwind palette classes such as `text-yellow-500` or `bg-black`.

`src/lib/design-guard.test.ts` fails on any of these. The only exceptions are:

- `app.css`, which defines the tokens;
- `app.html`, whose `theme-color` meta has to be a literal;
- the generated brand assets in `static/`;
- `static/manifest.webmanifest` and `static/offline.html`, which cannot use the app's CSS (a test
  checks that their colours equal the tokens).

| Token                                | Use                                                                      |
| ------------------------------------ | ------------------------------------------------------------------------ |
| `background` / `foreground`          | Page surface and body text (ink)                                         |
| `card`, `popover`                    | Raised surfaces: lists, sections, menus                                  |
| `primary` / `primary-foreground`     | The lemon. One primary action per view, the active switch, focus in dark |
| `secondary` / `secondary-foreground` | Solid ink: strong but not the main action                                |
| `muted` / `muted-foreground`         | Quiet surfaces (tab list, hero) and secondary text                       |
| `accent` / `accent-foreground`       | Hover and selection tint, category badges                                |
| `destructive`                        | Delete and errors (text on a tint, or `destructive-foreground` on solid) |
| `border`, `input`, `ring`            | Dividers, form control borders (3:1), focus ring (3:1)                   |
| `overlay`                            | Backdrop behind dialogs, sheets and drawers                              |
| `positive` / `negative`              | You are owed / you owe                                                   |
| `success`, `warning`                 | Active, paused, ends soon                                                |
| `pending`                            | Not yet synced (offline outbox)                                          |
| `automatic`                          | System-created (recurring occurrences)                                   |
| `link`                               | Inline links. Never `text-primary`: lemon is not readable as text        |
| `chart-1..5`                         | Data series, in this order                                               |
| `radius`                             | 1rem. Tailwind's `rounded-sm` to `rounded-4xl` derive from it            |

### Contrast gate

`npm run check:contrast` runs in CI. For both modes, it checks:

- every text token on each surface it is used on (`background`, `card`, `popover`, `muted`, and
  each `*-foreground` on its pair) for at least 4.5:1;
- `ring`, `input` and the chart colours against the surfaces for at least 3:1;
- the destructive token as text on a tint of itself (`bg-destructive/10` and `/15` in light, `/20`
  and `/25` in dark, resting and hovered) on every surface, the soft destructive button and badge;
- that the chart colours stay distinguishable (OKLab ΔE at least 0.08) under simulated
  protanopia, deuteranopia and tritanopia.

When you add a token, add its pairs to the script.

## Typography

- **Outfit** (variable, self-hosted via `@fontsource-variable/outfit`, no CDN) for everything. The
  wordmark is Outfit 600, converted to outlines in the SVG logos.
- Scale:

  | Class       | Size | Use                                 |
  | ----------- | ---- | ----------------------------------- |
  | `text-xs`   | 12px | Chips and captions                  |
  | `text-sm`   | 14px | Secondary text and controls         |
  | `text-base` | 16px | Body and inputs (prevents iOS zoom) |
  | `text-lg`   | 18px | Wordmark, section titles            |
  | `text-2xl`  | 24px | Page titles (`<PageHeader>`)        |
  | `text-3xl`  | 30px | Hero and stat figures               |

- Headings are `font-semibold`, tracking-tight, with balanced wrapping (set in the base layer).
  Section titles (`<SectionCard title>`) are `text-xs` uppercase, `muted-foreground`, above the
  card; nothing else is set in small caps (see "Boxes").
- **Money** always renders with `tabular-nums`, through `<Money>`. Balances use
  `<Money colored>`, which adds the sign (`+€12.50` / `-€12.50`), so colour is never the only
  signal. Status always has an icon and a label (`<StatusChip>`).

## Spacing, shape, motion

- Spacing follows Tailwind's 4px scale:
  - `gap-2` inside controls;
  - `gap-3`/`gap-4` between items;
  - `gap-6` between page sections;
  - `p-4` cards, `sm:p-5` on wider screens;
  - page gutter `px-4`;
  - content width `max-w-4xl` for app pages.
- Lists are a `<ul class="divide-y">` in a `<SectionCard flush>`, with `<ListRow>` rows at least
  56px tall.
- **Touch targets:** buttons, select triggers, tabs, checkboxes, radios and switches carry the
  `touch-target` utility. It extends the hit area to 44x44px on coarse pointers without changing
  the visual size. Inputs become 44px tall on touch, and menu items get more padding.
- **Focus:** every control shows `focus-visible` as a 3px `ring/50` plus a `ring` border. Never
  remove it.
- **Motion:** short (100 to 200ms) fades and slides from tw-animate-css. Under
  `prefers-reduced-motion`, animations and transitions are effectively turned off (in `app.css`).
- **Dark mode** comes from mode-watcher and follows the system setting until the user picks one
  with the light switch.

## Boxes

User decision (bananasplit#201): every box on a page is a `<SectionCard>`, so information looks
the same everywhere. A different box is an exception decided on purpose and listed below;
`design-guard.test.ts` rejects a hand-built bordered box (`rounded-md` to `rounded-2xl` with
`border`) or an `uppercase` label anywhere else; each exception is allowlisted there with its
reason.

| Kind        | Use                                                       | How                                      |
| ----------- | --------------------------------------------------------- | ---------------------------------------- |
| Section     | A named block: settings, a chart, the split of an expense | `<SectionCard title description>`        |
| List        | Named rows: balances, history, members, a date group      | `<SectionCard title flush>` + `divide-y` |
| Collapsible | Something that starts folded (archived groups, Advanced)  | `<SectionCard title collapsible>`        |
| Notice      | One line of status: read-only, unsynced, part of a series | `<SectionCard compact>`, no title        |
| Warning     | A notice that something is off (the expense is deleted)   | `<SectionCard compact tone="warning">`   |
| Plain card  | A block that needs no name (the expense summary, a form)  | `<SectionCard>`, no title                |

- The title is small caps **above** the card, `px-1` so it lines up with the card's text. The
  description sits under it, also outside. `titleAddon` puts an `<InfoHint>` right after the
  title; `actions` goes at the end of its row.
- A collapsible's title is the toggle (`aria-expanded`, a chevron); its card stays mounted while
  folded, so a form inside keeps its state. `titleAddon` sits inside the toggle (the expense
  form's "something is set" dot) and `triggerProps` passes a `data-testid` to it.
- Forms use them too: in the expense form, the Paid for rows are a flush list, Documents is a
  Section and Advanced is a collapsible with one padded block per group, divided.
- A flush card holds rows edge to edge. Other content in it (a toolbar, a form under the rows) is
  separated with `border-t` or `border-b` and padded `px-4 py-3` or `p-4 sm:p-5`.
- Space sections `gap-6` on a page and `gap-5` between the date groups of a feed.

**Exceptions** (their own look, on purpose):

- `<StatTile>`: a figure with its label inside the tile, in a grid.
- `<AuthCard>`: the centred card of sign-in and email flows.
- `<DangerZone>`: a Section with a destructive border.
- `Alert` (shadcn): a state of the whole page or form that needs reading first, with a title
  (archived group, no permission, participants gone).
- Inside a card: an inset (`rounded-lg border bg-muted/40`, the format preview), a fold
  (`<details class="rounded-lg border">`, the categories list), and option cards for radio
  choices (`rounded-lg border`, `has-data-checked:border-primary`).
- Dialogs, sheets, `<EmptyState>`, `<ErrorState>` and the landing page.

## Choice chips

Picking one of a few views or filters on a page (the stats period, the monthly chart's grouping, the
recurring filters, All and Deleted expenses) is always `<ChoiceChips>`: chips with slightly rounded
corners (`rounded-sm`) in a labelled group, the chosen one lemon (`primary`) with `aria-pressed`, an
optional count after the label. Inside a section they go at the top of the card, never in its title
row, where they crowd the title on a phone. A value filled in on a form (the expense form's split
mode) uses `radio`: the same chips as a radio group, with arrow keys and `aria-checked`. A radio
list whose options need a hint or are people to choose from stays radio buttons or option cards.
Tabs are only the group navigation (`group-tabs`), which changes the page.

## Buttons: which variant

| Variant       | When                                                           |
| ------------- | -------------------------------------------------------------- |
| `default`     | The one main action of a view: Add expense, Save, Create group |
| `secondary`   | A strong alternative next to it (solid ink), e.g. Settle up    |
| `outline`     | Other actions: Cancel, Sign in, Export, filters                |
| `ghost`       | Toolbar and navigation items, icon buttons in rows             |
| `destructive` | Delete and leave, always behind `<ConfirmDialog>`              |
| `link`        | Inline text actions                                            |

## Patterns (`src/lib/components/app/`)

| Component                                                                           | Use                                                                                                                                                                      |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `<PageHeader title titleHref description back actions>`                             | Top of every page; `titleHref` links the title (the group name on the expense form)                                                                                      |
| `<SectionCard title description titleAddon actions flush compact tone collapsible>` | Every box (see "Boxes")                                                                                                                                                  |
| `<DangerZone>` + `<DangerZoneRow title note>`                                       | The Danger zone card ending group settings and account; one row per action: title, then a short button label ("Delete") described by the title, all buttons equally wide |
| `<ListRow title subtitle href leading chips detail trailing>`                       | Expense, group and activity rows                                                                                                                                         |
| `<CategoryIcon icon>`                                                               | Round category badge. 36px, 18px icon, stroke 1.75; `categoryIcon(key)` maps a category                                                                                  |
| `<Money amount currency bold colored>`                                              | Every amount                                                                                                                                                             |
| `<ChoiceChips label choices value onchange radio>`                                  | One of a few views or filters (see "Choice chips")                                                                                                                       |
| `<StatTile label hint value>`                                                       | Stats page figures                                                                                                                                                       |
| `<StatusChip status label>`                                                         | active, paused, ended, pending (not synced), automatic                                                                                                                   |
| `<EmptyState>`, `<ErrorState>`                                                      | Empty and failed lists                                                                                                                                                   |
| `<Shimmer rows>`                                                                    | Loading lists (`role="status"`)                                                                                                                                          |
| `<InfoHint label text>`                                                             | An "i" after a label with a short note (or `children` for a few paragraphs): opens on hover with a mouse and on tap or Enter, since a tooltip never opens on a phone     |
| `<InlineError message>`                                                             | A failure next to what failed (`role="alert"`)                                                                                                                           |
| `<FormField id label description error>`                                            | Label, control, help and error, with the `aria-*` wiring                                                                                                                 |
| `<ConfirmDialog title description onConfirm>`                                       | Confirmation (destructive by default). Async-aware, shows errors                                                                                                         |
| `<MoneyInput id bind:value currency>`                                               | Amount field with the currency adornment where the user's locale puts it; `inputmode="decimal"`; arithmetic with a result preview and, on touch, calculator keys         |
| `<Logo>`, `<BananaMark>`                                                            | Brand                                                                                                                                                                    |
| `<AuthCard title description footer>`                                               | Centred card for sign-in, register and email flows                                                                                                                       |

A field with one action of its own (add a participant, send an invitation, copy a link) is one
control: `InputGroup.Root` with the input and an `InputGroup.Button size="icon-sm"` in an
`inline-end` addon, its `aria-label` naming the action. Never an input with a separate button
beside it, whose heights differ on touch screens (inputs grow to 44px, buttons only widen their hit
area).

Toasts (`toast.*` from `svelte-sonner`) are for outcomes that are not tied to one field: saved,
offline, rate limited, session expired. Form failures go inline with `<InlineError>` or the
field's error. Every toast type uses the popover surface; only the text takes `success`,
`warning` or `destructive` (mapped in `ui/sonner/sonner.svelte`). In CSS, use the raw tokens
(`var(--success)`); the `--color-*` names exist only inside Tailwind's `@theme inline`, and a
guard test rejects them.

## Logo and assets

- The mark (bananasplit#150) is a rounded ink tile (`secondary`) holding a lemon (`primary`)
  banana curved into the C of a euro sign, with the sign's two lemon bars behind it. The banana is
  a crescent with a stem on its upper tip and a nub on the lower one; its outline, in the tile
  colour and painted under the fill, is a knockout gap that puts the bars behind it. It reads as
  "€" down to 16px, and the tile is the app icon as it is. The geometry lives in
  `src/lib/brand/mark.ts`, which `<BananaMark>` and the static assets both use.
- `scripts/brand/assets.mjs` generates the following into `static/`:
  - `favicon.svg` (adapts to dark mode), `favicon.ico` (16/32/48);
  - `apple-touch-icon.png` (180);
  - `icon-192.png`, `icon-512.png`, `icon-maskable-512.png` (for the manifest, bananasplit#24);
  - `og-image.png` (1200x630);
  - `brand/{mark,logo}{,-dark}.svg`.
- `scripts/brand/wordmark.py` extracts the wordmark outlines from Outfit.
- Regenerate after changing the mark or the tokens:

  ```sh
  uvx --from fonttools --with brotli python scripts/brand/wordmark.py   # only if the wordmark changes
  npm i --no-save playwright && node scripts/brand/assets.mjs           # NixOS: CHROMIUM=/path/to/chromium
  ```

## Checks

| Check                               | What it guards                                                          |
| ----------------------------------- | ----------------------------------------------------------------------- |
| `npm run check:contrast` (CI)       | WCAG AA for every token pair, colour-blind-safe charts                  |
| `src/lib/design-guard.test.ts` (CI) | No raw colours outside the tokens, no physical `ml-`/`pr-`/`left-`      |
| `e2e/a11y.spec.ts` (`npm run e2e`)  | axe on every main page, both modes, 360px and 768px, RTL, focus         |
| Lighthouse accessibility            | `/dev/styleguide` (both modes) and `/landing`: 100 at sign-off          |
| Layout                              | The style guide at 360px and 1280px, both modes, no horizontal overflow |
