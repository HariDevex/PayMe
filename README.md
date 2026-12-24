# PayMe

Offline-first invoicing, accounting, inventory and business management desktop application.

- **Frontend:** React + JavaScript (JSX), Vite, Tailwind CSS, React Router, Zustand, React Hook Form, Zod
- **Backend:** Node.js, Express, local PostgreSQL (`NUMERIC` + `decimal.js`)
- **Desktop:** Electron (context isolation, sandbox, secure preload bridge)
- **PDF:** PDFKit (planned Phase 2)

> Current status: **Phase 0 + Phase 1 foundation** — first-run setup, local auth, sessions, roles/permissions seed, theme system, app shell and database migrations. Business modules are next. Track progress in [MASTER_TODO.md](./MASTER_TODO.md).

## Prerequisites

- Node.js 20+ (tested on 24)
- npm 10+
- Local PostgreSQL 14+ binaries (`initdb`, `pg_ctl`, `createdb`, `psql`). On Linux they are usually in `/usr/lib/postgresql/<version>/bin`.

The Electron main process starts a private PostgreSQL cluster inside the app data directory on first run and shuts it down on exit.

## Development

```bash
npm install
```

Terminal 1 — start a local PostgreSQL for API development (or provide any PostgreSQL connection):

```bash
# one-time example using the system PostgreSQL binaries
mkdir -p /tmp/payme-pg /tmp/payme-pgsock
initdb -D /tmp/payme-pg -U payme -A trust -E UTF8 --locale=C
pg_ctl -D /tmp/payme-pg -l /tmp/payme-pg/log -o "-p 5432 -h 127.0.0.1 -k /tmp/payme-pgsock" start
createdb -h 127.0.0.1 -p 5432 -U payme payme
export DATABASE_URL="postgresql://payme@127.0.0.1:5432/payme"
npm run migrate
npm run dev:server
```

Terminal 2 — Electron + Vite renderer:

```bash
export PAYME_DATABASE_URL="postgresql://payme@127.0.0.1:5432/payme"
npm run dev
```

Then complete the first-run setup wizard to create the company and administrator.

If Electron's binary was skipped by npm's install-script policy, run:

```bash
npm install-scripts approve electron esbuild
# or: npm rebuild electron
```

## Tests

```bash
npm run test:unit
TEST_DATABASE_URL="postgresql://payme@127.0.0.1:5432/payme_test" npm run test:integration
```

Integration tests **drop and recreate the `public` schema** of `TEST_DATABASE_URL`; never point it at real data.

## Build

```bash
npm run build          # renderer production build -> dist/
npm run dist:linux     # .deb + AppImage
npm run dist:win       # NSIS x64 .exe
```

Platform installers must be built and tested on their target platforms before claiming support.

## Project layout

```
electron/     Electron main process, preload, local PostgreSQL manager
server/       Express local API, auth, database pool, migrations runner
migrations/   SQL migration files
src/          React renderer (JSX)
assets/       Logos, icons, illustrations, CSV samples
tests/        Unit and integration tests
docs/         Architecture notes and decisions
```

## Developer

Developed by **haridevx**. Place `haridevx_logo.png` in `assets/images/` to enable the logo (currently falls back to a text wordmark).

## License

MIT
