---
feature: Rename Task Flow Tracker to Process Improvement Project
story_key: process-improvement-rename
status: active
started: 2026-12-11
branch: feature/AI-007-process-improvement-rename
---
## Goal
The project tracker is used for process-improvement work, so its name should say so:
Task Flow Tracker becomes Process Improvement Project, in both SLCPL and SLFL apps.

## Log
- 2026-12-11 DECISION: Full rename, not display-only (Akshath). Also renamed: board page
  (Process Improvement Board), workspace (Process Improvement), record IDs TFT-### -> PIP-###,
  count cards TFT … -> PIP …. Kept: child table Task Flow Milestone (internal) and the tfb-
  CSS/JS prefixes. Both apps.
- 2026-12-11 DECISION: No data-moving patch (why: Akshath — no records in production). A small
  post_model_sync patch (patches/remove_task_flow_tracker.py) deletes the old DocType, page,
  workspace and TFT number cards, because migrate leaves pages/workspaces/fixture records
  behind; it stops without deleting anything if Task Flow Tracker records exist.
- 2026-12-11 CHANGE: git mv doctype/task_flow_tracker -> doctype/process_improvement_project,
  page/task_flow_board -> page/process_improvement_board, workspace/task_flow ->
  workspace/process_improvement; text renamed in hooks (scheduler path, fixture filter
  "PIP %"), fixtures/number_card.json, tests, list/form JS; nested-set parent field is now
  parent_process_improvement_project.
- 2026-12-11 CHANGE: the patch also drops the old (empty) tabTask Flow Tracker table, since
  deleting a DocType leaves its table behind. Safe to run more than once.
- 2026-12-11 TEST: prod-copy.local (slc_self_dev) and slfpl.local (SLFL, after a backup
  20261211_112513 and deleting its 3 local TFT test records, OK'd by Akshath): migrate exit 0;
  old DocType, table, page, workspace and TFT cards gone; new DocType, page, workspace, 7 PIP
  cards and the daily job present; Task Flow Milestone kept. Unit tests 11/11 on both. New
  record gets PIP-001; board API and workspace shortcuts work (rolled back). ruff clean; SLFL
  board JS prettier-formatted (v2.7.1, as CI).

- 2026-12-11 COMMIT: 267b6c9 "feat: rename Task Flow Tracker to Process Improvement Project" — branch feature/AI-007-process-improvement-rename — PR pruthvish-del/SLFPL_Erpnext_self_development#14 into develop; CI green (Linter, Server, Dependency Check).

## Open items
- …
