# Copyright (c) 2026, SLFPL and contributors
# For license information, please see license.txt

"""
Read-only API for the E-Voucher dashboard (Frappe UI frontend).

Deliberately separate from `page/e_voucher_wizard/api.py`: this module never
writes an E-Voucher and never touches workflow/approval state. It only lists
vouchers for the two dashboard views:

  - `get_my_vouchers`        -> "My Vouchers" (13A-Evoucher Create)
  - `get_vouchers_to_review` -> "Vouchers to Review" (13B-Evoucher Approve), filtered by
                                the stat tiles (Awaiting You / Approved / Rejected / Total)

Eligibility for the review list is decided entirely by
`e_voucher_rules.get_approval_block` — the same function the wizard's review step
(`can_review_e_voucher`) uses. This module does not re-derive who is allowed to approve.
"""

import html
import re

import frappe
from frappe import _
from frappe.utils import get_fullname, getdate, strip_html

from slfl_erp_self_development.slfl_erp_self_development.e_voucher_rules import (
	REJECTION_REASON_PREFIX,
	REVIEW_ROLE,
	SEND_ROLE,
	get_approval_block,
)

VOUCHER_LIST_FIELDS = [
	"name",
	"workflow_state",
	"total_amount",
	"order_type",
	"branch",
	"date",
	"modified",
]


# Status chip (as shown in the app, see frontend utils/voucherStatus.js) ->
# workflow_state. Anything else is rejected rather than passed to SQL.
STATUS_FILTERS = {
	"Draft": "Draft",
	"Pending": "Sent for Approval",
	"Approved": "Approved",
	"Rejected": "Rejected",
}
MAX_SEARCH_LENGTH = 140


def _clean_search(search):
	search = (search or "").strip()
	if len(search) > MAX_SEARCH_LENGTH:
		frappe.throw(_("Search text is too long."))
	return search


def _names_containing(search, scope):
	"""Names of E-Vouchers whose ID contains `search`, within `scope` (column -> value).

	Plain substring match via INSTR with a bound parameter, case-insensitive under
	the table's collation. Not LIKE: Frappe's LIKE filter doubles backslashes, so a
	user's `_` or `%` can't be escaped there and would act as wildcards.
	`scope` keys are fixed column names from this module, never caller input.
	"""
	where = "".join(f"`{column}` = %({column})s and " for column in scope)
	return frappe.db.sql_list(
		f"select `name` from `tabE-Voucher` where {where}instr(`name`, %(search)s) > 0",
		{**scope, "search": search},
	)


def _date_filter(from_date, to_date):
	try:
		start = getdate(from_date) if from_date else None
		end = getdate(to_date) if to_date else None
	except Exception:
		frappe.throw(_("Invalid date."))
	if start and end and start > end:
		frappe.throw(_("'From' date must be on or before 'To' date."))
	if start and end:
		return ["between", [start, end]]
	if start:
		return [">=", start]
	if end:
		return ["<=", end]
	return None


@frappe.whitelist()
def get_dashboard_context():
	"""Roles the frontend needs to decide which tab(s) to show by default."""
	roles = frappe.get_roles()
	is_admin = "System Manager" in roles
	return {
		"user": frappe.session.user,
		"can_send": is_admin or SEND_ROLE in roles,
		"can_review": is_admin or REVIEW_ROLE in roles,
	}


@frappe.whitelist()
def get_my_vouchers(
	search: str | None = None,
	status: str | None = None,
	from_date: str | None = None,
	to_date: str | None = None,
):
	"""E-Vouchers created by the current user, for the 'My Vouchers' view.

	Filtered explicitly by `owner` (not just left to DocType permissions) so the
	view keeps its 'my own vouchers' meaning even for a user who also happens to
	hold the review role or System Manager. The optional search/status/date
	filters only ever narrow that owner-scoped set; `owner` is always the session
	user and can't be supplied by the caller.
	"""
	filters = {"owner": frappe.session.user}

	if status:
		if status not in STATUS_FILTERS:
			frappe.throw(_("Unknown status filter."))
		filters["workflow_state"] = STATUS_FILTERS[status]
	if search := _clean_search(search):
		names = _names_containing(search, {"owner": frappe.session.user})
		if not names:
			return []
		filters["name"] = ["in", names]
	if date_filter := _date_filter(from_date, to_date):
		filters["date"] = date_filter

	return frappe.get_all(
		"E-Voucher",
		filters=filters,
		fields=VOUCHER_LIST_FIELDS,
		order_by="modified desc",
		limit_page_length=0,
	)


# Review-list tile -> what it lists. "" (default) = "Awaiting You".
REVIEW_STATUS_FILTERS = {
	"": "Sent for Approval",
	"Pending": "Sent for Approval",
	"Approved": "Approved",
	"Rejected": "Rejected",
	"All": None,
}


@frappe.whitelist()
def get_vouchers_to_review(search: str | None = None, status: str | None = None):
	"""E-Vouchers assigned to the current user as approver, for the 'Vouchers to Review' view.

	`status` follows the stat tiles (counted the same way in `get_voucher_stats`):
	  - "" / "Pending" (default): pending vouchers the user may decide now. Narrowed in SQL
	    to `Sent for Approval`, an approver row pointing at this user and the user's read
	    permission (frappe.get_list), then each candidate is confirmed with
	    `get_approval_block`, exactly like `can_review_e_voucher` does for one voucher.
	  - "Approved" / "Rejected": vouchers in that state whose approver row belongs to the
	    user and that the user can read, so decided vouchers stay visible afterwards.
	  - "All": every other state plus the pending list above.
	Read-only; the optional `search` only narrows the set.
	"""
	status = status or ""
	if status not in REVIEW_STATUS_FILTERS:
		frappe.throw(_("Unknown status filter."))

	my_rows = _my_approver_rows()
	if not my_rows:
		return []

	names = None
	if search := _clean_search(search):
		names = _names_containing(search, {})
		if not names:
			return []

	if status == "All":
		decided = _assigned_vouchers(my_rows, ["!=", "Sent for Approval"], names)
		rows = _pending_for_me(my_rows, names) + decided
		rows.sort(key=lambda r: r["modified"], reverse=True)
		return rows

	state = REVIEW_STATUS_FILTERS[status]
	if state == "Sent for Approval":
		return _pending_for_me(my_rows, names)
	return _assigned_vouchers(my_rows, state, names)


def _assigned_vouchers(my_rows, state, names=None):
	"""Vouchers whose approver row is one of `my_rows`, in `state`, that the user can read."""
	filters = {"approver": ["in", my_rows], "workflow_state": state}
	if names is not None:
		filters["name"] = ["in", names]
	return frappe.get_list(
		"E-Voucher",
		filters=filters,
		fields=VOUCHER_LIST_FIELDS,
		order_by="modified desc",
		limit_page_length=0,
	)


def _pending_for_me(my_rows, names=None):
	"""Pending vouchers the user may approve now (confirmed by `get_approval_block`)."""
	result = []
	for row in _assigned_vouchers(my_rows, "Sent for Approval", names):
		doc = frappe.get_doc("E-Voucher", row.name)
		_approver_row, blocked = get_approval_block(doc)
		if not blocked:
			result.append({field: row[field] for field in VOUCHER_LIST_FIELDS})
	return result


def _my_approver_rows():
	"""E-Voucher Approver rows whose approver_user is the session user."""
	return frappe.get_all("E-Voucher Approver", filters={"approver_user": frappe.session.user}, pluck="name")


STAT_STATES = {"Approved": "approved", "Sent for Approval": "pending", "Rejected": "rejected"}


@frappe.whitelist()
def get_voucher_stats(kind: str):
	"""Counts (never rows) for the stat tiles above each dashboard list.

	Scoped exactly like the list it sits on; nothing here decides eligibility:
	  - "mine":   the caller's own vouchers (`owner` = session user), as in
	              `get_my_vouchers`. total = all of them, whatever the state.
	  - "review": pending = the length of `get_vouchers_to_review()` itself, so the
	              tile always matches the list. approved/rejected count the vouchers
	              whose approver row belongs to the caller
	              (`E-Voucher Approver.approver_user` = session user) — the same
	              "assigned approver" link `get_vouchers_to_review` uses — and that
	              the caller can read. total = every other state + that pending, so
	              the tiles always add up.
	"""
	stats = {"total": 0, "approved": 0, "pending": 0, "rejected": 0}
	if kind == "mine":
		filters = {"owner": frappe.session.user}
		get_rows = frappe.get_all
	elif kind == "review":
		my_rows = _my_approver_rows()
		if not my_rows:
			return stats
		filters = {"approver": ["in", my_rows]}
		get_rows = frappe.get_list
	else:
		frappe.throw(_("Unknown list."))

	rows = get_rows(
		"E-Voucher",
		filters=filters,
		fields=["workflow_state", "count(name) as n"],
		group_by="workflow_state",
	)
	for row in rows:
		if kind == "review" and row.workflow_state == "Sent for Approval":
			continue  # counted below, from the review list itself
		stats["total"] += row.n
		if key := STAT_STATES.get(row.workflow_state):
			stats[key] = row.n

	if kind == "review":
		stats["pending"] = len(get_vouchers_to_review())
		stats["total"] += stats["pending"]
	return stats


@frappe.whitelist()
def get_e_voucher_display_names(voucher: str):
	"""Readable names for the IDs a voucher links to (display only).

	`employee` / `actual_supplier` link to Supplier, `approver` to E-Voucher Approver,
	`admin_log` to Administrative Log (its description) and `project` to Project (its
	project name); the detail screen shows these next to the bare IDs. Gated by the
	voucher's own read permission, so a user who may open the voucher sees its names even
	without access to those masters.
	"""
	if not voucher or not frappe.db.exists("E-Voucher", voucher):
		frappe.throw(_("E-Voucher not found."), frappe.DoesNotExistError)
	frappe.has_permission("E-Voucher", "read", doc=voucher, throw=True)

	values = frappe.db.get_value(
		"E-Voucher",
		voucher,
		["employee", "actual_supplier", "approver", "admin_log", "project"],
		as_dict=True,
	)
	return _link_titles(values)


# Link field on E-Voucher -> (linked doctype, field holding its readable name).
LINK_TITLE_FIELDS = {
	"employee": ("Supplier", "supplier_name"),
	"actual_supplier": ("Supplier", "supplier_name"),
	"approver": ("E-Voucher Approver", "approver_name"),
	"admin_log": ("Administrative Log", "description"),
	"project": ("Project", "project_name"),
}


def _link_titles(values, check_permission=False):
	"""{employee_name, actual_supplier_name, approver_name, admin_log_name, project_name}
	for the IDs in `values`. With `check_permission`, a name is only returned for a record
	the user could pick in its Link field (select or read permission)."""
	names = {}
	for field, (doctype, title_field) in LINK_TITLE_FIELDS.items():
		name = values.get(field)
		title = None
		if name and (not check_permission or _can_pick(doctype, name)):
			title = frappe.db.get_value(doctype, name, title_field)
		names[f"{field}_name"] = title
	return names


def _can_pick(doctype, name):
	"""Whether the user could pick this record in a Link field: select or read permission,
	as frappe.desk.search.search_link requires."""
	return frappe.has_permission(doctype, "select", doc=name) or frappe.has_permission(
		doctype, "read", doc=name
	)


@frappe.whitelist()
def get_link_display_names(values: str | dict):
	"""Readable names for the IDs picked in the new-voucher wizard, before it is saved
	(the review step shows them). `values` holds any of the LINK_TITLE_FIELDS keys.
	Each record is checked with the user's own select/read permission."""
	if not frappe.has_permission("E-Voucher", "create"):
		frappe.throw(_("Not permitted to create an E-Voucher."), frappe.PermissionError)
	if isinstance(values, str):
		values = frappe.parse_json(values)
	values = {k: v for k, v in (values or {}).items() if k in LINK_TITLE_FIELDS and isinstance(v, str)}
	return _link_titles(values, check_permission=True)


# Workflow state (as Frappe records it in the "Workflow" comment) -> timeline action.
TIMELINE_ACTIONS = {
	"Sent for Approval": "sent",
	"Approved": "approved",
	"Rejected": "rejected",
}


def _comment_text(content):
	"""Comment HTML -> plain text for display. Frappe stores comments sanitized and
	HTML-escaped, so after dropping tags the entities (&amp;, &lt;…) are decoded back.
	The frontend renders this as text, never as HTML."""
	text = re.sub(r"<br\s*/?>|</p>|</div>|</li>", "\n", content or "", flags=re.I)
	text = html.unescape(strip_html(text))
	return re.sub(r"\n{3,}", "\n\n", text).strip()


@frappe.whitelist()
def get_e_voucher_timeline(voucher: str):
	"""Who created, sent, approved or rejected a voucher, and when — oldest first.

	Built only from what Frappe already records; there is no separate audit log:
	  - "created"   the voucher's own owner/creation
	  - workflow    the Comment (comment_type "Workflow") that frappe.model.workflow
	                .apply_workflow adds on every transition — the wizard's send, the
	                review screen's approve/reject and Desk all go through it
	  - "comment"   ordinary Desk comments on the voucher, shown as remarks
	  - "rejection_reason"  the reason an approver gave when rejecting (a Comment that
	                starts with REJECTION_REASON_PREFIX, by a user who had rejected the
	                voucher by then; from anyone else it stays an ordinary "comment")
	Access is the voucher's normal read permission, as slcpl_erpnext_app grants it.
	"""
	if not voucher or not frappe.db.exists("E-Voucher", voucher):
		frappe.throw(_("E-Voucher not found."), frappe.DoesNotExistError)
	frappe.has_permission("E-Voucher", "read", doc=voucher, throw=True)

	owner, creation = frappe.db.get_value("E-Voucher", voucher, ["owner", "creation"])
	entries = [{"action": "created", "state": None, "user": owner, "timestamp": creation, "remark": None}]

	comments = frappe.get_all(
		"Comment",
		filters={
			"reference_doctype": "E-Voucher",
			"reference_name": voucher,
			"comment_type": ["in", ["Workflow", "Comment"]],
		},
		fields=["comment_type", "content", "owner", "creation"],
		order_by="creation asc",
	)
	# When each user first rejected this voucher. A prefixed comment counts as a rejection
	# reason only from someone who had rejected it by then, so another user's ordinary comment
	# starting with the prefix can't pose as the approver's reason.
	rejected_at = {}
	for c in comments:
		if c.comment_type == "Workflow" and _comment_text(c.content) == "Rejected":
			rejected_at.setdefault(c.owner, c.creation)

	for c in comments:
		# `owner` is set by the server from the session. Not `comment_email`/`comment_by`:
		# frappe.desk.form.utils.add_comment stores those exactly as the caller sends them.
		user = c.owner
		if c.comment_type == "Workflow":
			state = _comment_text(c.content)
			entries.append(
				{
					"action": TIMELINE_ACTIONS.get(state, "state"),
					"state": state,
					"user": user,
					"timestamp": c.creation,
					"remark": None,
				}
			)
		else:
			remark = _comment_text(c.content)
			action = "comment"
			# submit_review_decision saves the approver's rejection reason this way.
			if (
				remark.startswith(REJECTION_REASON_PREFIX)
				and user in rejected_at
				and c.creation >= rejected_at[user]
			):
				action = "rejection_reason"
				remark = remark[len(REJECTION_REASON_PREFIX) :].strip()
			if remark:
				entries.append(
					{
						"action": action,
						"state": None,
						"user": user,
						"timestamp": c.creation,
						"remark": remark,
					}
				)

	entries.sort(key=lambda e: e["timestamp"])
	names = {}
	for e in entries:
		if e["user"] not in names:
			names[e["user"]] = get_fullname(e["user"])
		e["user_name"] = names[e["user"]]
	return entries
