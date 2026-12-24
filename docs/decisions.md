# Decisions & Open Items

## Decisions

1. **Stack:** Final confirmed spec adopted — React + JS/JSX, Express, local PostgreSQL, Electron, Tailwind, PDFKit, electron-builder. TypeScript and SQLite (desktop) from earlier drafts are not used.
2. **Local PostgreSQL:** App-managed cluster in Electron `userData/database/pgdata` using detected system binaries (`/usr/lib/postgresql/*/bin` on Linux, `C:\Program Files\PostgreSQL\*` on Windows, or bundled `resources/postgres/bin`). `PAYME_DATABASE_URL`/`DATABASE_URL` overrides for development. Trust auth on loopback only.
3. **Single DB, company scoping:** Tables include `company_id`; per-company backup files planned.
4. **Auth:** Opaque random session tokens (SHA-256 stored), not JWT, to allow instant revocation and simple offline operation. Node built-in scrypt avoids native module builds.
5. **Setup:** First-run wizard creates company, admin user, Administrator role with all 20 seeded permissions and five GST tax presets. Setup is locked by advisory lock and blocked after first company exists.
6. **Themes:** CSS variables on `<html data-theme>`, persisted in `localStorage`; dark is default, light + system supported.
7. **HashRouter:** used so the renderer works from `file://` inside packaged Electron while still serving from Vite dev server.

## Risks / Open Items

- **Screenshots ZIP missing** — UI Phase 2 work needs it.
- **haridevx_logo.png missing** — falls back to text wordmark until supplied.
- **Electron binary install** — npm 12 blocked install scripts during scaffold; approve/rebuild before running desktop shell.
- **Bundled PostgreSQL:** current manager relies on a system PostgreSQL install. Production offline installers still need portable PostgreSQL binaries embedded per platform (Windows x64, Linux x64). Verify licensing/size.
- **Electron postinstall/packaging** not yet tested.
