---
type: redmine-readme
project: SLFL ERPNext
subject: E-Voucher Wizard + Mobile view for SLFL
story_key: e-voucher-wizard-mobile-slfl
generated_at: 2026-12-08T17:06:59+05:30
story_type: feature
attachments:
  - file: e-voucher-wizard-mobile-slfl_20261208-1706__ev_e2e_api_test.py
    description: Rolled-back end-to-end API test (create → send → approve) used on slfpl.local
---

# E-Voucher Wizard + Mobile view for SLFL

> Gives SLFL users the same E-Voucher Desk Wizard and phone-friendly E-Voucher page that SLCPL has, in SLFL's own self-development app.

## 1. Summary
SLCPL already had an E-Voucher Desk Wizard and a Desk-based mobile view in the `slc_self_dev` app. SLFL needed the
same. The front end and its APIs were ported into SLFL's app `slfl_erp_self_development`
(GitHub `pruthvish-del/SLFPL_Erpnext_self_development`). The E-Voucher doctypes, workflow and roles stay in
`slcpl_erpnext_app`, which the SLFL site already runs, so no backend logic changed. Installed and tested on
`slfpl.local`; PRs #2 and #4 merged into `develop`, PR #3 merged into `preprod`; PR #5 (`develop → preprod`,
brings the Frappe Cloud fix) open.

## 2. Requirement
| # | Requirement | Source | Status |
|---|---|---|---|
| R1 | Same E-Voucher Desk Wizard as slc_self_dev on the SLFL instance | Akshath | Done |
| R2 | Same E-Voucher Mobile view (Desk page) on SLFL | Akshath | Done |
| R3 | Built inside the SLFL self-dev app (zip `SLFPL_Erpnext_self_development-main.zip` = GitHub repo main) | Akshath | Done |
| R4 | Commit to a new `develop` branch on GitHub | Akshath | Done (PR #2 merged) |
| R5 | New `preprod` branch and PR `develop → preprod` | Akshath | Done (PR #3 merged, PR #5 open) |
| R6 | App installable on Frappe Cloud (error: no `[tool.bench.frappe-dependencies]`) | Akshath | Done in develop (PR #4); reaches preprod with PR #5 |

Added during development: PR checks (CI, Linters) had to pass, which needed CI-config and lint fixes (see §3, §5).

## 3. Decisions
| Decision | Options considered | Why this one | Date |
|---|---|---|---|
| Port code into `slfl_erp_self_development` | Install `slc_self_dev` on SLFL | SLFL has its own self-dev app | 2026-12-08 |
| Source = slc_self_dev commit `1566abb` (tile filters, display names, address auto-fill, receipt links, no-cut-off CSS) | Older develop | Newest E-Voucher code | 2026-12-08 |
| Port only E-Voucher pieces | Also Indirect Expense / Weekly GP dashboards, `/frontend` redirect | Not requested; SLFL never had the PWA | 2026-12-08 |
| Keep page names `e-voucher-wizard`, `evoucher_mobile` | Rename | Same URLs as SLCPL | 2026-12-08 |
| Rename JS bundle to `slfl_evoucher_mobile.bundle.js` | Keep `evoucher_mobile.bundle.js` | Frappe resolves bundles by file name across the bench; with both apps on one bench the SLFL page would load slc_self_dev's bundle | 2026-12-08 |
| `before_install` guard: need `slcpl_erpnext_app`, refuse if `slc_self_dev` installed | No guard | Doctypes come from slcpl; both apps ship the same Pages | 2026-12-08 |
| Drop `required_apps`; skip slcpl check when env `CI` is set | Add erpnext to CI | CI site is bare Frappe and can't get private slcpl_erpnext_app | 2026-12-08 |
| Branch flow develop → preprod → main, branches created from `main` | Commit straight to main/test | Same flow as slc_self_dev (Akshath) | 2026-12-08 |
| Declare frappe / erpnext `>=15.0.0,<16.0.0` in `[tool.bench.frappe-dependencies]` | — | Frappe Cloud requires it; same as slc_self_dev / hrms; bench only warns if erpnext is missing, so CI unaffected | 2026-12-08 |
| Replay-guard cache read left unchanged | Add `expires=True` | Parity with slc_self_dev; real retries are new requests and work | 2026-12-08 |

## 4. Logic & Workflow
Flow: `Sender opens wizard/mobile → pick branch → fill voucher → Send → slcpl controller + workflow → approver notified → approver reviews → Approve/Reject → sender notified`

1. Sender (role 13A-Evoucher Create) opens `/app/e-voucher-wizard` (Desk) or `/app/evoucher_mobile` (phone layout).
2. `get_bootstrap` returns company, selectable branches (all Branches narrowed by User Permissions), purchase types; `set_session_branch` stores the branch default.
3. Link fields search with reference doctype E-Voucher so User Permissions apply; `get_eligible_approvers` lists approvers of the branch whose threshold covers the total.
4. `create_e_voucher` runs pre-checks (active masters, order type, items `custom_applicable_for_evoucher`), inserts the E-Voucher, re-links uploaded receipts, and for "send" applies workflow action "Send for Approval". All in one savepoint; a `request_id` replay returns the same voucher.
5. slcpl_erpnext_app's controller still validates (Admin Log / Project per order type, branch match, approver limit) — final authority.
6. `on_change` doc event creates an in-app Notification Log for the approver/creator when the workflow state changes; never blocks a save.
7. Approver (13B) sees "Vouchers to Review" only for vouchers assigned to them, not their own, threshold covering the row total, and only if they have read permission; `submit_review_decision` applies Approve/Reject.
8. Dashboard APIs serve My Vouchers / To Review lists, stat tiles, timeline, display names; profile API edits name/phone only.

## 5. Files & Components Changed
| File / DocType / Fixture | Type | Change | Purpose |
|---|---|---|---|
| `slfl_erp_self_development/e_voucher_rules.py` | Python | New | Roles, ITEM_TYPE_MAP, approval eligibility |
| `.../e_voucher_dashboard_api.py` | Python | New | Lists, stats, timeline, display names |
| `.../e_voucher_notifications.py` | Python | New | Workflow-change notifications, bell API |
| `.../e_voucher_profile_api.py` | Python | New | My Profile read/update |
| `.../page/e_voucher_wizard/` (api.py, js, css, json) | Page | New | Desk wizard + its API |
| `.../page/evoucher_mobile/` (js, css, json) | Page | New | Mobile Desk page |
| `public/js/slfl_evoucher_mobile.bundle.js`, `public/js/evoucher_mobile/*.js` | JS bundle | New | Mobile screens |
| `hooks.py` | Hooks | Edit | `before_install`, E-Voucher `on_change` doc event |
| `install.py` | Python | New | Install guard |
| `.../page/bulk_milestone_update/*.py, *.js` | Existing page | Format only | Pass Linters (ruff UP038, prettier) |
| `.github/workflows/ci.yml` | CI | Edit | `mariadb-client`, Frappe version-15, Python 3.11, `skip-ssl` |
| `pyproject.toml` | Packaging | Edit | `[tool.bench.frappe-dependencies]` for Frappe Cloud |
| `.semgrepignore`, `.gitignore` | Repo | New / edit | Skip `docs/` in semgrep; ignore `public/dist` |
| Whitelisted E-Voucher APIs | Python | Type hints | Required by Frappe semgrep rules; checked at runtime |

## 6. Configuration & Deployment
Deploy (pre-prod / prod site):
1. `bench get-app https://github.com/pruthvish-del/SLFPL_Erpnext_self_development --branch <preprod|main>`
2. `bench --site <site> install-app slfl_erp_self_development` (first time) or `bench --site <site> migrate`
3. `bench build --app slfl_erp_self_development`

Prerequisites on the site: `slcpl_erpnext_app` installed; `slc_self_dev` not installed.
Business setup before go-live (missing on slfpl.local): E-Voucher Approver records (0), Items with
`custom_applicable_for_evoucher = 1` (0), users with 13A-Evoucher Create / 13B-Evoucher Approve.
No fixtures, patches, scheduler jobs or secrets.

## 7. Testing
| Test | Data / Site | Expected | Actual | Status |
|---|---|---|---|---|
| Build + install-app | slfpl.local | Pages registered, roles 13A/13B | As expected; bundle 90.9 KB | PASS |
| Desk getpage both pages | slfpl.local | Script + style, no slc_self_dev refs | As expected | PASS |
| API e2e create → send → approve (17 checks, rolled back) | slfpl.local, temp users/approver | All pass, DB unchanged | 17/17, 0 vouchers after | PASS |
| Same e2e with type hints enforced, string args | slfpl.local | 17/17 | 17/17 | PASS |
| `before_install` without slcpl / with `CI=true` | slfpl.local | Blocked / passes | As expected | PASS |
| Browser test of wizard + mobile page | slfpl.local (port 8004), Akshath | Works | Works | PASS |
| PR #2 checks (CI Server, Linters, Dependency check) | GitHub Actions, commit 84a70bf | Green | Green | PASS |
| PR #4 checks (pyproject fix) | GitHub Actions, commit 5e0cb29 | Green | Green | PASS |
| Frappe Cloud install from preprod | Frappe Cloud | Installs | Not confirmed (needs PR #5) | — |

## 8. Known Limitations & Open Items
- SLFL master data not ready (approvers, item flag, user roles) — vouchers can't be sent until set up.
- Wizard review rules are stricter than the slcpl workflow: only the assigned approver, never own voucher.
- Replay guard misses repeats within the same request/process (cache read without `expires=True`); real retries work. Same as slc_self_dev.
- PR #5 `develop → preprod` to merge (carries the Frappe Cloud fix), then pre-prod deploy/test, then `preprod → main`.
- Bulk Milestone (AI-001) seems already installed on SLFL sites (doctype dated 2026-07-31), so deploy = update + migrate. Do not uninstall to roll back (would remove Bulk Milestone); redeploy the previous commit instead.
- Phone-size click-through as separate 13A and 13B users not confirmed.

## 9. Status
| Item | Value |
|---|---|
| Branch | `feature/AI-002-e-voucher-wizard-mobile` and `bugfix/AI-003-frappe-cloud-frappe-dependencies` → `develop` → `preprod` |
| Commits | 75eadd9, 0dd42c1, 5ecd65a, c74d4c5, df37227, 84a70bf (merge cc40dbe); 5e0cb29 (merge a94d187); preprod merge cb3ebc6 |
| PR | #2, #4 merged into develop; #3 merged into preprod; #5 develop → preprod open |
| Version | 0.1.0-beta (unchanged) |
| Deployed to | slfpl.local (local bench). Pre-prod / production: Not confirmed |

## 10. References
- Repo: https://github.com/pruthvish-del/SLFPL_Erpnext_self_development
- PR #2: https://github.com/pruthvish-del/SLFPL_Erpnext_self_development/pull/2
- PR #3: https://github.com/pruthvish-del/SLFPL_Erpnext_self_development/pull/3
- PR #4: https://github.com/pruthvish-del/SLFPL_Erpnext_self_development/pull/4
- PR #5: https://github.com/pruthvish-del/SLFPL_Erpnext_self_development/pull/5
- Source feature in slc_self_dev (SLCPL): `e-voucher-wizard-slcpl-compat`, `e-voucher-desk-mobile-view`, `e-voucher-review-tile-filters`
- Attachment: rolled-back e2e API test script
