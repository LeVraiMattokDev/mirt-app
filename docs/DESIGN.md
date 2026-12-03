# Mirt design

Mirt keeps one memory across many coding agents. The interface should feel like a single, precise instrument
rather than a chat app with a model menu. This page records the visual system and the reasons behind it. The tokens
live in [`apps/web/src/index.css`](../apps/web/src/index.css); this page explains them and does not repeat every one.

## Direction: paper, carbon, one signal

- **Paper** is the light theme: warm, slightly sunk off-white, like the logo's background. **Carbon** is the dark
  theme: a warm near-black, never pure `#000` and never blue-black.
- **Signal** is the only accent. It is the vermilion square in the logo, the "memory core" every agent docks onto. It
  marks things that are live or that move work forward: the send button, a working thread, the active row, the focus
  ring, the terminal cursor. On/off controls (switches, checkboxes, radios) are set in ink, so the accent never gets
  spent on settings.
- **Swiss structure.** Hairline rules, small radii, flush-left text, and hierarchy carried by size and weight rather
  than color. Status glyphs are small squares, echoing the mark.

Why this blend of the four mockups: the paper mockup had the clearest identity and the best reading surface; the
carbon mockup had the best dark theme. Both already used the logo's vermilion, so joining them costs nothing in
coherence. The neon mockup's density stays available through Mirt's existing density settings, and the neumorphic
mockup's soft cards fought the information density an agent workspace needs (large shadows also cost GPU time).

The logo is **mirt-1** (black M locking onto a vermilion square). Its square is the system's one accent. mirt-2's
amber spine would have introduced a second warm accent. The logo's vermilion moved from `#DA4622` to `#D2401C` so white
text on it passes WCAG AA (4.68:1).

## References

What each one contributed:

- **Linear** (2024 and 2026 UI refreshes): themes come from a few inputs (base, accent, contrast), and the March 2026
  refresh moved to warmer grays with a dimmer sidebar ("don't compete for attention you haven't earned"). Mirt does
  the same with its primitives, a sidebar one step below the canvas, and a warmth limit so paper does not turn muddy.
- **Vercel Geist**: every step of a color scale has one job (background, hover, border, text). Mirt's primitives are
  named by material (`paper`, `paper-sunk`, `paper-press`, `rule`, `rule-strong`) and each has one role.
- **Zed**: about three surface steps plus one quiet border separate every region. Mirt uses canvas, sunk sidebar,
  raised surface, and a single hairline.
- **Warp**: blocks separated by full-width rules, and failure shown with a color of its own. Mirt's errors use carmine,
  never the signal, so an error never reads as the brand accent.
- **Raycast**: short, decisive motion (about 150 to 200 ms, ease-out without overshoot) and a visible focus treatment
  in keyboard-first lists.

## Tokens

### Color primitives

| Token           | Light (Paper) | Dark (Carbon) | Role                                       |
| --------------- | ------------- | ------------- | ------------------------------------------ |
| canvas          | `#F2EEE6`     | `#151513`     | `--background`                             |
| sunk            | `#E9E4D8`     | `#0F0F0D`     | sidebar, secondary, code (dark)            |
| raised          | `#FBF9F4`     | `#1C1C19`     | cards, popovers, composer                  |
| press           | `#E4DED1`     | `#262622`     | user message, sidebar controls             |
| text            | `#171813`     | `#ECE9E1`     | `--foreground`                             |
| text muted      | `#66625A`     | `#A19D92`     | `--muted-foreground`                       |
| rule            | `#DBD5C7`     | `#2A2925`     | `--border`                                 |
| rule strong     | `#C6BFAF`     | `#3B3A34`     | `--input`                                  |
| signal          | `#D2401C`     | `#D2401C`     | `--primary`, `--ring`, send, working       |
| signal text     | `#B3330F`     | `#F0714B`     | `--update-foreground`, working label       |
| moss (success)  | `#3D6838`     | `#8CC285`     | `--success-foreground`                     |
| ochre (warning) | `#855408`     | `#E2B45C`     | `--warning-foreground`                     |
| carmine (error) | `#B42335`     | `#EE7B82`     | `--error-foreground`; dark fills `#C43242` |
| steel (info)    | `#2F5C85`     | `#8FB4D9`     | `--info-foreground`                        |

Contrast (WCAG 2.x): text 15.4:1 (light) and 15.1:1 (dark); muted text 5.2:1 on canvas, 4.8:1 on the sidebar,
6.3:1 on dark raised surfaces; white on signal 4.7:1, on signal hover 5.7:1; every semantic text color is at least
5.0:1 on its canvas and on its tinted surface. Destructive fills (`--error`) are darker than error text in dark mode
(`#C43242`, 5.4:1 under white) so both pass.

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
- The signal is for live state and the next action. If a new element wants vermilion, ask whether it is either.
- Errors use `destructive`/`error`, never `primary`.
- A new status glyph is a small square (`rounded-xs`), not a dot.
- Use the motion tokens: `duration-(--motion-quick) ease-(--motion-ease)`.
- Brand artwork comes from [`scripts/lib/mirt-brand.ts`](../scripts/lib/mirt-brand.ts). Change colors there, then run
  `vp run icons:export` and `vp run icons:check`. In the app, `MirtMark tone="signal"` draws the two-tone mark and
  `MirtWordmark` the lockup.

Not covered yet: the mobile app and the server's HTML render still use the upstream default palette
(`T3_CODE_*_THEME_COLORS` in `packages/shared`). Moving them means regenerating the mobile themes.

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
| Composer, agent and model picker | Any thread; click the model name at the right of the composer.                                                                                                                                                                                                                             |
| Settings                         | The gear at the bottom left of the sidebar, or `/settings`. Appearance is `/settings/appearance`.                                                                                                                                                                                          |
| Command palette                  | `Ctrl+K` (`Cmd+K` on macOS).                                                                                                                                                                                                                                                               |
| Diff panel                       | In a thread, click **Changes** in the details card at the top right.                                                                                                                                                                                                                       |

If `.t3` has no project yet, add one with `node apps/server/src/bin.ts project add --base-dir .t3 .`.
