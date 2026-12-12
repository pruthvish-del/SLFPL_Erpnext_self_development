# Copyright (c) 2026, canofy_technologies and Contributors
# See license.txt

import frappe
from frappe.tests.utils import FrappeTestCase
from frappe.utils import add_days, today

from slfl_erp_self_development.slfl_erp_self_development.doctype.process_improvement_project.process_improvement_project import (
	refresh_days_left,
)

DOCTYPE = "Process Improvement Project"


def make_project(**kwargs):
	return frappe.get_doc({"doctype": DOCTYPE, "project_name": "_Test Project", **kwargs}).insert()


class TestProcessImprovementProject(FrappeTestCase):
	def test_days_left(self):
		project = make_project(status="In Progress", due_date=add_days(today(), 5))
		self.assertEqual(project.days_left, 5)

		project.due_date = add_days(today(), -3)
		project.save()
		self.assertEqual(project.days_left, -3)

		project.status = "Completed"
		project.save()
		self.assertEqual(project.days_left, 0)

	def test_redmine_epic(self):
		project = make_project(redmine_epic=" #281 ")
		self.assertEqual(project.redmine_epic, "281")
		self.assertRaises(frappe.ValidationError, make_project, redmine_epic="EPIC-281")

	def test_nightly_refresh(self):
		project = make_project(status="Blocked", due_date=add_days(today(), -3))
		frappe.db.set_value(DOCTYPE, project.name, "days_left", 99, update_modified=False)
		refresh_days_left()
		self.assertEqual(frappe.db.get_value(DOCTYPE, project.name, "days_left"), -3)

	def test_tree_rules(self):
		parent = make_project(is_group=1)
		child = make_project(parent_process_improvement_project=parent.name)
		self.assertIn(
			child.name, frappe.get_all(DOCTYPE, {"name": ["descendants of", parent.name]}, pluck="name")
		)

		# a project that isn't a group can't be a parent
		self.assertRaises(frappe.ValidationError, make_project, parent_process_improvement_project=child.name)

		# a project can't be its own parent
		parent.parent_process_improvement_project = parent.name
		self.assertRaises(frappe.ValidationError, parent.save)
		parent.reload()

		# a parent with children can't be deleted or un-grouped
		self.assertRaises(frappe.ValidationError, frappe.delete_doc, DOCTYPE, parent.name)
		parent.is_group = 0
		self.assertRaises(frappe.ValidationError, parent.save)


class TestProcessImprovementBoardAPI(FrappeTestCase):
	"""page/process_improvement_board/api.py: the board saves through the real document."""

	def test_set_value_saves_through_document(self):
		from slfl_erp_self_development.slfl_erp_self_development.page.process_improvement_board import api

		project = make_project(status="In Progress")
		row = api.set_value(project.name, "due_date", add_days(today(), -2))
		self.assertEqual(row.days_left, -2)  # validate() ran
		row = api.set_value(project.name, "redmine_epic", "#281")
		self.assertEqual(row.redmine_epic, "281")

	def test_refuses_fields_not_on_the_board(self):
		from slfl_erp_self_development.slfl_erp_self_development.page.process_improvement_board import api

		project = make_project()
		self.assertRaises(frappe.ValidationError, api.set_value, project.name, "days_left", 5)
		self.assertRaises(frappe.ValidationError, api.set_value, project.name, "owner", "x@example.com")

	def test_needs_write_permission(self):
		from slfl_erp_self_development.slfl_erp_self_development.page.process_improvement_board import api

		project = make_project()
		frappe.set_user("Guest")
		try:
			self.assertRaises(frappe.PermissionError, api.set_value, project.name, "status", "Blocked")
		finally:
			frappe.set_user("Administrator")

	def test_updates_and_history(self):
		from slfl_erp_self_development.slfl_erp_self_development.page.process_improvement_board import api

		project = make_project(status="Not Started")
		# Frappe skips Track Changes (Version) while tests run; switch that off for this save only.
		frappe.flags.in_test = False
		try:
			api.set_value(project.name, "status", "In Progress")
		finally:
			frappe.flags.in_test = True
		entries = api.add_update(project.name, "Deployed POC <b>to preprod</b>\nnext: QA")
		texts = [e["text"] for e in entries]
		self.assertIn(
			"Deployed POC <b>to preprod</b>\nnext: QA", texts
		)  # stored escaped, returned as plain text
		self.assertTrue(any(e["kind"] == "change" and "In Progress" in e["text"] for e in entries))
		self.assertRaises(frappe.ValidationError, api.add_update, project.name, "   ")

	def test_get_board(self):
		from slfl_erp_self_development.slfl_erp_self_development.page.process_improvement_board import api

		parent = make_project(is_group=1)
		make_project(parent_process_improvement_project=parent.name)
		board = api.get_board()
		self.assertTrue(board["can_write"])
		self.assertIn(parent.name, [r.name for r in board["rows"]])

	def test_new_statuses_and_deployment_feedback(self):
		from slfl_erp_self_development.slfl_erp_self_development.page.process_improvement_board import api

		project = make_project(status="Requirements Updated")
		for status in ("Under Testing", "Deployed to Production"):
			row = api.set_value(project.name, "status", status)
			self.assertEqual(row.status, status)
		api.set_values(project.name, {"deployment_feedback": "Users happy; one report slow"})
		self.assertEqual(api.get_project(project.name)["deployment_feedback"], "Users happy; one report slow")
		self.assertRaises(frappe.ValidationError, api.set_value, project.name, "status", "Shipped")
		# Project Name is now a one-line Data field (max 140 characters).
		self.assertEqual(frappe.get_meta(DOCTYPE).get_field("project_name").fieldtype, "Data")

	def test_milestones_optional(self):
		# no milestones at all
		self.assertEqual(len(make_project().milestones), 0)
		# an empty row (status left at its default) is dropped; named rows are kept in order
		project = make_project(
			milestones=[{"milestone": ""}, {"milestone": "  Go-live  "}, {"status": "Pending"}]
		)
		self.assertEqual([m.milestone for m in project.milestones], ["Go-live"])
		self.assertEqual(project.milestones[0].idx, 1)
		# a row with details but no name is refused
		with self.assertRaises(frappe.ValidationError):
			make_project(milestones=[{"due_date": add_days(today(), 5)}])

	def test_owner_effort_milestones(self):
		from slfl_erp_self_development.slfl_erp_self_development.page.process_improvement_board import api

		meta = frappe.get_meta(DOCTYPE)
		self.assertIsNone(meta.get_field("percent_complete"))
		self.assertEqual(meta.get_field("project_owner").options, "User")

		project = make_project(
			project_owner="Administrator",
			estimated_hours=10,
			actual_hours=12.5,
			milestones=[
				{"milestone": "Requirements", "completed_on": add_days(today(), -2)},
				{"milestone": "UAT", "status": "Done"},
				{"milestone": "Go-live", "due_date": add_days(today(), 9)},
				{"milestone": "Dev", "due_date": add_days(today(), 3), "status": "In Progress"},
			],
		)
		self.assertEqual(project.owner_name, frappe.db.get_value("User", "Administrator", "full_name"))
		ms = {m.milestone: m for m in project.milestones}
		self.assertEqual(ms["Requirements"].status, "Done")  # date on a Pending row marks it Done
		self.assertEqual(str(ms["UAT"].completed_on), today())  # Done without a date gets today
		# reopening clears the date
		project.milestones[1].status = "In Progress"
		project.save()
		self.assertIsNone(project.milestones[1].completed_on)

		row = next(r for r in api.get_board()["rows"] if r.name == project.name)
		self.assertEqual((row.milestones_done, row.milestones_total), (1, 4))
		self.assertEqual(row.next_milestone, "Dev")  # earliest due date among open ones
		self.assertEqual(row.actual_hours, 12.5)
		self.assertEqual(len(api.get_project(project.name)["milestones"]), 4)
		# a Done milestone set back to Pending stays Pending and loses its date
		project.milestones[0].status = "Pending"
		project.save()
		self.assertEqual(project.milestones[0].status, "Pending")
		self.assertIsNone(project.milestones[0].completed_on)
		# ...and a new date marks it Done again
		project.milestones[0].completed_on = today()
		project.save()
		self.assertEqual(project.milestones[0].status, "Done")

		row = api.set_values(project.name, {"estimated_hours": 20, "project_owner": "Administrator"})
		self.assertEqual(row.estimated_hours, 20)
		self.assertRaises(frappe.ValidationError, api.set_value, project.name, "percent_complete", 50)
		self.assertRaises(
			frappe.ValidationError, api.set_value, project.name, "project_owner", "nobody@example.invalid"
		)
		self.assertRaises(frappe.ValidationError, api.set_value, project.name, "actual_hours", -1)
