# LEVEL UP design system

Gym-scoreboard look: floor-black surfaces, chalk text, one lamp-amber accent. Source of truth is `apps/web/src/app/globals.css` and `apps/web/tailwind.config.ts`; this file records the rules.

## Colour
- Surfaces: `#0b0c0d` page, `#0f1011`, `#17191a` boxed, `#222526` raised, `#2a2d2e` track.
- Text roles: `ink #e9e6dd` primary, `ink-2 #a9a699` secondary, `ink-3 #8a887d` muted. Use only these three.
- Accent: `neon-*` (`--neon-400: 255 176 32`, amber). Level Down mode (`<html data-level="down">`) swaps the channels to red; never hard-code amber.
- Text on the accent uses `on-neon`.

## Type
- Hanken Grotesk (`font-sans`) for UI; Big Shoulders (`display`) for page titles, the logo and one key figure per page.

## Surfaces
- `.glass`: open section, top hairline only. Default for page content.
- `.glass-solid`: boxed surface. Only forms, error/not-found, the mobile tab bar, the More sheet, toasts, avatar.
- `.row`: ruled list line.
- `.segments`: lit-cell mask for progress bars (signature). `--seg` sets cell width.

## Constraints
- `Card` derives its FxText key from its title; do not rename titles.
- Graph cells draw at about 10px, but each button extends 8px on every side through `before:-inset-2`, giving a hit area of about 25px. Don't remove that pseudo-element.

## Interaction
- Tap target: at least 36px (`min-h-9`); extend the hit area, not the visible size.
- Hover: sidebar links go from `ink-2` to white on a `white/[0.07]` surface; ghost buttons step to `#2a2d2e`; text buttons get a `white/5` surface; destructive text buttons go to `red-300`. Primary button goes `neon-400` to `neon-300`. No motion.
- Tap targets: a checkbox's visible box can stay 20px if its `<label>` wrapper is 36px.
- Focus: amber ring, never removed.
- Reduced motion: animations and transitions collapse to ~0.

## States
- Loading: `app/loading.tsx` skeleton (dim segment bar plus placeholder rows).
- Empty: `Empty` component, one plain sentence plus one primary action where the page has one.
- Error and not-found: `.glass-solid` with a `display` heading and a way back.
