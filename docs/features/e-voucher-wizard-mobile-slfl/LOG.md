---
feature: E-Voucher Wizard + Mobile view for SLFL
story_key: e-voucher-wizard-mobile-slfl
status: active        # active | done
started: 2026-12-08
branch: feature/AI-002-e-voucher-wizard-mobile
---
## Goal
Give the SLFL instance the same E-Voucher front end SLCPL has in slc_self_dev — the Desk
E-Voucher Wizard and the mobile E-Voucher page — by porting it into SLFL's self-development app
(slfl_erp_self_development, repo pruthvish-del/SLFPL_Erpnext_self_development).

## Log
- 2026-12-08 DECISION: Port the code into slfl_erp_self_development instead of installing
  slc_self_dev on SLFL (why: Akshath — SLFL has its own self-dev app; rejected: sharing
  slc_self_dev). Source = slc_self_dev local HEAD 1566abb (feature/AI-e-voucher-review-tile-filters:
  wizard, mobile page, review tile filters, display names, address auto-fill, receipt links,
  no-cut-off CSS). Only E-Voucher pieces ported — not Indirect Expense / Weekly GP dashboards,
  not the Import Tracking custom field, not the /frontend → mobile redirect (SLFL never had the PWA).
- 2026-12-08 LOGIC: Backend unchanged and shared: SLFL (slfpl.local) already runs slcpl_erpnext_app
  with E-Voucher, E-Voucher Approver, E-Voucher Expense Detail, the E-Voucher workflow and roles
  13A-Evoucher Create / 13B-Evoucher Approve / 13C. The wizard only calls that controller/workflow,
  exactly as on SLCPL.
- 2026-12-08 DECISION: Keep page names e-voucher-wizard and evoucher_mobile (same URLs as SLCPL:
  /app/e-voucher-wizard, /app/evoucher_mobile). Rename the JS bundle to
  slfl_evoucher_mobile.bundle.js (why: Frappe resolves frappe.require bundles by file name across
  every app on the bench; with slc_self_dev on the same bench, the SLFL page would load
  slc_self_dev's bundle and call slc_self_dev APIs).
- 2026-12-08 DECISION: before_install refuses when slcpl_erpnext_app is missing (provides the
  doctypes) or when slc_self_dev is installed on the same site (both ship the same two Pages).
- 2026-12-08 CHANGE: slfl_erp_self_development/slfl_erp_self_development/e_voucher_{rules,
  notifications,profile_api,dashboard_api}.py; page/e_voucher_wizard (api.py, js, css, json);
  page/evoucher_mobile (js, css, json); public/js/slfl_evoucher_mobile.bundle.js +
  public/js/evoucher_mobile/{common,home,detail,new_voucher,profile}.js. Module paths
  slc_self_dev.slc_self_dev.* → slfl_erp_self_development.slfl_erp_self_development.*, JS namespace
  slfl_erp_self_development.evoucher_mobile, Page module "SLFL ERP Self Development".
  hooks.py: required_apps ["erpnext"], before_install, doc_events E-Voucher on_change →
  notify_on_workflow_change. New install.py. .gitignore: public/dist. ruff fix (import order).
- 2026-12-08 TEST (slfpl.local, bench local): pip -e + apps.txt, bench build --app (bundle 90.9 KB),
  DB backup 20261208_143231, install-app — PASS; both Pages registered, roles System Manager / 13A /
  13B (+ Employee on the wizard) — PASS; Desk getpage returns script + style with no slc_self_dev
  reference — PASS; bundle asset served 200 — PASS.
- 2026-12-08 TEST (slfpl.local, API end to end, temp users/approver/item flag, all rolled back,
  artifacts/ev_e2e_api_test.py): bootstrap, eligible approvers, item config, create + Send for
  Approval (EVCHR-2026-PNV-00001), request-id replay, My Vouchers list + stats, sender blocked from
  reviewing own voucher, profile, approver bell alert, To Review list + stats, can_review, review
  detail, Approve → Approved docstatus 1, timeline, display names — 17/17 PASS. DB unchanged after.
- 2026-12-08 ARTIFACT: API e2e test script — artifacts/ev_e2e_api_test.py
- 2026-12-08 TEST: Akshath tested the Desk wizard and mobile page in the browser on slfpl.local
  (dev server port 8004, `bench --site slfpl.local serve --port 8004`) — PASS.
- 2026-12-08 DECISION: Branch flow develop → (preprod) → main as for slc_self_dev; the repo had
  no develop, so develop is created from main and this work branch is PR'd into develop (why:
  Akshath — "deploy to develop branch, create a new develop branch").
- 2026-12-08 ISSUE: SLFL master data not ready for E-Voucher: 0 E-Voucher Approver records, 0 Items
  with custom_applicable_for_evoucher = 1 (slcpl controller rejects any other item), only one user
  (recon.demo) holds 13A/13B. The business must set these up before go-live.
- 2026-12-08 ISSUE: Replay guard reads the request id with cache.get_value (no expires=True), so a
  repeat inside the same request/process misses; real retries are new HTTP requests and work. Same
  code as slc_self_dev; left as is for parity.

## Open items
- Configure E-Voucher Approvers, item flags and user roles on SLFL.
- Push to GitHub (needs the sakshath-slcpl gh login), create develop, PR into develop.
