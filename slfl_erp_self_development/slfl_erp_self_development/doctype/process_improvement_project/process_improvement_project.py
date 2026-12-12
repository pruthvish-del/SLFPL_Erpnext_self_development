# Copyright (c) 2026, canofy_technologies and contributors
# For license information, please see license.txt

import frappe
from frappe import _
from frappe.utils import date_diff, flt, today
from frappe.utils.nestedset import NestedSet

DOCTYPE = "Process Improvement Project"


class ProcessImprovementProject(NestedSet):
	"""One project in the tracker. Projects form a tree: a project with Is Group ticked
	can have sub-projects, which point to it through Parent Project."""

	nsm_parent_field = "parent_process_improvement_project"

	def validate(self):
		self.validate_parent()
		self.validate_redmine_epic()
		self.validate_owner()
		self.validate_effort()
		self.clean_milestones()
		self.update_milestones()
		self.days_left = get_days_left(self.due_date, self.status)

	def validate_redmine_epic(self):
		"""Store only the ticket number: "#281", " 281 " → "281"."""
		epic = (self.redmine_epic or "").strip().lstrip("#").strip()
		if epic and not epic.isdigit():
			frappe.throw(_("Redmine Epic must be a ticket number, for example 281."))
		self.redmine_epic = epic

	def validate_owner(self):
		"""Owner must be an existing user. Checked here because Frappe v15 skips its own Link
		check when the link has a fetched field (Owner Name) and the user doesn't exist."""
		if self.project_owner and not frappe.db.exists("User", self.project_owner):
			frappe.throw(
				_("Owner {0} is not a user. Pick the owner from the list.").format(self.project_owner),
				frappe.LinkValidationError,
			)

	def validate_effort(self):
		for fieldname in ("estimated_hours", "actual_hours"):
			if flt(self.get(fieldname)) < 0:
				frappe.throw(_("{0} can't be negative.").format(_(self.meta.get_label(fieldname))))

	def clean_milestones(self):
		"""Milestones are optional. A row left empty (no name, dates, remarks or progress) is
		dropped, so an accidental blank row never blocks the save. A row with details but no
		name is refused: the board and history show milestones by name."""
		kept = []
		for row in self.milestones:
			row.milestone = (row.milestone or "").strip()
			if row.milestone:
				kept.append(row)
			elif (
				row.due_date
				or row.completed_on
				or (row.remarks or "").strip()
				or row.status in ("In Progress", "Done")
			):
				frappe.throw(
					_("Milestones row {0}: give the milestone a name, or clear the row.").format(row.idx)
				)
		if len(kept) != len(self.milestones):
			self.set("milestones", kept)
			for idx, row in enumerate(kept, start=1):
				row.idx = idx

	def update_milestones(self):
		"""Keep each milestone's Status and Completed On in step:
		- a Completed On date on a Pending milestone marks it Done;
		- Done without a date gets today's date;
		- In Progress or Pending (reopened from Done) clears the date."""
		before = self.get_doc_before_save()
		was_done = {r.name for r in (before.milestones if before else []) if r.status == "Done"}
		for row in self.milestones:
			if row.status in (None, "", "Pending") and row.name in was_done:
				# Set back from Done to Pending: drop the date, or the rule below would
				# immediately mark it Done again.
				row.completed_on = None
			elif row.completed_on and row.status in (None, "", "Pending"):
				row.status = "Done"
			elif row.status == "Done" and not row.completed_on:
				row.completed_on = today()
			elif row.status == "In Progress":
				row.completed_on = None

	def validate_parent(self):
		parent = self.parent_process_improvement_project
		if not parent:
			return
		if parent == self.name:
			frappe.throw(_("A project can't be its own Parent Project."))
		if not frappe.db.get_value(DOCTYPE, parent, "is_group"):
			frappe.throw(
				_("Parent Project {0} is not a group. Open it and tick Is Group first.").format(parent)
			)


def get_days_left(due_date, status):
	"""Due Date minus today; 0 (hidden on the form and list) when there is no Due Date
	or the project is Completed. Same rule as the original Excel tracker."""
	if due_date and status != "Completed":
		return date_diff(due_date, today())
	return 0


def refresh_days_left():
	"""Daily job (hooks.scheduler_events): keep Days Left counting down on open projects.
	Writes only the rows whose value changed, without touching their Last Modified time."""
	rows = frappe.get_all(
		DOCTYPE,
		filters={"due_date": ["is", "set"], "status": ["!=", "Completed"]},
		fields=["name", "due_date", "status", "days_left"],
	)
	for row in rows:
		days_left = get_days_left(row.due_date, row.status)
		if days_left != row.days_left:
			frappe.db.set_value(DOCTYPE, row.name, "days_left", days_left, update_modified=False)
