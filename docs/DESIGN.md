# Mirt design

Mirt keeps one memory across many coding agents. The interface should feel like a single, precise instrument
rather than a chat app with a model menu. This page records the visual system and the reasons behind it. The tokens
live in [`apps/web/src/index.css`](../apps/web/src/index.css); this page explains them and does not repeat every one.

## Direction: paper, carbon, one signal

- **Paper** is the light theme: warm, slightly sunk off-white, like the logo's background. **Carbon** is the dark
  theme: a warm near-black, never pure `#000` and never blue-black.
- **Signal red** is the only accent. It is the red square in the logo, the "memory core" every agent docks onto. It
  marks things that are live or that move work forward: the send button, a working thread, the active row, the focus
  ring, the terminal cursor. On/off controls (switches, checkboxes, radios) are set in ink, so the accent never gets
  spent on settings.
- **Swiss structure.** Hairline rules, small radii, flush-left text, and hierarchy carried by size and weight rather
  than color. Status glyphs are small squares, echoing the mark.

Why this blend of the four mockups: the paper mockup had the clearest identity and the best reading surface; the
carbon mockup had the best dark theme. Both already used the logo's warm accent, so joining them costs nothing in
coherence. The neon mockup's density stays available through Mirt's existing density settings, and the neumorphic
mockup's soft cards fought the information density an agent workspace needs (large shadows also cost GPU time).

The logo is **mirt-1** (black M locking onto a red square). Its square is the system's one accent. mirt-2's amber
spine would have introduced a second warm accent. The square started as vermilion (`#DA4622`); it is now **Signal red
`#D42418`**, a true red (hue about 4°) rather than an orange-red, with white text at 5.2:1.

### Why errors are raspberry

A red accent and a red error would be the same signal. Errors therefore use **raspberry** (`#9E1A5C`, hue about 330°):
30° of hue away from the accent, and darker, so the two differ in hue and in lightness and stay distinct for most color
vision deficiencies. Errors also always carry an icon or a label, never color alone.

## References

What each one contributed:

- **Linear** (2024 and 2026 UI refreshes): themes come from a few inputs (base, accent, contrast), and the March 2026
  refresh moved to warmer grays with a dimmer sidebar ("don't compete for attention you haven't earned"). Mirt does
  the same with its primitives, a sidebar one step below the canvas, and a warmth limit so paper does not turn muddy.
- **Vercel Geist**: every step of a color scale has one job (background, hover, border, text). Mirt's primitives are
  named by material (`paper`, `paper-sunk`, `paper-press`, `rule`, `rule-strong`) and each has one role.
- **Zed**: about three surface steps plus one quiet border separate every region. Mirt uses canvas, sunk sidebar,
  raised surface, and a single hairline.
- **Warp**: blocks separated by full-width rules, and failure shown with a color of its own. Mirt's errors use raspberry,
  never the signal, so an error never reads as the brand accent.
- **Raycast**: short, decisive motion (about 150 to 200 ms, ease-out without overshoot) and a visible focus treatment
  in keyboard-first lists.

## Tokens

### Color primitives

| Token             | Light (Paper) | Dark (Carbon) | Role                                       |
| ----------------- | ------------- | ------------- | ------------------------------------------ |
| canvas            | `#F2EEE6`     | `#151513`     | `--background`                             |
| sunk              | `#E9E4D8`     | `#0F0F0D`     | sidebar, secondary, code (dark)            |
| raised            | `#FBF9F4`     | `#1C1C19`     | cards, popovers, composer                  |
| press             | `#E4DED1`     | `#262622`     | user message, sidebar controls             |
| text              | `#171813`     | `#ECE9E1`     | `--foreground`                             |
| text muted        | `#66625A`     | `#A19D92`     | `--muted-foreground`                       |
| rule              | `#DBD5C7`     | `#2A2925`     | `--border`                                 |
| rule strong       | `#C6BFAF`     | `#3B3A34`     | `--input`                                  |
| signal red        | `#D42418`     | `#D42418`     | `--primary`, `--ring`, send, working       |
| signal text       | `#B31A10`     | `#FF5B47`     | `--update-foreground`, working label       |
| moss (success)    | `#3D6838`     | `#8CC285`     | `--success-foreground`                     |
| ochre (warning)   | `#855408`     | `#E2B45C`     | `--warning-foreground`                     |
| raspberry (error) | `#9E1A5C`     | `#F07AB0`     | `--error-foreground`; dark fills `#B02768` |
| steel (info)      | `#2F5C85`     | `#8FB4D9`     | `--info-foreground`                        |

Contrast (WCAG 2.x): text 15.4:1 (light) and 15.1:1 (dark); muted text 5.2:1 on canvas, 4.8:1 on the sidebar,
6.3:1 on dark raised surfaces; white on signal red 5.2:1, on its hover (`#B31A10`) 6.8:1; red text 5.9:1 on paper
and 6.0:1 on carbon; the focus ring is 4.5:1 against paper and 3.5:1 against carbon (non-text minimum 3:1); every
semantic text color is at least 5.0:1 on its canvas and on its tinted surface. Destructive fills (`--error`) are
darker than error text in dark mode (`#B02768`, 6.3:1 under white) so both pass.

The primitives are `--mirt-*` custom properties on `:root`. Semantic roles (`--background`, `--primary`,
`--sidebar-row-active`, ...) map onto them, and the sidebar scope (`[data-app-sidebar]`) maps the same primitives.
Built-in and custom themes (`html[data-theme-id]`) still override every role, so Mirt's palette is the default, not a
lock-in.

### Type

- **Sans:** Inter Variable with its optical-size axis (`@fontsource-variable/inter/opsz.css`, already a dependency),
  so large sizes render as Inter Display. Features `cv05` and `cv08` give a tailed `l` and a serifed `I`, so `Il1`
  stay distinct in paths, ids and model names.
- **Mono:** the system monospace stack (`ui-monospace`, SF Mono, JetBrains Mono, Menlo, Consolas). No webfont.
- **Scale:** Tailwind's scale plus the app's dense steps (`text-2xs` 11px, `text-3xs` 10px) and one display step,
  `text-display` (32px, line-height 1.15, weight 600, tracking -0.032em), used once: the new-thread headline. Headings
  get -0.015em tracking; the current breadcrumb (thread title) is semibold.

### Shape and depth

- Radius base `--radius: 6px` (`sm` 2, `md` 4, `lg` 6, `xl` 10, `2xl` 14). Controls use `--control-radius: 5px`.
  The send button is a 4px-radius square, the logo's square at button size.
- Elevation is mostly tone (sunk, canvas, raised), with one soft warm shadow under the composer. No new large or
  animated shadows.

### Motion

| Token                  | Value                          | Use                     |
| ---------------------- | ------------------------------ | ----------------------- |
| `--motion-instant`     | 80ms                           | row hover and selection |
| `--motion-quick`       | 140ms                          | buttons, send press     |
| `--motion-base`        | 200ms                          | small surfaces opening  |
| `--motion-slow`        | 320ms                          | large surfaces          |
| `--motion-ease`        | `cubic-bezier(0.2, 0, 0, 1)`   | default, no overshoot   |
| `--motion-ease-in-out` | `cubic-bezier(0.4, 0, 0.2, 1)` | symmetric moves         |

Rules: motion answers input. Animate `transform`, `opacity` and colors only; never blur, large shadows or anything that
repaints continuously. The timeline is virtualized, so rows get no mount animation (a remounted row would replay it).
With `prefers-reduced-motion: reduce`, transitions collapse to 1ms (so `transitionend` still fires) and keyframe
animations keep their existing `motion-safe` guards.

## Extending

- Use semantic utilities (`bg-background`, `text-muted-foreground`, `bg-primary`, `bg-control-checked`), never the
  `--mirt-*` primitives, in components. Primitives exist for `index.css` and for the brand mark.
- The signal is for live state and the next action. If a new element wants red, ask whether it is either.
- Errors use `destructive`/`error`, never `primary`.
- A new status glyph is a small square (`rounded-xs`), not a dot.
- Use the motion tokens: `duration-(--motion-quick) ease-(--motion-ease)`.
- Brand artwork comes from [`scripts/lib/mirt-brand.ts`](../scripts/lib/mirt-brand.ts). Change colors there, then run
  `vp run icons:export` and `vp run icons:check`. In the app, `MirtMark tone="signal"` draws the two-tone mark and
  `MirtWordmark` the lockup.

Not covered yet: the mobile app and the server's HTML render still use the upstream default palette
(`T3_CODE_*_THEME_COLORS` in `packages/shared`). Moving them means regenerating the mobile themes.

## Picker

The model and agent picker is the surface people use most after the composer. It borrows from launchers: Raycast
and Spotlight (type to search, one strong highlight, Esc steps back), the Linear command menu (matches marked in place,
grouped results, dense rows), Arc and Vercel's command menus (a slim footer that teaches the keys), and Cursor's model
menu (a model is described by what it is good for, not only by its name).

Principles:

- **Keyboard first, pointer equal.** Every action has a key, and the footer shows the keys that work right now.
- **Say why a row matched.** Matches are underlined in the signal, in the name, or else in the backend or slug, and a
  provider header marks a provider match.
- **Describe, don't benchmark.** Hints are indicative (speed, relative cost, what a model suits). A context size
  appears only when a whole family shares it: Claude families span 200K and 1M, so they show none, and the effort
  column shows the selected model's real window.
- **Never wait on hints.** They come from a static table, so an unknown model (a Replay scenario, a custom model) still
  renders at once. Its inspector shows provider, name and slug and says that no hints exist yet.
- **Stay fast.** The list stays virtualized. The highlighted model lives in a small external store, so arrowing
  re-renders the inspector and not the list. Motion is the highlight edge (opacity and scale, `--motion-quick`) and
  color changes (`--motion-instant`).

Anatomy:

- **Rail:** Favorites first, then one tab per provider. Hidden while searching, since search covers every provider.
- **Search:** live result count (`3 / 24`, announced politely to screen readers) and a clear button.
- **List:** rows with the provider logo, the name with matches marked, badges, aligned context and speed columns, the
  favorite star and the jump shortcut. The highlighted row gets the signal edge, like the sidebar's active row. Search
  results and Favorites are grouped under a hairline header per provider, with its logo and count; the best match's
  provider comes first. Favorites starts with **Recent**: up to five recently picked models that are not favorites,
  kept per environment in this browser's localStorage (presentation state only; it never reaches the server).
- **Inspector** (docked in the composer, wider screens): a preview of the highlighted model, or of the one in use when
  nothing is highlighted, with a textured band, the provider tile, name, slug, speed, cost and context pills, and what
  it suits. Below it, the effort column still names the model its options apply to, so previewing one model while
  another is in use is never ambiguous; Enter switches.
- **Footer:** the keys. Move, Choose, Add (multi-select) and Effort (docked) hide when the list is empty; Esc reads
  Clear while searching and Close otherwise.

| Key                                | Action                                                            |
| ---------------------------------- | ----------------------------------------------------------------- |
| Type                               | Search every provider                                             |
| ↑ / ↓                              | Move the highlight                                                |
| Enter                              | Choose the highlighted model (Shift+Enter adds it, multi-select)  |
| → (end of search text)             | Move to the effort column                                         |
| ← (empty search), Shift+Tab        | Move to the provider rail                                         |
| Jump shortcuts (shown in each row) | Choose that row                                                   |
| Previous / next provider shortcuts | Switch provider tabs                                              |
| Esc                                | Clear the search; with no search, close (a held Esc never closes) |

Empty states say what to do next: an empty Favorites tab explains the star, and a search with no results suggests a
provider or part of a model name and says that Esc clears it.

To add hints, edit [`modelPickerHints.ts`](../apps/web/src/components/chat/modelPickerHints.ts): put an exact slug in
`MODEL_HINTS_BY_SLUG`, or a family pattern in `MODEL_HINT_FAMILIES` so later versions inherit it. Keys drop path and
vendor prefixes and turn dots into dashes (`openai/gpt-5.5` becomes `gpt-5-5`); match size words as whole parts,
`(?:$|-)`, so dated and effort suffixes still match. Omit `contextTokens` unless every model in the family shares it.
Add a case to `modelPickerHints.test.ts`. A new strength needs a label in `ModelPickerDetail.tsx` and translations.

## Texture

A quiet print texture: grain like uncoated paper, halftone dots that ramp out from a corner, and a soft glow in the
accent. The look follows grainy-gradient and halftone work (morrre_dsgn; the Pixelbuddha halftone and grain packs,
Grainient and Pixel Surplus served as references only).

**Licensing:** everything is procedural CSS and inline SVG. No texture image was downloaded or shipped, so there is
nothing to license beyond this repository's MIT code.

| Token                                     | Role                                                               |
| ----------------------------------------- | ------------------------------------------------------------------ |
| `--surface-grain`, `--surface-grain-size` | Grain tile baked into chrome surfaces (sidebar, main canvas, body) |
| `--texture-grain-field`                   | Stronger grain, only inside decorative fields                      |
| `--texture-halftone-color`                | Dot color, mixed from `--foreground`                               |
| `--texture-halftone-step`, `-dot`         | Dot grid pitch and radius                                          |
| `--texture-glow-color`                    | Glow, mixed from `--primary`, so themes recolor it                 |
| `--texture-field-opacity`                 | 0 turns every field off                                            |

`.texture-field` is a decorative layer: an absolutely placed element inside a `relative isolate` parent, with
`data-origin` (`top-left`, `bottom-right`, `center`; top-right by default) moving the ramp. It is static and
`contain: strict`; nothing animates and nothing uses `backdrop-filter`. Grain stays baked into each surface's own
background rather than a full-screen overlay, which would make the compositor re-blend every animated frame.

Where it appears: the boot screen (dots and glow around the mark), the new-thread empty state (top-right quarter of
the canvas), the picker (grain on the list, a textured band on the inspector, a dotted disc behind the empty-state
icons), and grain on the sidebar and main canvas.

Rules: text never sits on a field (the hero field stays in the corner, the inspector band holds only solid pills, the
empty-state disc holds only the icon tile). Surface grain does sit under text, so a light speck peaks at 2.5% ink
(3% in Rich): muted text stays at least 4.5:1 even on a speck on the sidebar. In dark mode a chalk speck peaks at 7%
(12% in Rich), leaving muted text at least 5.0:1 on carbon.

**Switching it:** Settings → Appearance → **Texture** (Off, Subtle by default, Rich), stored with the other client
appearance settings and applied as `html[data-texture]`; the boot screen reads the same value. Reduced transparency,
more contrast and forced colors turn every texture off. Built-in and custom themes keep their own grain.

## Seeing each surface

From the repository root:

```sh
vp i
vp run dev
```

Open the printed `pairingUrl` once in the browser you screenshot with. Dev builds draw a stage artwork behind the sidebar
header and the send button; for production-accurate screenshots, set **Settings → Appearance → Environment
identification → None**. Switch light and dark with **Settings → Appearance → Color scheme** (or your OS setting with
"System"). Then, at 1440×900:

| Surface                          | How to get there                                                                                                                                                                                                                                                                           |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Sidebar and thread list          | Any page. Threads appear once you have at least one (see below).                                                                                                                                                                                                                           |
| Thread view (messages, tools)    | Start a free replay thread: `node apps/server/src/bin.ts thread start --base-dir .t3 --provider devReplay --model showcase . "Move the rate limiter to Redis" --wait`, then click it in the sidebar. Other scenarios: `command-output`, `todo-list`, `multi-turn`, `approval`, `question`. |
| New thread, empty state, hero    | The new-thread button next to Search, or `Ctrl+Shift+N` (`Cmd+Shift+N` on macOS).                                                                                                                                                                                                          |
| Composer, agent and model picker | Any thread; click the model name at the right of the composer. Empty Favorites: click the star at the top of the rail (before you have picked a model there, or after clearing `mirt:model-picker-recents:v1` in localStorage). No results: type `zzqx`.                                   |
| Settings                         | The gear at the bottom left of the sidebar, or `/settings`. Appearance is `/settings/appearance`.                                                                                                                                                                                          |
| Command palette                  | `Ctrl+K` (`Cmd+K` on macOS).                                                                                                                                                                                                                                                               |
| Diff panel                       | In a thread, click **Changes** in the details card at the top right.                                                                                                                                                                                                                       |

If `.t3` has no project yet, add one with `node apps/server/src/bin.ts project add --base-dir .t3 .`.
