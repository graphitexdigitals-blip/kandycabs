# Images & Assets

- **Default format is WebP.** Fleet photos, ID/document icons, luggage icons and the login hero are `.webp` in web and both mobile apps. Metro (Expo 51) and browsers load WebP natively.
- **These must stay PNG/JPG:**
  - **Logos** (`logo*.png`, `kc_*`). The invoice PDF embeds PNG via pdf-lib, which can't read WebP.
  - **Expo icon/splash/favicon and Android `mipmap-*`.** Store and native requirements.
  - **`banner-*.jpg`.** Admins reference banners by path (`/images/banner-x.jpg`), and the customer app maps those path strings to bundled assets (`app/index.tsx`), so don't rename or convert them. Same-content duplicate banner names are kept for the same reason.
  - **Driver sample photos** (`assets/images/inspection/*`, `driver-selfie-reference.jpg`, `odometer_sample*.jpg`). Kept as JPEG, recompressed to ≤1280px.
- **Generator inputs.** Assets that only `scripts/*` read (icon masters, monograms, odometer samples) are inputs for the icon and splash generators. Keep them.
- **Image paths in the database.** As of 2026-11-28, `FleetCategory.imageUrl` and the `SystemSetting` rows hold no image paths.
- **Converting new images:**
  ```bash
  node scripts/images/convert-to-webp.js <file-or-dir> [--replace] [--min-kb=10]
  ```
  It skips the protected files listed above. Afterwards, update the `require(...)` and `'/images/...'` references yourself.
