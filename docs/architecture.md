# PayMe Architecture (living document)

## Process model

```
Electron main
 ├─ LocalPostgres manager (bundled/system PostgreSQL, data dir under userData/database)
 ├─ Express local API (in-process, 127.0.0.1, random port)
 │   ├─ auth middleware (Bearer session token, hashed in DB)
 │   ├─ routes → services → repositories (parameterized SQL)
 │   └─ migrations runner
 └─ BrowserWindow
     ├─ preload.cjs (contextBridge: payme.getConfig only)
     └─ React renderer (dist in prod, Vite dev server in dev)
```

- Renderer has no Node.js access (`nodeIntegration: false`, `contextIsolation: true`, `sandbox: true`).
- Database credentials never enter the renderer. It only receives the local API base URL through IPC.
- CSP is injected by the main process.
- External navigation is blocked; `http(s)` links open in the system browser.

## Security

- Passwords: scrypt with per-user random salt (64-byte key). Minimum 8 characters.
- Recovery answers: hashed with the same KDF (lowercased/trimmed before hashing).
- Session tokens: 32 random bytes, only SHA-256 hash stored; expiry configurable via `PAYME_SESSION_TIMEOUT_MINUTES` (default 30, minimum 5).
- Login lockout: 5 failed attempts → 15-minute lock; counter resets on success.
- Password change and reset revoke all sessions for the user.
- Roles: admin bypasses permission checks; standard users receive permissions through `role_permissions` plus `user_permissions` allow/deny overrides.
- All SQL uses parameterized queries.

## Data rules

- Money is `NUMERIC(18,4)` in PostgreSQL. JS business logic must use `decimal.js` (phase 2+).
- Every business table carries `company_id` (single local DB, company-scoped rows).
- Financial writes must run through `withTransaction`.
- Soft deletes via `deleted_at` for customers/suppliers/products/invoices/quotations/purchase bills; recovery trash views planned.
- Document numbering will use `document_sequences` with row locks.

## Migrations

- Files: `migrations/NNNN_name.sql`, applied in lexical order in a transaction under advisory lock.
- `schema_migrations` stores version + SHA-256 checksum; editing an applied migration fails startup.
- `schema_migrations` also stores checksum; `getSchemaVersion()` reports the latest version.

## Planned module boundaries

- `server/services/*` — business logic (invoice math, payments, inventory, GST, reports).
- `server/repositories/*` — SQL data access (to be added as modules are built).
- `server/shared/*` — pure calculation helpers shared with PDF generation and tests.
- `src/pages/*` — one feature folder per module, using the shared design system.
