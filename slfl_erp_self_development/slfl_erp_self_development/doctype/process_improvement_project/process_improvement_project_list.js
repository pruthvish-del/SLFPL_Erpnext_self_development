// Copyright (c) 2026, canofy_technologies and contributors
// For license information, please see license.txt

// Status colours as in the original Excel tracker; Days Left red when overdue,
// blank when there is no Due Date or the project is Completed.
const PROCESS_IMPROVEMENT_STATUS_COLOURS = {
	"Not Started": "gray",
	"Requirements Updated": "purple",
	"In Progress": "blue",
	"Under Testing": "orange",
	"Deployed to Production": "cyan",
	"On Hold": "yellow",
	Blocked: "red",
	Completed: "green",
};

frappe.listview_settings["Process Improvement Project"] = {
	add_fields: ["status", "due_date", "days_left", "redmine_epic"],
	get_indicator(doc) {
		if (!doc.status) return [__("No Status"), "light-gray", "status,is,not set"];
		return [
			__(doc.status),
			PROCESS_IMPROVEMENT_STATUS_COLOURS[doc.status] || "gray",
			"status,=," + doc.status,
		];
	},
	formatters: {
		days_left(value, df, doc) {
			if (!doc.due_date || doc.status === "Completed") return "";
			const days = cint(value);
			if (days < 0)
				return `<span class="text-danger" style="font-weight: 600">${days}</span>`;
			return String(days);
		},
		// Shown when Redmine Epic is added as a list column (List Settings / Report view).
		redmine_epic(value) {
			if (!value) return "";
			const url = "https://redmine.canofytech.com/issues/" + encodeURIComponent(value);
			return `<a href="${url}" target="_blank" rel="noopener" onclick="event.stopPropagation()">#${frappe.utils.escape_html(
				value
			)} ↗</a>`;
		},
	},
};
