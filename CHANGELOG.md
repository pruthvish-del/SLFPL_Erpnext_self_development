# Changelog

All notable changes to `slfl_erp_self_development` are listed here.
Versions follow [Semantic Versioning](https://semver.org/): MAJOR.MINOR.PATCH.
Release flow: feature branch → `develop` → `preprod` → `main`; each release on `main` is tagged `vX.Y.Z`.

## [1.1.1] - 2026-12-11

Fixes found in the pre-release review of the sister app (slc_self_dev), ported before the first
production install.

### Fixed
- **Bulk Milestone Update — file access (security):** the preview and apply calls only parse a
  file the user may read, and need Shipment 3PL write permission up front. Before, any desk
  user could parse another user's private CSV/XLSX by its URL.
- **E-Voucher rejection reason:** a "Reason for rejection: …" comment counts as the reason only
  from a user who rejected the voucher; anyone else's stays an ordinary remark.
- **E-Voucher duplicate on retry:** the create request keeps its lock until it is committed, and a
  retry whose voucher isn't committed yet is refused ("still being saved, try again") instead of
  creating a second voucher.
- **Process Improvement milestones:** a Done milestone can be set back to Pending (its date is
  cleared).

### Upgrade notes
- No migrate patch and no schema change; `bench migrate` as usual.

## [1.1.0] - 2026-12-11

### Changed
- **Task Flow Tracker renamed to Process Improvement Project** (AI-007): DocType
  `Process Improvement Project` (`/app/process-improvement-project`, IDs `PIP-###`),
  page **Process Improvement Board** (`/app/process-improvement-board`), workspace
  **Process Improvement**, count cards `PIP …`. The milestone child table keeps its name.
  A migrate patch removes the old DocType, page, workspace and `TFT …` cards; it stops
  without deleting anything if a site has Task Flow Tracker records.

### Upgrade notes
- Run `bench migrate` after deploying. It creates the Process Improvement DocType, board,
  workspace and `PIP …` cards, then removes the old Task Flow ones.
- If the site has Task Flow Tracker records the migrate stops (nothing is deleted); delete or
  move them and migrate again. Production had none at release time.
- Old links (`/app/task-flow-tracker`, `/app/task-flow-board`, `/app/task-flow`) no longer
  work; use the Process Improvement workspace. Existing bookmarks need updating.

## [1.0.0] - 2026-12-10

First production release of the SLFL self-development app. Supports Frappe / ERPNext v15.

### Added
- **E-Voucher Desk Wizard and mobile page** (AI-002): step-by-step E-Voucher creation
  (company and branch, expense type, claimant, allocation, expenses, approver and review),
  a mobile E-Voucher page with My Vouchers / To Review lists, approver bell notifications,
  profile, and approve/reject from the phone.
- **E-Voucher names and rejection reason** (AI-005): linked IDs shown with their names;
  approvers can give an optional reason when rejecting, shown in the voucher timeline.
- **Task Flow Tracker** (AI-004): project tracker doctype, board and workspace with count cards.
- **E-Voucher self-approval for higher management** (AI-006): new role
  **13D-Evoucher Self Approve**. Only holders may pick themselves as approver and approve or
  reject a voucher they created or claim for; enforced on the Desk form, the Wizard and mobile.

### Fixed
- Declare supported Frappe/ERPNext versions in `pyproject.toml` so Frappe Cloud accepts the app (AI-003).
- Semgrep findings: type hints on whitelisted E-Voucher APIs.
- CI: Python 3.11 for Frappe v15, MariaDB client without SSL, pre-commit formatting.

### Upgrade notes
- Run `bench migrate` after deploying: it creates the 13D-Evoucher Self Approve role and the
  Task Flow Tracker doctypes/workspace, and loads the new E-Voucher validate hook.
- Assign 13D only to the users who may self-approve.
- Do not install `slc_self_dev` on the same site (both ship the same E-Voucher pages).

## [0.1.0-beta]

- Bulk Milestone Update wizard with audit log and navigation (AI-001).
