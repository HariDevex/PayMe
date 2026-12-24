# Assets

Central asset directory. Vite serves this folder at `/` (so `images/haridevx_logo.png` is available at `/images/haridevx_logo.png`).

## Expected files

- `images/haridevx_logo.png` — **developer logo** (trimmed/resized from root `haridevx_logo.png`). Used on login, sidebar footer, top bar, About section and installer branding.
- `icons/icon.png` — 512×512 app icon (derive from PayMe mark or supplied brand asset).
- `icons/icon.ico` — Windows icon (multiple sizes).
- `icons/` — Linux icon sizes (16, 32, 48, 64, 128, 256, 512).
- `samples/` — CSV import sample files (products, customers, suppliers).
- `illustrations/` — SVG empty-state and login illustrations.
- `marketplace/` — optional template preview images.

The app falls back to a text wordmark if the logo file is unavailable.
