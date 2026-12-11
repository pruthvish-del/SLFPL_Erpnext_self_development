# Copyright (c) 2026, SLFPL and contributors
# For license information, please see license.txt

"""
Server-side API for the E-Voucher Creation Wizard (Page: e-voucher-wizard).

Design rules this module holds to (see the wizard design doc, §4.4):
  - The only method that writes an E-Voucher is `create_e_voucher`.
  - It always goes through `doc.insert()` — never `ignore_permissions`,
    never `ignore_mandatory`, never `db_set` on a fresh document.
  - Fields owned by the server (branch_code, approver_limit, total_amount,
    permission_level, date, actual_supplier/-address when the box is off,
    row item_name/uom) are never set by this module — the document
    controller (`e_voucher.py`) owns them via before_validate/validate.
  - No "dry run" validation. `validate_expense_detail` depends on
    `self.item_config`, which only exists once `before_validate` has run
    (see F4 in the design doc) — so nothing here ever hand-calls
    `doc.run_method("validate")`.
"""

import hashlib
import json

import frappe
from frappe import _
from frappe.contacts.doctype.address.address import render_address
from frappe.model.workflow import apply_workflow
from frappe.utils import cint, escape_html, flt, get_datetime, nowdate

from slfl_erp_self_development.slfl_erp_self_development.e_voucher_rules import (
	ITEM_TYPE_MAP,
	REJECTION_REASON_MAX_LENGTH,
	REJECTION_REASON_PREFIX,
	can_self_approve,
	check_approval_eligibility,
	get_approval_block,
)

ALLOWED_ALLOCATION_PREVIEW_FIELDS = {
	"Project": [
		"project_name",
		"custom_customer_name",
		"custom_project_id_",
	],
	"Administrative Log": [
		"log_category",
		"log_sub_category",
		"description",
	],
}

# Fields a client may set on an expense row. Everything else (name, owner, docstatus,
# parent*, idx, item_name, uom, ...) is server-owned.
ALLOWED_ROW_FIELDS = (
	"expense_date",
	"description",
	"from_date",
	"to_date",
	"from_location",
	"to_location",
	"project",
	"amount",
	"attachment",
	"admin_log",
	"item_code",
	"transport_approval",
	"freight_approval",
	"address",
)

REQUEST_CACHE_PREFIX = "evw:"
REQUEST_CACHE_TTL = 60 * 10  # 10 minutes
CREATE_SAVEPOINT = "evw_create"


# ---------------------------------------------------------------------------
# Step 0 / Step 1 — bootstrap
# ---------------------------------------------------------------------------


def _permitted_values(doctype, user=None):
	"""Values of `doctype` the user's User Permissions allow on an E-Voucher (entries for
	all doctypes or "Applicable For" E-Voucher), or None when nothing restricts them."""
	from frappe.core.doctype.user_permission.user_permission import get_user_permissions
	from frappe.permissions import get_allowed_docs_for_doctype

	# The same helper Frappe's own insert check (has_user_permission) uses.
	user_permissions = get_user_permissions(user or frappe.session.user).get(doctype, [])
	return get_allowed_docs_for_doctype(user_permissions, "E-Voucher") or None


def _selectable_branches(user=None):
	"""Branches the user may book an E-Voucher in: every Branch, narrowed to the user's
	User Permissions on Branch when they have any (for all doctypes or for E-Voucher) —
	the same values the E-Voucher Desk form's branch Link accepts. The voucher's branch
	is still the user's session default; this only decides which values that default
	may take."""
	branches = frappe.get_all("Branch", pluck="name", order_by="name asc")

	permitted = _permitted_values("Branch", user)
	if permitted:
		branches = [name for name in branches if name in permitted]
	return branches


@frappe.whitelist(methods=["POST"])
def set_session_branch(branch: str):
	"""Sets the user's own branch default (what Desk's Session Defaults dialog sets),
	but only to a branch from _selectable_branches. Returns the refreshed bootstrap."""
	if not branch or branch not in _selectable_branches():
		frappe.throw(_("You can't create E-Vouchers for branch {0}.").format(branch), frappe.PermissionError)
	frappe.defaults.set_user_default("branch", branch)
	return get_bootstrap()


@frappe.whitelist()
def get_bootstrap():
	"""One call that powers the Company & Branch step and the type-selection step."""
	selectable = _selectable_branches()
	branch = frappe.defaults.get_user_default("branch")
	# A default set elsewhere (Desk's Session Defaults accepts any value) to a branch
	# the user can't book in counts as not set.
	if branch not in selectable:
		branch = None
	company = frappe.defaults.get_user_default("company")

	missing_defaults = []
	if not branch:
		missing_defaults.append("branch")
	if not company:
		missing_defaults.append("company")

	branch_label = None
	branch_abbr = None
	branch_abbr_missing = False
	if branch:
		# F11: `Branch.abbr` is not shipped by this app's fixtures — it may
		# not exist on every site. Check the column exists before selecting
		# it, rather than crashing get_bootstrap (and the whole wizard) if
		# it doesn't.
		branch_fields = ["branch"]
		if frappe.db.has_column("Branch", "abbr"):
			branch_fields.append("abbr")
		else:
			branch_abbr_missing = True

		branch_doc = frappe.db.get_value("Branch", branch, branch_fields, as_dict=True)
		if branch_doc:
			branch_label = branch_doc.branch or branch
			branch_abbr = branch_doc.get("abbr")

	purchase_types = frappe.get_all(
		"Purchase Type",
		fields=["name"],
		order_by="name asc",
	)

	can_create = frappe.has_permission("E-Voucher", "create")

	return {
		"company": company,
		"branch": branch,
		"branch_label": branch_label,
		"branch_abbr": branch_abbr,
		"branch_abbr_missing": branch_abbr_missing,
		"branches": [
			{"value": name, "label": label or name}
			for name, label in frappe.get_all(
				"Branch",
				filters={"name": ["in", selectable or [""]]},
				fields=["name", "branch"],
				order_by="name asc",
				as_list=True,
			)
		],
		"today": nowdate(),
		"purchase_types": [p.name for p in purchase_types],
		"can_create": bool(can_create),
		"missing_defaults": missing_defaults,
	}


# ---------------------------------------------------------------------------
# Review Mode — existing E-Voucher
# ---------------------------------------------------------------------------


def _get_review_approver(doc):
	"""Validate that the current user may approve/reject (see e_voucher_rules.get_approval_block)."""
	return check_approval_eligibility(doc)


@frappe.whitelist()
def can_review_e_voucher(voucher: str):
	"""Non-throwing check used by the form to decide between redirecting to the review
	step and staying on the normal form."""
	if not voucher or not frappe.db.exists("E-Voucher", voucher):
		return {"allowed": False, "reason": "not_found", "message": _("E-Voucher not found.")}

	doc = frappe.get_doc("E-Voucher", voucher)

	if doc.workflow_state != "Sent for Approval":
		return {
			"allowed": False,
			"reason": "not_pending",
			"message": _("This E-Voucher is not pending approval."),
		}

	_row, blocked = get_approval_block(doc)
	if blocked:
		return {"allowed": False, **blocked}

	return {"allowed": True, "reason": None, "message": None}


@frappe.whitelist()
def get_e_voucher_for_review(voucher: str):
	if not voucher:
		frappe.throw(_("E-Voucher is required."))

	if not frappe.db.exists("E-Voucher", voucher):
		frappe.throw(_("E-Voucher {0} does not exist.").format(voucher))

	doc = frappe.get_doc("E-Voucher", voucher)

	if doc.workflow_state != "Sent for Approval":
		frappe.throw(
			_("This E-Voucher is not pending approval."),
			title=_("Not Pending Approval"),
		)

	approver_row = _get_review_approver(doc)

	attachments = frappe.get_all(
		"File",
		filters={
			"attached_to_doctype": "E-Voucher",
			"attached_to_name": doc.name,
		},
		fields=[
			"name",
			"file_name",
			"file_url",
			"is_private",
		],
		order_by="creation asc",
	)

	return {
		"name": doc.name,
		"modified": doc.modified,
		"workflow_state": doc.workflow_state,
		"order_type": doc.order_type,
		"employee": doc.employee,
		# `employee` links to a Supplier; the Desk review screen shows this name.
		"employee_name": frappe.db.get_value("Supplier", doc.employee, "supplier_name")
		if doc.employee
		else None,
		"employee_address": doc.employee_address,
		"actual_supplier_involved": doc.actual_supplier_involved,
		"actual_supplier": doc.actual_supplier,
		"actual_supplier_address": doc.actual_supplier_address,
		"project": doc.project,
		"admin_log": doc.admin_log,
		"transport_approval": doc.transport_approval,
		"freight_approval": doc.freight_approval,
		"approver": doc.approver,
		"total_amount": doc.total_amount,
		"expense_details": [row.as_dict() for row in doc.expense_details],
		"approver_info": approver_row,
		"attachments": attachments,
	}


# ---------------------------------------------------------------------------
# Review Mode — Approve / Reject
# ---------------------------------------------------------------------------


@frappe.whitelist(methods=["POST"])
def submit_review_decision(
	voucher: str,
	decision: str,
	modified: str | None = None,
	request_id: str | None = None,
	reason: str | None = None,
):
	"""Approve or reject a voucher waiting for this approver.

	`reason` is optional and used only on Reject: when given, it is added as a Comment on
	the voucher (shown on the Desk form and in the mobile view's Activity tab)."""
	if not voucher:
		frappe.throw(_("E-Voucher is required."))

	if not modified:
		frappe.throw(_("Voucher changed since you opened it, reload"), title=_("Reload Required"))

	decision = (decision or "").strip()
	reason = (reason or "").strip() if decision == "Reject" else ""
	if len(reason) > REJECTION_REASON_MAX_LENGTH:
		frappe.throw(
			_("Reason for rejection can be at most {0} characters.").format(REJECTION_REASON_MAX_LENGTH),
			title=_("Reason Too Long"),
		)

	if decision not in ("Approve", "Reject"):
		frappe.throw(
			_("Invalid review decision."),
			title=_("Invalid Decision"),
		)

	# Replay / double-click guard.
	if request_id:
		cache_key = f"{REQUEST_CACHE_PREFIX}review:{frappe.session.user}:{request_id}"
		cached = frappe.cache().get_value(cache_key)

		if cached:
			return json.loads(cached)

	# Always fetch the latest document.
	if not frappe.db.exists("E-Voucher", voucher):
		frappe.throw(_("E-Voucher {0} does not exist.").format(voucher))

	# Lock the row and make sure the approver is deciding on what they saw.
	current_modified = frappe.db.get_value("E-Voucher", voucher, "modified", for_update=True)
	if get_datetime(current_modified) != get_datetime(modified):
		frappe.throw(_("Voucher changed since you opened it, reload"), title=_("Reload Required"))

	doc = frappe.get_doc("E-Voucher", voucher)

	# The voucher must still be waiting for approval.
	if doc.workflow_state != "Sent for Approval":
		frappe.throw(
			_("This E-Voucher has already been processed."),
			title=_("Already Processed"),
		)

	# Re-check assigned approver and approval limit.
	_get_review_approver(doc)

	# Apply the actual workflow action.
	apply_workflow(doc, decision)

	if reason:
		# Escaped: Frappe renders comment content as HTML on the Desk form.
		doc.add_comment("Comment", REJECTION_REASON_PREFIX + escape_html(reason))

	doc.reload()

	result = {
		"name": doc.name,
		"workflow_state": doc.workflow_state,
		"decision": decision,
	}

	if request_id:
		frappe.cache().set_value(
			f"{REQUEST_CACHE_PREFIX}review:{frappe.session.user}:{request_id}",
			json.dumps(result),
			expires_in_sec=REQUEST_CACHE_TTL,
		)

	return result


# ---------------------------------------------------------------------------
# Step 2 — claimant / addresses
# ---------------------------------------------------------------------------


@frappe.whitelist()
def get_only_address(supplier: str):
	"""The supplier's address when it has exactly one, else None (the user then picks).

	Counts the same addresses the Address field's dropdown offers (slcpl_erpnext_app
	e_voucher.address_query: linked to the Supplier and active for transaction), so an
	auto-filled value is always one the user could have chosen. Read-only.
	"""
	if not supplier or not frappe.has_permission("Supplier", "read", doc=supplier):
		return None

	addresses = frappe.db.sql_list(
		"""
		select distinct `tabAddress`.`name`
		from `tabAddress`
		join `tabDynamic Link` on `tabAddress`.`name` = `tabDynamic Link`.`parent`
		where `tabDynamic Link`.`link_doctype` = 'Supplier'
			and `tabDynamic Link`.`parenttype` = 'Address'
			and `tabDynamic Link`.`link_name` = %(supplier)s
			and `tabAddress`.`custom_active_for_transaction` = 1
		limit 2
		""",
		{"supplier": supplier},
	)
	if len(addresses) != 1 or not frappe.has_permission("Address", "read", doc=addresses[0]):
		return None
	return addresses[0]


@frappe.whitelist()
def get_address_preview(address: str):
	if not address:
		return ""

	# Record-level: User Permissions and the Address permission hook apply to this address.
	if not frappe.db.exists("Address", address) or not frappe.has_permission("Address", "read", doc=address):
		frappe.throw(_("Not permitted to read Address {0}").format(address), frappe.PermissionError)

	# The Address Template doesn't escape field values and both wizards insert this HTML
	# as-is, so escape the values first; the template's own markup (<br> etc.) is kept.
	values = frappe.get_cached_doc("Address", address).as_dict()
	escaped = {
		key: frappe.utils.escape_html(value) if isinstance(value, str) else value
		for key, value in values.items()
	}
	return render_address(escaped, check_permissions=False)


# ---------------------------------------------------------------------------
# Step 3 — allocation detail cards
# ---------------------------------------------------------------------------


@frappe.whitelist()
def get_allocation_preview(doctype: str, name: str):
	if doctype not in ALLOWED_ALLOCATION_PREVIEW_FIELDS:
		frappe.throw(_("Unsupported doctype for allocation preview: {0}").format(doctype))

	if not name or not frappe.db.exists(doctype, name):
		return []

	# Record-level, so User Permissions on this doctype apply to the specific record.
	if not frappe.has_permission(doctype, "read", doc=name):
		frappe.throw(_("Not permitted to read {0} {1}").format(doctype, name), frappe.PermissionError)

	fields = ALLOWED_ALLOCATION_PREVIEW_FIELDS[doctype]
	value = frappe.db.get_value(doctype, name, fields, as_dict=True)
	if not value:
		return []

	# [{label, value}] in the order above, labels as on the record's own form, so both
	# wizards show them as-is (a list, so two fields sharing a label can't overwrite).
	meta = frappe.get_meta(doctype)
	preview = []
	for fieldname in fields:
		df = meta.get_field(fieldname)
		label = _(df.label.strip()) if df and df.label else _(frappe.unscrub(fieldname))
		preview.append({"label": label, "value": value.get(fieldname)})
	return preview


# ---------------------------------------------------------------------------
# Step 4 — expense grid
# ---------------------------------------------------------------------------


@frappe.whitelist()
def get_item_evoucher_config(item_codes: str | list):
	"""Batched item lookup that powers auto-fill, the F1 description
	workaround, the _needs_dates / _needs_location flags, and the
	item-type/applicability pre-check."""
	# E-Voucher users only (senders, approvers, System Manager); the fields aren't sensitive.
	if not frappe.has_permission("E-Voucher", "read"):
		frappe.throw(_("Not permitted to read E-Voucher item settings."), frappe.PermissionError)

	if isinstance(item_codes, str):
		item_codes = json.loads(item_codes)

	item_codes = list({code for code in (item_codes or []) if code})
	if not item_codes:
		return {}

	rows = frappe.get_all(
		"Item",
		filters={"name": ["in", item_codes]},
		fields=[
			"name",
			"item_name",
			"stock_uom",
			"description",
			"custom_applicable_for_evoucher",
			"custom_from__to_date",
			"custom_from__to_location",
			"custom_item_type",
			"custom_is_reimbursable",
		],
	)

	return {row.name: row for row in rows}


# ---------------------------------------------------------------------------
# Step 5 — eligible approvers
# ---------------------------------------------------------------------------


@frappe.whitelist()
def get_eligible_approvers(branch: str | None = None, total_amount: float | str | None = 0):
	# Only someone who may create an E-Voucher picks its approver (approver names and limits).
	if not frappe.has_permission("E-Voucher", "create"):
		frappe.throw(_("Not permitted to list E-Voucher approvers."), frappe.PermissionError)

	# The client-supplied branch is ignored: approvers come from the user's own branch.
	branch = frappe.defaults.get_user_default("branch")
	if not branch:
		return []

	total_amount = flt(total_amount)

	filters = {"branch": branch}
	# User Permissions on E-Voucher Approver (as the Desk form's approver Link applies them).
	permitted = _permitted_values("E-Voucher Approver")
	if permitted:
		filters["name"] = ["in", permitted]

	rows = frappe.get_all(
		"E-Voucher Approver",
		filters=filters,
		fields=["name", "approver_name", "approver_user", "threshold_value"],
	)

	# Whether each approver's user account is enabled, the same check
	# validate_approver_eligibility applies at save. Reported alongside `eligible`
	# (amount only) rather than filtered out, since the Desk wizard lists every approver.
	users = [row.approver_user for row in rows if row.approver_user]
	enabled_users = set(
		frappe.get_all("User", filters={"name": ["in", users], "enabled": 1}, pluck="name") if users else []
	)

	result = []
	# The user's own approver record is offered only to SELF_APPROVE_ROLE holders.
	self_ok = can_self_approve()
	for row in rows:
		if row.approver_user == frappe.session.user and not self_ok:
			continue
		threshold = flt(row.threshold_value)
		eligible = threshold > 0 and threshold >= total_amount
		result.append(
			{
				"name": row.name,
				"approver_name": row.approver_name,
				"approver_user": row.approver_user,
				"threshold_value": threshold,
				"headroom": threshold - total_amount,
				"eligible": eligible,
				"enabled": row.approver_user in enabled_users,
			}
		)

	# Eligible first, then by descending headroom / threshold so the
	# nearest-fit ineligible approvers surface next if none qualify.
	result.sort(key=lambda r: (not r["eligible"], -r["headroom"]))
	return result


# ---------------------------------------------------------------------------
# Step 5 — save
# ---------------------------------------------------------------------------


def _assert_active_for_transaction(doctype, name, label):
	if not name:
		return
	value = frappe.db.get_value(doctype, name, "custom_active_for_transaction")
	if value != 1:
		frappe.throw(
			_("{0} {1} is not activated for Transaction.").format(label, name),
			title=_("Not Active"),
		)


def _run_precheck(payload, branch):
	"""Defence-in-depth pre-checks that cover F2/F3, since the document
	controller does not fully guarantee these (see the design doc §4.4).
	This is not a substitute for fixing validate_expense_detail /
	validate_masters — it only protects this entry point."""

	if payload.get("branch") and payload.get("branch") != branch:
		frappe.throw(
			_("Session branch has changed since the wizard was opened. Please reload and try again."),
			title=_("Branch Mismatch"),
		)

	for fieldname, doctype, label in (
		("employee", "Supplier", _("Employee")),
		("actual_supplier", "Supplier", _("Actual Supplier")),
		("transport_approval", "Transport Approval", _("Transport Approval")),
		("freight_approval", "Freight Approval", _("Freight Approval")),
	):
		_assert_active_for_transaction(doctype, payload.get(fieldname), label)

	for fieldname, doctype, label in (
		("employee_address", "Address", _("Employee Address")),
		("actual_supplier_address", "Address", _("Actual Supplier Address")),
		("admin_log", "Administrative Log", _("Admin Log")),
	):
		_assert_active_for_transaction(doctype, payload.get(fieldname), label)

	if payload.get("order_type") not in ITEM_TYPE_MAP:
		frappe.throw(_("A valid Order Type is required."), title=_("Invalid Order Type"))

	item_codes = list(
		{row.get("item_code") for row in payload.get("expense_details", []) if row.get("item_code")}
	)
	item_config = get_item_evoucher_config(item_codes) if item_codes else {}

	for idx, row in enumerate(payload.get("expense_details", []), start=1):
		item_code = row.get("item_code")
		config = item_config.get(item_code) or {}
		if not config.get("custom_applicable_for_evoucher"):
			frappe.throw(
				_("Row #{0}: Item {1} is not applicable for e-voucher.").format(idx, item_code),
				title=_("Invalid Item"),
			)


def _relink_attachments(doc, expense_details_payload):
	"""Re-parent private, unattached files uploaded during the wizard onto
	the newly-inserted E-Voucher (see design doc §4.6). Anything that fails
	the ownership/unattached checks is skipped and reported, not dropped
	silently."""
	failures = []

	for row_payload, row in zip(expense_details_payload, doc.expense_details, strict=True):
		file_docname = row_payload.get("_file_docname")
		if not file_docname:
			continue

		file_doc = frappe.db.get_value(
			"File",
			file_docname,
			["name", "attached_to_doctype", "attached_to_name", "owner", "file_url"],
			as_dict=True,
		)

		if not file_doc:
			failures.append({"row": row.idx, "reason": _("Uploaded file not found")})
			continue

		if file_doc.attached_to_doctype or file_doc.attached_to_name:
			failures.append({"row": row.idx, "reason": _("File is already attached elsewhere")})
			continue

		if file_doc.owner != frappe.session.user:
			failures.append({"row": row.idx, "reason": _("File is not owned by the current user")})
			continue

		frappe.db.set_value(
			"File",
			file_doc.name,
			{
				"attached_to_doctype": "E-Voucher",
				"attached_to_name": doc.name,
				"attached_to_field": "attachment",
			},
		)

	return failures


def _replay_key(request_id):
	# Scoped per user so another user's request_id can never return (or block) this user's voucher.
	return f"{REQUEST_CACHE_PREFIX}{frappe.session.user}:{request_id}"


def _acquire_request_lock(request_id):
	"""Serialise concurrent requests that share a request_id (double click / retry)."""
	lock_name = "evw_" + hashlib.md5(_replay_key(request_id).encode()).hexdigest()
	if frappe.db.sql("select get_lock(%s, 10)", lock_name)[0][0] != 1:
		frappe.throw(_("Another request with the same id is still being processed. Please try again."))
	return lock_name


def _release_request_lock(lock_name):
	frappe.db.sql("select release_lock(%s)", lock_name)


def _replayed_result(request_id):
	existing = frappe.cache().get_value(_replay_key(request_id))
	if not existing:
		return None

	existing_doc = frappe.db.get_value(
		"E-Voucher", existing, ["name", "workflow_state", "docstatus"], as_dict=True
	)
	if not existing_doc:
		# Recorded but not visible yet: the first request hasn't committed. Creating another
		# voucher here would duplicate it, so ask the client to retry (same request_id).
		frappe.throw(_("Your E-Voucher is still being saved. Please try again in a moment."))

	return {
		"name": existing_doc.name,
		"workflow_state": existing_doc.workflow_state,
		"docstatus": existing_doc.docstatus,
		"route": f"/app/e-voucher/{existing_doc.name}",
		"replayed": True,
	}


@frappe.whitelist(methods=["POST"])
def create_e_voucher(payload: str | dict, action: str = "draft", request_id: str | None = None):
	payload = frappe.parse_json(payload) if isinstance(payload, str) else payload
	action = (action or "draft").lower()

	# 0. Replay guard — one E-Voucher per (user, request_id) (design doc §4.5).
	lock_name = _acquire_request_lock(request_id) if request_id else None
	release_now = True
	try:
		if request_id:
			replayed = _replayed_result(request_id)
			if replayed:
				return replayed

		result = _create_e_voucher(payload, action, request_id)
		if lock_name:
			# Hold the lock until this request's transaction ends: a retry waiting on it then
			# finds the committed voucher and replays it instead of creating a second one.
			frappe.db.after_commit.add(lambda: _release_request_lock(lock_name))
			frappe.db.after_rollback.add(lambda: _release_request_lock(lock_name))
			release_now = False
		return result
	finally:
		if lock_name and release_now:
			_release_request_lock(lock_name)


def _create_e_voucher(payload, action, request_id):
	branch = frappe.defaults.get_user_default("branch")
	if not branch:
		frappe.throw(_("No default Branch is set for your session. Please contact your administrator."))
	# Re-checked here because the default can also be set outside set_session_branch.
	if branch not in _selectable_branches():
		frappe.throw(_("You can't create E-Vouchers for branch {0}.").format(branch), frappe.PermissionError)

	# 1. Pre-checks (F2/F3 defence in depth).
	_run_precheck(payload, branch)

	expense_details_payload = payload.get("expense_details", [])

	# 2. Build the document. Only real, user-owned fields are set here —
	#    never branch_code, approver_limit, total_amount, permission_level,
	#    date, or (when actual_supplier_involved is off) actual_supplier /
	#    actual_supplier_address, and never row item_name / uom.
	doc = frappe.new_doc("E-Voucher")
	doc.branch = branch
	doc.company = frappe.defaults.get_user_default("company")
	doc.order_type = payload.get("order_type")
	doc.employee = payload.get("employee")
	doc.employee_address = payload.get("employee_address")
	doc.actual_supplier_involved = cint(payload.get("actual_supplier_involved"))
	if doc.actual_supplier_involved:
		doc.actual_supplier = payload.get("actual_supplier")
		doc.actual_supplier_address = payload.get("actual_supplier_address")
	doc.admin_log = payload.get("admin_log")
	doc.project = payload.get("project")
	doc.transport_approval = payload.get("transport_approval")
	doc.freight_approval = payload.get("freight_approval")
	doc.approver = payload.get("approver")

	for row_payload in expense_details_payload:
		doc.append(
			"expense_details",
			{key: row_payload.get(key) for key in ALLOWED_ROW_FIELDS if key in row_payload},
		)

	# Insert, receipt re-link and send are one unit: any failure leaves nothing behind.
	frappe.db.savepoint(CREATE_SAVEPOINT)
	try:
		# 3. The ONLY write of the document.
		doc.insert()

		# 4. Re-link uploaded receipts.
		attachment_failures = _relink_attachments(doc, expense_details_payload)

		# 5. Send for approval.
		if action == "send":
			apply_workflow(doc, "Send for Approval")
			doc.reload()
	except Exception:
		frappe.db.rollback(save_point=CREATE_SAVEPOINT)
		raise

	if request_id:
		replay_key = _replay_key(request_id)
		frappe.cache().set_value(replay_key, doc.name, expires_in_sec=REQUEST_CACHE_TTL)
		# If the request is rolled back after this point the voucher never exists; forget it
		# so a retry creates it rather than waiting on it.
		frappe.db.after_rollback.add(lambda: frappe.cache().delete_value(replay_key))

	return {
		"name": doc.name,
		"workflow_state": doc.get("workflow_state"),
		"docstatus": doc.docstatus,
		"route": f"/app/e-voucher/{doc.name}",
		"attachment_failures": attachment_failures,
		"replayed": False,
	}
