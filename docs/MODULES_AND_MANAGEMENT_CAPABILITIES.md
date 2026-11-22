# EMCORE module, data, management-insight, alarm, and visualization guide

- **System:** EMCORE — Comprehensive Mining BPMS
- **Runtime:** ProcessMaker 3.8, PHP, MySQL 8.0, and Persian RTL Panel WebControls
- **Primary database:** `wf_pishro`
**Repository state reviewed:** 2026-09-27

## 1. Purpose of this document

This guide explains, in business language:

- what each EMCORE module is for;
- which database tables and external storage it uses;
- what information is stored;
- which operational capabilities are available;
- which management insights and visualizations are available now; and
- which alarms are implemented, designed, or still missing.

This is a portfolio-level guide. For exact column types, API contracts, validation rules, and deployment instructions, use the technical references linked in [Section 11](#11-source-of-truth-and-related-documents).

## 2. Important meaning of “alarm” in the current system

EMCORE currently has **live, on-screen warnings**, not a general background notification service.

| Alarm type | Current meaning |
|---|---|
| Live deadline state | Calculated when the user loads a list or dashboard, using the current date and stored Gregorian deadline. Procurement notices implement this now. |
| Operational warning | A badge, highlighted row, status message, data-quality warning, storage warning, or concurrency error shown in a panel. Several modules implement these. |
| Unified expiry feed | A designed database view for memberships, tokens, internet services, board mandates, mine licenses, and technical-manager contracts. The design exists, but it is not part of the complete numbered migration/API/panel chain. |
| Proactive notification | Scheduled email, SMS, Teams message, browser notification, or escalation sent without a user opening a panel. No repository implementation was found. |

Therefore, an item marked **visual alarm** below is visible only when the relevant screen or dashboard is opened. It must not be interpreted as an automatic message to management.

## 3. System and data architecture

```mermaid
flowchart LR
    PM[ProcessMaker users and session] --> AUTH[EMCORE authorization]
    PANEL[Persian RTL panels] --> API[Secured PHP APIs]
    AUTH --> API
    API --> CORE[Core master data]
    API --> OPS[Operational modules]
    API --> AUDIT[Append-only audit log]
    OPS --> ANALYTICS[Live analytical queries]
    OPS --> FILES[Private file storage outside web root]
    CORE --> EXPIRY[Designed unified expiry feed]
    OPS --> EXPIRY
```

Core rules that apply across implemented modules:

- ProcessMaker `USERS.USR_UID` is the authoritative user identity.
- Access is assigned per user and per module with independent create, read, update, and delete capabilities.
- Writes require CSRF protection and are normally recorded in `emcore_audit_log` with before/after state.
- Business records normally use soft deletion through `deleted_at`.
- Jalali dates are stored for user display. A server-derived Gregorian date is also stored wherever sorting, filtering, deadline calculation, or expiry alarming is required.
- Drilling and procurement analytics are calculated live from canonical tables. They do not use separate aggregate or cache tables.
- Trade and procurement file contents are stored outside the web root. The database stores metadata, integrity hashes, lineage, and download history.

## 4. Portfolio summary

### Status legend

- **Implemented:** API and operational panel are present in the repository.
- **Implemented analytics:** a dedicated read-only analytical API and dashboard are present.
- **Partial:** data is read or designed, but a full management API/panel or versioned base schema is missing.
- **Planned:** module key or domain exists, but the secured module is not complete.
- **Legacy source:** existing operational data source, not a canonical EMCORE module.

| Module | Primary purpose | Main data store | Current status | Management visibility | Alarm / visualization maturity |
|---|---|---|---|---|---|
| Authorization | Control who can do what | `emcore_modules`, `emcore_user_permissions`, ProcessMaker `USERS` | Implemented | User-by-module CRUD matrix | Operational matrix; no management chart or notification |
| Audit log | Trace changes and accountability | `emcore_audit_log` | Implemented | Filterable event history and before/after detail | Investigative view; no anomaly alerts or charts |
| Companies | Canonical company master | `emcore_companies` | Implemented; base migration missing | Company list and record count | List only; no KPI dashboard or alarms |
| Persons | Canonical people/personnel master | `emcore_persons`, read from `emcore_company_persons` | Implemented; base migration missing | Person count, search, company/role context | List only; no workforce dashboard or alarms |
| Company-person relations | Governance and organizational roles | `emcore_company_persons` | Partial | Roles visible through person detail | Board-mandate expiry is designed; CRUD panel and dashboard pending |
| Mines | Mine, license, reserve, grade, and ownership master | `emcore_mines` | Implemented; base DDL not in numbered migrations | Searchable asset register and status badges | License expiry feed designed; no dedicated management dashboard |
| Mine technical managers | Technical-manager assignment and contract history | `emcore_mine_technical_managers` | Implemented; base DDL not in numbered migrations | Current/history list by mine and contract | Contract expiry feed designed; no proactive alarm |
| Daily drilling | Daily shift production, crew, consumables, stoppage, and checklist | Drilling operational tables | Implemented | Operational reports with validated measurements and history | Full analytical dashboard, quality warnings, and Excel attendance export |
| Visitor log | Arrival, presence, and departure tracking | `emcore_visits` | Implemented | Today, currently inside, checked out, and total KPIs | Live KPI cards and inside highlighting; no overstay alarm or charts |
| Trade documents | PI-led export/import case and document lifecycle | Trade case/document/file tables | Implemented | Case pipeline, PI/CI/PL status, versions, downloads | Status badges and warnings; no management analytics dashboard |
| Procurement notices | Tender and auction register and deadline control | Procurement notice/file/classification tables | Implemented | Search, summaries, deadlines, participation, files, Excel export | Live deadline alarms plus a full analytical dashboard |
| Meeting minutes | Company meeting archive with legacy numbers and signed scans | `emcore_meeting_minutes` plus code/counter/participant/file/download tables | Implemented; native deployment pending | Company/year numbering, archive search, participant snapshots, versioned scans, optional attachments | Shared-filter counts of archived/pending scans and incomplete metadata; no proactive notification |
| Memberships and certifications | Company memberships, licenses, certifications, and expiry | `emcore_memberships` | Planned | None in a secured module yet | Included in designed unified expiry feed |
| Tokens | Digital-signature token ownership and expiry | `emcore_tokens` | Planned; security decision required | None in a secured module yet | Included in designed unified expiry feed |
| Email accounts | Company/person email ownership and purpose | `emcore_email_accounts` | Planned; security decision required | None in a secured module yet | No implemented alarm or visualization |
| Internet services | Domain, hosting, internet, and renewal management | `emcore_internet_services` | Planned | None in a secured module yet | Included in designed unified expiry feed |
| General attachments | Shared attachments for core entities | `emcore_attachments` plus file storage | Planned/partial | None in a secure general panel | No dashboard; secure file lifecycle still required |
| External contacts | Preserve phonebook and business-card source data | `prc_db_phonebook_emidco`, `prc_kart_vizit` | Legacy source | No canonical management screen | No analytics; canonical import and duplicate review are proposed |

## 5. Foundation and governance modules

### 5.1 Authorization

**Purpose**

Controls access to every secured EMCORE module while continuing to use ProcessMaker as the identity provider.

**Database and stored data**

- `emcore_modules`: module key, Persian/English name, display order, active flag, and timestamps.
- `emcore_user_permissions`: ProcessMaker user UID, module key, create/read/update/delete flags, granting user, and timestamps.
- ProcessMaker `USERS`: queried live to confirm that the session user exists and is active; passwords are not copied into EMCORE.

**Operational capabilities**

- Display active users against enabled modules.
- Assign independent create, read, update, and delete rights.
- Atomically save a user/module permission set.
- Prevent removal of update access from the last active authorization administrator.
- Reject anonymous, inactive, or insufficiently authorized users at the API boundary.

**Management insight, alarms, and visualization**

- Current visualization: a permission matrix showing organizational access coverage.
- Useful management questions supported: who can view or change each area, and where privileged access exists.
- Not implemented: privileged-access trend charts, dormant-access alarms, segregation-of-duties conflicts, or scheduled access-review reminders.

### 5.2 Audit log

**Purpose**

Provides traceability for business changes and permission changes.

**Database and stored data**

`emcore_audit_log` stores:

- request ID and actor `USR_UID`;
- module, action, entity type, and entity ID;
- before-state, after-state, and safe metadata as JSON;
- source IP, user agent, and timestamp.

**Operational capabilities**

- Read-only list and detail API.
- Filter by module, actor, and entity type.
- Cursor pagination for chronological review.
- Link related actions through `request_id`.

**Management insight, alarms, and visualization**

- Supports investigations, accountability, change reconstruction, and control reviews.
- Current presentation is a filterable event history rather than a chart-based dashboard.
- Not implemented: unusual-volume alerts, after-hours activity alerts, privileged-change alarms, actor/module trend charts, or audit-retention dashboards.

## 6. Core master-data modules

### 6.1 Companies

**Purpose**

Maintains the canonical company registry used by mines, organizational roles, trade, expiry, and other business areas.

**Database and stored data**

`emcore_companies` stores company name, legal type, registration number, national ID, phone, active state, timestamps, and soft-delete state.

**Operational capabilities**

- List, view, create, update, and soft-delete companies.
- Validate required name and allowlisted legal type.
- Audit all mutations.
- Show a simple record count in the panel.

**Management insight, alarms, and visualization**

- Current: searchable registry and total record count.
- Data can support company-level rollups across mines, licenses, contracts, tenders, and expiring items once a cross-module dashboard is built.
- Not implemented: company completeness scores, duplicate-ID warnings, legal-type charts, active/inactive trends, or consolidated company scorecards.

**Implementation note**

The CRUD API and panel exist, but the repository does not contain a complete numbered base migration for this table. A clean deployment must supply or add the baseline schema.

### 6.2 Persons

**Purpose**

Maintains people and personnel records that can be referenced by companies, mines, technical-manager assignments, and drilling crews.

**Database and stored data**

`emcore_persons` stores:

- first name, last name, national ID, identity number, and father name;
- birth date/place;
- education degree, field, and university;
- primary/secondary phone, address, notes, active state, timestamps, and soft-delete state.

The person detail API also reads organizational roles from `emcore_company_persons`.

**Operational capabilities**

- List, view, create, update, and soft-delete people.
- Search personnel and show associated company names.
- Show role history/current roles in person detail.
- Link registered people into drilling crew or technical-manager records while retaining snapshots where required.

**Management insight, alarms, and visualization**

- Current: searchable personnel list, total count, company context, and role detail.
- Data can support headcount by company, education profile, contact completeness, role coverage, and crew utilization.
- Not implemented: workforce KPIs, demographic/education charts, duplicate national-ID warnings, missing-data alerts, or staffing-gap dashboards.

**Implementation note**

The CRUD API and panel exist, but the repository does not contain a complete numbered base migration for this table.

### 6.3 Company-person relations

**Purpose**

Represents company governance, employment, auditing, shareholder, and other organizational roles without duplicating person records.

**Database and stored data**

`emcore_company_persons` contains company/person links, normalized role type, display/source role title, start and end dates, derived Gregorian mandate end date, current flag, shareholder amount, timestamps, and soft-delete state.

Known role types include board chair, board vice chair, board member, CEO, primary/alternate auditor, shareholder, and staff.

**Operational capabilities**

- The persons API can read and display these relations.
- A complete secured relationship-management API and panel are not present.

**Management insight, alarms, and visualization**

- Intended insight: board and management composition by company, current versus historical roles, vacancies, overlaps, and shareholder context.
- Designed visual alarm: current board mandates can enter the unified expiry feed using `end_date_en`.
- Not implemented: relationship CRUD panel, governance chart, organization chart, vacancy detection, conflict checking, or proactive mandate-expiry notification.

### 6.4 Mines

**Purpose**

Maintains the canonical mine/asset register and connects each mine to a company or related person.

**Database and stored data**

`emcore_mines` stores:

- company/person ownership context and relationship type (`owned`, `contractor`, or `personnel_related`);
- mine name, alias, mineral type, ore subtype, and operational status;
- license number, license date, Jalali/Gregorian license validity, cadastre code, and guarantee-letter date;
- proven/probable reserves, annual extraction, cutoff grade, and average grade;
- merge lineage, notes, timestamps, and soft-delete state.

**Operational capabilities**

- List, view, create, update, and soft-delete mines.
- Search by identity/status and filter through the panel.
- Validate company/person relationship requirements and non-negative quantities.
- Preserve reviewed duplicate-merge lineage using `merged_into_id`.
- Prevent deletion when active technical managers, active boreholes, or incoming merge references exist.

**Management insight, alarms, and visualization**

- Current: searchable asset register with status badges and reserve/extraction fields.
- Designed alarm: license validity enters the unified expiry feed as `mine_license`.
- Data can support reserve by company/mineral, annual extraction capacity, license health, operating-status distribution, and mine-to-contractor views.
- Not implemented: a dedicated mine portfolio dashboard, map/GIS view, reserve charts, production-versus-capacity analysis, or proactive license-expiry notification.

**Implementation note**

The API and panel exist. The base table definition is documented in an addendum rather than a complete numbered baseline migration.

### 6.5 Mine technical managers

**Purpose**

Tracks the current and historical technical manager responsible for each mine, including external contractors.

**Database and stored data**

`emcore_mine_technical_managers` stores mine link, optional person link, name/phone/contact snapshot, contract start and validity dates, derived Gregorian expiry, amount, payment schedule, current flag, notes, timestamps, and soft-delete state.

**Operational capabilities**

- List, view, create, update, and soft-delete assignments.
- Select a mine and optionally link an existing person.
- Preserve external-manager details even when no person master exists.
- Keep old contracts as non-current history rather than deleting them.

**Management insight, alarms, and visualization**

- Current: searchable assignment list, mine context, current/expired-style status badges, and contract detail.
- Designed alarm: current contract validity enters the unified expiry feed as `tm_contract`.
- Data can support mines without a current manager, contracts by renewal month, contract-value exposure, and manager workload across mines.
- Not implemented: coverage KPI cards, contract-cost charts, automatic missing-manager detection, or proactive expiry escalation.

## 7. Operational modules

### 7.1 Daily drilling and drilling analytics

**Purpose**

Captures the authoritative daily/shift drilling record and converts it into production, equipment, stoppage, consumable, crew, attendance, and data-quality insight.

**Database and stored data**

| Table | Data responsibility |
|---|---|
| `emcore_boreholes` | Borehole identity, mine link, code, status, and soft-delete state |
| `emcore_drilling_rigs` | Rig registry, serial number, status, and soft-delete state |
| `emcore_drilling_checklist_items` | Ordered checklist definition |
| `emcore_drilling_reports` | Report identity/date/shift, rig and borehole, depth movement, drilled amount, rig hours, consumables, operational state, stop cause/duration, movement, notes, actor, lineage, and lock version |
| `emcore_drilling_report_crew` | Registered or temporary crew snapshot, role, worker type, and actual worked hours |
| `emcore_drilling_report_checklist` | Per-report checklist responses |
| `emcore_drilling_legacy_import_rows` | Lossless source row, validation outcome, and import lineage |

**Operational capabilities**

- Create, view, update, and soft-delete daily shift reports.
- Validate day/night shift, depth consistency, stoppage rules, rig hours, crew hours, and referenced assets.
- Record workers in standard roles while distinguishing registered and temporary workers.
- Record checklists, consumables, stoppages, issues, and suggestions.
- Use optimistic concurrency (`lock_version`) to prevent silent overwrites.
- Preserve every legacy source row and expose import-validation outcomes.

**Implemented management insights**

- Report count and active days.
- Total drilling, day-shift drilling, night-shift drilling, and unclassified-shift drilling.
- Average drilling per active day.
- First and last report dates, first starting depth, and latest physical end depth.
- Daily drilling and cumulative drilling progression for a selected mine/borehole.
- Borehole and rig performance comparisons.
- Rig productivity: drilling divided by recorded rig hours.
- Water/diesel and other consumption ratios per drilled metre.
- Downtime grouped by stop cause, including stop hours and no-drilling report counts.
- Crew entries, known/unknown actual worked hours, role totals, and person totals.
- Monthly attendance/worked-hours matrix by site, person, date, and day/night shift.
- Excel export of the attendance matrix, with one worksheet per mine when all sites are selected.

**Implemented data visualizations**

- KPI cards.
- Daily stacked day/night drilling chart.
- Cumulative drilling progression chart sharing the same date axis.
- Borehole and rig comparison views.
- Consumable/productivity presentations.
- Stop-cause/downtime presentation.
- Crew/role/person summaries.
- Accessible data tables under charts for numerical checking and printing.
- Monthly attendance matrix and Excel workbook export.

**Implemented visual alarms and quality warnings**

- Invalid or unclassified shifts.
- Negative legacy drilling values.
- Mismatch between reported drilled amount and start/end depth interval.
- Missing calendar days are shown as gaps rather than invented zero-production days.
- Missing crew worked hours remain unknown and are counted; they are never replaced by an assumed 12-hour shift.
- Duplicate crew assignments, reports without crew, and person/shift hours above 12 are surfaced as quality warnings.
- No-drilling and partially stopped states preserve stop causes and stop durations for management review.

**Not implemented**

- Background notification when production falls below target.
- Configurable production targets, SLA thresholds, or escalation recipients.
- Predictive failure/maintenance alarms.
- Cost-per-metre and budget variance, because cost/budget data is not part of this module.

### 7.2 Visitor log

**Purpose**

Tracks visitors from arrival through checkout and provides a live view of who is currently inside the facility.

**Database and stored data**

`emcore_visits` stores visitor name, organization, purpose, notes, optional ProcessMaker host UID, host-name snapshot, Jalali/Gregorian visit date, entry/exit timestamps, creating/updating users, timestamps, and soft-delete state.

**Operational capabilities**

- Record an arrival using an active ProcessMaker user or a manually entered host.
- List, search, filter, view, correct, checkout, and soft-delete visits.
- Derive `inside` and `completed` states from whether an exit time exists.
- Preserve the host snapshot even if the ProcessMaker profile later changes.
- Audit create, update, checkout, and delete activity.

**Implemented management insights and visualization**

- KPI cards for visits today, visitors currently inside, completed/check-out visits, and total matching records.
- Filters for status, host, date range, and search.
- Highlighted rows and badges for people currently inside.

**Alarm maturity**

- Current visual signal: anyone without an exit time appears as currently inside.
- Not implemented: maximum-stay/overstay rules, closing-time alarm, security-desk notification, emergency roll-call dashboard, host no-show tracking, or visitor trend charts.

### 7.3 Trade documents

**Purpose**

Manages PI-led import/export cases and the controlled lifecycle of Proforma Invoice (PI), Commercial Invoice (CI), and Packing List (PL) documents.

**Database and stored data**

| Table | Data responsibility |
|---|---|
| `emcore_trade_issuers` | Issuer/prefix and independently locked next sequence |
| `emcore_trade_cases` | Case direction, counterparty, summary, workflow status, managed/legacy origin, and numbering quality |
| `emcore_trade_documents` | One PI, CI, and PL record per case with status and official metadata |
| `emcore_trade_document_versions` | Immutable uploaded versions, file metadata, and integrity hash |
| `emcore_trade_templates` | Versioned active Word-template slots per issuer/document type |
| `emcore_trade_attachments` | Other private files attached to a case |
| `emcore_trade_download_log` | Authorized download history |

Physical files are kept in private storage outside the web root.

**Operational capabilities**

- Atomically reserve document numbers for new managed cases.
- Preserve legacy cases without changing live issuer counters.
- Enforce PI → CI → PL progression and require a file version before approval/issue.
- Complete a case only when all three documents are approved or issued.
- Upload immutable document versions, general attachments, and versioned templates.
- Download files through an authorized API and record every download.
- Detect and preserve legacy missing/duplicate/suspected numbering conditions.

**Implemented management insights and visualization**

- Total-case and page counters.
- Search/filter by issuer, origin, and case status.
- At-a-glance PI/CI/PL document status badges for each case.
- Case detail showing versions, template availability, attachments, and lifecycle state.
- Numbering-quality warning and private-storage readiness warning.

**Alarm maturity**

- Current visual warnings: storage unavailable, legacy numbering issue, invalid document progression, missing required version, and concurrency/validation errors.
- The workflow prevents invalid progression, which is a control rather than a scheduled alarm.
- Not implemented: overdue document alarms, aging-by-stage KPIs, throughput/cycle-time charts, issuer/counterparty trends, stuck-case escalation, or proactive notifications. The current data model also has no general per-stage due-date field from which an overdue alarm could be calculated.

### 7.4 Procurement notices and procurement analytics

**Purpose**

Replaces the legacy tender/auction register with a normalized, auditable register, live deadline control, private files, classification, participation tracking, and management analytics.

**Database and stored data**

| Table | Data responsibility |
|---|---|
| `emcore_procurement_notices` | Notice identity, type/source/supplier/title/reference, commercial values, dates/deadlines, responsible unit, classification, drilling area, participation state, lineage, actors, soft delete, and lock version |
| `emcore_procurement_files` | Managed private files or preserved legacy file references |
| `emcore_procurement_download_log` | Authorized file-download evidence |
| `emcore_procurement_import_batches` | Dry-run/import counts and JSON summary for each source batch |
| `emcore_procurement_categories` | Stable business categories |
| `emcore_procurement_subcategories` | Category children |
| `emcore_procurement_products` | Products belonging to subcategories |

The notice record stores both source text and normalized analytical fields. Jalali dates are retained for display and Gregorian dates drive filtering and deadline calculations.

**Operational capabilities**

- Create, view, update, search, sort, filter, export, and soft-delete notices.
- Track tender/auction type, authority, responsible unit, participation status, extension flag, estimated amount/currency, deadlines, and classification.
- Enforce documents-deadline-before-response-deadline and context-sensitive fields.
- Calculate deadline state live; never trust the old stored `LEFT_DAYS` value.
- Use optimistic concurrency to prevent silent overwrites.
- Upload/download/delete authorized private files and preserve legacy file references.
- Export the complete filtered result—not only the current page—to a real Excel workbook.
- Import the authoritative legacy table through a lossless, dry-run-first process.

**Implemented live deadline alarm**

For every non-deleted notice, the system calculates:

- `open`: deadline is beyond its configured alert lead time;
- `urgent`: deadline is today or within `alert_lead_days`;
- `expired`: deadline is before today;
- `no_deadline`: no response deadline is stored.

These states are recalculated from `response_deadline_en`, `CURDATE()`, and the notice's `alert_lead_days` whenever data is requested. They are not stale stored labels.

**Implemented management insights**

- Total notices and complete tender/auction/unknown-type split.
- Open, urgent, expired, and no-deadline counts.
- Participation-status distribution: registered, interested, documents submitted, won, lost, and unknown.
- Monthly trend by Jalali registration month, up to the last 24 months containing data.
- Tender/auction distribution by contracting authority.
- Distribution by responsible unit.
- Category distribution and category → subcategory → product drill-down.
- File-coverage count: notices with at least one active file or legacy reference.
- Explicit quality counts for unknown type/status, missing registration date, reversed deadlines, and missing category.

**Implemented data visualizations**

- KPI cards.
- Stacked tender/auction/unknown monthly trend.
- Stacked notice type by contracting authority.
- Responsible-unit, participation-status, category, and deadline-state charts.
- Category hierarchy drill-down.
- Accessible data tables supporting chart interpretation and verification.
- Shared filters applied consistently to all KPIs and charts.

**Alarm and analytics limitations**

- The deadline alarm is visual and query-time only; it does not send notifications.
- No win-rate by value, savings, supplier performance, procurement cycle time, or budget variance is implemented beyond what the current stored fields can support.
- Legacy references count toward file coverage but are not necessarily downloadable until the physical content is migrated to private storage.

### 7.5 Meeting minutes

The office secretary registers a meeting for a company, records its header and
USERS/external participants, and uploads signed scans plus optional attachments.
New numbers are allocated atomically by company and Jalali year; historical
numbers are preserved without consuming the new sequence. Company and participant
names are historical snapshots. Replaced scans remain in download history.

Management can filter by company, date, participant, legacy origin, scan state and
metadata completeness. The summary counts use the same filters as the archive
table. Missing scans and incomplete headers are visible operational exceptions;
an attachment alone does not complete a meeting's scan state. This module has no
approval/signature workflow, action-item tracker or background notifications.
See [Meeting minutes module](MEETING_MINUTES_MODULE.md) and
[Deployment](MEETING_MINUTES_DEPLOYMENT.md).

## 8. Planned and security-sensitive modules

### 8.1 Memberships and certifications

**Purpose**

Intended to manage company memberships, licenses, chambers, associations, and certifications.

**Database and data**

The design references `emcore_memberships`, including company, title, Jalali expiry, derived Gregorian expiry, lifecycle timestamps, and soft-delete state. A complete version-controlled base migration is missing.

**Management/alarm potential**

- Designed to feed the unified expiry dashboard as `membership`.
- Supports expiry backlog, upcoming renewals, renewal workload by company/month, and compliance coverage once implemented.
- No secured API, panel, charts, or proactive notification currently exist.

### 8.2 Digital-signature tokens

**Purpose**

Intended to manage token ownership, type/label, and expiry for companies and/or people.

**Database and data**

The design references `emcore_tokens` with owner links, token label/type, Jalali/Gregorian expiry, lifecycle, and soft deletion. The exact base schema is not versioned in the numbered migration chain.

**Management/alarm potential**

- Designed to feed the unified expiry dashboard as `token`.
- Can support expiring-token exposure by owner and renewal month.
- No secured API, panel, or proactive alarm exists.

**Security constraint**

PINs and other token secrets must not appear in unrestricted list APIs, audit snapshots, browser tables, source control, or documentation. A secrets-storage policy is required before implementation.

### 8.3 Email accounts

**Purpose**

Intended to record company/person email ownership and business purpose.

**Database and data**

The design references `emcore_email_accounts`. Historical source material includes plaintext passwords, but a canonical implementation should store an approved vault reference rather than make the application database a plaintext password store.

**Management/alarm potential**

- Possible future insight: account inventory, ownership gaps, orphan accounts, shared-account risk, and purpose classification.
- No secured API, panel, alarm, or visualization currently exists.

### 8.4 Internet services

**Purpose**

Intended to manage domains, hosting, internet services, related providers, and renewal deadlines.

**Database and data**

The design references `emcore_internet_services`, including company, service name, Jalali expiry, derived Gregorian expiry, lifecycle, and soft deletion. A complete version-controlled base migration is missing.

**Management/alarm potential**

- Designed to feed the unified expiry dashboard as `internet_service`.
- Can support renewal calendar, service count/cost by company/provider, expired services, and single-provider concentration once the relevant fields and UI are finalized.
- No secured API, panel, charts, or proactive notification currently exist.

### 8.5 General attachments

**Purpose**

Intended to provide shared attachments for core records such as mines and technical-manager contracts.

**Database and data**

The older design references `emcore_attachments` with polymorphic entity type/ID, category, and file information. The mine merge migration references the table, but the repository lacks a complete base DDL and secure general upload/download API.

**Management/alarm potential**

- Could support document-completeness indicators, missing mandatory attachment warnings, storage utilization, and retention review.
- No general secure panel, dashboard, or alarm exists.

**Security constraint**

New file handling must use private storage, server-generated names, MIME/extension/size validation, authorized and logged downloads, malware scanning where available, and must never expose a raw server path to the browser.

## 9. Legacy contact sources

### External phonebook and business cards

**Purpose**

The existing tables preserve a manually maintained organization/contact phonebook and captured business-card records. They are source systems, not canonical EMCORE person records.

**Database and stored data**

- `prc_db_phonebook_emidco`: organization/person text, landline, extension, job title, email/website text, relevant unit, personality type, notes, source ProcessMaker UID, timestamp, and mobile values.
- `prc_kart_vizit`: similar contact fields plus legacy file/file-name references for business-card artifacts.

The source contains mixed Persian/Arabic/Latin digits, multi-value cells, ambiguous phone/email fields, name variants, and apparent duplicates.

**Capabilities and limitations**

- No canonical EMCORE CRUD/search API or analytics panel exists.
- The source tables should remain read-only during migration.
- They must not be inserted directly into `emcore_persons` or matched on name alone.
- A proposed canonical model separates organizations, contacts, contact points, assignments, source-lineage records, and private files.
- Future management insight could include contact coverage by unit/organization, duplicate-review workload, data-completeness scoring, and contact-source provenance.

## 10. Cross-module management roadmap

### 10.1 Unified expiry management

A design exists for `emcore_expiry_dashboard`, combining:

- memberships;
- digital-signature tokens;
- internet services;
- current board mandates;
- mine licenses; and
- current mine technical-manager contracts.

The designed status rules are:

| Days left | Status | Suggested visual treatment |
|---:|---|---|
| `< 0` | `expired` | Red |
| `0–30` | `critical` | Orange |
| `31–60` | `warning` | Yellow |
| `> 60` | `valid` | Green |

The view calculates `days_left` live, so no nightly status synchronization is required. However, the repository still needs a complete migration, secured API, panel, and operational rules for stale long-expired records before this should be treated as a production capability.

### 10.2 Recommended management cockpit

The following cockpit can be built without changing the meaning of existing modules:

| Management area | Recommended KPIs | Best source |
|---|---|---|
| Executive attention | Critical expiries, urgent tenders, currently stopped drilling, open trade cases, visitors still inside | Expiry feed, procurement, drilling, trade, visitor log |
| Production | Drilled metres, metres/day, rig productivity, downtime hours, top stop causes, crew-hour coverage | Drilling analytics |
| Commercial pipeline | Open/urgent tenders, participation funnel, won/lost counts, authority/category trend, file coverage | Procurement analytics |
| Trade execution | Open cases by PI/CI/PL stage, stage aging, completed cases, numbering issues, missing versions | Trade documents; due-date/aging definitions still needed |
| Compliance | Expired/critical licenses, contracts, memberships, tokens, services, and mandates | Unified expiry feed after implementation |
| People and governance | Active people, roles by company, board coverage, expiring mandates, crew utilization | Persons, company-person roles, drilling crew |
| Security and control | Permission exposure, change volume, privileged actions, failed access patterns | Authorization and audit; anomaly analytics still needed |
| Front desk and safety | Visitors today, currently inside, long stays, emergency roll call | Visitor log; overstay/emergency features still needed |

### 10.3 Minimum work for real proactive alarming

To turn visual status into reliable proactive alarms, EMCORE needs:

1. a versioned alert-rule model with module, severity, threshold, scope, recipient, channel, and active schedule;
2. a scheduler/worker that evaluates deadlines and operational conditions independently of page views;
3. a notification outbox with idempotency, retry, delivery result, and failure reason;
4. escalation and acknowledgement state so the system knows whether an alert was acted upon;
5. quiet hours, deduplication, and reminder cadence to prevent alarm fatigue;
6. secure recipient/channel configuration without storing messaging credentials in source code;
7. audit events for rule changes, alert creation, delivery, acknowledgement, and closure; and
8. management metrics for open alerts, age, response time, repeated alerts, and delivery failures.

## 11. Source of truth and related documents

When this portfolio guide and an implementation detail disagree, use this order:

1. `database/migrations/*.sql` for migration-backed table definitions and constraints.
2. `emcore_api/*.php` for actions, validation, authorization, transactions, and write behavior.
3. Module documents under `docs/` for domain and deployment behavior.
4. `EMCORE_dev_reference_addendum.md` for pre-migration mine, technical-manager, and expiry-view design.
5. `db_schema.md` for the consolidated technical inventory.

Key references:

- [Database and API reference](../db_schema.md)
- [Developer and module authoring guide](DEVELOPER_GUIDE.md)
- [Daily drilling module](DRILLING_MODULE.md)
- [Drilling analytics](DRILLING_ANALYTICS.md)
- [Visitor log module](VISITOR_LOG_MODULE.md)
- [Trade documents module](TRADE_DOCUMENTS_MODULE.md)
- [Procurement notices module](PROCUREMENT_NOTICES_MODULE.md)
- [Procurement analytics](PROCUREMENT_ANALYTICS.md)
- [Security and feature roadmap](ROADMAP.md)
- [Mines and expiry addendum](../EMCORE_dev_reference_addendum.md)
- [ProcessMaker panel inventory](../panels/README.md)

## 12. Bottom line for management

EMCORE already provides strong operational control and traceability, with particularly mature analytical capability in **drilling** and **procurement**. The **visitor log** provides useful live KPI visibility, while **trade documents**, **mines**, and **technical-manager** modules provide status-driven operational oversight.

The largest management gaps are:

- no general proactive notification engine;
- no production-ready unified expiry dashboard despite a detailed design;
- no dedicated analytics for companies, people, governance roles, mines, technical-manager coverage, trade case aging, authorization, or audit anomalies;
- incomplete baseline migrations for several core/planned tables; and
- geographic analytics for the new business-card archive remain a future step; legacy contact-table migration remains outside its scope.

The most valuable next management feature is a unified cockpit that combines the existing drilling and procurement analytics with expiry, trade-stage, visitor-presence, and governance exceptions—while keeping every KPI traceable to the canonical module data described above.

## 13. Business-card archive (2026-10-06)

The `business_cards` module adds a shared archive for 443 supplied Markdown entries,
including 304 current images and 139 entries without images. It provides independent
read/create/update/delete permissions, text and country/location filters, repeated
contact points and addresses, review status, source provenance, and audit history.
Each record has at most one current image, with an in-page preview and authorized
original download. Import retries preserve user edits. Business country and address
country are separate; existing coordinates and their accuracy are retained for later
geographic reporting. No map, OCR, contact merging, or legacy-table import is included.

See [module contracts](BUSINESS_CARDS_MODULE.md) and
[deployment and acceptance](BUSINESS_CARDS_DEPLOYMENT.md). Local fixture verification
does not replace acceptance of the destination ProcessMaker session and Dynaform.
