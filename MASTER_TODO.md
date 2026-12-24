# PayMe — Master TODO & Development Plan

> Status: Planning only. No application code written yet.
> Last updated: 2026-12-24

## 0. Working Agreement

- [ ] Single source of truth for progress: update only this file after each work session.
- [ ] Check off items only after implementation **and** verification.
- [ ] No fake/mock permanent data; no non-functional buttons; no placeholder modules.
- [ ] Never use TypeScript — JavaScript ES6+ and JSX throughout.
- [ ] Money: PostgreSQL `NUMERIC(18,4)` + `decimal.js` on every calculation path. Never JS floats for totals.
- [ ] Core features must work with internet disconnected.
- [x] Use `haridevx_logo.png` as the developer logo (login/about/footer/installer branding as appropriate). Wired via `assets/images/haridevx_logo.png`; remaining: setup page, PDFs/installer branding.

## 1. Confirmed Decisions (Final Spec Supersedes Earlier Drafts)

- [ ] **Stack resolution recorded:** final confirmed spec wins over the earlier TypeScript + SQLite draft.
  - Frontend: React + JavaScript (JSX), Vite, React Router, Zustand, React Hook Form, Zod, TanStack Table, Recharts, Lucide React.
  - Styling: Tailwind CSS + CSS variables. Themes: Dark (default), Light, System.
  - Backend: Node.js + Express local REST API, Zod validation, local session/JWT auth.
  - Database: locally bundled/configured PostgreSQL, migrations, FK constraints, indexes, transactions, NUMERIC money.
  - Desktop: Electron with context isolation, preload bridge, secure IPC; renderer never sees DB credentials or raw FS access.
  - PDF: PDFKit (offline). CSV/Excel: local libs. Thermal: PDF + ESC/POS.
  - Packaging: electron-builder. First release: Windows x64 NSIS (.exe), Linux .deb (Ubuntu/Kali compatible), Linux AppImage.
  - Mobile (Capacitor + SQLite): future phase only, after desktop is stable. Do not claim any platform done until built and tested on it.

- [ ] **Open questions / risks to settle before Phase 1 coding**
  - [ ] Local PostgreSQL strategy: bundle portable PostgreSQL binaries (recommended for true 100% offline install) vs detect/install system PostgreSQL. Decide, document, prototype startup/shutdown/port selection/data dir per user.
  - [ ] Assess .deb/AppImage size and first-run DB initialization UX (create role, database, extensions, health check).
  - [ ] Reference screenshots ZIP is NOT present in the workspace. Obtain the 36 screenshots before UI implementation; do not guess the visual design.
  - [x] `haridevx_logo.png` supplied at repo root; trimmed/resized copy placed at `assets/images/haridevx_logo.png` (451×120) and wired into login, sidebar, topbar, About and setup-branding fallback. Pending: app icon set from logo if desired.
  - [ ] Confirm app identifier, version, and license (spec says MIT, free forever, no registration).
  - [ ] Decide whether invoices are per-company logical records in one DB (multi-tenant by `company_id`) with separate backup files per company. Recommended: one local DB, company-scoped rows + per-company backup/restore.

## 2. Target Repository Structure (Planned)

```
PayMe/
├─ MASTER_TODO.md
├─ README.md
├─ package.json
├─ electron/            # main process, preload, lifecycle, PostgreSQL manager, IPC
│  ├─ main.js
│  ├─ preload.js
│  ├─ db/               # pg pool, migrator, backup/restore, health checks
│  └─ services/         # desktop-only: file dialogs, printing, backup paths
├─ server/              # Express app (started locally by Electron)
│  ├─ app.js
│  ├─ routes/           # REST modules
│  ├─ services/         # business logic + transactions
│  ├─ repositories/     # parameterized SQL
│  ├─ middleware/       # auth, RBAC, validation, error handler, audit
│  └─ shared/           # money, tax, currency, invoice-number helpers
├─ src/                 # React renderer (JSX)
│  ├─ app/              # router, providers, error boundary
│  ├─ components/       # design-system library
│  ├─ layouts/          # AppLayout, Sidebar, Topbar
│  ├─ pages/            # one folder per module
│  ├─ stores/           # Zustand stores
│  ├─ lib/              # api client, formatters, validation schemas
│  └─ styles/
├─ assets/              # logo, icons, illustrations, marketplace images, sample CSVs
├─ migrations/          # numbered SQL migrations up + down
├─ templates/           # built-in PDF templates, thermal layouts
├─ tests/               # unit, integration (DB + API), E2E (Electron/Playwright)
├─ docs/                # architecture, schema, API, user guide, install/build
└─ build/               # electron-builder resources (icons, installer config)
```

## 3. Architecture Plan

- [ ] Electron main boots Express on `127.0.0.1` random free port, generates per-launch auth secret, exposes only whitelisted IPC (e.g. `dialog:choosePath`, `app:getInfo`).
- [ ] Express binds loopback only; renderer talks to it through preload-bridged token or IPC proxy; no DB credentials in renderer.
- [ ] Database service layer owns pool, parameterized queries, transactions; business services compose repository calls inside one transaction per operation.
- [ ] Business logic lives in `server/shared` + `server/services` and is reused by PDF generation so PDF totals match DB totals exactly.
- [ ] Standard API response envelope: `{ ok, data, error: { code, message, details } }`; centralized error handler + request logging.
- [ ] Local auth: username + password (argon2/bcrypt hash), session expiry/timeout, forced first-login password change, offline security question/recovery-code reset.
- [ ] RBAC: admin vs standard role; permissions table for granular restrictions (reports, purchase prices, stock edits, company/PDF settings, backup/restore, all deletes).
- [ ] Audit log middleware records actor, company, action, entity, before/after, timestamp.
- [ ] Migrations runner with version table, checksum, up/down, transactional apply; startup integrity + health check.
- [ ] Backup: `pg_dump` / custom-format per-company data export to chosen local path; restore validates archive + schema version + confirms before replace; auto pre-restore backup.
- [ ] Design tokens as CSS variables + Tailwind theme; tabular numerals; Inter font bundled locally (no internet font fetch).
- [ ] Optional marketplace fetches template manifests only when online; graceful offline message; app fully usable without it.

## 4. Database Schema Plan (PostgreSQL)

All tables include `id`, `company_id` where applicable, `created_at`, `updated_at`, `created_by`; FKs use `ON DELETE RESTRICT` unless noted; money `NUMERIC(18,4)`, tax rates `NUMERIC(7,4)`.

- [ ] `companies` — legal name, trade name, GSTIN/tax IDs, addresses, logo path, currency, financial year start, invoice prefix, signature image, status.
- [ ] `users`, `roles`, `permissions`, `role_permissions`, `user_roles` (or `users.role` + overrides), `user_sessions`, `password_resets` — auth, forced change flag, timeout, recovery config.
- [ ] `company_settings`, `app_preferences` / `settings` — key/value + typed JSON settings per company/user (PDF defaults, letterhead, inventory behavior, tax defaults, theme, language).
- [ ] `tax_configurations` — rates (decimal), CGST/SGST/IGST components, HSN/SAC defaults, reverse charge, tax ID labels.
- [ ] `currencies` — code, name, symbol, decimal places (seed 150+ common currencies offline), `exchange_rate` optional.
- [ ] `customers` — contact, billing address, ship-to address, GSTIN/tax number, DOB/age/gender, opening balance, notes, soft-delete (`deleted_at`), custom fields (`customer_custom_fields` or JSONB).
- [ ] `customers` trash/recovery support. `suppliers` — analogous, supplier balance/payable.
- [ ] `product_categories`, `units`, `products` — type (product/service), SKU unique per company, HSN/SAC, tax config, selling price, purchase price, stock tracked flag, stock qty, low-stock limit, opening stock, active flag.
- [ ] `inventory_movements` — product, direction, qty, reference type/id (invoice, purchase, credit note, adjustment), balance after, reason. Immutable ledger; product stock updated in same transaction.
- [ ] `invoices` — number (unique per company/series), type (invoice/credit note/debit note if shared; else separate), customer, dates (issue/due), currency + exchange rate, status (`draft`, `issued`, `declined`, `cancelled`, `void`, `paid`, `partial`, `unpaid`, `written_off`), place of supply, reverse charge, subtotal, discounts, charges, round-off, tax totals, total, amount_paid, amount_written_off, balance_due, notes (private), terms, template override, deleted_at for trash, source_quotation_id, original_invoice_id for notes.
- [ ] `invoice_items` — invoice, product snapshot fields (name, SKU, HSN, unit), qty, rate, per-line discount type/value/amount, taxable value, tax rate/components, tax amount, line total, sort order.
- [ ] `invoice_charges` (or columns for freight/other + tax treatment), `invoice_discounts` as applicable.
- [ ] `attachments` — polymorphic entity type/id, file path (stored under app data dir), mime, print_on_pdf flag, caption.
- [ ] `private_notes` — entity type/id, body, never rendered in PDF. (Can combine with invoice.notes; keep table if multiple notes needed.)
- [ ] `quotations`, `quotation_items` — same math as invoices; status `draft`, `sent`, `accepted`, `declined`, `cancelled`, `converted`; `converted_invoice_id`, `valid_until`.
- [ ] `payments` — number, customer, date, method (cash/upi/card/bank/cheque/other + reference), amount, currency, notes, type (`payment`, `refund`?), status, receipt PDF on demand.
- [ ] `payment_allocations` — payment, invoice, amount allocated; sum(allocations) = payment.amount enforced in service/transaction; unique safeguards to prevent duplicate over-allocation.
- [ ] `write_offs` — invoice, amount, reason, date, user; separate from payments.
- [ ] `credit_notes`, `credit_note_items` (or invoice-derived), `debit_notes` — linked original invoice/customer/supplier, reason, affects stock on returns, balances and invoice balance_due.
- [ ] `purchase_bills`, `purchase_bill_items`, `supplier_payments`, `supplier_payment_allocations` — stock in, purchase price update, payable tracking.
- [ ] `cash_transactions` / cash exchange ledger — type (inflow/outflow), method (cash/upi/card/bank), category, reference links to payment/purchase/expense, running balance.
- [ ] `expenses` — category, amount, tax, payment method, date, notes, attachment.
- [ ] `invoice_sequences` / `document_sequences` — atomic per-company per-document-type numbering (avoid gaps/duplicates in transactions).
- [ ] `audit_logs` — actor, action, entity, entity_id, metadata JSONB, IP/local flag, timestamp.
- [ ] `backups` — history record: company, path, size, checksum, schema version, created_at.
- [ ] `marketplace_templates` — installed template metadata; downloaded template files; built-in templates bundled in app.
- [ ] Indexes on company/date/status/customer/product/number; full-text or trigram search indexes as needed.
- [ ] DB constraints/triggers where useful (CHECK amounts >= 0, paid <= total unless credit, etc.) plus service-level validation.

## 5. Business Rules Checklist

- [~] Invoice math pipeline defined once (`server/shared/money.js`, 10 unit tests passing): line amount = qty × rate → line discount (% or fixed) → line taxable → line tax (per line percent or fixed) → invoice-level discount distribution (documented, tax-consistent) → charges (+ tax) → round-off → grand total. Tested against PDF totals.
- [ ] Balance due = total − allocated payments − credit notes + debit notes adjustments − write-offs. Never negative; handle overpayment as advance/credit.
- [ ] Payment allocation updates cached invoice paid/status atomically with row locks (`SELECT ... FOR UPDATE`).
- [ ] Bulk settle: allocate one payment across selected invoices of one customer, all-or-nothing.
- [ ] Quotation conversion copies items snapshots, links both records, marks quotation converted, blocks double conversion.
- [ ] Purchase bill: creates stock movements (increase), updates product purchase price (configurable), posts supplier payable; edit/cancel reverses safely.
- [ ] Credit note for return: optional restock via inventory movement, reduces invoice/customer balance, does not delete original invoice.
- [ ] Delete policy: financial records soft-delete only (draft hard-delete allowed); trash restore; admin-only deletes; blocked when dependent payments/allocations exist.
- [ ] GST: intra-state CGST+SGST split vs inter-state IGST from place of supply vs company state; reverse charge flag; GST on charges; rounding per line/total documented.
- [ ] Multi-currency stored per invoice with currency code + formatted amounts in words; base-currency reporting conversion rule defined.
- [ ] Round-off recorded as explicit line so totals reconcile.
- [ ] Amount in words for all supported currencies (Indian numbering for INR; international for others).
- [ ] Overdue = unpaid/partial and due_date < today.

## 6. UI/UX Design System Checklist

- [ ] Tokens (dark values; define light equivalents):
  - bg `#0B1120`, sidebar `#0F172A`, card `#151F32`, elevated `#1E293B`, primary `#3B82F6`, primary-hover `#2563EB`, border `#293548`, text `#F1F5F9`, text-secondary `#94A3B8`, text-muted `#64748B`, success `#22C55E`, warning `#F59E0B`, danger `#EF4444`.
- [ ] Sizes: sidebar 240 / collapsed 68, topbar 60, page padding 24, card padding 18–20, card radius 10, input 38, button 36, table row 44, table header 40, modal 520–680.
- [ ] Typography (Inter bundled): page title 24, section 18, card title 14, body/table 13, labels 12, helper 11, buttons 13, highlights 28. Tabular numerals on money.
- [ ] Reusable components: AppLayout, Sidebar, Topbar, PageHeader, DataTable (TanStack), SearchInput, FilterBar, Pagination, StatCard, StatusBadge, FormField, DatePicker, CurrencyInput, ProductSelector, CustomerSelector, PaymentDialog, ConfirmationDialog, PDFPreview, ToastProvider, EmptyState, LoadingState, plus Button/Input/Select/Modal/Dropdown/Tabs/Card/Tooltip/Skeleton.
- [ ] States: hover, focus-visible, active, disabled, invalid; keyboard nav; ARIA labels; focus trap in modals.
- [ ] Sidebar groups: Dashboard; Invoices, Quotations; Customers, Suppliers; Products & Inventory, Purchase Bills; Payments, Cash Exchange, Credit & Debit Notes; Reports; Settings. Active indicator, collapsible sections, tooltips when collapsed.
- [ ] Theme switcher: Dark / Light / System persisted per user/device.
- [ ] Responsive desktop layouts (min window size defined), compact readable tables.
- [ ] No gradients/oversized headings/decorative clutter; professional accounting aesthetic.
- [ ] Developer logo `haridevx_logo.png` placed in login footer, About, sidebar collapsed/brand area or footer as appropriate; app logo separate from developer logo.

## 7. Phase Plan

### Phase 0 — Discovery & Decisions
- [ ] Obtain 36 reference screenshots ZIP; inspect and catalogue each screen (layout, components, colors, flows) in `docs/ui-reference.md`.
- [x] Obtain `haridevx_logo.png`; copied to `assets/images/haridevx_logo.png` (trimmed + resized). [ ] Generate app icon set.
- [~] Decide PostgreSQL bundling approach + prototype Electron↔Express↔Postgres boot on Linux (Kali/Ubuntu) and Windows.
  - [x] Local PostgreSQL manager implemented (`electron/postgresManager.js`) using detected system binaries; verified PostgreSQL 18 cluster boot + migrations manually on Linux. Bundled portable binaries and Windows testing remain open.
- [~] Write architecture/schema/API/security docs.
  - [x] `docs/architecture.md`, `docs/decisions.md`, `docs/environment.md`, `README.md`.
  - [ ] ERD + `docs/api-spec.md` + `docs/security.md` as modules are added.
- [x] Scaffold repo, linting/formatting, env config, dev scripts, test runner (`npm install`, `npm run build`, `npx eslint .` pass).

### Phase 1 — Foundation
- [~] Electron main/preload with context isolation, secure IPC allowlist, single-instance lock.
  - [x] Implemented (`electron/main.js`, `electron/preload.cjs`, CSP, navigation guards, single-instance lock).
  - [ ] Window state persistence; [ ] launch verified with real Electron binary (npm blocked electron postinstall).
- [~] Local PostgreSQL manager (`electron/postgresManager.js`): auto-detect, initdb, pg_ctl start/stop, createdb `payme`, random free port. Pending: verify through Electron, bundle binaries per platform, version compatibility check, stale pid recovery, tests.
- [x] Express bootstrap on loopback random port (`server/index.js`); renderer API client (`src/lib/api.js`); token kept in localStorage + Bearer header (desktop-hardening later).
- [x] Migration system (advisory lock, checksum, schema_migrations) + `0001_initial_schema.sql` (43 tables) + `0002_seed_reference_data.sql` (20 permissions, 10 units, 155 currencies). Verified on PostgreSQL 18.
- [x] First-run setup wizard UI + API: creates company, admin, Administrator role with all permissions, 5 GST presets, optional recovery question. Verified by integration tests.
- [x] Auth: login, logout, scrypt hashes, session timeout, forced password change, 5-attempt lockout, offline recovery question + reset token. Verified by 15 automated tests.
- [~] RBAC middleware (`requirePermission`, admin bypass, permission resolution with user allow/deny overrides) implemented. Permissions returned on login/me. Pending: UI route/permission guards tested with a standard user.
- [x] Design tokens, Tailwind config, dark/light/system themes, base component library (`Button`, `Field`, `Card`, `Alert`, `Spinner`, `PageHeader`, `ToastProvider`, logo + developer logo fallback), `AppLayout`/`Sidebar`/`Topbar`. Vite production build verified.
- [x] Renderer error boundary, API request logging, toast system, `{ ok, data, error }` envelope, Zod validation error details, DB constraint error mapping.

### Phase 2 — Core Business
- [ ] Company profile & multi-company switcher (company CRUD, settings scoping, per-company sequences/backups).
- [~] Customers module: [x] API CRUD + search/pagination + addresses/DOB/gender/custom fields + soft delete/restore + audit log + RBAC + integration tests. [ ] UI pages, transaction history, CSV import/export, statements.
- [~] Suppliers module: [x] API CRUD + search/pagination + soft delete/restore + audit + RBAC + integration tests. [ ] UI pages, payable tracking, statements, CSV.
- [~] Products & Inventory: [x] API CRUD, SKU uniqueness, categories/units/tax meta, HSN/SAC, selling/purchase price masking, opening stock, stock ledger adjustments, low-stock filter, negative stock guard, delete/restore, audit, RBAC, tests. [ ] UI pages, CSV, purchase-bill driven updates.
- [ ] Invoices: list with filters/status chips/bulk actions/trash, create/edit form with product selector, per-line & invoice discounts, charges, round-off, currency, tax, private notes, attachments/photos, save draft, clone, cancel/void/decline, search.
- [ ] Quotations: CRUD, drafts, statuses, clone, decline/cancel, convert to invoice, quotation PDF.
- [ ] PDF engine (PDFKit): shared calculation input from server, six templates (Classic, Modern, Minimal, Compact, Executive, Grid Classic), A4/A5/A6, portrait/landscape, text size, margins, letterhead spacing, logo, paid/due summary, PAID IN FULL stamp, amounts in words, QR, photos, GST fields, tax ID labels; preview/download/print.
- [ ] Payment QR settings (UPI QR + uploaded image) rendered in PDF.

### Phase 3 — Finance
- [ ] Payments: record full/partial (also from invoice creation), methods, references, payment receipts PDF, allocations, status auto-update, receipts list, delete/reverse with admin rules.
- [ ] Bulk settlement across a customer's invoices.
- [ ] Write-off flow with reason, history, reports.
- [ ] Credit & Debit Notes: create from invoice, product returns with optional restock, balance adjustments, PDF, list, cancel.
- [ ] Purchase bills: create/edit, items, stock in, purchase price update, supplier payments/allocation, payables.
- [ ] Inventory ledger consistency tests across invoice/purchase/credit note/adjustment.
- [ ] GST: tax configs, CGST/SGST/IGST, place of supply, reverse charge, decimal rates, GST on charges, GSTR-1 Excel export in GST Offline Tool layout, GSTR-3B summary.
- [ ] Multi-currency: 150+ currency seed, formatting, amounts in words.
- [ ] Cash Exchange: cash/UPI/card/bank inflows & outflows, search/filters, running balance, links to payments/purchases/expenses, reconciliation view.
- [ ] Thermal receipts: 58mm/80mm layouts via PDF + ESC/POS output path.

### Phase 4 — Management & Reports
- [ ] Reports dashboard with real DB aggregates: Revenue, Collections, Receivables, Written Off, Tax, Purchases, Payables + charts (Recharts).
- [ ] Top customers & products (by revenue and invoice count).
- [ ] Invoice status report (Paid/Unpaid/Partial/Overdue) with filter chips and date ranges.
- [ ] Customer statements (with PDF) and supplier statements.
- [ ] Every report tab: filters/date range + one-click CSV export.
- [ ] Dashboard: all stat cards + revenue/collection charts + recent invoices/payments + top lists, driven by live queries.

### Phase 5 — Advanced Features & Settings
- [ ] Invoice settings, PDF/template settings, letterhead settings, tax settings, currency settings, payment settings, QR settings, inventory settings.
- [ ] User management: create/edit/deactivate, roles & permission matrix, force reset.
- [ ] Languages: English, Hindi, Spanish, French, Chinese, Nepali, Tibetan — i18n framework, localized UI strings, PDF label bundles, number/date formats.
- [ ] App preferences, About page (version, licenses, MIT, developer logo).
- [ ] Backup & restore: per-company backup to chosen path, validation, pre-restore safety backup, history, success/failure toasts, admin-only.
- [ ] Marketplace: browse optional extra templates, install/uninstall, offline graceful state.

### Phase 6 — Testing, Packaging, Docs
- [ ] Unit tests: money/decimal math, discounts, tax splits, round-off, amounts in words, currency formatting, invoice numbering.
- [ ] DB/API integration tests on real PostgreSQL: transactions, rollback on failure, constraints, allocation locks, migration up/down.
- [ ] E2E tests for the 19 acceptance workflows (below).
- [ ] Offline test: disconnect network, run all core flows; verify no external requests (network log audit).
- [ ] Backup/restore round-trip incl. corrupt/incompatible backup rejection.
- [ ] RBAC tests for admin vs standard user restrictions.
- [ ] PDF snapshot/visual checks for all six templates and print dimensions.
- [ ] electron-builder: Windows x64 NSIS `.exe`, Linux `.deb`, Linux AppImage; test install/launch/upgrade/uninstall on target OSes.
- [ ] Docs: README, install, dev run commands, build commands, user guide, backup/recovery, architecture, schema, API.
- [ ] Final acceptance checklist sign-off; mark any untested item explicitly.

## 8. End-to-End Acceptance Workflows (must pass)

- [ ] 1. Create a company.
- [ ] 2. Create a customer.
- [ ] 3. Create a supplier.
- [ ] 4. Create a product.
- [ ] 5. Create an invoice (with tax/discount/charges/round-off).
- [ ] 6. Generate an invoice PDF.
- [ ] 7. Record a partial payment.
- [ ] 8. Record the remaining payment.
- [ ] 9. Verify payment status (Unpaid → Partial → Paid).
- [ ] 10. Create a quotation.
- [ ] 11. Convert quotation into invoice.
- [ ] 12. Create a purchase bill.
- [ ] 13. Verify inventory updates.
- [ ] 14. Generate financial reports.
- [ ] 15. Export CSV files.
- [ ] 16. Create and restore a backup.
- [ ] 17. Verify role-based access.
- [ ] 18. Restart the application and verify data persistence.
- [ ] 19. Disconnect the internet and verify all core features.

## 9. Feature Coverage Checklist (Traceability)

- [ ] 100% offline SQLite/local DB — **note:** final spec mandates PostgreSQL; SQLite remains mobile-only.
- [ ] Invoices, quotations, drafts, conversion, clone, decline, cancel/void.
- [ ] Six PDF templates, sizes, orientation, text size, margins, letterhead.
- [ ] Optional template marketplace (app free).
- [ ] Thermal receipts (PDF + ESC/POS).
- [ ] Line & invoice discounts, charges, round-off.
- [ ] Invoice photos + private notes (never printed).
- [ ] Credit & debit notes.
- [ ] Bulk actions (CSV export, PDFs, trash).
- [ ] Soft delete / trash recovery.
- [ ] Partial/full payments, status chips, bulk settlement, write-off, receipts, payment summary, PAID IN FULL stamp.
- [ ] Multi-currency 150+, amounts in words.
- [ ] GSTIN, HSN/SAC, CGST/SGST/IGST, place of supply, reverse charge, decimal rates, GST on charges, GSTR-1/3B, international tax ID labels.
- [ ] UPI QR + uploaded payment QR.
- [ ] Suppliers, purchase bills, supplier payments, auto stock/price update.
- [ ] Product/inventory management with SKU, units, low-stock, stock checks.
- [ ] Reports dashboard + top customers/products + status report + statements + CSV export.
- [ ] Multiple companies + switcher.
- [ ] Customer ship-to, DOB/age/gender, custom fields.
- [ ] CSV import/export with preview + samples.
- [ ] Backup & restore per company to any local path.
- [ ] Login, session timeout, admin/standard roles, restricted purchase prices/stock/reports, admin-only settings/PDF/backup/deletes, forced password change, forgot-password reset.
- [ ] Languages: EN, HI, ES, FR, ZH, NE, BO.
- [ ] No registration/account/cloud sync; free forever, MIT.
- [~] Developer logo `haridevx_logo.png` in login, sidebar, topbar, About (`DeveloperLogo` component). Pending: setup page, PDFs, installer branding.

## 10. Recovery Prompts (for a fresh AI session)

If this session is closed or the agent loses context, paste **one** of the prompts below into a new session opened in this repository. The new agent must read `MASTER_TODO.md` first and continue from the first unchecked item, not restart.

### 10.1 Master Prompt (full project context — use when starting fresh)

```text
You are the lead full-stack desktop engineer, architect, database engineer and UI/UX designer for PayMe, an offline-first invoicing, accounting, inventory and business management desktop app.

FIRST: read MASTER_TODO.md in the repo root completely. It is the single source of truth for scope, architecture, schema plan, phases, acceptance workflows and progress. Update only that file when tracking progress unless the user asks you to code.

Confirmed stack (do not change without asking):
- Frontend: React + JavaScript ES6+ / JSX (NO TypeScript), Vite, React Router, Zustand, React Hook Form, Zod, TanStack Table, Recharts, Lucide React
- Styling: Tailwind CSS + CSS variables; themes Dark (default), Light, System; Inter bundled locally
- Backend: Node.js + Express local REST API, Zod validation, local auth (hashed passwords, session timeout, forced first-login password change, offline recovery)
- Database: local PostgreSQL (offline, bundled/managed by app), migrations, FK constraints, indexes, transactions, NUMERIC money + decimal.js (never floats)
- Desktop: Electron with context isolation, preload bridge, secure IPC allowlist; renderer never receives DB credentials or unrestricted FS access
- PDF: PDFKit (offline). CSV/Excel local. Thermal receipts PDF + ESC/POS.
- Packaging: electron-builder. First release: Windows x64 .exe, Linux .deb and AppImage. Mobile (Capacitor + SQLite) is future only.

Hard rules:
- 100% offline for all core features; no registration, no cloud, no remote API dependency (marketplace optional online only).
- No fake permanent data, no non-functional buttons, no placeholder modules, no monolithic components.
- Every feature needs real DB integration and tests before being marked complete.
- Use `haridevx_logo.png` as the developer logo wherever branding appears.
- Follow the 36 reference screenshots as the visual source of truth once provided.
- After each phase report: implemented features, files changed, DB changes, tests run, known issues, next phase.
- Do not claim done without testing.

Start by reading MASTER_TODO.md, confirming which Phase/item is next, then execute incrementally. Do not attempt the whole product in one go.
```

### 10.2 Backup / Continuation Prompt (use to resume mid-project)

```text
Resume development of PayMe in this repository. Immediately read MASTER_TODO.md in full:
- Section 1 = locked stack decisions and open risks
- Section 7 = phase plan with checkboxes (source of truth for what is done)
- Section 10.3 = completed work sessions log
- Section 11 = initial setup/init steps and suggestions

Do NOT re-plan or repeat completed work. Identify the first unchecked task in phase order, verify the repo state (git status, package files, migrations, tests), then continue implementing and testing that task. Keep JavaScript/JSX only (no TypeScript), keep core features 100% offline, use NUMERIC + decimal.js for money, and update MASTER_TODO.md checkboxes and the session log when finished. If screenshots or the developer logo are still missing, continue with non-UI or backend foundation work and note the blocker. Report implemented features, files changed, DB changes, tests, known issues, next task.
```

### 10.3 Completed Work Sessions Log

| Session | Date | Summary of work completed | Next task |
|---|---|---|---|
| 1 | 2026-12-24 | Planning only. Created master TODO, chose final stack, documented schema/phase plan, added recovery prompts. No code. | Phase 0 discovery + init |
| 4 | 2026-12-25 | Master-data API: customers, suppliers, products + inventory adjustments, numbering/audit helpers, RBAC guards; 15 new integration tests (30 total passing) | `server/http/guards.js`, `server/shared/docNumber.js`, `server/routes/masterDataRoutes.js`, `tests/integration/masterData.test.js` | none | 30 tests pass | UI pages for master data, invoices, PDFs |
| 3 | 2026-12-25 | Location moved to `/mnt/nvme0n1p6/Developer/PayMe`; developer logo added (`assets/images/haridevx_logo.png`); money/tax engine + 10 tests | `assets/images/haridevx_logo.png`, `server/shared/money.js`, `tests/unit/money.test.js`, docs | none | 14 unit tests pass | Electron binary, screenshots missing | Customers/suppliers/products API+UI |
| 2 | 2026-12-25 | Phase 0/1 foundation: scaffold, migrations+schema+seeds, Express API, auth/session/recovery, RBAC middleware, Electron main/preload/Postgres manager, React theme system + auth/setup/home/settings UI, README/docs, unit+integration tests (15 passing), Vite build + ESLint pass. | Phase 2: customers, suppliers, products (needs screenshots + logo) |

## 11. Initial Setup / Init Checklist & Suggestions

### 11.1 Suggested Init Steps (Phase 0 first actions)
- [x] Confirm Node.js, npm, Git installed; versions recorded in `docs/environment.md`.
- [~] `git init` already done (empty `main`); first commit pending (not made by agent).
- [x] Add `.gitignore`.
- [x] Add `.editorconfig`, ESLint (JS/JSX + react plugin), Prettier config.
- [ ] Create root `package.json` with scripts: `dev`, `dev:renderer`, `dev:server`, `dev:electron`, `build`, `dist:linux`, `dist:win`, `test`, `test:unit`, `test:integration`, `test:e2e`, `migrate`.
- [~] Folder skeleton: `electron/`, `server/`, `src/`, `assets/`, `migrations/`, `tests/`, `docs/` created. `templates/`, `build/` pending.
- [ ] Place `haridevx_logo.png` in `assets/images/` and generate app icon sets. (`assets/README.md` documents expected files; app falls back to text wordmark.)
- [ ] Add sample CSV templates folder `assets/samples/`.
- [~] PostgreSQL + Express boot path prototyped and integration-tested. Electron boot path implemented but not run (electron binary not installed due npm allowScripts).

### 11.2 Architect / Engineer Suggestions
- [ ] **Bundle portable PostgreSQL** with the app per platform (or auto-download at install time only — not at runtime) so first launch works offline; select a free local port and store data under the OS app-data directory; run migrations on startup.
- [ ] Use **one local database with `company_id` scoping** rather than separate databases per company; create per-company backup files (pg_dump filtered or per-company export) for easy restore on any machine.
- [ ] Store **snapshots** of product/customer/company details on invoice/purchase items so historical PDFs never change when master data is edited.
- [ ] Treat **numbering sequences** atomically (`SELECT ... FOR UPDATE`) to prevent duplicate invoice numbers, including under bulk operations.
- [ ] Make **inventory a ledger** (`inventory_movements`) with product stock qty as a transactionally-updated cache; add reconciliation test to verify cache equals ledger sum.
- [ ] Define **tax rounding policy** explicitly (per line vs per tax group) and use it identically in UI, DB and PDF.
- [ ] Enforce **idempotency** on payment recording and bulk operations (prevent double-submit/double allocation).
- [ ] Store **files/attachments** in app-data directory keyed by UUID, DB stores relative path; never trust renderer paths.
- [ ] Security: bind Express to `127.0.0.1` only; per-launch random auth token; argon2id hashing; rate-limited login; session expiry; admin-only IPC routes for file dialogs/backup.
- [ ] Add **pre-restore automatic backup** and schema-version/checksum validation before any restore.
- [ ] Keep **PDF input derived from the same server calculation function** as invoice totals; add snapshot tests comparing PDF numbers to DB numbers.
- [ ] Make **built-in templates bundled** and marketplace templates stored as versioned manifest + template files with signature/checksum verification; app never depends on marketplace.
- [ ] Localize with a lightweight JSON i18n layer; bundle all 7 languages; use locale-aware date/number formatting.
- [ ] Add **DB integrity check** on startup (`pg_isready`, migration version, FK check) and a safe recovery screen if corrupt.
- [ ] Write automated **backup/restore round-trip** and **offline network audit** tests early.
- [ ] Maintain a **Decision Log** in `docs/decisions.md` whenever an ambiguity is resolved.
- [ ] Commit per completed task with clear messages; never commit local DB data or backups.
- [ ] Before UI work, study the 36 screenshots and record a screen-by-screen component inventory in `docs/ui-reference.md`.

### 11.3 Known Missing Inputs (blockers)
- [ ] 36 screenshots archive (not in workspace) — needed before Phase 2 UI fidelity work.
- [x] `haridevx_logo.png` — supplied at repo root; app copy at `assets/images/haridevx_logo.png`. Icon generation still open.

## 12. Session Log

| Date | Phase | Completed | Files changed | DB migrations | Tests run | Known issues | Next |
|---|---|---|---|---|---|---|---|
| 2026-12-24 | Planning | Created master TODO/plan; resolved stack conflict in favor of final confirmed spec; added recovery prompts and init suggestions | `MASTER_TODO.md` | none | none | Screenshots ZIP and `haridevx_logo.png` missing from workspace | Phase 0 discovery + init |
| 2026-12-25 | Phase 0 + 1 (partial) | Scaffold, migrations (43 tables, 155 currencies), Express API + auth, Electron shell + local Postgres manager, design system + auth/setup/home/settings UI, docs, tests | `package.json`, configs, `migrations/*`, `server/**`, `electron/**`, `src/**`, `tests/**`, docs, assets/README | `0001_initial_schema`, `0002_seed_reference_data` applied & verified on PG18 | 15 tests pass (4 unit + 11 integration); `vite build` + `eslint` pass | Electron binary not installed (npm allowScripts), screenshots/logo missing, installers not built | Phase 2 core business modules |
