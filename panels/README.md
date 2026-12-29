# EMCORE ProcessMaker panels

These are the deployable Panel WebControl files corresponding to the secured APIs:

| Panel | API | Permission module |
|---|---|---|
| `emcore_reminders_panel.html` | `emcore_reminders.php` | `reminders` (read, create, update), `notification_admin` for policy administration |
| `emcore_bale_panel.html` | `emcore_bale.php` | Personal settings for active users |
| `emcore_notification_admin_panel.html` | `emcore_notification_admin.php` | `notification_admin` (read, update) |
| `emcore_companies_panel.html` | `/emcore_api/emcore_companies_api.php` | `companies` |
| `emcore_persons_panel.html` | `/emcore_api/emcore_persons_api.php` | `persons` |
| `emcore_mines_panel.html` | `/emcore_api/emcore_mines.php` | `mines` |
| `emcore_mine_technical_managers_panel.html` | `/emcore_api/emcore_mine_technical_managers.php` | `mine_technical_managers` |
| `emcore_boreholes_panel.html` | `/emcore_api/emcore_boreholes.php` | `boreholes` |
| `emcore_drilling_reports_panel.html` | `/emcore_api/emcore_drilling_reports.php` | `drilling_daily_reports` |
| `emcore_drilling_personnel_panel.html` | `/emcore_api/emcore_drilling_personnel.php` | `drilling_personnel` |
| `emcore_drilling_analytics_panel.html` | `/emcore_api/emcore_drilling_analytics.php` | `drilling_daily_reports` |
| `emcore_visitor_log_panel.html` | `/emcore_api/emcore_visitor_log.php` | `visitor_log` |
| `emcore_trade_documents_panel.html` | `/emcore_api/emcore_trade_documents.php` | `trade_documents` |
| `emcore_procurement_notices_panel.html` | `/emcore_api/emcore_procurement_notices.php` | `procurement_notices` |
| `emcore_procurement_analytics_panel.html` | `/emcore_api/emcore_procurement_analytics.php` | `procurement_notices` |
| `emcore_meeting_minutes_panel.html` | `/emcore_api/emcore_meeting_minutes.php` | `meeting_minutes` |
| `emcore_business_cards_panel.html` | `/emcore_api/emcore_business_cards.php` | `business_cards` |

## Security integration

The mines panel also loads `emcore-ui.css`, `emcore-ui.js`, `mine-history.css`, and `mine-history.js` from `/emcore_assets`. Its per-row history and category manager call `/emcore_api/emcore_mine_history.php` with the existing `mines` permissions. Apply migration `019` and deploy the new API/storage helpers before replacing the panel and mines API. See `docs/MINE_HISTORY_MODULE.md`.

For mine permits, apply `032_emcore_mine_permits.sql` before updating the mines API or panel. Deploy `emcore_mine_permits.php`, the updated `_mine_history_storage.php` and `emcore_mines.php`, and `mine-permits.js` in their corresponding API and assets directories. Publish the panel last. Permit images share the private mine-history root (`EMCORE_MINE_HISTORY_STORAGE_ROOT`) and upload size limit, under a separate `permits/` directory. Reading and previewing use `mines:read`. Uploading also requires `mines:create`. The cadastre code and license number are stored on each permit image.

Mine-history correspondence uses migration `033_emcore_mine_history_letters.sql` and the correspondence settings already used by contracts. Apply the migration first. Deploy `_correspondence.php` before updating the two contract adapters (`_contracts_automation.php`, `_contracts_letters.php`) and the history API (`_mine_history_letters.php`, `emcore_mine_history.php`). Deploy `correspondence-picker.js` and `correspondence-picker.css` with the updated versioned contracts and mine-history assets. Publish both WebControls after the files are in place. See [mine history correspondence](../docs/MINE_HISTORY_MODULE.md).

The business-card panel loads same-origin `emcore_assets/emcore-ui.css`, `emcore-ui.js`, `business-cards.css`, and `business-cards.js`. Deploy these assets before installing the panel. It uses ProcessMaker's existing jQuery, one optional image per record, and a shared modal for authorized Blob image previews. See `docs/BUSINESS_CARDS_DEPLOYMENT.md`.

Each panel:

1. loads data using the module's `list` action;
2. captures the returned `csrf_token`;
3. sends it as `X-CSRF-Token` on later jQuery requests;
4. reads the returned CRUD capability map;
5. hides create, edit, and delete controls the current user cannot use; and
6. escapes database-backed values before inserting them into generated HTML.

The APIs remain the enforcement boundary. Hiding a button is only a user-interface improvement and is not treated as authorization.

## Deployment

For the borehole registry, see [Borehole profiles](../docs/BOREHOLE_PROFILES.md) for migration order, permissions, and read-only legacy comparison.

- Replace the corresponding ProcessMaker WebContent/Panel content with these files.
- Keep panels and APIs on the same origin so the ProcessMaker PHP session cookie is included.
- Do not paste a fixed CSRF token into a panel; tokens are session-specific and are obtained from the API.
- After deployment, force-refresh the Dynaform to avoid an old cached WebControl.
- The meeting-minutes panel additionally loads `/emcore_assets/emcore-ui.css`, `emcore-ui.js`, and `meeting-minutes.js` from the same origin and uses the existing ProcessMaker jQuery runtime. Install these files before the new panel. Existing panels have not been migrated. See `docs/MEETING_MINUTES_DEPLOYMENT.md` and `docs/EMCORE_UI_COMPONENTS_MIGRATION.md`.
