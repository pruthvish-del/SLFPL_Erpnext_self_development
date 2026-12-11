"""Remove what the Task Flow Tracker left behind after its rename to Process Improvement Project.

The new DocType, page, workspace and number cards are created by the normal migrate. The old
ones are not removed by it (orphan DocTypes are, but only after this; pages, workspaces and
fixture records never are), so they are deleted here. Records are not moved: there are none in
production. If a site does have Task Flow Tracker records, the patch stops instead of dropping
them, so they can be moved first.
"""

import frappe

OLD_DOCTYPE = "Task Flow Tracker"
OLD_PAGE = "task-flow-board"
OLD_WORKSPACE = "Task Flow"


def execute():
	if frappe.db.table_exists(OLD_DOCTYPE) and frappe.db.count(OLD_DOCTYPE):
		frappe.throw(
			f"{frappe.db.count(OLD_DOCTYPE)} {OLD_DOCTYPE} record(s) exist on this site. "
			"Move them to Process Improvement Project before migrating; nothing was deleted."
		)

	for name in frappe.get_all("Number Card", filters={"name": ["like", "TFT %"]}, pluck="name"):
		frappe.delete_doc("Number Card", name, force=True, ignore_permissions=True)
	if frappe.db.exists("Workspace", OLD_WORKSPACE):
		frappe.delete_doc("Workspace", OLD_WORKSPACE, force=True, ignore_permissions=True)
	if frappe.db.exists("Page", OLD_PAGE):
		frappe.delete_doc("Page", OLD_PAGE, force=True, ignore_permissions=True)
	if frappe.db.exists("DocType", OLD_DOCTYPE):
		frappe.delete_doc("DocType", OLD_DOCTYPE, force=True, ignore_permissions=True)
	# Deleting the DocType leaves its (empty, checked above) table behind.
	frappe.db.sql_ddl(f"drop table if exists `tab{OLD_DOCTYPE}`")
