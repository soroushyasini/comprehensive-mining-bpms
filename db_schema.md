# EMCORE database and API reference

**Mine-history extension:** migration `019_emcore_mine_history.sql` adds `emcore_mine_history_categories`, `emcore_mine_history`, `emcore_mine_history_files`, and `emcore_mine_history_download_log`. Records reference the existing `emcore_mines.id` (`INT UNSIGNED`), categories are shared, and private files use the existing `mines` CRUD permissions. See [the module and deployment contract](docs/MINE_HISTORY_MODULE.md). No baseline tables are recreated.

**Project:** `comprehensive-mining-bpms`

**Runtime:** ProcessMaker 3.8, PHP, MySQL 8.0, Panel WebControls

**Database:** `wf_pishro`

**Last verified against repository code:** 2026-09-26

**Reference version:** 2.0

This document describes the current EMCORE database model, the API-visible
contract, and the legacy data sources that still live beside EMCORE in the
ProcessMaker database. It replaces the original spreadsheet-first design note.

## 1. Sources of truth

When this document and an implementation detail disagree, use this order:

1. `database/migrations/001_*.sql` through `011_*.sql` for migration-backed
   table definitions and constraints.
2. `emcore_api/*.php` for accepted actions, validation, authorization,
   transaction boundaries, and write behavior.
3. The module documents under `docs/` for workflow and deployment behavior.
4. `EMCORE_dev_reference_addendum.md` for the pre-migration core mine and
   technical-manager definitions.
5. This file for the consolidated model and inventory.

The following important core objects are used by the APIs but still have no
complete, version-controlled base migration in this repository:

- `emcore_companies`
- `emcore_persons`
- `emcore_company_persons`
- the original `emcore_mines` and `emcore_mine_technical_managers` tables
- `emcore_memberships`, `emcore_tokens`, `emcore_email_accounts`,
  `emcore_internet_services`, and `emcore_attachments`
- `shamsi_slash_to_gregorian_date()` and the older
  `shamsi_to_gregorian()` function it wraps
- `emcore_expiry_dashboard`

Migration `005` patches an existing `emcore_mines` table; it does not create
the base table. Migration `003` also assumes that mines and persons already
exist. A clean installation therefore requires a baseline migration before the
numbered migrations can be considered self-contained.

## 2. Runtime architecture and invariants

```mermaid
flowchart LR
    PM[ProcessMaker USERS and session] --> API[EMCORE PHP APIs]
    PANEL[Panel WebControls] --> API
    API --> CORE[Core master data]
    API --> OPS[Operational modules]
    API --> AUDIT[emcore_audit_log]
    OPS --> PRIVATE[Private file storage]
    LEGACY[Legacy prc_* tables] -. reviewed import .-> CONTACTS[Future canonical contacts]
```

### 2.1 Identity and authorization

- ProcessMaker `USERS.USR_UID` is the canonical user identity.
- The server restores the ProcessMaker PHP session and reads
  `$_SESSION['USER_LOGGED']`; it never trusts a browser-supplied user ID.
- The user must still exist in `USERS` with `USR_STATUS = 'ACTIVE'`.
- Every EMCORE action requires a row in `emcore_user_permissions` for the
  module and the corresponding create/read/update/delete capability.
- All API endpoints accept POST only. Mutating actions require the EMCORE CSRF
  token. File downloads are authorized reads and do not use the write CSRF
  path.

### 2.2 Audit and transactions

- Implemented writes are transactional and append a before/after event to
  `emcore_audit_log`.
- `request_id` links operations performed during one request.
- Audit payloads are JSON encoded in `LONGTEXT`; the audit API decodes
  `before_data`, `after_data`, and `metadata` before returning a detail row.
- Permission rows are physically removed when all four capabilities are false.
  Business records generally use soft deletion.

### 2.3 Soft deletion and history

- Canonical business tables generally use `deleted_at DATETIME NULL`.
- Normal reads must filter `deleted_at IS NULL`.
- Delete actions update `deleted_at`; they do not erase the business row.
- Child collections that are wholly owned by a parent may be physically
  replaced. Drilling crew and checklist rows are the main example.
- Trade/procurement file metadata is soft-deleted. The corresponding private
  file lifecycle is handled by the storage helper and deployment runbook.

### 2.4 Dates

- Jalali user-facing dates use `VARCHAR(10)` and `YYYY/MM/DD`.
- Dates used for sorting, filtering, deadlines, and alerts also have a
  Gregorian `DATE` column.
- APIs derive Gregorian dates on the server with
  `shamsi_slash_to_gregorian_date()`; callers must not submit a separately
  trusted Gregorian value.
- `STR_TO_DATE()` is not a Jalali conversion and must not be used as one.

### 2.5 Character set and identifiers

- New EMCORE tables use `utf8mb4` with `utf8mb4_unicode_ci`.
- National IDs, registration numbers, phone numbers, postal codes, document
  numbers, and other identifiers are strings, not quantities.
- Legacy contact tables use `utf8mb3`; canonical imports must normalize them to
  `utf8mb4` without changing the raw source record.

## 3. Module and table inventory

| Module/domain | Principal tables | API status |
|---|---|---|
| Authorization | `emcore_modules`, `emcore_user_permissions` | Implemented and migrated |
| Audit | `emcore_audit_log` | Implemented and migrated; read API available |
| Companies | `emcore_companies` | CRUD implemented; base migration missing |
| Persons | `emcore_persons`, read-only role join to `emcore_company_persons` | CRUD implemented; base migration missing |
| Company-person roles | `emcore_company_persons` | Used by persons API; management API/panel pending |
| Mines | `emcore_mines` | CRUD implemented; base DDL is not a numbered migration |
| Mine technical managers | `emcore_mine_technical_managers` | CRUD implemented; base DDL is not a numbered migration |
| Daily drilling | boreholes, rigs, reports, crew, checklist, import staging | Implemented; migration-backed |
| Drilling analytics | queries over drilling tables | Implemented; no aggregate tables |
| Visitor log | `emcore_visits` | Implemented; migration-backed |
| Trade documents | issuer, case, document, version, template, attachment, download log | Implemented; migration-backed |
| Procurement notices | import batch, notice, file, download log, classification masters | Implemented; migration-backed |
| Procurement analytics | queries over procurement tables | Implemented; no aggregate tables |
| Memberships | `emcore_memberships` | Domain described; API/panel pending |
| Tokens | `emcore_tokens` | Domain described; security-sensitive API/panel pending |
| Email accounts | `emcore_email_accounts` | Domain described; security-sensitive API/panel pending |
| Internet services | `emcore_internet_services` | Domain described; API/panel pending |
| General attachments | `emcore_attachments` | Used by legacy/core data; secure general API pending |
| External contacts | `prc_db_phonebook_emidco`, `prc_kart_vizit` | Existing legacy source tables; no EMCORE API |

## 4. Foundation tables

### 4.1 `emcore_modules`

Registry of authorizable modules.

| Column | Type/meaning |
|---|---|
| `module_key` | `VARCHAR(64)` primary key |
| `name_fa`, `name_en` | Display names |
| `sort_order` | Authorization-panel order |
| `is_active` | Whether the module is assignable |
| `created_at`, `updated_at` | Timestamps |

The migrations register these module keys:

`authorization`, `audit_log`, `companies`, `persons`, `company_persons`,
`mines`, `mine_technical_managers`, `memberships`, `tokens`,
`email_accounts`, `internet_services`, `attachments`,
`drilling_daily_reports`, `visitor_log`, `trade_documents`, and
`procurement_notices`.

### 4.2 `emcore_user_permissions`

| Column | Type/meaning |
|---|---|
| `usr_uid` | ProcessMaker `USERS.USR_UID` |
| `module_key` | FK to `emcore_modules.module_key` |
| `can_create`, `can_read`, `can_update`, `can_delete` | Independent capabilities |
| `granted_by` | Granting ProcessMaker user UID |
| `created_at`, `updated_at` | Timestamps |

Primary key: `(usr_uid, module_key)`. The authorization API prevents removal
of `authorization:update` from the last active administrator.

### 4.3 `emcore_audit_log`

Append-only change history created by migration `002`.

| Column group | Columns |
|---|---|
| Identity | `id`, `request_id`, `actor_usr_uid` |
| Classification | `module_key`, `action`, `entity_type`, `entity_id` |
| Payload | `before_data`, `after_data`, `metadata` |
| Request context | `ip_address`, `user_agent`, `created_at` |

Indexes support chronological, actor, entity, and module queries. The API
supports cursor pagination with `before_id`, a maximum page size of 200, and
filters for module, actor, and entity type.

## 5. Core master data

The column lists in this section are the minimum contract observed in the
current APIs and addendum. Because the base DDL is absent, do not infer missing
constraints from this list.

### 5.1 `emcore_companies`

API-observed columns:

| Column | Contract |
|---|---|
| `id` | Positive integer identity |
| `name_fa` | Required, maximum 255 characters |
| `legal_type` | Optional: `private_llc`, `private_joint_stock`, `public_joint_stock`, `cooperative`, `other` |
| `registration_number` | Optional string, maximum 50 |
| `national_id` | Optional string, maximum 50 |
| `phone` | Optional string, maximum 50 |
| `is_active` | Set to `1` on API creation |
| `created_at`, `updated_at`, `deleted_at` | Lifecycle timestamps |

API actions: `list`, `get`, `create`, `update`, `delete`. Delete is soft and
audited. The current update action does not expose `is_active`.

### 5.2 `emcore_persons`

API-observed columns:

| Column | Contract |
|---|---|
| `id` | Positive integer identity |
| `first_name`, `last_name` | Required, maximum 100 each |
| `national_id` | Optional string, maximum 20 |
| `id_number` | Optional birth-certificate/identity number, maximum 30 |
| `father_name` | Optional, maximum 100 |
| `birth_date_fa` | Optional Jalali `YYYY/MM/DD` |
| `birth_place` | Optional, maximum 100 |
| `education_degree` | Optional, maximum 100 |
| `education_field` | Optional, maximum 150 |
| `education_university` | Optional, maximum 150 |
| `phone_mobile`, `phone_secondary` | Optional strings, maximum 30 |
| `address` | Optional, maximum 1000 |
| `notes` | Optional, maximum 5000 |
| `is_active` | Set to `1` on API creation |
| `created_at`, `updated_at`, `deleted_at` | Lifecycle timestamps |

API actions: `list`, `get`, `create`, `update`, `delete`. `list` aggregates
current company names. `get` adds a `roles` array from
`emcore_company_persons`. Delete is soft and audited.

Older documentation mentions `pm_user_id`. The current persons API and the
numbered migrations neither read nor write that column. Treat it as
unconfirmed until the production table is introspected or a baseline migration
defines it.

The source workbook currently contains the full personnel sheet. The old note
that rows 4–28 must be reconstructed from a missing workbook is obsolete. A
future import must still validate missing/ambiguous national IDs, Jalali dates,
and multi-number phone cells before writing canonical records.

### 5.3 `emcore_company_persons`

Observed or reference-defined columns:

| Column | Meaning |
|---|---|
| `id` | Relationship identity |
| `company_id`, `person_id` | Company/person foreign keys |
| `role_type`, `role_title` | Normalized role and source/display title |
| `start_date_fa`, `end_date_fa` | Jalali role dates |
| `end_date_en` | Gregorian mandate deadline for alerts |
| `is_current` | Current relationship flag |
| `share_amount` | Shareholder amount when applicable |
| `created_at`, `updated_at`, `deleted_at` | Lifecycle timestamps |

Known `role_type` values from the design and panel are:

`board_chair`, `board_vice_chair`, `board_member`, `ceo`,
`auditor_primary`, `auditor_alternate`, `shareholder`, and `staff`.

The persons API reads this table, but there is no current relationship CRUD API
or versioned base migration. `end_date_en` is documented in the addendum but is
also missing from the numbered migration chain.

## 6. Mines and technical managers

### 6.1 `emcore_mines`

The base definition is in `EMCORE_dev_reference_addendum.md`; migration `005`
adds/validates relationship and merge fields.

| Column group | Columns |
|---|---|
| Ownership | `company_id`, `relationship_type`, `related_person_id`, `merged_into_id` |
| Identity | `mine_name`, `alias_name`, `mineral_type`, `ore_subtype`, `status` |
| License | `license_number`, `license_date_fa`, `license_validity_fa`, `license_validity_en`, `cadastre_code`, `guarantee_letter_date_fa` |
| Quantities | `proven_reserve_tons`, `probable_reserve_tons`, `annual_extraction_tons`, `cutoff_grade`, `average_grade` |
| Lifecycle | `notes`, `created_at`, `updated_at`, `deleted_at` |

`relationship_type` is one of `owned`, `contractor`, or
`personnel_related`. The API enforces:

- owned/contractor mines require an active company;
- personnel-related mines require an active person;
- dates use Jalali `YYYY/MM/DD`;
- reserve/extraction values are non-negative decimals with two decimal places;
- `license_validity_en` is derived from `license_validity_fa`;
- a mine with an active technical manager, active borehole, or incoming merge
  reference cannot be deleted.

`merged_into_id` preserves soft-merge lineage. Migration `005` contains a
reviewed production-data mapping and must not be generalized as an automatic
name-matching algorithm.

### 6.2 `emcore_mine_technical_managers`

| Column group | Columns |
|---|---|
| Links | `mine_id`, optional `person_id` |
| Snapshot | `full_name`, `phone`, `contact_method` |
| Contract | `contract_date_fa`, `contract_validity_fa`, `contract_validity_en`, `contract_amount`, `payment_schedule`, `is_current` |
| Lifecycle | `notes`, `created_at`, `updated_at`, `deleted_at` |

An existing person may be linked through `person_id`. Otherwise `full_name` is
required and acts as the external contractor snapshot. Contract validity is
converted to Gregorian on each write. API actions are `list`, `get`, `mines`,
`create`, `update`, and `delete`.

## 7. Daily drilling and analytics

### 7.1 Tables

| Table | Purpose and important keys |
|---|---|
| `emcore_boreholes` | Boreholes per mine; unique `(mine_id, borehole_code)`; soft-delete |
| `emcore_drilling_rigs` | Rig registry; unique `serial_number`; soft-delete |
| `emcore_drilling_checklist_items` | Ordered checklist definition keyed by `item_key` |
| `emcore_drilling_reports` | Daily shift report; unique `legacy_id` and `report_number`; FK to borehole and rig |
| `emcore_drilling_report_crew` | Crew rows; optional registered `person_id`, immutable name snapshot, role, worker type, and measured hours |
| `emcore_drilling_report_checklist` | Per-report checklist values keyed by `(report_id, item_key)` |
| `emcore_drilling_legacy_import_rows` | Lossless staging and validation outcome for every legacy source row |

### 7.2 Report contract

`emcore_drilling_reports` stores:

- source lineage: `legacy_id`, `legacy_form_serial`, `legacy_inserted_at`,
  `legacy_source_data`;
- identity/context: `report_number`, `borehole_id`, `rig_id`,
  `report_date_fa`, `report_date_en`, `shift`;
- shift/runtime: `start_time`, `end_time`, `rig_hours`;
- drilling measurements: start/end depth, `drill_amount`, core-box range;
- consumables: water, diesel, oil, supermix, bentonite, soda, cement, and
  `lv_pack`;
- operational state, stop cause/duration, equipment movement, checklist notes,
  operation description, and issues/suggestions;
- actor/lifecycle: `created_by_usr_uid`, timestamps, soft delete, and
  `lock_version`.

Key API invariants:

- `shift`: `DAY` or `NIGHT`;
- `operation_state`: `drilling`, `partially_stopped`, or `no_drilling`;
- end depth cannot be less than start depth;
- no-drilling reports require equal start/end depth;
- partial stops require a cause and a duration greater than 0 and at most 12;
- no-drilling reports require a stop cause;
- `rig_hours` is at most 12 per shift;
- updates use optimistic concurrency through `lock_version`.

Crew `role_key` values are:

`supervisor`, `guard`, `geologist`, `driver`, `head_driller`, `driller`,
`worker`, `assistant_driller`, `additional_worker`, and
`additional_assistant`.

`worker_type` is `registered` when `person_id` is present and `temporary`
otherwise. `worked_hours` is nullable for historical unknown values; new or
edited crew entries require a value greater than 0 and at most 12. Unknown
legacy hours must not be replaced with an assumed 12 hours.

### 7.3 API and analytics

The report API supports `list`, `get`, `lookups`, `create`, `update`, and
`delete`. The analytics API is read-only and supports:

- `dashboard`
- `attendance_lookups`
- `attendance_matrix`
- `progression_lookups`
- `borehole_progression`

Analytics are calculated live from canonical reports and crew rows. No summary
or cache table exists. The attendance model counts at most one presence per
person/mine/date/shift and keeps invalid shifts and missing worked hours visible
as data-quality measures.

## 8. Visitor log

### 8.1 `emcore_visits`

| Column group | Columns |
|---|---|
| Visitor | `visitor_name`, `organization_name`, `purpose`, `notes` |
| Host | optional `host_usr_uid`, required `host_name_snapshot` |
| Time | `visit_date_fa`, `visit_date_en`, `entered_at`, `exited_at` |
| Actor/lifecycle | `created_by_usr_uid`, `updated_by_usr_uid`, timestamps, `deleted_at` |

The host can be an active ProcessMaker user or a manually entered snapshot.
The snapshot is retained even if the user profile later changes. `exited_at`
must be null or greater than/equal to `entered_at`.

API actions: `list`, `get`, `lookups`, `create`, `update`, `checkout`, and
`delete`. `checkout` requires update capability. `inside` and `completed` are
derived states, not stored values. A visit does not create an
`emcore_persons` record.

## 9. Trade-document registry

### 9.1 Tables

| Table | Purpose |
|---|---|
| `emcore_trade_issuers` | Issuer/prefix and independently locked next sequence |
| `emcore_trade_cases` | PI-led case, counterparty, workflow state, managed/legacy origin |
| `emcore_trade_documents` | Exactly one PI, CI, and PL row per case |
| `emcore_trade_document_versions` | Immutable uploaded revisions and hashes |
| `emcore_trade_templates` | Versioned active Word-template slots per issuer/type |
| `emcore_trade_attachments` | Other private case files |
| `emcore_trade_download_log` | Append-only file download evidence |

### 9.2 Numbering and history

- A managed case locks the issuer, reserves the next unused sequence, advances
  the counter, and creates PI/CI/PL rows atomically.
- Managed numbers are unique through generated columns that are populated only
  when `record_origin = 'managed'`.
- Legacy rows may have missing or repeated historical numbers and never advance
  an issuer counter.
- `record_origin`: `managed` or `legacy`.
- `numbering_issue`: `none`, `suspected`, `duplicate`, `missing`, or `unknown`.
- Case direction: `export` or `import`.
- Case status: `open`, `completed`, `cancelled`, or `archived`.
- Document type: `pi`, `ci`, or `pl`.
- Managed document status: `not_started`, `draft`, `under_review`,
  `revision_requested`, `approved`, or `issued`.

CI cannot progress before PI approval/issue, and PL cannot progress before CI
approval/issue. Approval/issue requires at least one active document version.
A managed case can be completed only after all three documents are approved or
issued. Managed cases cannot be changed into archived legacy records.

### 9.3 API and storage

Actions:

`lookups`, `list`, `get`, `download`, `create`, `create_legacy`, `update`,
`set_document_status`, `upload_document`, `upload_attachment`,
`upload_template`, `delete_file`, and `delete`.

Files live outside the web root. Metadata records contain original/stored names,
relative storage path, extension, MIME type, size, and SHA-256. Downloads pass
through the authorized API and create `emcore_trade_download_log` rows.

## 10. Procurement notices and analytics

### 10.1 Tables

| Table | Purpose |
|---|---|
| `emcore_procurement_import_batches` | Dry-run/import counts and JSON summary per source batch |
| `emcore_procurement_notices` | Managed and losslessly imported tender/auction records |
| `emcore_procurement_files` | Managed private files or retained legacy file references |
| `emcore_procurement_download_log` | Authorized download evidence |
| `emcore_procurement_categories` | Stable classification categories |
| `emcore_procurement_subcategories` | Category children |
| `emcore_procurement_products` | Subcategory products |

### 10.2 Notice contract

The notice table retains source text while also storing normalized analytical
fields:

- lineage: `legacy_source_id`, `legacy_import_batch_id`, `record_origin`, and
  `legacy_source_data`;
- identity: type, source, supplier, title, quantity, reference;
- commercial data: `amount_text`, numeric `estimated_amount`, `currency`,
  contracting authority, submission method, delivery term, guarantees;
- dates: registered, documents deadline, and response deadline in both Jalali
  and Gregorian form;
- ownership/classification: responsible unit, category, subcategory, product,
  and drilling area;
- workflow: participation status, interest reason, extension flag;
- actors, timestamps, soft delete, and optimistic `lock_version`.

Enums and canonical values:

- managed `notice_type`: `tender` or `auction`; imported legacy rows may also
  retain `unknown`;
- `submission_method`: `physical`, `online`, or `other`;
- managed `participation_status`: `registered`, `interested`,
  `documents_submitted`, `won`, or `lost`; imported rows may retain `unknown`;
- responsible unit: `بازرگانی`, `حفاری`, `اکتشاف`, `محدوده معدنی`, or
  `استخراج`;
- currency: `تومان`, `ریال`, `دلار`, `یورو`, or `درهم`;
- delivery term: `FOB`, `EXW`, `FAS`, `FCA`, `DDP`, `CFR`, or `FOT`.

Classification is required only for the commercial unit. Drilling area is
retained only for drilling or mining-area responsibility. Interest reason is
retained only for `interested`. A numeric estimated amount requires a canonical
currency. The documents deadline cannot be after the response deadline.

Deadline state is calculated from `response_deadline_en`, `CURDATE()`, and
`alert_lead_days`; it is not stored. Updates require the caller's current
`lock_version` and increment it atomically.

### 10.3 Files and analytics

`emcore_procurement_files.record_origin` is `managed` or `legacy_reference`.
Managed rows require complete private-file metadata and a hash; legacy-reference
rows require the original reference. File roles are `notice_document` and
`final_submission`.

The main API supports `lookups`, `list`, `get`, `download_file`, `create`,
`update`, `upload_file`, `delete_file`, and `delete`. The analytics API exposes
`lookups` and `dashboard` under the same `procurement_notices:read` capability.
It calculates live totals, deadline buckets, data-quality counts, file coverage,
monthly trends, authorities, units, categories, and statuses.

## 11. Planned core domains

These tables are referenced by the original design or production data but do
not yet have a complete secured EMCORE API/panel implementation.

### 11.1 `emcore_memberships`

Company certifications, licenses, chambers, and associations. It should retain
Jalali display dates and a Gregorian expiry date for alerting. The current
repository does not contain its base migration.

### 11.2 `emcore_tokens`

Digital-signature token ownership, type, and expiry. A token may belong to a
company, a person, or both according to the legacy design. PINs/secrets must not
be returned by unrestricted list APIs or stored in documentation. A secrets
policy is required before implementation.

### 11.3 `emcore_email_accounts`

Company/person email ownership and purpose. The source workbook includes
plaintext passwords. Canonical implementation should store a vault reference,
not make the application database a general plaintext-secret store.

### 11.4 `emcore_internet_services`

Domains, hosting, internet, and related renewal deadlines. It needs derived
Gregorian expiry dates and the same alert rules used by other expiring objects.

### 11.5 `emcore_attachments`

The old design proposes a polymorphic attachment table. It is already referenced
by the mine merge migration, but the repository lacks the base DDL and a secure
general upload/download API. New modules use dedicated private file tables
instead; do not expose `file_path` directly to a browser.

## 12. Existing legacy contact sources

The following tables were supplied from a Navicat dump of `wf_pishro` on
2026-09-26. They are actual legacy source structures, not proposed EMCORE tables
and not part of the numbered migration chain.

They contain real names, phone numbers, emails, addresses, and ProcessMaker user
identifiers. This reference intentionally records their structure and observed
data behavior without copying production contact values into source control.

### 12.1 `prc_db_phonebook_emidco`

Purpose: manually maintained organization/contact phonebook. The supplied
snapshot reported `AUTO_INCREMENT = 2166`; that value is a next-ID position,
not a verified live row count.

```sql
CREATE TABLE `prc_db_phonebook_emidco` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(255) CHARACTER SET utf8mb3 COLLATE utf8mb3_general_ci NOT NULL,
  `number` varchar(255) CHARACTER SET utf8mb3 COLLATE utf8mb3_general_ci NULL DEFAULT NULL,
  `dakheli` varchar(255) CHARACTER SET utf8mb3 COLLATE utf8mb3_general_ci NULL DEFAULT NULL,
  `semat` varchar(255) CHARACTER SET utf8mb3 COLLATE utf8mb3_general_ci NULL DEFAULT NULL,
  `contact_person` varchar(255) CHARACTER SET utf8mb3 COLLATE utf8mb3_general_ci NULL DEFAULT NULL,
  `email` varchar(255) CHARACTER SET utf8mb3 COLLATE utf8mb3_general_ci NULL DEFAULT NULL,
  `vahed_zirabt` varchar(255) CHARACTER SET utf8mb3 COLLATE utf8mb3_general_ci NULL DEFAULT NULL,
  `shakhsiyat` varchar(255) CHARACTER SET utf8mb3 COLLATE utf8mb3_general_ci NULL DEFAULT NULL,
  `tozihat` varchar(255) CHARACTER SET utf8mb3 COLLATE utf8mb3_general_ci NULL DEFAULT NULL,
  `USER_LOGGED` varchar(255) CHARACTER SET utf8mb3 COLLATE utf8mb3_general_ci NULL DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `cellphone` varchar(255) CHARACTER SET utf8mb3 COLLATE utf8mb3_general_ci NULL DEFAULT NULL,
  PRIMARY KEY (`id`) USING BTREE
) ENGINE=InnoDB
  CHARACTER SET=utf8mb3
  COLLATE=utf8mb3_general_ci
  ROW_FORMAT=Dynamic;
```

Semantic interpretation:

| Legacy column | Meaning / migration concern |
|---|---|
| `name` | Usually organization/company display name; not reliably a person |
| `number` | Phone number(s), sometimes mobile; may include punctuation |
| `dakheli` | Telephone extension |
| `semat` | Contact job title |
| `contact_person` | Free-text contact name, sometimes blank or honorific-prefixed |
| `email` | Email and/or website text; may contain multiple values |
| `vahed_zirabt` | Relevant internal business unit |
| `shakhsiyat` | Legal/natural personality classification such as `حقوقی` |
| `tozihat` | Short note; limited to 255 characters in this table |
| `USER_LOGGED` | Source ProcessMaker UID as text; no declared FK |
| `created_at` | Source insertion timestamp |
| `cellphone` | Mobile number(s); some rows combine multiple values |

The supplied sample covers IDs 2–13 and demonstrates organization-first rows,
optional contact names, blank strings as well as nulls, landline extensions, and
multiple mobile numbers stored in one field.

### 12.2 `prc_kart_vizit`

Purpose: business-card capture. The supplied snapshot reported
`AUTO_INCREMENT = 214`; that value is not a verified row count.

```sql
CREATE TABLE `prc_kart_vizit` (
  `id` int NOT NULL AUTO_INCREMENT,
  `cellphone` varchar(255) CHARACTER SET utf8mb3 COLLATE utf8mb3_general_ci NULL DEFAULT NULL,
  `contact_person` varchar(255) CHARACTER SET utf8mb3 COLLATE utf8mb3_general_ci NULL DEFAULT NULL,
  `dakheli` varchar(255) CHARACTER SET utf8mb3 COLLATE utf8mb3_general_ci NULL DEFAULT NULL,
  `email` varchar(255) CHARACTER SET utf8mb3 COLLATE utf8mb3_general_ci NULL DEFAULT NULL,
  `name` varchar(255) CHARACTER SET utf8mb3 COLLATE utf8mb3_general_ci NULL DEFAULT NULL,
  `number` varchar(255) CHARACTER SET utf8mb3 COLLATE utf8mb3_general_ci NULL DEFAULT NULL,
  `semat` varchar(255) CHARACTER SET utf8mb3 COLLATE utf8mb3_general_ci NULL DEFAULT NULL,
  `shakhsiyat` varchar(255) CHARACTER SET utf8mb3 COLLATE utf8mb3_general_ci NULL DEFAULT NULL,
  `tozihat` varchar(255) CHARACTER SET utf8mb3 COLLATE utf8mb3_general_ci NULL DEFAULT NULL,
  `vahed_zirabt` varchar(255) CHARACTER SET utf8mb3 COLLATE utf8mb3_general_ci NULL DEFAULT NULL,
  `file` varchar(255) CHARACTER SET utf8mb3 COLLATE utf8mb3_general_ci NULL DEFAULT NULL,
  `file_name` varchar(255) CHARACTER SET utf8mb3 COLLATE utf8mb3_general_ci NULL DEFAULT NULL,
  PRIMARY KEY (`id`) USING BTREE
) ENGINE=InnoDB
  CHARACTER SET=utf8mb3
  COLLATE=utf8mb3_general_ci
  ROW_FORMAT=Dynamic;
```

This table shares ten descriptive columns with the phonebook but has no source
user or timestamp. It adds `file` and `file_name` for business-card artifacts.
The supplied sample covers IDs 1–23.

Observed sample characteristics that an importer must preserve and normalize:

- Persian, Arabic, and Latin digits appear in the same logical fields.
- International `+` signs are sometimes placed at the end of the number.
- Multiple phones are separated by spaces, hyphens, slashes, or underscores.
- `cellphone` can contain a messaging handle rather than a telephone number.
- `email` can contain email addresses, websites, labels, or several values.
- `number` can contain mobile numbers and `cellphone` can contain landlines.
- `tozihat` contains addresses, postal codes, fax numbers, activities, and
  multilingual free text, often with CR/LF characters.
- Organization and person names use spelling variants and honorifics.
- The supplied sample contains at least one apparent duplicate business card
  represented by two source IDs. It must be reviewed, not automatically erased.
- The tables distinguish `NULL` and empty string inconsistently.
- Neither table has update timestamps, soft delete, uniqueness constraints,
  foreign keys, normalized contact points, or audit history.

### 12.3 Relationship to personnel

These legacy rows are not personnel records. Most describe external
organizations and their contacts. Do not insert them directly into
`emcore_persons` or match them to personnel using names alone.

Safe matching signals, in descending order, are reviewed source linkage,
normalized unique email, normalized unique phone, verified national/company
identifier, and finally a human-confirmed name/organization match. A name-only
match must remain a review candidate.

### 12.4 Recommended canonical contact model (not implemented)

| Proposed table | Responsibility |
|---|---|
| `emcore_contact_organizations` | External organization identity, normalized name, aliases, personality/type |
| `emcore_contacts` | External person/contact identity and optional organization membership |
| `emcore_contact_points` | One normalized phone/mobile/email/website/handle per row plus raw value |
| `emcore_contact_assignments` | Relevant internal unit, job title, extension, and validity/history |
| `emcore_contact_source_records` | Immutable `(source_table, source_id)` lineage and raw JSON snapshot |
| `emcore_contact_files` | Private business-card scans and metadata |

Migration principles:

1. Import every source row into a staging/source-lineage record before
   deduplication.
2. Normalize Persian/Arabic digits and whitespace while preserving each raw
   value.
3. Split multi-value contact cells into child contact-point rows.
4. Classify email, website, phone, mobile, fax, extension, and messaging handle
   separately.
5. Generate candidates for human review; do not automatically merge on name.
6. Record canonical merges and source links so the operation is reversible and
   auditable.
7. Store card images outside the web root and expose them only through an
   authorized, logged download endpoint.
8. Keep the legacy tables read-only during validation and cutover.

## 13. API capability matrix

| Endpoint | Module key | Read actions | Create actions | Update actions | Delete actions |
|---|---|---|---|---|---|
| `emcore_authorization_api.php` | `authorization` | `list` | — | `save` | — |
| `emcore_audit_log_api.php` | `audit_log` | `list`, `get` | — | — | — |
| `emcore_companies_api.php` | `companies` | `list`, `get` | `create` | `update` | `delete` |
| `emcore_persons_api.php` | `persons` | `list`, `get` | `create` | `update` | `delete` |
| `emcore_mines.php` | `mines` | `list`, `get`, `companies`, `persons` | `create` | `update` | `delete` |
| `emcore_mine_technical_managers.php` | `mine_technical_managers` | `list`, `get`, `mines` | `create` | `update` | `delete` |
| `emcore_drilling_reports.php` | `drilling_daily_reports` | `list`, `get`, `lookups` | `create` | `update` | `delete` |
| `emcore_drilling_analytics.php` | `drilling_daily_reports` | all five analytics actions | — | — | — |
| `emcore_visitor_log.php` | `visitor_log` | `list`, `get`, `lookups` | `create` | `update`, `checkout` | `delete` |
| `emcore_trade_documents.php` | `trade_documents` | `lookups`, `list`, `get`, `download` | `create`, `create_legacy` | `update`, `set_document_status`, `upload_document`, `upload_attachment`, `upload_template` | `delete_file`, `delete` |
| `emcore_procurement_notices.php` | `procurement_notices` | `lookups`, `list`, `get`, `download_file` | `create` | `update`, `upload_file` | `delete_file`, `delete` |
| `emcore_procurement_analytics.php` | `procurement_notices` | `lookups`, `dashboard` | — | — | — |

All actions use POST. Read-list responses that initialize panels generally
return a CSRF token and the effective capability map. Mutations validate CSRF
after server-side authorization.

## 14. Remaining schema work

Priority database work required to make the repository independently
deployable:

1. Add a baseline migration for the existing core company, person,
   company-person, mine, technical-manager, membership, token, email, internet,
   and general-attachment tables.
2. Version the Jalali conversion wrapper and expiry dashboard view.
3. Introspect production constraints and reconcile them with the API-observed
   minimum schemas before writing the baseline migration.
4. Build an idempotent personnel/company import with explicit review tables for
   ambiguous identifiers and phone/date formats.
5. Create a lossless, dry-run-first contact import for
   `prc_db_phonebook_emidco` and `prc_kart_vizit`.
6. Add secured contact CRUD/search only after the canonical contact model and
   duplicate-review workflow are accepted.
7. Keep secrets out of schema documentation, logs, list endpoints, and source
   control; migrate plaintext credential exports to an approved secret store.

## 15. Naming conventions

| Item | Convention | Example |
|---|---|---|
| Canonical EMCORE tables | `emcore_` + snake case | `emcore_trade_cases` |
| Legacy source tables | Preserve original name; do not treat as canonical | `prc_kart_vizit` |
| Primary keys | Numeric `id`, except natural/compound registries | `emcore_modules.module_key` |
| Foreign keys | Singular target + `_id` | `person_id` |
| ProcessMaker users | `*_usr_uid` and `CHAR(32)` in new tables | `created_by_usr_uid` |
| Jalali display dates | `_fa`, `VARCHAR(10)` | `response_deadline_fa` |
| Gregorian calculation dates | `_en`, `DATE` | `response_deadline_en` |
| Boolean flags | `is_` prefix | `is_active` |
| Soft delete | nullable `deleted_at` | `deleted_at IS NULL` |
| Optimistic concurrency | positive `lock_version` | procurement/drilling reports |
| Raw import evidence | `legacy_source_data` or source-record table | JSON/LONGTEXT snapshot |

## 16. Meeting minutes archive

Migration `013_emcore_meeting_minutes.sql` adds `emcore_meeting_minutes`,
`emcore_minutes_company_codes`, `emcore_minutes_counters`,
`emcore_minutes_participants`, `emcore_minutes_files`, and
`emcore_minutes_download_log`. The existing companies, USERS, module permissions,
and audit tables remain authoritative. Company/year counters issue immutable
`CODE/YYYY/NNNN` numbers in the same transaction as the meeting and audit.
Legacy meetings preserve their original numbers without consuming counters;
unknown metadata stays NULL. Scan presence is derived independently of metadata
completeness. Files are private, soft-deleted, and retain replaced scan versions.
See `docs/MEETING_MINUTES_MODULE.md` for the API and business invariants.

## 17. Business-card archive

Migration `014_emcore_business_cards.sql` adds `emcore_business_cards` and seven
`emcore_business_card_*` tables for countries, contact points, locations, files,
immutable source records, import batches and download history. The module key is
`business_cards`; API `/emcore_api/emcore_business_cards.php` and panel
`panels/emcore_business_cards_panel.html` use the shared security stack.

Each source entry remains a separate card; there are no automatic links to core
companies/persons and no automatic contact merges. Business-country classification
is separate from per-address geography. The generated unique `current_card_id`
allows at most one active image. Replaced originals remain private and cannot be
served by the public API. Initial acceptance counts: 443 cards, 304 images, 139
image-less cards, 295 geolocated cards and 297 coordinate points.

See `docs/BUSINESS_CARDS_MODULE.md` and `docs/BUSINESS_CARDS_DEPLOYMENT.md` for
payloads, source/retry semantics, private storage, isolated tests and native rollout.
