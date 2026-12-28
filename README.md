# EMCORE — Comprehensive Mining BPMS

EMCORE is a ProcessMaker 3.8–integrated operational system for managing mining-company, personnel, mine, contract, document, credential, and expiry data.

ProcessMaker provides authentication, sessions, Dynaforms, and routed workflows. EMCORE adds secured ad-hoc PHP/MySQL modules and Persian RTL Panel WebControls for operational CRUD screens.

## Start here

- [EMCORE notifications and Bale enrolment](docs/notifications/README.md) — approved plan, phase 0/1 verification and installation.

- [Contract management and archive import](docs/CONTRACTS_MODULE.md) — contracts, document versions, follow-up, deadlines, archive reconciliation, and deployment.
- [Mining royalties (حقوق دولتی)](docs/ROYALTIES_MASTER_FA.md) — annual assessments, monthly cadastre snapshots and payment correspondence; integrated acceptance and release remain open.
- [Reusable correspondence browser](docs/CORRESPONDENCE_BROWSER.md) — shared multi-field letter selection with current-user permissions.
- [Mine follow-up history](docs/MINE_HISTORY_MODULE.md) — per-mine categorized records, shared category management, Jalali dates, private attachments, permissions, migration, and deployment.
- [Module and management-capability guide](docs/MODULES_AND_MANAGEMENT_CAPABILITIES.md) — business purpose, database ownership, stored data, management insights, alarms, and visualization maturity for every module.
- [Project architecture, current codebase audit and onboarding guide](docs/PROJECT_ONBOARDING.md#current-audit) — current architecture, module map, development conventions, maintenance priorities and verification boundaries; includes the historical source-pinned onboarding guide.
- [Developer and module authoring guide](docs/DEVELOPER_GUIDE.md) — canonical architecture, security, API/panel contracts, and end-to-end module instructions.
- [Roadmap](docs/ROADMAP.md) — current implementation status and planned phases.
- [Drilling deployment runbook](docs/DRILLING_DEPLOYMENT.md) — migrations, legacy import, ProcessMaker panel installation, acceptance, and rollback.
- [Daily drilling module reference](docs/DRILLING_MODULE.md) — domain model, invariants, API contract, legacy mapping, and import behavior.
- [Visitor log module reference](docs/VISITOR_LOG_MODULE.md) — arrival-only lifecycle, data model, API, panel, and audit behavior.
- [Visitor log deployment runbook](docs/VISITOR_LOG_DEPLOYMENT.md) — Windows migration, API/panel installation, permissions, and acceptance.
- [Trade-document module reference](docs/TRADE_DOCUMENTS_MODULE.md) — PI-led cases, issuer counters, templates, versions, attachments, and security rules.
- [Trade-document deployment runbook](docs/TRADE_DOCUMENTS_DEPLOYMENT.md) — private storage, counter cutover, migration, acceptance, and safe rollback.
- [Tender and auction module reference](docs/PROCUREMENT_NOTICES_MODULE.md) — fields, deadline rules, API, files, and lossless legacy mapping.
- [Tender and auction analytics](docs/PROCUREMENT_ANALYTICS.md) — metric definitions, common filter scope, legacy-report parity, data-quality disclosure, and deployment checks.
- [Tender and auction deployment runbook](docs/PROCUREMENT_NOTICES_DEPLOYMENT.md) — dry-run-first legacy-table backfill, private storage, acceptance, and rollback.
- [Meeting minutes module](docs/MEETING_MINUTES_MODULE.md) — company/year numbering, historical records, participant snapshots, scanned minutes, and optional attachments.
- [Meeting minutes deployment](docs/MEETING_MINUTES_DEPLOYMENT.md) — additive migration, private storage, isolated integration tests, installation, and rollback.
- [Business cards module](docs/BUSINESS_CARDS_MODULE.md) and [deployment](docs/BUSINESS_CARDS_DEPLOYMENT.md) — shared contact archive, lossless 443-record seed, one current image per card, and an authorized image popup.
- [Prepared business-card import](docs/BUSINESS_CARDS_PREPARED_IMPORT.md) — a direct SQL import, consolidated review table, and one portable private folder with 304 original images.
- [Reusable UI components and migration](docs/EMCORE_UI_COMPONENTS_MIGRATION.md) — scoped brand tokens, Jalali datepicker, participant picker, modal, and upload queue; adoption is incremental.
- [Database/domain reference](db_schema.md) — core business tables and module specifications.
- [Mines and expiry addendum](EMCORE_dev_reference_addendum.md) — mine-specific tables and expiry behavior.
- [Panel deployment guide](panels/README.md) — ProcessMaker WebControl files and endpoint mapping.

## Implemented foundation

- ProcessMaker session authentication using `USR_UID`
- Per-user, per-module CRUD authorization
- CSRF protection
- Shared PDO/configuration/error handling
- Transactional before/after audit logging
- Soft-delete and Jalali/Gregorian date conventions
- Secured company, person, mine, and mine-technical-manager modules
- Mine relationship scopes (owned, contractor, personnel-related) and auditable soft-merge lineage
- Daily drilling operations with boreholes, movable rigs, crew, checklist, lossless legacy staging, and secured reports
- Mine permit images and categorized follow-up history linked to existing correspondence
- Contract archive with main/related contracts, statements, document versions, reminders, correspondence and bidirectional contract–tender links
- Mine-based royalties register with annual assessments, monthly cadastre snapshots and payment correspondence; phases 1–4 implemented, integrated acceptance pending
- Arrival-only visitor logging with active-user/manual hosts, live checkout, filtering, and audited corrections
- PI-led export/import cases for EMIDCO and EMIDCO METAL, with atomic numbering, six Word templates, document versions, private attachments, and logged downloads
- Tender and auction tracking with live deadline alerts, optimistic edits, private attachments, and traceable migration from the legacy DynaForm/XCRUD register
- Panel-based procurement decisions, follow-up stages and notifications; no native procurement process installation required
- Read-only tender and auction analytics with shared filters, live deadline health, monthly trends, category drill-down, and explicit migration-quality indicators
- Company/year numbered meeting-minutes archive with historical-number entry, USERS/external participant snapshots, private versioned scans, optional attachments, and reusable corporate UI components
- Shared business-card archive with separate commercial/address countries, repeated contacts and locations, idempotent source import, one current private image, and an accessible in-page preview

For setup, module development, security invariants, deployment order, troubleshooting, and the definition of done, read `docs/DEVELOPER_GUIDE.md` before making changes.
