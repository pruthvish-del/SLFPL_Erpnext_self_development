// Copyright (c) 2026, canofy_technologies and contributors
// For license information, please see license.txt

// Process Improvement Board (/app/process-improvement-board)
// One page to keep the Process Improvement Project up to date when the list is long:
// key columns only (more under "Columns"), edits saved in place, filters and search,
// parent / sub-project tree collapsed by default, and an Edit dialog with every field
// plus the project's update history. All saves go through page/process_improvement_board/api.py,
// which saves the real Process Improvement Project record (same rules and Track Changes as the form).

const TFB_API =
	"slfl_erp_self_development.slfl_erp_self_development.page.process_improvement_board.api.";
const TFB_REDMINE = "https://redmine.canofytech.com/issues/";
const TFB_STATUSES = [
	"Not Started",
	"Requirements Updated",
	"In Progress",
	"Under Testing",
	"Deployed to Production",
	"On Hold",
	"Blocked",
	"Completed",
];
const TFB_PRIORITIES = ["High", "Medium", "Low"];
const TFB_TYPES = [
	"Development",
	"Deployment / DevOps",
	"Compliance / Audit",
	"Documentation",
	"Data / Reporting",
	"Support / Maintenance",
	"Other",
];
// Board columns: the important ones show by default; the rest can be switched on per person.
const TFB_COLS = [
	{ key: "status", label: __("Status"), on: true },
	{ key: "owner", label: __("Owner"), on: true },
	{ key: "due", label: __("Due date"), on: true },
	{ key: "priority", label: __("Priority"), on: true },
	{ key: "milestones", label: __("Milestones"), on: true },
	{ key: "effort", label: __("Effort (hours)"), on: false },
	{ key: "action", label: __("Action pending"), on: false },
	{ key: "redmine", label: __("Redmine Epic"), on: false },
];
// board column key -> Process Improvement Project fieldname
const TFB_FIELD = {
	status: "status",
	owner: "project_owner",
	due: "due_date",
	priority: "priority",
	action: "action_pending",
	redmine: "redmine_epic",
};

frappe.pages["process-improvement-board"].on_page_load = function (wrapper) {
	const page = frappe.ui.make_app_page({
		parent: wrapper,
		title: __("Process Improvement Board"),
		single_column: true,
	});
	wrapper.process_improvement_board = new ProcessImprovementBoard(page);
};

frappe.pages["process-improvement-board"].on_page_show = function (wrapper) {
	if (wrapper.process_improvement_board) wrapper.process_improvement_board.load();
};

class ProcessImprovementBoard {
	constructor(page) {
		this.page = page;
		this.rows = [];
		this.byId = {};
		this.children = {};
		this.expanded = new Set();
		this.shownCols = new Set(TFB_COLS.filter((c) => c.on).map((c) => c.key));
		this.tab = "all";
		this.ownerFilter = "";
		this.sort = "attention";
		this.search = "";
		this.lastChange = null;
		this.storeKey = "process_improvement_board:" + frappe.session.user;

		page.set_primary_action(
			__("Add Project"),
			() => frappe.new_doc("Process Improvement Project"),
			"add"
		);
		page.set_secondary_action(__("Refresh"), () => this.load(), "refresh");
		page.add_menu_item(__("Process Improvement List"), () =>
			frappe.set_route("List", "Process Improvement Project")
		);
		page.add_menu_item(__("Process Improvement Tree"), () =>
			frappe.set_route("Tree", "Process Improvement Project")
		);

		this.make();
		this.restoreView();
	}

	// ---------- layout ----------
	make() {
		this.page.main.html(`
			<div class="tfb">
				<div class="tfb-tiles" role="group" aria-label="${__("Status counts")}"></div>
				<div class="tfb-bar">
					<div class="tfb-tabs" role="tablist"></div>
					<span class="tfb-grow"></span>
					<input type="search" class="tfb-field tfb-search" placeholder="${__(
						"Search name or PIP-…"
					)}" aria-label="${__("Search projects")}">
					<select class="tfb-field tfb-owner" aria-label="${__("Owner")}"></select>
					<select class="tfb-field tfb-sort" aria-label="${__("Sort")}">
						<option value="attention">${__("Needs attention first")}</option>
						<option value="id">${__("By ID")}</option>
						<option value="due">${__("By due date")}</option>
					</select>
					<button type="button" class="btn btn-default btn-sm tfb-expand"></button>
					<details class="tfb-colpick">
						<summary class="btn btn-default btn-sm">${__("Columns")}</summary>
						<div class="tfb-colmenu"></div>
					</details>
				</div>
				<div class="tfb-tablebox">
					<table class="tfb-table">
						<thead><tr class="tfb-head"></tr></thead>
						<tbody class="tfb-rows"></tbody>
					</table>
					<div class="tfb-empty" hidden></div>
				</div>
				<div class="tfb-foot">
					<span class="tfb-count"></span>
					<span>${__(
						"Red row = overdue · amber row = due within 3 days · press / to search · more fields under Columns or Edit"
					)}</span>
				</div>
			</div>`);
		this.$ = this.page.main.find(".tfb");
		this.bind();
	}

	bind() {
		const $root = this.$;
		$root.on("click", "[data-toggle]", (e) => {
			const id = e.currentTarget.dataset.toggle;
			this.expanded.has(id) ? this.expanded.delete(id) : this.expanded.add(id);
			this.render();
		});
		$root.on("click", "[data-open]", (e) => this.openEdit(e.currentTarget.dataset.open));
		$root.on("click", ".tfb-tile", (e) => {
			const t = e.currentTarget.dataset.tab;
			this.tab = t === this.tab ? "all" : t;
			this.render();
		});
		$root.on("click", ".tfb-tab", (e) => {
			this.tab = e.currentTarget.dataset.tab;
			this.render();
		});
		$root.on("click", ".tfb-expand", () => {
			const groups = Object.keys(this.children);
			const all = groups.every((k) => this.expanded.has(k));
			groups.forEach((k) => (all ? this.expanded.delete(k) : this.expanded.add(k)));
			this.render();
		});
		$root.on("change", "[data-col]", (e) => {
			const key = e.currentTarget.dataset.col;
			e.currentTarget.checked ? this.shownCols.add(key) : this.shownCols.delete(key);
			this.render();
			$root.find(".tfb-colpick")[0].open = true;
		});
		$root.on("change", "[data-f]", (e) => {
			const el = e.currentTarget;
			this.saveField(el.dataset.id, el.dataset.f, el.value);
		});
		$root.on("input", ".tfb-search", (e) => {
			this.search = e.currentTarget.value.trim().toLowerCase();
			this.render();
		});
		$root.on("change", ".tfb-owner", (e) => {
			this.ownerFilter = e.currentTarget.value;
			this.render();
		});
		$root.on("change", ".tfb-sort", (e) => {
			this.sort = e.currentTarget.value;
			this.render();
		});
		$(document).on("click.tfb", (e) => {
			const pick = $root.find(".tfb-colpick")[0];
			if (pick && pick.open && !pick.contains(e.target)) pick.open = false;
		});
		$(document).on("keydown.tfb", (e) => {
			if (frappe.get_route_str() !== "process-improvement-board") return;
			const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
			if (e.key === "/" && !typing && !$(".modal.show").length) {
				e.preventDefault();
				$root.find(".tfb-search").trigger("focus");
			} else if (
				e.key === "Escape" &&
				document.activeElement.classList.contains("tfb-search")
			) {
				document.activeElement.value = "";
				this.search = "";
				this.render();
			}
		});
	}

	// ---------- data ----------
	load() {
		return frappe.call(TFB_API + "get_board").then((r) => {
			const data = r.message || {};
			this.canWrite = data.can_write;
			this.setRows(data.rows || []);
			this.fillOwners();
			this.render();
		});
	}

	setRows(rows) {
		this.rows = rows;
		this.byId = {};
		this.children = {};
		rows.forEach((p) => (this.byId[p.name] = p));
		rows.forEach((p) => {
			if (
				p.parent_process_improvement_project &&
				this.byId[p.parent_process_improvement_project]
			) {
				(this.children[p.parent_process_improvement_project] ||= []).push(p.name);
			}
		});
	}

	fillOwners() {
		// value = User ID, label = the owner's name
		const names = {};
		this.rows.forEach((p) => {
			if (p.project_owner) names[p.project_owner] = p.owner_name || p.project_owner;
		});
		const owners = Object.keys(names).sort((a, b) => names[a].localeCompare(names[b]));
		const esc = frappe.utils.escape_html;
		const $sel = this.$.find(".tfb-owner");
		$sel.html(
			`<option value="">${__("All owners")}</option>` +
				owners.map((o) => `<option value="${esc(o)}">${esc(names[o])}</option>`).join("")
		);
		$sel.val(owners.includes(this.ownerFilter) ? this.ownerFilter : "");
		this.$.find(".tfb-sort").val(this.sort);
	}

	// ---------- view memory ----------
	saveView() {
		try {
			localStorage.setItem(
				this.storeKey,
				JSON.stringify({
					tab: this.tab,
					cols: [...this.shownCols],
					expanded: [...this.expanded],
					owner: this.ownerFilter,
					sort: this.sort,
				})
			);
		} catch (e) {
			// storage blocked: the board still works, it just won't remember the view
		}
	}

	restoreView() {
		try {
			const v = JSON.parse(localStorage.getItem(this.storeKey) || "null");
			if (!v) return;
			this.tab = v.tab || "all";
			if (Array.isArray(v.cols))
				this.shownCols = new Set(v.cols.filter((k) => TFB_COLS.some((c) => c.key === k)));
			(v.expanded || []).forEach((id) => this.expanded.add(id));
			this.ownerFilter = v.owner || "";
			this.sort = v.sort || "attention";
		} catch (e) {
			// ignore a broken saved view
		}
	}

	// ---------- rules ----------
	daysLeft(p) {
		if (!p.due_date || p.status === "Completed") return null;
		return frappe.datetime.get_day_diff(p.due_date, frappe.datetime.get_today());
	}
	isOverdue(p) {
		const d = this.daysLeft(p);
		return d !== null && d < 0;
	}
	isSoon(p) {
		const d = this.daysLeft(p);
		return d !== null && d >= 0 && d <= 3;
	}
	isThisWeek(p) {
		const d = this.daysLeft(p);
		return d !== null && d >= 0 && d <= 7;
	}
	isMine(p) {
		return !!p.project_owner && p.project_owner === frappe.session.user;
	}
	tabs() {
		return [
			["all", __("All"), () => true],
			["mine", __("Mine"), (p) => this.isMine(p)],
			["overdue", __("Overdue"), (p) => this.isOverdue(p)],
			["week", __("Due this week"), (p) => this.isThisWeek(p)],
			["blocked", __("Blocked"), (p) => p.status === "Blocked"],
			["nostatus", __("No status"), (p) => !p.status],
			["open", __("Not completed"), (p) => p.status !== "Completed"],
			// reached from the count tiles only
			["inprogress", __("In Progress"), (p) => p.status === "In Progress", true],
			["completed", __("Completed"), (p) => p.status === "Completed", true],
		];
	}
	attentionRank(p) {
		if (this.isOverdue(p)) return 0;
		if (p.status === "Blocked") return 1;
		if (this.isSoon(p)) return 2;
		if (!p.status) return 3;
		if (p.status === "Completed") return 9;
		return 5;
	}
	sortList(list) {
		return list.slice().sort((a, b) => {
			if (this.sort === "attention")
				return (
					this.attentionRank(a) - this.attentionRank(b) || a.name.localeCompare(b.name)
				);
			if (this.sort === "due")
				return (
					(a.due_date || "9999").localeCompare(b.due_date || "9999") ||
					a.name.localeCompare(b.name)
				);
			return a.name.localeCompare(b.name);
		});
	}
	matches(p) {
		const tab = this.tabs().find((t) => t[0] === this.tab) || this.tabs()[0];
		const q = this.search;
		if (
			q &&
			!((p.project_name || "").toLowerCase().includes(q) || p.name.toLowerCase().includes(q))
		)
			return false;
		if (this.ownerFilter && p.project_owner !== this.ownerFilter) return false;
		return tab[2](p);
	}

	// ---------- rendering ----------
	render() {
		const tabs = this.tabs();
		if (!tabs.some((t) => t[0] === this.tab)) this.tab = "all";

		// tiles
		const count = (fn) => this.rows.filter(fn).length;
		const tiles = [
			[__("Total"), this.rows.length, "", "all"],
			[__("Overdue"), count((p) => this.isOverdue(p)), "red", "overdue"],
			[__("Due this week"), count((p) => this.isThisWeek(p)), "yellow", "week"],
			[__("Blocked"), count((p) => p.status === "Blocked"), "red", "blocked"],
			[__("In Progress"), count((p) => p.status === "In Progress"), "blue", "inprogress"],
			[__("No status"), count((p) => !p.status), "gray", "nostatus"],
			[__("Completed"), count((p) => p.status === "Completed"), "green", "completed"],
		];
		this.$.find(".tfb-tiles").html(
			tiles
				.map(
					([
						k,
						v,
						c,
						t,
					]) => `<button type="button" class="tfb-tile" data-tab="${t}" aria-pressed="${
						t === this.tab && t !== "all"
					}">
						<span class="tfb-k">${k}</span><span class="tfb-v ${c}">${v}</span></button>`
				)
				.join("")
		);

		// tabs
		this.$.find(".tfb-tabs").html(
			tabs
				.filter((t) => !t[3])
				.map(
					([
						key,
						label,
						fn,
					]) => `<button type="button" role="tab" class="tfb-tab" data-tab="${key}" aria-selected="${
						key === this.tab
					}">
						${label}<span class="tfb-c">${count(fn)}</span></button>`
				)
				.join("")
		);

		// columns + header
		const cols = TFB_COLS.filter((c) => this.shownCols.has(c.key));
		this.$.find(".tfb-head").html(
			`<th>${__("Project")}</th>${cols.map((c) => `<th>${c.label}</th>`).join("")}<th></th>`
		);
		this.$.find(".tfb-table").css("min-width", 460 + cols.length * 140 + "px");
		this.$.find(".tfb-colmenu").html(
			`<div class="tfb-hint">${__("Shown on the board. Every field is in Edit.")}</div>` +
				TFB_COLS.map(
					(c) =>
						`<label><input type="checkbox" data-col="${c.key}" ${
							this.shownCols.has(c.key) ? "checked" : ""
						}> ${c.label}</label>`
				).join("")
		);

		// rows: tree, with the parents of any matching sub-project shown dimmed
		const filtering = this.tab !== "all" || this.search || this.ownerFilter;
		const hits = new Set(this.rows.filter((p) => this.matches(p)).map((p) => p.name));
		const shown = new Set(hits);
		hits.forEach((id) => {
			let p = this.byId[id];
			while (
				p &&
				p.parent_process_improvement_project &&
				this.byId[p.parent_process_improvement_project]
			) {
				shown.add(p.parent_process_improvement_project);
				p = this.byId[p.parent_process_improvement_project];
			}
		});
		const out = [];
		const walk = (ids, depth) => {
			this.sortList(ids.map((i) => this.byId[i]).filter((p) => shown.has(p.name))).forEach(
				(p) => {
					out.push(this.rowHtml(p, depth, !hits.has(p.name), cols));
					const kids = this.children[p.name] || [];
					const open =
						this.expanded.has(p.name) || (filtering && kids.some((k) => shown.has(k)));
					if (kids.length && open) walk(kids, depth + 1);
				}
			);
		};
		walk(
			this.rows
				.filter(
					(p) =>
						!p.parent_process_improvement_project ||
						!this.byId[p.parent_process_improvement_project]
				)
				.map((p) => p.name),
			0
		);
		this.$.find(".tfb-rows").html(out.join(""));

		const emptyMsg =
			{
				overdue: __("Nothing is overdue. Nice."),
				week: __("Nothing is due in the next 7 days."),
				blocked: __("No blocked projects right now."),
				nostatus: __("Every project has a status."),
				mine: __("No projects with you as owner yet."),
			}[this.tab] ||
			__("No projects match these filters. Clear the search or pick another tab.");
		this.$.find(".tfb-empty")
			.text(
				this.rows.length
					? emptyMsg
					: __("No projects yet. Use Add Project to create the first one.")
			)
			.prop("hidden", hits.size > 0);
		this.$.find(".tfb-count").text(
			__("{0} of {1} projects shown", [hits.size, this.rows.length])
		);
		const groups = Object.keys(this.children);
		this.$.find(".tfb-expand").text(
			groups.length && groups.every((k) => this.expanded.has(k))
				? __("Collapse all")
				: __("Expand all")
		);
		this.saveView();
	}

	rowHtml(p, depth, isContext, cols) {
		const esc = frappe.utils.escape_html;
		const kids = this.children[p.name] || [];
		const d = this.daysLeft(p);
		const cls = [
			this.isOverdue(p) ? "tfb-overdue" : this.isSoon(p) ? "tfb-soon" : "",
			isContext ? "tfb-context" : "",
		].join(" ");
		const caret = kids.length
			? `<button type="button" class="tfb-caret" data-toggle="${
					p.name
			  }" aria-expanded="${this.expanded.has(p.name)}" aria-label="${__(
					"Show sub-projects of {0}",
					[p.name]
			  )}">
				<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M3 1.5 7 5 3 8.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button>`
			: `<span class="tfb-caret tfb-leaf"></span>`;
		const done = kids.filter((k) => this.byId[k].status === "Completed").length;
		return `<tr class="${cls}">
			<td><div class="tfb-namecell" style="padding-left:${depth * 22}px">${caret}
				<button type="button" class="tfb-pname" data-open="${p.name}" title="${esc(
			p.project_name || ""
		)}">${esc(p.project_name || p.name)}</button>
				<span class="tfb-pid">${p.name}</span>${
			kids.length
				? `<span class="tfb-kids" title="${__("Sub-projects completed")}">${__(
						"{0}/{1} sub done",
						[done, kids.length]
				  )}</span>`
				: ""
		}
			</div></td>
			${cols.map((c) => this.cellHtml(c.key, p, d)).join("")}
			<td><button type="button" class="btn btn-xs btn-default" data-open="${p.name}">${__(
			"Edit"
		)}</button></td>
		</tr>`;
	}

	cellHtml(key, p, d) {
		const esc = frappe.utils.escape_html;
		const ro = this.canWrite ? "" : "disabled";
		const a = (f) => `data-f="${f}" data-id="${p.name}" ${ro}`;
		if (key === "status") {
			const cls = p.status
				? "tfb-s-" + p.status.toLowerCase().replace(/ /g, "-")
				: "tfb-s-none";
			return `<td><select class="tfb-pill ${cls}" ${a("status")} aria-label="${__(
				"Status of {0}",
				[p.name]
			)}">
				<option value="" ${!p.status ? "selected" : ""}>${__("No status")}</option>
				${TFB_STATUSES.map(
					(s) =>
						`<option value="${s}" ${s === p.status ? "selected" : ""}>${__(
							s
						)}</option>`
				).join("")}</select></td>`;
		}
		// Owner is a User link: shown by name here, changed in the Edit dialog.
		if (key === "owner")
			return `<td><span class="tfb-owner-name" title="${esc(p.project_owner || "")}">${esc(
				p.owner_name || p.project_owner || "—"
			)}</span></td>`;
		if (key === "priority")
			return `<td><select class="tfb-cell ${
				p.priority === "High" ? "tfb-high" : ""
			}" style="width:88px" ${a("priority")} aria-label="${__("Priority of {0}", [p.name])}">
				<option value="">—</option>${TFB_PRIORITIES.map(
					(s) =>
						`<option value="${s}" ${s === p.priority ? "selected" : ""}>${__(
							s
						)}</option>`
				).join("")}</select></td>`;
		if (key === "due")
			return `<td><div class="tfb-due"><input type="date" class="tfb-cell tfb-date" value="${
				p.due_date || ""
			}" ${a("due_date")} aria-label="${__("Due date of {0}", [p.name])}">${this.dueChip(
				d
			)}</div></td>`;
		if (key === "milestones") {
			if (!p.milestones_total) return `<td><span class="text-muted">—</span></td>`;
			const pct = Math.round((100 * p.milestones_done) / p.milestones_total);
			const next = p.next_milestone
				? `<div class="tfb-ms-next" title="${esc(p.next_milestone)}">${__("Next")}: ${esc(
						p.next_milestone
				  )}${
						p.next_milestone_due
							? ` · ${frappe.datetime.str_to_user(p.next_milestone_due)}`
							: ""
				  }</div>`
				: "";
			return `<td><div class="tfb-ms"><span>${__("{0}/{1} done", [
				p.milestones_done,
				p.milestones_total,
			])}</span><span class="tfb-bar-mini" aria-hidden="true"><i style="width:${pct}%"></i></span></div>${next}</td>`;
		}
		if (key === "effort") {
			const est = flt(p.estimated_hours);
			const act = flt(p.actual_hours);
			if (!est && !act) return `<td><span class="text-muted">—</span></td>`;
			return `<td><span class="${est && act > est ? "tfb-neg" : ""}" title="${__(
				"Actual / Estimated hours"
			)}">${format_number(act, null, 1)} / ${format_number(est, null, 1)} h</span></td>`;
		}
		if (key === "action")
			return `<td><input class="tfb-cell tfb-action" value="${esc(
				p.action_pending || ""
			)}" title="${esc(p.action_pending || "")}" placeholder="${__("Add next step…")}" ${a(
				"action_pending"
			)} aria-label="${__("Action pending for {0}", [p.name])}"></td>`;
		if (key === "redmine")
			return `<td><div class="tfb-rm"><input class="tfb-cell" style="width:64px" value="${esc(
				p.redmine_epic || ""
			)}" placeholder="#" inputmode="numeric" ${a("redmine_epic")} aria-label="${__(
				"Redmine Epic of {0}",
				[p.name]
			)}">
				${
					p.redmine_epic
						? `<a href="${TFB_REDMINE}${encodeURIComponent(
								p.redmine_epic
						  )}" target="_blank" rel="noopener">${__("Open")} ↗</a>`
						: ""
				}</div></td>`;
		return "<td></td>";
	}

	dueChip(d) {
		if (d === null) return "";
		if (d < 0) return `<span class="tfb-chip tfb-neg">${__("{0}d late", [-d])}</span>`;
		if (d === 0) return `<span class="tfb-chip tfb-warn">${__("today")}</span>`;
		return `<span class="tfb-chip ${d <= 3 ? "tfb-warn" : ""}">${__("in {0}d", [d])}</span>`;
	}

	// ---------- saving ----------
	labelOf(fieldname) {
		const labels = {
			status: __("Status"),
			project_owner: __("Owner"),
			due_date: __("Due date"),
			priority: __("Priority"),
			estimated_hours: __("Estimated hours"),
			actual_hours: __("Actual hours"),
			action_pending: __("Action pending"),
			redmine_epic: __("Redmine Epic"),
		};
		return labels[fieldname] || fieldname;
	}

	saveField(name, fieldname, value, isUndo) {
		const p = this.byId[name];
		if (!p) return;
		const before = p[fieldname];
		if (String(before ?? "") === String(value ?? "")) return;
		return frappe
			.xcall(TFB_API + "set_value", { name, fieldname, value })
			.then((row) => {
				this.updateRow(row);
				if (isUndo) {
					frappe.show_alert(
						{ message: __("Undone on {0}", [name]), indicator: "blue" },
						3
					);
					return;
				}
				this.lastChange = { name, fieldname, before };
				const $alert = frappe.show_alert(
					{
						message: `${__("Saved {0} · {1}", [
							name,
							this.labelOf(fieldname),
						])} <a href="#" class="tfb-undo">${__("Undo")}</a>`,
						indicator: "green",
					},
					5
				);
				$alert.find(".tfb-undo").on("click", (e) => {
					e.preventDefault();
					$alert.remove();
					const c = this.lastChange;
					if (c) {
						this.lastChange = null;
						this.saveField(c.name, c.fieldname, c.before ?? "", true);
					}
				});
			})
			.catch(() => this.render()); // put the cell back to the saved value
	}

	updateRow(row) {
		const i = this.rows.findIndex((r) => r.name === row.name);
		if (i >= 0) this.rows[i] = row;
		else this.rows.push(row);
		this.setRows(this.rows);
		this.render();
	}

	// ---------- edit dialog ----------
	openEdit(name) {
		frappe.xcall(TFB_API + "get_project", { name }).then((doc) => this.showDialog(doc));
	}

	showDialog(doc) {
		const ro = !this.canWrite;
		const d = new frappe.ui.Dialog({
			title: `${doc.name} · ${__("Edit project")}`,
			size: "large",
			fields: [
				{
					fieldname: "project_name",
					label: __("Project Name"),
					fieldtype: "Data",
					reqd: 1,
					read_only: ro,
				},
				{ fieldname: "sb_main", fieldtype: "Section Break" },
				{
					fieldname: "status",
					label: __("Status"),
					fieldtype: "Select",
					options: ["", ...TFB_STATUSES].join("\n"),
					read_only: ro,
				},
				{
					fieldname: "priority",
					label: __("Priority"),
					fieldtype: "Select",
					options: ["", ...TFB_PRIORITIES].join("\n"),
					read_only: ro,
				},
				{
					fieldname: "project_owner",
					label: __("Owner"),
					fieldtype: "Link",
					options: "User",
					read_only: ro,
					get_query: () => ({ filters: { enabled: 1, user_type: "System User" } }),
				},
				{
					fieldname: "redmine_epic",
					label: __("Redmine Epic"),
					fieldtype: "Data",
					description: __("Ticket number, e.g. 281"),
					read_only: ro,
				},
				{ fieldname: "cb1", fieldtype: "Column Break" },
				{
					fieldname: "start_date",
					label: __("Start Date"),
					fieldtype: "Date",
					read_only: ro,
				},
				{ fieldname: "due_date", label: __("Due Date"), fieldtype: "Date", read_only: ro },
				{
					fieldname: "estimated_hours",
					label: __("Estimated Effort (Hours)"),
					fieldtype: "Float",
					precision: 1,
					read_only: ro,
				},
				{
					fieldname: "actual_hours",
					label: __("Actual Effort (Hours)"),
					fieldtype: "Float",
					precision: 1,
					read_only: ro,
				},
				{ fieldname: "days_info", fieldtype: "HTML" },
				{
					fieldname: "sb_detail",
					fieldtype: "Section Break",
					label: __("Details"),
					collapsible: 1,
				},
				{
					fieldname: "client_internal",
					label: __("Client / Internal"),
					fieldtype: "Select",
					options: ["", "Internal", "Client"].join("\n"),
					read_only: ro,
				},
				{
					fieldname: "client_name",
					label: __("Client Name"),
					fieldtype: "Data",
					read_only: ro,
				},
				{
					fieldname: "project_type",
					label: __("Project Type"),
					fieldtype: "Select",
					options: ["", ...TFB_TYPES].join("\n"),
					read_only: ro,
				},
				{ fieldname: "cb2", fieldtype: "Column Break" },
				{
					fieldname: "parent_process_improvement_project",
					label: __("Parent Project"),
					fieldtype: "Link",
					options: "Process Improvement Project",
					read_only: ro,
					get_query: () => ({
						filters: [
							["Process Improvement Project", "is_group", "=", 1],
							["Process Improvement Project", "name", "!=", doc.name],
						],
					}),
				},
				{
					fieldname: "is_group",
					label: __("Is Group (can have sub-projects)"),
					fieldtype: "Check",
					read_only: ro,
				},
				{
					fieldname: "sb_milestones",
					fieldtype: "Section Break",
					label: __("Milestones"),
				},
				{ fieldname: "milestones_html", fieldtype: "HTML" },
				{ fieldname: "sb_notes", fieldtype: "Section Break", label: __("Notes") },
				{
					fieldname: "project_description",
					label: __("Project Description"),
					fieldtype: "Text Editor",
					read_only: ro,
				},
				{
					fieldname: "action_pending",
					label: __("Action Pending"),
					fieldtype: "Small Text",
					read_only: ro,
				},
				{
					fieldname: "remarks",
					label: __("Remarks"),
					fieldtype: "Small Text",
					read_only: ro,
				},
				{
					fieldname: "deployment_feedback",
					label: __("Deployment Feedback"),
					fieldtype: "Small Text",
					read_only: ro,
				},
				{ fieldname: "sb_updates", fieldtype: "Section Break", label: __("Updates") },
				{
					fieldname: "new_update",
					label: __("Post an update"),
					fieldtype: "Small Text",
					description: __(
						"Saved as a comment with today's date; also shown on the project form."
					),
				},
				{
					fieldname: "post_update",
					label: __("Post update"),
					fieldtype: "Button",
					click: () => this.postUpdate(d, doc.name),
				},
				{ fieldname: "updates_html", fieldtype: "HTML" },
			],
			primary_action_label: ro ? __("Close") : __("Save"),
			primary_action: () => (ro ? d.hide() : this.saveDialog(d, doc)),
			secondary_action_label: __("Open full form"),
			secondary_action: () => {
				d.hide();
				frappe.set_route("Form", "Process Improvement Project", doc.name);
			},
		});
		const values = {};
		Object.keys(doc).forEach((k) => {
			if (d.fields_dict[k]) values[k] = doc[k];
		});
		d.set_values(values);
		const dl = this.daysLeft(doc);
		const links = [];
		if (doc.redmine_epic)
			links.push(
				`<a href="${TFB_REDMINE}${encodeURIComponent(
					doc.redmine_epic
				)}" target="_blank" rel="noopener">${__("Open Redmine #{0}", [
					frappe.utils.escape_html(doc.redmine_epic),
				])} ↗</a>`
			);
		d.fields_dict.days_info.$wrapper.html(
			`<div class="tfb-dinfo">${
				dl === null
					? ""
					: `<div>${__("Days left")}: <b class="${
							dl < 0 ? "tfb-neg" : dl <= 3 ? "tfb-warn" : ""
					  }">${dl < 0 ? __("{0} days late", [-dl]) : __("{0} days", [dl])}</b></div>`
			}
				${
					(this.children[doc.name] || []).length
						? `<div>${__("Sub-projects")}: ${this.children[doc.name].join(", ")}</div>`
						: ""
				}
				${links.join("")}</div>`
		);
		this.renderMilestones(d, doc);
		d.original = values;
		d.$wrapper.addClass("tfb-dialog");
		d.show();
		this.loadUpdates(d, doc.name);
	}

	// Read-only list in the dialog; milestones are added and changed on the full form.
	renderMilestones(d, doc) {
		const esc = frappe.utils.escape_html;
		const rows = doc.milestones || [];
		const date = (v) => (v ? frappe.datetime.str_to_user(v) : "—");
		d.fields_dict.milestones_html.$wrapper.html(
			(rows.length
				? `<table class="table table-sm tfb-ms-table"><thead><tr><th>${__(
						"Milestone"
				  )}</th><th>${__("Due")}</th><th>${__("Status")}</th><th>${__(
						"Completed On"
				  )}</th></tr></thead><tbody>${rows
						.map(
							(m) =>
								`<tr><td>${esc(m.milestone)}</td><td>${date(
									m.due_date
								)}</td><td>${esc(__(m.status || ""))}</td><td>${date(
									m.completed_on
								)}</td></tr>`
						)
						.join("")}</tbody></table>`
				: `<div class="text-muted">${__("No milestones yet.")}</div>`) +
				`<a href="/app/process-improvement-project/${encodeURIComponent(
					doc.name
				)}" class="tfb-ms-edit">${__("Add or edit milestones on the full form")} →</a>`
		);
	}

	saveDialog(d, doc) {
		const now = d.get_values();
		if (!now) return; // mandatory field missing; the dialog shows it
		const changed = {};
		Object.keys(d.original).forEach((k) => {
			const a = d.original[k] ?? "";
			const b = now[k] ?? "";
			if (String(a) !== String(b)) changed[k] = b;
		});
		if (!Object.keys(changed).length) {
			d.hide();
			return;
		}
		frappe
			.xcall(TFB_API + "set_values", { name: doc.name, values: JSON.stringify(changed) })
			.then((row) => {
				d.hide();
				this.updateRow(row);
				frappe.show_alert({ message: __("Saved {0}", [doc.name]), indicator: "green" }, 3);
			});
	}

	postUpdate(d, name) {
		const text = (d.get_value("new_update") || "").trim();
		if (!text) {
			frappe.show_alert({ message: __("Write what changed first"), indicator: "orange" }, 3);
			return;
		}
		frappe.xcall(TFB_API + "add_update", { name, text }).then((entries) => {
			d.set_value("new_update", "");
			this.renderUpdates(d, entries);
			frappe.show_alert(
				{ message: __("Update posted on {0}", [name]), indicator: "green" },
				3
			);
		});
	}

	loadUpdates(d, name) {
		frappe
			.xcall(TFB_API + "get_updates", { name })
			.then((entries) => this.renderUpdates(d, entries));
	}

	renderUpdates(d, entries) {
		const esc = frappe.utils.escape_html;
		d.fields_dict.updates_html.$wrapper.html(
			entries && entries.length
				? `<ul class="tfb-log">${entries
						.map(
							(e) => `<li class="${e.kind === "update" ? "tfb-log-update" : ""}">
								<div class="tfb-log-meta">${esc(e.by || "")} · <span title="${esc(
								frappe.datetime.str_to_user(e.at)
							)}">${frappe.datetime.prettyDate(e.at)}</span></div>
								<div class="tfb-log-text">${esc(e.text)}</div></li>`
						)
						.join("")}</ul>`
				: `<div class="text-muted">${__("No updates yet.")}</div>`
		);
	}
}
