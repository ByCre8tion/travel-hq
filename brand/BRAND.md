# Tripsextant logo: drop in guide

Use this logo in the Travel HQ app and rename the app to Tripsextant. Everything below is matched to the app's existing design, so nothing else in the UI needs to change.

## What the mark means

A lowercase t for trip. The curved crossbar is a sextant's scale, the stem is its arm, and the star above is the star you steer by.

## Matched to the current app

| Thing | Value (already in the app) |
|---|---|
| Background | `--bg` #07080a, panels `--p1` #0e0f12, `--p2` #15161a, `--p3` #1d1f25 |
| Text | `--ink` #f3f2ee |
| Star accent | `--sky` #80b9ff (on light backgrounds `--sky2` #3c78cc) |
| App icon sky | `--sky` #80b9ff, `--sky2` #3c78cc, `--sky3` #223a5c |
| Logo name font | Newsreader, 19px, weight 500 (same as "Travel HQ" today) |
| Mark size and line | 26 x 26 grid, 2px round line (same as the current globe icon) |
| Gap between mark and name | 9px (unchanged) |

The name is set as `Trip<em>sextant</em>`, using the same Newsreader italic the hero headline already uses for emphasis ("in one place.").

## 1. Replace the nav logo

Find `<a class="logo" ...>` in the header and replace its contents with:

```html
<a class="logo" href="#home" aria-label="Tripsextant dashboard">
  <svg viewBox="0 0 26 26" fill="none" aria-hidden="true">
    <path d="M7.5 12.5 A12 12 0 0 0 18.5 12.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
    <path d="M13 10.5 V18.5 Q13 23 17.5 23" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M13 1.5 L14.1 3.9 L16.5 5 L14.1 6.1 L13 8.5 L11.9 6.1 L9.5 5 L11.9 3.9 Z" style="fill: var(--sky, #80b9ff)"/>
  </svg>
  <span>Trip<em>sextant</em></span>
</a>
```

The lines inherit the link's white color. On a light background, set the link's `color` to #0b0c0e and the star to #3c78cc (add `style="--sky: #3c78cc"` on the link).

## 2. Favicon and app icons

Put the files from this folder in the site root and add to `<head>`:

```html
<link rel="icon" href="favicon.svg" type="image/svg+xml">
<link rel="icon" href="png/favicon-32.png" sizes="32x32" type="image/png">
<link rel="apple-touch-icon" href="png/apple-touch-icon.png">
<meta name="theme-color" content="#07080a">
```

For a web app manifest, use `png/icon-192.png` and `png/icon-512.png`.

## 3. Rename the app

Replace "Travel HQ" with "Tripsextant" in the page `<title>`, the logo `aria-label`, and any visible copy.

## Files

| File | Use |
|---|---|
| `logo-mark.svg` | The mark alone, line color follows the text color |
| `favicon.svg` | Browser tab icon, dark tile |
| `app-icon-night.svg` | Main app icon: night sky, glossy 3D t, glowing sky blue star. Square, full bleed (phones round the corners) |
| `app-icon-day.svg` | Alternate app icon matching the hero's day sky |
| `png/` | Rendered PNGs: 1024 and 180 for both icons, 512 and 192 for the manifest, 32 and 16 favicons, apple-touch-icon |

## Rules

- Keep the main logo flat: white lines, sky blue star. Gradients and shadows are only for the app icon.
- Don't put the mark inside a circle or box in the nav.
- Smallest size: 16px (favicon).

## Prompt to paste into your AI builder

> Use the Tripsextant logo from BRAND.md and the files in this folder. Replace the Travel HQ nav logo with the SVG in step 1, set the name as Trip<em>sextant</em> in Newsreader like the current logo, add the favicon and app icon links from step 2, and rename Travel HQ to Tripsextant everywhere. Keep every other color, font and layout exactly as it is.
