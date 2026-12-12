---
feature: Task Flow Tracker (project tracker, tree) for SLFL
story_key: task-flow-tracker
status: active        # active | done
started: 2026-12-08
branch: feature/AI-004-task-flow-tracker (stacked on feature/AI-005-evoucher-names-reject-reason)
---
## Goal
Same Task Flow Tracker as SLCPL (slc_self_dev) in SLFL's self-dev app: the team's Excel project
tracker as a tree DocType, a Task Flow Board page to keep it up to date, and a Task Flow workspace
with count cards.

## Log
- 2026-12-08 DECISION: Akshath — add the Task Flow Tracker to both SLCPL (slc_self_dev) and SLFL.
  SLFL branch off develop (a94d187). No data import on local sites. Owner free text, access System
  Manager only (as built). Source: handoff zip D:\Downloads_D\slc_self_dev_task_flow_tracker.zip, as
  integrated into slc_self_dev (feature log docs/features/task-flow-tracker there has the design
  decisions: tree DocType, TFT-.### IDs, Redmine Epic, Board page instead of Kanban).
- 2026-12-08 LOGIC: Task Flow Tracker is a NestedSet tree (parent_task_flow_tracker + is_group).
  validate(): parent must be a group and not itself; Redmine Epic keeps only the number; Days Left =
  Due Date − today (0 when no due date or Completed). Daily job refresh_days_left updates open rows
  without bumping modified. Board API: get_board via frappe.get_list (read perms), edits only
  EDITABLE_FIELDS through doc.save() with write check, updates saved as Comments, history from
  Version.
- 2026-12-08 CHANGE: doctype/task_flow_tracker/*, page/task_flow_board/*, workspace/task_flow,
  fixtures/number_card.json (7 cards "TFT …"); module paths slc_self_dev → slfl_erp_self_development,
  module "SLC Self Dev" → "SLFL ERP Self Development". hooks.py: scheduler_events daily
  refresh_days_left; fixtures + Number Card "TFT %". Type hints on the board's whitelisted args
  (semgrep). No links to ERPNext doctypes, so CI's bare Frappe site can run the tests.
- 2026-12-08 TEST (slfpl.local, backup 20261208_171926): bench migrate PASS; DocType (tree), Page,
  Workspace, 7 cards (module SLFL ERP Self Development), daily job registered; getpage OK with no
  slc_self_dev reference. 9 tests run directly with flags.in_test and rollback: 9/9 OK, 0 records
  left. pre-commit --all-files PASS; semgrep: only the 12 existing Bulk Milestone findings; bench
  build PASS. Not clicked through in the browser.

- 2026-12-08 ARTIFACT: Developer handoff notes + full handoff zip (code, import CSVs) —
  artifacts/handoff.md, artifacts/slc_self_dev_task_flow_tracker.zip
- 2026-12-09 DECISION: Project Name is now a one-line Data field (max 140 characters) instead of Small Text. (why: user request; it is a title)
- 2026-12-09 DECISION: Three new statuses, in lifecycle order: Not Started, Requirements Updated, In Progress, Under Testing, Deployed to Production, On Hold, Blocked, Completed.
  - Colours: purple, orange, cyan.
  - Only Completed stops Days Left / Overdue; a deployed project still counts down until it is marked Completed.
  - No new number cards or board tiles were added for the new statuses.
- 2026-12-09 CHANGE: New "Deployment" section with a Deployment Feedback field (Text).
  - Also editable in the board's Edit dialog (added to EDITABLE_FIELDS), and changes show in the update history as "Deployment Feedback updated".
  - Files: task_flow_tracker.json, task_flow_tracker_list.js, task_flow_board.{js,css}, api.py, plus a new test.
- 2026-12-09 TEST: Backups taken first (preprod 20261209_233116, slfpl 20261209_233439), then migrated.
  - Columns are now project_name varchar(140) and deployment_feedback text.
  - Tests 10/10 on preprod.local and slfpl.local; pre-commit clean.
  - The 3 existing slfpl.local records had a trailing line break in Project Name; trimmed without changing their modified time.
- 2026-12-09 DECISION: Owner is now a link to User (enabled System Users in the board), with Owner Name fetched from full_name. % Complete was removed; milestones show progress instead. (why: the user asked for owner as a user link, effort in hours, a milestones table, and no completion %)
  - On the board, Owner shows by name and is changed in the Edit dialog (no inline edit).
  - "Mine" now matches the logged-in user exactly.
  - The owner filter lists names.
- 2026-12-09 CHANGE: Effort fields Estimated Effort (Hours) and Actual Effort (Hours), Float, not negative.
  - Board column "Effort (hours)", off by default, shows actual / estimated, in red when actual is higher.
- 2026-12-09 CHANGE: New child doctype Task Flow Milestone (Milestone, Due Date, Status Pending/In Progress/Done, Completed On, Remarks), as the Milestones table on the project.
  - The board column "Milestones" (on by default) shows "x/y done", a bar and the next open milestone by due date.
  - The Edit dialog lists milestones read-only, with a link to edit them on the full form.
- 2026-12-09 LOGIC: Milestone sync:
  - A Completed On date on a Pending row marks it Done.
  - Done without a date gets today.
  - In Progress (reopened) clears the date.
- 2026-12-09 ISSUE: Frappe v15 skips the Link check when the link has a fetch_from field and the record is missing, so an invalid Owner was being saved. Fixed with an explicit validate_owner in the controller; a test covers it.
- 2026-12-09 CHANGE: The percent_complete DB column is left in place (Frappe doesn't drop columns); it is unused. `bench trim-tables` can remove it later.
- 2026-12-09 TEST: Backups before migrate: preprod 20261209_234839, slfpl 20261209_235237.
  - Tests 11/11 on preprod.local and slfpl.local; pre-commit clean.
  - On slfpl.local the 3 records' free-text owners (TFT-001/002 "Akshath", TFT-003 "Sristi") match no user, so they were cleared and need re-assigning.
- 2026-12-10 CHANGE: Project Description is now a Text Editor field (rich text) on the form and in the board's Edit dialog; the column widened from text to longtext. Its changes show in the update history as "Project Description updated". The existing plain-text values needed no conversion. Migrated on preprod.local and slfpl.local; tests 11/11 on both.
- 2026-12-10 COMMIT: 32b9a20 feat: Task Flow Tracker — branch feature/AI-004-task-flow-tracker (stacked on AI-005) — PR pruthvish-del/SLFPL_Erpnext_self_development#7 into develop (merge #6 first).

- 2026-12-12 DECISION: Milestones table must never block saving a project (Akshath: "Mile Stones Table
  should not be mandatory"). Cause: the table itself was never required, but the child's Milestone
  name was (reqd), and Frappe doesn't drop an empty grid row, so an accidental blank row (Status
  defaults to Pending) blocked the save. Fix: Milestone name not required; the server drops empty
  rows; a row with details (dates, remarks, In Progress/Done) but no name is refused with
  "Milestones row N: give the milestone a name, or clear the row." (rejected: keep reqd — that is
  the block; accept unnamed rows — the board and history show milestones by name).
- 2026-12-12 CHANGE: task_flow_milestone.json (milestone not reqd, modified bumped);
  process_improvement_project.py clean_milestones() before update_milestones(); new test
  test_milestones_optional. Applied to the site with reload_doc.
- 2026-12-12 TEST: slfpl.local: Process Improvement unit tests 12/12 OK (new test: no milestones;
  blank rows dropped and named row kept with idx 1; unnamed row with a due date refused). ruff
  clean. Not browser-tested.

## Open items
- [ ] Browser click-through (board edits, card → list, overdue colour, non-admin access).
- [ ] Owner as text vs User link; who edits vs views (System Manager only now).
- [ ] Import the 22 projects on the real site if wanted (CSV files in the handoff zip).
