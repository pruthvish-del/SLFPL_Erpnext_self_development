// Copyright (c) 2026, canofy_technologies and contributors
// For license information, please see license.txt

const PROCESS_IMPROVEMENT_REDMINE_URL = "https://redmine.canofytech.com/issues/";

frappe.ui.form.on("Process Improvement Project", {
	refresh(frm) {
		if (frm.doc.redmine_epic) {
			frm.add_web_link(
				PROCESS_IMPROVEMENT_REDMINE_URL + encodeURIComponent(frm.doc.redmine_epic),
				__("Open Redmine #{0}", [frm.doc.redmine_epic])
			);
		}
	},
	setup(frm) {
		// Parent Project lists only group projects, and never the open project itself.
		frm.set_query("parent_process_improvement_project", () => ({
			filters: [
				["Process Improvement Project", "is_group", "=", 1],
				["Process Improvement Project", "name", "!=", frm.doc.name || ""],
			],
		}));
	},
});
