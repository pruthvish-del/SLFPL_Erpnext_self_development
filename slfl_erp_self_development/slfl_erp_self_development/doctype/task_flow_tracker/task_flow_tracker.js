// Copyright (c) 2026, canofy_technologies and contributors
// For license information, please see license.txt

const TASK_FLOW_REDMINE_URL = "https://redmine.canofytech.com/issues/";

frappe.ui.form.on("Task Flow Tracker", {
	refresh(frm) {
		if (frm.doc.redmine_epic) {
			frm.add_web_link(
				TASK_FLOW_REDMINE_URL + encodeURIComponent(frm.doc.redmine_epic),
				__("Open Redmine #{0}", [frm.doc.redmine_epic])
			);
		}
	},
	setup(frm) {
		// Parent Project lists only group projects, and never the open project itself.
		frm.set_query("parent_task_flow_tracker", () => ({
			filters: [
				["Task Flow Tracker", "is_group", "=", 1],
				["Task Flow Tracker", "name", "!=", frm.doc.name || ""],
			],
		}));
	},
});
