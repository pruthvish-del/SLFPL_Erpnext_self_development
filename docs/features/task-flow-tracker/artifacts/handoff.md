# slc_self_dev: Task Flow Tracker (for v1.0.3, or together with v1.0.2)

The team's Excel project tracker ("Canofy_ On_going_Project_Tracker.xlsx") as a tree DocType in
slc_self_dev. Built on top of the same `main` zip (1.0.2-beta) as the finance dashboards handoff.
Copy the files below into `develop` at the same paths. Version numbers in `__init__.py` /
`hooks.py` were left as they are, for you to set at release.

## New files
- `slc_self_dev/slc_self_dev/doctype/task_flow_tracker/__init__.py`
- `slc_self_dev/slc_self_dev/doctype/task_flow_tracker/task_flow_tracker.json`
- `slc_self_dev/slc_self_dev/doctype/task_flow_tracker/task_flow_tracker.py`
- `slc_self_dev/slc_self_dev/doctype/task_flow_tracker/task_flow_tracker.js`
- `slc_self_dev/slc_self_dev/doctype/task_flow_tracker/task_flow_tracker_list.js`
- `slc_self_dev/slc_self_dev/doctype/task_flow_tracker/test_task_flow_tracker.py`
- `slc_self_dev/slc_self_dev/workspace/task_flow/task_flow.json`
- `slc_self_dev/fixtures/number_card.json`
- `slc_self_dev/slc_self_dev/page/task_flow_board/__init__.py`
- `slc_self_dev/slc_self_dev/page/task_flow_board/task_flow_board.json`
- `slc_self_dev/slc_self_dev/page/task_flow_board/task_flow_board.js`
- `slc_self_dev/slc_self_dev/page/task_flow_board/task_flow_board.css`
- `slc_self_dev/slc_self_dev/page/task_flow_board/api.py`
- `docs/features/task-flow-tracker/LOG.md`
- `change_log/v1/v1_0_3.md`

## Changed files
- `slc_self_dev/hooks.py`: two additions only (see `hooks.py.diff`):
  `scheduler_events` daily → `...task_flow_tracker.refresh_days_left`, and a fixtures entry
  `{"dt": "Number Card", "filters": [["name", "like", "TFT %"]]}`.
- `docs/features/INDEX.md`: one row added at the end ("Task Flow Tracker"). The copy here also has
  the two finance-dashboard rows; if those aren't in develop yet, add only the last row.

## What it adds
- Tree DocType **Task Flow Tracker** (module SLC Self Dev, IDs `TFT-.###`, track changes, System
  Manager only). Parent field `parent_task_flow_tracker` + `is_group`.
- `validate()`: parent must be a group and not the record itself; Days Left = Due Date − today,
  0 when no due date or Completed. Daily job keeps Days Left current (no modified bump).
- Field **Redmine Epic** (`redmine_epic`, Data): only the ticket number is stored ("#281" → "281");
  the form shows an "Open Redmine #281" link to https://redmine.canofytech.com/issues/281.
- List view status colours / red overdue Days Left / Redmine link; form filter on the parent picker.
- Workspace **Task Flow** (`/app/task-flow`) with 7 Number Cards (shipped as fixtures, because
  module sync doesn't import number_card folders) and links to the list and tree.
- **Task Flow Board** page (`/app/task-flow-board`, System Manager): key columns only (Status, Owner,
  Due date + days left, Priority; more via "Columns"), inline edits with Undo, filters / search / sort,
  sub-projects collapsed under parents, Edit dialog with every field + update history + "Post an
  update" (saved as a Comment). `api.py` saves through `doc.save()` with a write-permission check and
  a fixed list of editable fields. Workspace has a "Task Flow Board" shortcut.
- No patches. No changes to existing DocTypes.

## Data (not part of the app) — `import_data/`
After `bench migrate` on the target site:
1. Data Import → Task Flow Tracker → **Insert New Records** → `task_flow_tracker_import.csv`
   (22 projects, in Excel order, so the series gives TFT-001…TFT-022 on a site with no TFT records).
2. Data Import → **Update Existing Records** → `parent_links_update.csv` (TFT-014 becomes a group
   with TFT-016/017/018 under it).
3. Data Import → **Update Existing Records** → `redmine_epics_update.csv` (Redmine Epic numbers for
   TFT-007 #110, TFT-008 #207, TFT-011 #164, TFT-018 #238, TFT-022 #281; the rest are still to be matched).
`id_mapping.csv` lists Excel PRJ-xxx → TFT-xxx.

## Checked so far (local, 08/12/2026)
- Fresh site (frappe 15.103.2, erpnext 15.102.0, slcpl_erpnext_app, slc_self_dev): install-app OK;
  DocType, 7 cards, workspace and daily job present.
- `bench --site <site> run-tests --doctype "Task Flow Tracker" --skip-test-records` → 9 tests OK (Days Left, nightly refresh, tree rules, Redmine Epic, and 5 for the board API).
  (`--skip-test-records` is needed: ERPNext's Project Type test records fail on this stack because
  slcpl_erpnext_app makes `custom_project_type_code` mandatory.)
- Import above → 22 records equal to the Excel (one trailing space trimmed), tree and counts right
  (22 / 1 / 12 / 0 / 0 / 3 / 0); list, tree and workspace checked in the browser.
- Redmine Epic added later the same day: `bench migrate` added the column with the 22 records kept;
  form link checked in the browser.
- Task Flow Board clicked through in the browser: inline edit + Undo, Edit dialog save, Post update,
  Columns, tree, filters, remembered view; no script errors; test edits reverted.
- Python compiles, JS passes `node --check`, JSON valid. ruff wasn't run here; please run
  `ruff check` / `ruff format` (tabs used to match the repo).

## Open questions
- Owner: free text (as in the Excel) or link to User?
- Who should edit / only view? (System Manager only for now.)
- Not yet clicked through: red Days Left on an overdue row, card → filtered list, non-admin access.
