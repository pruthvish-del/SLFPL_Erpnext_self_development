---
feature: E-Voucher Wizard + Mobile view for SLFL
story_key: e-voucher-wizard-mobile-slfl
status: done        # active | done
done: 2026-12-08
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
- 2026-12-08 COMMIT: 75eadd9 "feat: E-Voucher Desk Wizard and mobile page for SLFL" on
  feature/AI-002-e-voucher-wizard-mobile (pushed as sakshath-slcpl). develop created on GitHub from
  main (d9932fb). PR #2 → develop —
  https://github.com/pruthvish-del/SLFPL_Erpnext_self_development/pull/2
- 2026-12-08 ISSUE→FIX: PR #2 checks failed. CI/Server: apt package mariadb-client-10.6 no longer
  exists on ubuntu-latest (also failed on develop = main code) → ci.yml uses mariadb-client and
  bench init --frappe-branch version-15 (same fix the team made on feature/AI-001 in Aug, never
  merged to main). Linters: pre-commit (ruff 0.8.1, prettier 2.7.1, eslint) → ran the repo hooks on
  the changed files: prettier reformatted the copied JS (indentation only), one empty catch got a
  comment (eslint no-empty), test artifact reformatted.
- 2026-12-08 DECISION: CI installs on a bare Frappe site, which can't have erpnext or the private
  slcpl_erpnext_app. Dropped required_apps (the before_install slcpl check implies erpnext) and the
  slcpl check is skipped when env CI is set (GitHub Actions). Rejected: adding erpnext to CI (slcpl
  still unavailable).
- 2026-12-08 TEST (slfpl.local): before_install blocks without slcpl_erpnext_app, passes with CI=true;
  pre-commit all hooks pass on changed files; bench build PASS; API e2e 17/17 PASS.
- 2026-12-08 COMMIT: 0dd42c1 "fix: make PR checks pass (CI runner, pre-commit formatting)".
- 2026-12-08 ISSUE→FIX: checks still red. Linters runs pre-commit --all-files and failed on the
  existing AI-001 Bulk Milestone files (UP038 + prettier; fixed on feature/AI-001 in Aug, never on
  main) → formatted, isinstance(value, int | float). CI/Server: frappe version-15 (15.130.1) now
  requires Python >= 3.11 → ci.yml python-version 3.11. pre-commit --all-files: all hooks pass.
- 2026-12-08 ISSUE→FIX: Linters' pre-commit passed, then semgrep (frappe/semgrep-rules) blocked 44
  findings: missing-argument-type-hint on every whitelisted E-Voucher API (33), one __("") in the
  wizard JS, and production rules (set_user, globals) on the test script in docs/. Fixed: type hints on
  all whitelisted args (str / str | None; payload str | dict; item_codes str | list; total_amount
  float | str | None — browser args arrive form-encoded as strings, Frappe checks hints with pydantic
  in requests); __("") → ""; .semgrepignore excludes docs/. Bulk Milestone files formatted
  (UP038 + prettier) so pre-commit --all-files passes (commit 5ecd65a).
- 2026-12-08 TEST: local semgrep with the same rules — only the 12 existing Bulk Milestone findings
  remain (on main already, not reported by the PR's diff-aware scan); pre-commit --all-files PASS;
  API e2e with type checks enforced (flags.in_test, string args) 17/17 PASS.
- 2026-12-08 ISSUE (resolved): workflow-file pushes need the gh `workflow` scope on sakshath-slcpl.
- 2026-12-08 COMMIT: c74d4c5 semgrep fixes; df37227 ci.yml Python 3.11 (pushed after Akshath added
  the gh `workflow` scope); 84a70bf ci.yml ~/.my.cnf skip-ssl (runner's mariadb-client required SSL,
  mariadb:10.6 service has none — ERROR 2026).
- 2026-12-08 TEST: PR #2 checks all green on 84a70bf — CI / Server (bench init, new-site, install-app,
  build, run-tests) PASS; Linters (pre-commit, semgrep) PASS; Vulnerable Dependency Check PASS.
- 2026-12-08 COMMIT: PR #2 merged into develop by Akshath (merge cc40dbe). preprod created on GitHub
  from main (d9932fb); PR #3 develop → preprod —
  https://github.com/pruthvish-del/SLFPL_Erpnext_self_development/pull/3
- 2026-12-08 ISSUE: Install on Frappe Cloud failed: "Could not find a compatible Frappe version in
  pyproject.toml for app 'SLFPL_Erpnext_self_development'. Please ensure
  '[tool.bench.frappe-dependencies]' is defined." (same as slc_self_dev on 2026-10-28).
- 2026-12-08 CHANGE: pyproject.toml gets [tool.bench.frappe-dependencies] frappe and erpnext
  ">=15.0.0,<16.0.0" (same as slc_self_dev and hrms). Branch bugfix/AI-003-frappe-cloud-frappe-dependencies
  off develop. bench get-app only warns when a listed app is missing (validate_dependency without
  throw), so the bare-Frappe CI bench is unaffected.
- 2026-12-08 TEST: pyproject parses ({'frappe': '>=15.0.0,<16.0.0', 'erpnext': '>=15.0.0,<16.0.0'});
  pre-commit PASS.
- 2026-12-08 COMMIT: 5e0cb29; PR #4 merged into develop (a94d187). PR #3 develop → preprod merged
  (cb3ebc6) before #4, so preprod lacks the pyproject fix → PR #5 develop → preprod —
  https://github.com/pruthvish-del/SLFPL_Erpnext_self_development/pull/5. PR #4 checks green.
- 2026-12-08 LOGIC: Deploy impact (as told to Akshath): new Pages + roles, new Notification Log rows on
  E-Voucher workflow changes; no patches, custom fields, schema changes or scheduler jobs. AI-001 is
  likely already installed on SLFL sites, so deploy = update + migrate; roll back by redeploying, not
  uninstalling.

## Open items
- Configure E-Voucher Approvers, item flags and user roles on SLFL.
- Merge PR #5 develop → preprod, deploy/test on pre-prod, then preprod → main.
