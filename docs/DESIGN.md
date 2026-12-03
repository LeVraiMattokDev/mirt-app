# Mirt design

Mirt keeps one memory across many coding agents. The interface should feel like a single, precise instrument
rather than a chat app with a model menu. This page records the visual system and the reasons behind it. The tokens
live in [`apps/web/src/index.css`](../apps/web/src/index.css); this page explains them and does not repeat every one.

## Direction: paper, carbon, one signal

- **Paper** is the light theme: warm, slightly sunk off-white, like the logo's background. **Carbon** is the dark
  theme: a warm near-black, never pure `#000` and never blue-black.
- **Signal red** is the only accent. It leads the logo (the first arch of the m, the dot on the wordmark's i). It
  marks things that are live or that move work forward: the send button, a working thread, the active row, the focus
  ring, the terminal cursor. On/off controls (switches, checkboxes, radios) are set in ink, so the accent never gets
  spent on settings.
- **Swiss structure.** Hairline rules, small radii, flush-left text, and hierarchy carried by size and weight rather
  than color. Status glyphs are small squares, echoing the mark.

Why this blend of the four mockups: the paper mockup had the clearest identity and the best reading surface; the
carbon mockup had the best dark theme. Both already used the logo's warm accent, so joining them costs nothing in
coherence. The neon mockup's density stays available through Mirt's existing density settings, and the neumorphic
mockup's soft cards fought the information density an agent workspace needs (large shadows also cost GPU time).

Signal red is **`#D42418`**, a true red (hue about 4°) rather than an orange-red, with white text at 5.2:1.

## Logo

**Concept.** Two arches that share their middle leg read as one lowercase m: several agents, one workspace. Where the
arches overlap, a third and brighter color appears (the "1 + 1 = 3" of Google's AI-era identity). The last leg stops
short and ends in a typing cursor, the moment Mirt hands the turn back to you.

- **Geometry:** a 24-unit grid, 4-unit legs, 6-unit outer and 2-unit inner arch radii, flat cut ends. Four filled
  outlines (left arch, right arch, overlap, cursor) in [`scripts/lib/mirt-brand.ts`](../scripts/lib/mirt-brand.ts),
  mirrored in [`MirtWordmark.tsx`](../apps/web/src/components/MirtWordmark.tsx). No strokes and no blend modes, so
  sharp, browsers and the Android vector drawable agree. The full silhouette is drawn first in the left color so the
  antialiased seams between layers never show the ground.
- **One dominant hue, hand-shifted.** Each layer is a short vertical gradient. On carbon the left arch runs signal
  red to a pinker red, the right arch ember to warm pink, and the overlap glows peach to near white. On paper the
  overlap prints deeper (oxblood), like two inks laid on each other. On signal red the layers turn pale and the overlap
  white. Palettes: `MARK_PALETTES` in `mirt-brand.ts`; in the app the `--mirt-mark-*` tokens follow the theme.
- **Mono:** one color, one silhouette. It reads at 16 px and is what Android's monochrome and notification icons use.
- **Wordmark:** "mirt" outlined from [Google Sans Flex](https://github.com/googlefonts/googlesans-flex) at wght 600,
  opsz 144, ROND 0 (flat terminals, like the mark), then tuned by hand: the i's round dot becomes a square (the
  cursor again, in signal red in the colored lockup) and the letters are spaced by their outlines, with the r and t
  pulled apart so the r's arm never touches the t's bar. [`scripts/outline-wordmark.py`](../scripts/outline-wordmark.py)
  regenerates the outlines. The app ships outlines only, no font file.
- **Lockup:** the mark stands on the baseline as tall as the word from its dot to the baseline, with a gap of 30% of
  the mark's width.
- **App icons:** production is the luminous mark on carbon lit from below by a soft red glow; nightly is the pale mark
  on signal red; development is the paper mark on cream. The glow is the only gradient in a tile.
- **Draws itself:** the boot screen ([`apps/web/index.html`](../apps/web/index.html)) slides the arches together,
  lights the overlap the moment they meet, then blinks the cursor twice. One pass of about 1.3 s, transform and
  opacity only; with reduced motion the mark is simply there.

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
- Brand artwork comes from [`scripts/lib/mirt-brand.ts`](../scripts/lib/mirt-brand.ts). Change it there, then run
  `vp run icons:export` and `vp run icons:check`. In the app, `MirtMark tone="color"` draws the layered mark,
  `tone="mono"` (the default) a currentColor silhouette, and `MirtWordmark` the lockup.
- The signal ramp (`--mirt-signal-50` to `-900`) is hue-shifted by hand: lighter steps slide toward warm pink, darker
  ones toward oxblood. `--mirt-energy-*` (ember, magenta, glow) exist for light and glows only, never for text or
  controls.

The mobile default theme and the server's HTML render use the same paper and carbon palette
(`T3_CODE_*_THEME_COLORS` in [`packages/shared/src/themePalettes.ts`](../packages/shared/src/themePalettes.ts)); after
changing it, run `node apps/mobile/scripts/generate-uniwind-themes.mts`.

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
  nothing is highlighted, with an aura band, the provider tile, name, slug, speed, cost and context pills, and what
  it suits. It is kept compact so the effort column below it keeps three to four rows in view. That column still names
  the model its options apply to, so previewing one model while another is in use is never ambiguous; Enter switches.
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

The inspector's **aura** is the picker's one moment of energy: two translucent discs on a dark ground, screen-blended so
their overlap is the brightest color. Each model gets its own arrangement from its key, and faster models pull the
discs closer. Moving the highlight glides them (`left`/`top`, 420 ms) to the new meeting point; nothing moves between
highlights, and reduced motion drops the glide.

## Energy

The interface stays sober on its neutral base; light appears only where an agent is involved. Following Google's
AI-era identity, energy is strongest on the empty state and while an agent listens, thinks or answers, and gone
otherwise.

### Background

One WebGL fragment shader ([`backdropShader.ts`](../apps/web/src/components/backdrop/backdropShader.ts)) draws a
procedural field behind the chat column. On carbon it is light, not paint: colors add onto the canvas, so the halo
reads as a violet haze, the body runs hot pink to signal red, and the core burns ember to peach-white. On paper the
same shapes are watercolor tints around a lighter core. Fine film grain covers both. No image assets.

| Variant  | Look                                                                                                |
| -------- | --------------------------------------------------------------------------------------------------- |
| Ribbon   | Default. A silky band rising from the bottom left to the top right, with a fainter strand above it. |
| Aurora   | Three soft lights: a warm sun bottom right, a magenta veil top left, black between.                 |
| Halftone | The ribbon through a 30° dot screen, solid only in its core.                                        |
| Off      | The flat canvas.                                                                                    |

Settings → Appearance → **Background** picks the variant, **Subtle** or **Rich** strength, and opt-in **Motion**. The
boot screen reads the same setting and shows a still CSS echo of the ribbon.

**Text safety.** Wherever text sits on the field, the shader pulls its luminance toward the canvas so muted text
(the weakest text on it) keeps 4.5:1: a cap of 0.032 on carbon, a floor of 0.78 on paper. It guards the new-thread
headline and composer area (with a wide feather so no box shows), the header strip (the top 56 px, fading out by 88),
and the whole column behind a thread. Luminance is measured with the exact WCAG sRGB transfer and the correction is
mixed in linear light, so it lands on the limit instead of under it; grain is applied first, so it is guarded too.
The header has no background of its own, so this guard is what keeps its breadcrumbs and icons legible.

**Cost.** One frame per size, theme or setting change; nothing runs between them unless Motion is on, which renders at
30 fps and half resolution, pauses in hidden windows and never runs with reduced motion. Layout, the canvas color and
the theme are read on change, never per frame, and the shaders compile once per mount, so switching threads or
variants only updates uniforms. Without WebGL, or after a lost context until it is restored, a static CSS gradient
stands in. Reduced transparency, more contrast and forced colors hide the field and skip WebGL entirely.

### Thinking states

The composer's edge carries the agent's state ([`ComposerSurface.tsx`](../apps/web/src/components/chat/ComposerSurface.tsx),
`.composer-energy` in `index.css`):

| State     | When                                   | Light                                                         |
| --------- | -------------------------------------- | ------------------------------------------------------------- |
| Idle      | Nothing running                        | None in a thread; a faint left-end light on the empty state   |
| Listening | The composer has focus (typing)        | The left end lights up and trails along both edges; soft glow |
| Thinking  | A run is live, no answer streaming yet | A light travels around the edge                               |
| Answering | The assistant's message is streaming   | Same travel, full ring and a stronger glow                    |
| Done      | The run ends                           | Everything fades out over 900 ms                              |

An agent waiting on an approval or a question counts as idle: the light rests with it. Pending requests leave the
runtime "running", so `ChatView` checks them directly alongside the thread's phase and its last message. The ring and
its travelling light sit on the rounded card (`ComposerSurface.Host`), not on the context row below it; the soft glow
stays under the whole shell's glass and fades out above the context row, whose muted text sits on glass. Listening needs no React state (`:focus-within`). Only the travelling
light's `rotate` animates, on its own compositor layer, and only while a run is live; the glow is blurred once and only
fades. There is no idle pulse: a pulse would repaint forever, which the performance rules forbid. Reduced motion keeps
the intensities and drops the travel.

## Assets and licenses

Everything visual is procedural or drawn here, under the repository's MIT license, except the wordmark's letterforms.

| Asset                       | Source                                                                                                                                          | License                                                                             |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Mark, icons, social card    | Hand-authored paths in `scripts/lib/mirt-brand.ts`, rendered by `scripts/export-brand-icons.ts`                                                 | MIT (this repo)                                                                     |
| Wordmark outlines           | Google Sans Flex (`GoogleSansFlex[ROND,opsz,slnt,wdth,wght].ttf`, google/fonts `ofl/googlesansflex`), outlined by `scripts/outline-wordmark.py` | SIL OFL 1.1 for the font; outlines in a logo are not a font, and no font file ships |
| Backdrop, aura, energy edge | Shader and CSS in this repo                                                                                                                     | MIT (this repo)                                                                     |
| Grain                       | Procedural (shader hash; an inline SVG `feTurbulence` in the picker aura)                                                                       | MIT (this repo)                                                                     |
| UI font                     | Inter Variable (`@fontsource-variable/inter`)                                                                                                   | SIL OFL 1.1                                                                         |

The earlier texture tiles and the raster logo source are gone. Do not add Pixelbuddha, Grainient or Pixel Surplus
assets: their free licenses forbid redistribution in a public MIT repository. A paid license kept in a private package
would be the way to use them later.

## Seeing each surface

From the repository root:

```sh
vp i
vp run dev
```

Open the printed `pairingUrl` once in the browser you screenshot with. Dev builds draw a stage artwork behind the sidebar
header; for production-accurate screenshots, set **Settings → Appearance → Environment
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
