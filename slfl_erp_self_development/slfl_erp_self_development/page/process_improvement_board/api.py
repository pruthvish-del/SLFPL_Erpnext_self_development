# Copyright (c) 2026, canofy_technologies and contributors
# For license information, please see license.txt

"""
API for the Process Improvement Board page (/app/process-improvement-board).

Every read goes through frappe.get_list / has_permission, and every change goes through
Document.save(), so the Process Improvement Project's own rules (Days Left, parent must be a group,
Redmine Epic number only) and Track Changes apply exactly as they do on the normal form.
"""

import html
import json
import re

import frappe
from frappe import _
from frappe.utils import cint, escape_html, get_fullname, strip_html_tags

DOCTYPE = "Process Improvement Project"

BOARD_FIELDS = [
	"name",
	"project_name",
	"status",
	"project_owner",
	"owner_name",
	"priority",
	"due_date",
	"start_date",
	"days_left",
	"estimated_hours",
	"actual_hours",
	"action_pending",
	"redmine_epic",
	"parent_process_improvement_project",
	"is_group",
]

# Fields the board (inline cells and the Edit dialog) may change. Anything else is refused.
EDITABLE_FIELDS = {
	"project_name",
	"status",
	"project_owner",
	"priority",
	"due_date",
	"start_date",
	"estimated_hours",
	"actual_hours",
	"action_pending",
	"redmine_epic",
	"client_internal",
	"client_name",
	"project_type",
	"project_description",
	"remarks",
	"deployment_feedback",
	"is_group",
	"parent_process_improvement_project",
}


# Worked out by the system, not changed by people: left out of the update history.
HISTORY_SKIP = {"days_left", "lft", "rgt", "old_parent", "owner_name"}


@frappe.whitelist()
def get_board():
	"""All projects the user can read, with the fields the board shows."""
	rows = _with_milestones(
		frappe.get_list(DOCTYPE, fields=BOARD_FIELDS, order_by="name asc", limit_page_length=0)
	)
	return {
		"rows": rows,
		"can_write": bool(frappe.has_permission(DOCTYPE, "write")),
		"user_fullname": get_fullname(frappe.session.user),
	}


def _with_milestones(rows):
	"""Add milestones_total, milestones_done and the next open milestone (by due date) to
	each board row. Only called with rows the user may already read."""
	if not rows:
		return rows
	by_parent = {}
	for m in frappe.get_all(
		"Task Flow Milestone",
		filters={"parenttype": DOCTYPE, "parent": ["in", [r.name for r in rows]]},
		fields=["parent", "milestone", "due_date", "status"],
		order_by="idx asc",
	):
		by_parent.setdefault(m.parent, []).append(m)
	for row in rows:
		items = by_parent.get(row.name, [])
		open_items = [m for m in items if m.status != "Done"]
		nxt = min(open_items, key=lambda m: (m.due_date is None, m.due_date or "")) if open_items else None
		row.milestones_total = len(items)
		row.milestones_done = len(items) - len(open_items)
		row.next_milestone = nxt.milestone if nxt else None
		row.next_milestone_due = nxt.due_date if nxt else None
	return rows


@frappe.whitelist()
def get_project(name: str):
	"""Every editable field of one project, for the Edit dialog, plus its milestones
	(shown read-only there; they are edited on the full form)."""
	doc = frappe.get_doc(DOCTYPE, name)
	doc.check_permission("read")
	out = {
		field: doc.get(field) for field in [*EDITABLE_FIELDS, "name", "days_left", "modified", "owner_name"]
	}
	out["milestones"] = [
		{"milestone": m.milestone, "due_date": m.due_date, "status": m.status, "completed_on": m.completed_on}
		for m in doc.milestones
	]
	return out


@frappe.whitelist(methods=["POST"])
def set_value(name: str, fieldname: str, value: str | int | float | None = None):
	"""Change one field of one project and return the project's board row."""
	return set_values(name, json.dumps({fieldname: value}))


@frappe.whitelist(methods=["POST"])
def set_values(name: str, values: str | dict):
	"""Change several fields of one project in one save (Edit dialog). Returns the board row."""
	values = json.loads(values) if isinstance(values, str) else (values or {})
	refused = sorted(set(values) - EDITABLE_FIELDS)
	if refused:
		frappe.throw(_("These fields can't be changed from the board: {0}").format(", ".join(refused)))

	doc = frappe.get_doc(DOCTYPE, name)
	doc.check_permission("write")
	for fieldname, value in values.items():
		if fieldname in ("is_group",):
			value = cint(value)
		doc.set(fieldname, value if value not in ("", None) else None)
	doc.save()
	return _with_milestones(frappe.get_list(DOCTYPE, filters={"name": doc.name}, fields=BOARD_FIELDS))[0]


@frappe.whitelist()
def get_updates(name: str):
	"""Posted updates (comments) and field changes (Track Changes), newest first."""
	frappe.has_permission(DOCTYPE, "read", name, throw=True)
	meta = frappe.get_meta(DOCTYPE)
	entries = []

	for c in frappe.get_all(
		"Comment",
		filters={"reference_doctype": DOCTYPE, "reference_name": name, "comment_type": "Comment"},
		fields=["content", "owner", "creation"],
	):
		# plain text only: the page shows it escaped, line breaks kept
		text = html.unescape(strip_html_tags(re.sub(r"<br\s*/?>|</p>", "\n", c.content or ""))).strip()
		entries.append({"kind": "update", "text": text, "by": get_fullname(c.owner), "at": c.creation})

	for v in frappe.get_all(
		"Version", filters={"ref_doctype": DOCTYPE, "docname": name}, fields=["data", "owner", "creation"]
	):
		data = json.loads(v.data or "{}")
		for fieldname, old, new in data.get("changed", []):
			df = meta.get_field(fieldname)
			if not df or fieldname in HISTORY_SKIP:
				continue
			label = _(df.label)
			if df.fieldtype in ("Text", "Small Text", "Text Editor"):
				text = _("{0} updated").format(label)
			else:
				text = f"{label}: {old if old not in (None, '') else '—'} → {new if new not in (None, '') else '—'}"
			entries.append({"kind": "change", "text": text, "by": get_fullname(v.owner), "at": v.creation})

	entries.sort(key=lambda e: e["at"], reverse=True)
	return entries[:100]


@frappe.whitelist(methods=["POST"])
def add_update(name: str, text: str):
	"""Post a dated update on a project. Saved as a comment, so it also shows on the form."""
	text = (text or "").strip()
	if not text:
		frappe.throw(_("Write what changed first."))
	doc = frappe.get_doc(DOCTYPE, name)
	doc.check_permission("read")
	doc.add_comment("Comment", escape_html(text).replace("\n", "<br>"))
	return get_updates(name)
