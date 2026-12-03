# Brand icons

Mirt's icons are rendered from the hand-authored mark (a lowercase m whose last leg ends in a typing cursor; see Logo in [docs/DESIGN.md](../docs/DESIGN.md)). The geometry and palette live in [`scripts/lib/mirt-brand.ts`](../scripts/lib/mirt-brand.ts); the output paths are listed in [`scripts/lib/brand-assets.ts`](../scripts/lib/brand-assets.ts).

```sh
vp run icons:export   # write every icon
vp run icons:check    # fail if a tracked icon no longer matches the renderer
```

`icons:export` needs only `sharp` (already a dependency), so it runs on any OS. It writes:

- `assets/{prod,nightly,dev}/`: iOS, macOS, Linux and Windows app icons plus the web favicon and manifest set. Each channel has its own palette so builds are distinguishable: production is red (cream m, ink cursor), nightly is ink (cream m, red cursor), development is cream (ink m, red cursor).
- `apps/web/public/`: a copy of the development web icons (the hosted web build swaps in the production or nightly set).
- `apps/mobile/assets/`: Android adaptive foreground, monochrome, notification and splash artwork, plus the iOS widget mark.
- `apps/marketing/`: favicons, touch icon and social card.

Do not edit the generated PNG, WebP or ICO files by hand.

## Known gaps

- The macOS icons are rendered with a plain rounded-rectangle body and a soft shadow. They are not Icon Composer exports and carry no Liquid Glass layers.
- There are no `.icns` files in the repository; Electron Builder derives them from the macOS PNG.
- The iOS 26 layered `.icon` projects were removed because they contained T3 artwork. Mobile builds use the flat iOS PNG instead.
- The development and nightly Android icons currently share the production artwork.
