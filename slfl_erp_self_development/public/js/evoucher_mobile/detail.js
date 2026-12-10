// Voucher detail: summary, Details / Items / Attachments / Activity tabs, and the Approve /
// Reject bar for the assigned approver, as the SPA's VoucherDetail.vue + VoucherTimeline.vue.
//
// Who may decide is enforced server-side (get_approval_block, via can_review_e_voucher and
// again in submit_review_decision); this screen only shows the bar when the server says so.
// One request_id per opened voucher: retrying the same decision never applies it twice.
import {
	button,
	call,
	callout,
	card,
	config,
	connection,
	describe_error,
	empty_state,
	error_text,
	esc,
	format_currency,
	format_date,
	format_date_range,
	format_datetime,
	full_form_link,
	icon,
	page_header,
	post,
	status_pill,
	strip_html,
	time_ago,
	write_error_text,
} from "./common";
import { refresh_voucher_data, voucher_lists } from "./home";

const TABS = [
	{ key: "details", label: "Details" },
	{ key: "items", label: "Items", count: (s) => (s.doc.expense_details || []).length },
	{ key: "attachments", label: "Files", count: (s) => s.attachments.length },
	{ key: "activity", label: "Activity" },
];

// Timeline entry look per action; same colours as the status pills.
const TIMELINE_LOOKS = {
	created: { label: "Created", icon: "file-plus", tone: "gray" },
	sent: { label: "Sent for approval", icon: "send", tone: "amber" },
	approved: { label: "Approved", icon: "circle-check", tone: "green" },
	rejected: { label: "Rejected", icon: "circle-x", tone: "red" },
	comment: { label: "Remark", icon: "message-square", tone: "blue" },
	rejection_reason: { label: "Reason for rejection", icon: "message-square", tone: "red" },
};

const REASON_MAX_LENGTH = 1000; // same limit as submit_review_decision

function new_request_id() {
	return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export class VoucherDetailScreen {
	constructor(app, params) {
		this.app = app;
		this.name = params.name;
		this.loading = true;
		this.error = null;
		this.eligibility = null;
		this.doc = null;
		this.names = {};
		this.attachments = [];
		this.deciding = false;
		this.decision_error = null;
		this.decision_result = null;
		this.active_tab = "details";
		this.timeline = { entries: null, loading: false, error: null };
		this.request_id = new_request_id();
		this.destroyed = false;
		this.cleanup = [];
		// The review payload has no date / branch / company: fall back to the row the list
		// already loaded for this voucher, if any (display only).
		this.list_row = [
			...(voucher_lists.mine.data || []),
			...(voucher_lists.review.data || []),
		].find((r) => r.name === this.name);
	}

	render($el) {
		this.$root = $(
			`<div class="evm-detail"><div class="evm-page evm-detail-content"></div><div class="evm-decision-slot"></div></div>`
		).appendTo($el);
		this.$content = this.$root.find(".evm-detail-content");
		this.$bar = this.$root.find(".evm-decision-slot");
		this.bind_events();
		this.cleanup.push(
			connection.on_retry(() => {
				if (this.error && describe_error(this.error).is_network) this.load();
				if (this.timeline.error) this.load_timeline();
			})
		);
		this.load();
	}

	destroy() {
		this.destroyed = true;
		this.cleanup.forEach((off) => off());
	}

	// ---------------------------------------------------------------- data

	async load() {
		const api = config().api;
		this.loading = true;
		this.error = null;
		this.draw();
		try {
			this.eligibility = await call(api.can_review, { voucher: this.name });
			if (this.eligibility.allowed) {
				const data = await call(api.voucher_for_review, { voucher: this.name });
				this.doc = data;
				this.attachments = data.attachments || [];
			} else {
				this.doc = await call(api.get_doc, { doctype: config().doctype, name: this.name });
				const files = await call(api.get_list, {
					doctype: "File",
					filters: {
						attached_to_doctype: config().doctype,
						attached_to_name: this.name,
					},
					fields: ["name", "file_name", "file_url"],
				});
				this.attachments = files || [];
			}
			// Names for the linked IDs (employee, supplier, approver); display only.
			this.names = (await call(api.display_names, { voucher: this.name })) || {};
		} catch (err) {
			this.error = err;
		} finally {
			this.loading = false;
		}
		if (this.destroyed) return;
		this.draw();
		if (this.doc && !this.error && !this.timeline.entries) this.load_timeline();
	}

	async load_timeline() {
		this.timeline.loading = true;
		this.timeline.error = null;
		this.draw_timeline();
		try {
			this.timeline.entries = await call(config().api.timeline, { voucher: this.name });
		} catch (err) {
			this.timeline.error = `${__("Couldn't load the activity.")} ${error_text(err)}`;
		} finally {
			this.timeline.loading = false;
		}
		if (!this.destroyed) this.draw_timeline();
	}

	// Reject asks for an optional reason first (kept for a retry); Approve goes straight on.
	ask_reject_reason() {
		if (this.deciding) return;
		const dialog = new frappe.ui.Dialog({
			size: "small",
			title: __("Reject {0}?", [this.name]),
			fields: [
				{
					fieldname: "reason",
					fieldtype: "Small Text",
					label: __("Reason for rejection"),
					description: __(
						"Optional. The sender sees it in the voucher's activity and comments."
					),
					default: this.reject_reason || "",
				},
			],
			primary_action_label: __("Reject"),
			primary_action: ({ reason }) => {
				reason = (reason || "").trim();
				if (reason.length > REASON_MAX_LENGTH) {
					frappe.msgprint(
						__("Reason for rejection can be at most {0} characters.", [
							REASON_MAX_LENGTH,
						])
					);
					return;
				}
				this.reject_reason = reason;
				dialog.hide();
				this.decide("Reject");
			},
			secondary_action_label: __("Cancel"),
			secondary_action: () => dialog.hide(),
		});
		dialog.get_primary_btn().removeClass("btn-primary").addClass("btn-danger");
		// About three lines instead of the default tall Small Text box.
		dialog.fields_dict.reason.$input.attr("rows", 3).css({ height: "auto", minHeight: 0 });
		dialog.show();
	}

	async decide(decision) {
		if (this.deciding) return;
		this.deciding = true;
		this.decision_error = null;
		this.draw_bar();
		try {
			this.decision_result = await post(config().api.submit_review_decision, {
				voucher: this.name,
				decision,
				modified: this.doc.modified,
				request_id: this.request_id,
				reason: decision === "Reject" ? this.reject_reason || "" : "",
			});
			refresh_voucher_data();
		} catch (err) {
			// Same request_id on retry, so the server applies the decision at most once.
			this.decision_error = write_error_text(
				err,
				__("press {0} again; it won't be applied twice.", [__(decision)])
			);
		} finally {
			this.deciding = false;
		}
		if (this.destroyed) return;
		if (this.decision_result) this.draw();
		else this.draw_bar();
	}

	// ---------------------------------------------------------------- derived

	get can_review() {
		return !!(
			this.eligibility &&
			this.eligibility.allowed &&
			this.doc &&
			this.doc.workflow_state === config().pending_state
		);
	}

	// Display only; who may decide is enforced server-side.
	get is_own_voucher() {
		return !!(this.doc && this.doc.owner && this.doc.owner === frappe.session.user);
	}

	field(key) {
		const value = this.doc && this.doc[key];
		return value !== undefined ? value : this.list_row && this.list_row[key];
	}

	// Only fields this screen actually received are shown (undefined = not in the payload).
	known(items) {
		return items.filter((item) => item.value !== undefined);
	}

	formatted_date() {
		const date = this.field("date");
		return date === undefined ? undefined : date && format_date(date);
	}

	header_line() {
		return [
			this.field("order_type"),
			this.field("branch"),
			this.field("date") && format_date(this.field("date")),
		]
			.filter(Boolean)
			.join(" · ");
	}

	summary_items() {
		return this.known([
			{ label: "Expense Type", value: this.field("order_type") },
			{ label: "Date", value: this.formatted_date() },
			{ label: "Branch", value: this.field("branch") },
			{ label: "Items", value: String((this.doc.expense_details || []).length) },
		]);
	}

	detail_items() {
		const d = this.doc;
		const items = [
			{ label: "Expense Type", value: d.order_type },
			{ label: "Date", value: this.formatted_date() },
			{ label: "Company", value: d.company },
			{ label: "Branch", value: this.field("branch") },
			{ label: "Employee", value: this.with_id(this.names.employee_name, d.employee) },
		];
		if (d.actual_supplier_involved)
			items.push({
				label: "Actual Supplier",
				value: this.with_id(this.names.actual_supplier_name, d.actual_supplier),
			});
		items.push(
			d.order_type === config().administrative_type
				? {
						label: "Admin Log",
						value: this.with_id(this.names.admin_log_name, d.admin_log),
				  }
				: { label: "Project", value: this.with_id(this.names.project_name, d.project) }
		);
		if (d.transport_approval)
			items.push({ label: "Transport Approval", value: d.transport_approval });
		if (d.freight_approval)
			items.push({ label: "Freight Approval", value: d.freight_approval });
		items.push({ label: "Approver", value: this.names.approver_name || d.approver });
		return this.known(items);
	}

	// "Name (ID)", or just the ID when no name is known.
	with_id(name, id) {
		if (!id) return id;
		return name && name !== id ? `${name} (${id})` : id;
	}

	// ---------------------------------------------------------------- render

	draw() {
		this.draw_content();
		this.draw_bar();
	}

	draw_content() {
		const show_badge = this.doc && !this.decision_result && !this.loading && !this.error;
		const header = page_header({
			back: { href: this.app.route_url(), label: __("Back to List") },
			badge: show_badge ? status_pill(this.doc.workflow_state) : "",
			subtitle: show_badge ? esc(this.header_line()) : "",
			// The full Desk form, in a new tab (the voucher number in the top bar links there too).
			actions: show_badge ? full_form_link(this.name) : "",
		});
		let body;
		if (this.loading) body = this.loading_html();
		else if (this.error) body = this.error_html();
		else if (this.decision_result) body = this.decision_html();
		else body = this.main_html();
		this.$content.html(header + body);
		if (!this.loading && !this.error && !this.decision_result) {
			this.draw_timeline();
			if (this.active_tab === "items") this.update_clamps();
		}
	}

	loading_html() {
		const bar = (cls) => `<div class="evm-skel ${cls}"></div>`;
		return `
			<div class="evm-stack" aria-busy="true" aria-label="${__("Loading")}">
				${card(
					`<div class="evm-skel-split"><div>${bar("evm-skel-sm w-20")}${bar(
						"evm-skel-lg w-40"
					)}</div><div>${bar("evm-skel-sm w-16")}${bar("evm-skel-lg w-28")}</div></div>`
				)}
				${card(
					`<div class="evm-skel-grid">${`<div>${bar("evm-skel-sm w-16")}${bar(
						"evm-skel-md w-28"
					)}</div>`.repeat(6)}</div>`
				)}
			</div>`;
	}

	error_html() {
		const problem = describe_error(this.error);
		const actions = [
			problem.is_network || problem.kind === "server"
				? button({
						label: __("Try again"),
						icon: "rotate-cw",
						variant: "primary",
						cls: "evm-detail-retry",
				  })
				: "",
			button({ label: __("Back to List"), data: { "evm-go": "" } }),
		].join("");
		return card(
			empty_state({
				icon: problem.is_network ? "cloud-off" : "triangle-alert",
				tone: problem.is_network ? "gray" : "red",
				title: problem.is_network ? problem.title : __("Couldn't load this voucher"),
				description: problem.message,
				action: actions,
			})
		);
	}

	decision_html() {
		const approved = this.decision_result.decision === "Approve";
		return card(`
			<div class="evm-result">
				<span class="evm-result-icon evm-tone-${approved ? "green" : "red"}">${icon(
			approved ? "circle-check" : "circle-x"
		)}</span>
				<h2 class="evm-result-title">${approved ? __("Approved successfully") : __("Rejected")}</h2>
				<p class="evm-result-sub">${esc(this.name)}</p>
				<div class="evm-result-pill">${status_pill(this.decision_result.workflow_state)}</div>
				<div class="evm-result-actions">${button({
					label: __("Back to the List"),
					variant: "primary",
					data: { "evm-go": "" },
				})}</div>
			</div>`);
	}

	main_html() {
		const d = this.doc;
		const summary = this.summary_items();
		const summary_card = card(`
			<div class="evm-summary">
				<div class="evm-summary-who">
					<span class="evm-avatar-icon evm-tone-blue">${icon("user")}</span>
					<div class="evm-min-0">
						<div class="evm-label">${__("Employee")}</div>
						<div class="evm-summary-name">${esc(this.names.employee_name || d.employee || "—")}</div>
						${
							this.names.employee_name &&
							d.employee &&
							this.names.employee_name !== d.employee
								? `<div class="evm-muted">${esc(d.employee)}</div>`
								: ""
						}
					</div>
				</div>
				<div class="evm-summary-total">
					<div class="evm-label">${__("Total Amount")}</div>
					<div class="evm-summary-amount">${esc(format_currency(d.total_amount))}</div>
				</div>
			</div>
			${
				summary.length
					? `<dl class="evm-dl evm-dl-summary">${summary
							.map(
								(item) =>
									`<div><dt>${esc(__(item.label))}</dt><dd>${esc(
										item.value || "—"
									)}</dd></div>`
							)
							.join("")}</dl>`
					: ""
			}`);

		let note = "";
		const e = this.eligibility;
		// No "Approval Information" box for the approver: they already know they are the
		// approver, and the server enforces the threshold on Approve.
		if (
			!this.can_review &&
			!this.is_own_voucher &&
			e &&
			e.reason &&
			e.reason !== "not_pending"
		) {
			// Why there's no decision bar; never shown to the sender of their own voucher.
			note = callout(esc(e.message), { tone: "blue" });
		}

		// Filled from the activity once it loads (draw_timeline).
		const reason_slot = '<div class="evm-rejection-reason-slot"></div>';
		return `<div class="evm-stack">${summary_card}${note}${reason_slot}${card(
			this.tabs_html(),
			{
				flush: true,
			}
		)}</div>`;
	}

	tabs_html() {
		const tabs = TABS.map((tab) => {
			const active = tab.key === this.active_tab;
			const count = tab.count ? tab.count(this) : null;
			return `
				<button type="button" role="tab" id="evm-tab-${tab.key}" class="evm-tab ${
				active ? "active" : ""
			}" data-tab="${tab.key}"
					aria-selected="${active}" aria-controls="evm-panel-${tab.key}" tabindex="${active ? 0 : -1}">
					${esc(__(tab.label))}${count != null ? `<span class="evm-tab-count">${count}</span>` : ""}
				</button>`;
		}).join("");
		const panel = (key, html, cls = "") =>
			`<div id="evm-panel-${key}" role="tabpanel" aria-labelledby="evm-tab-${key}" class="evm-panel ${cls}" ${
				key === this.active_tab ? "" : "hidden"
			}>${html}</div>`;
		return `
			<div class="evm-tabs" role="tablist" aria-label="${__("Voucher sections")}">${tabs}</div>
			${panel(
				"details",
				`<dl class="evm-dl evm-dl-details">${this.detail_items()
					.map(
						(item) =>
							`<div><dt>${esc(__(item.label))}</dt><dd>${esc(
								item.value || "—"
							)}</dd></div>`
					)
					.join("")}</dl>`,
				"evm-panel-pad"
			)}
			${panel("items", this.items_html())}
			${panel("attachments", this.attachments_html())}
			${panel("activity", '<div class="evm-timeline-slot"></div>', "evm-panel-pad")}`;
	}

	// One compact card per expense row; a line is left out only when all its values are empty.
	// Same for the approver (get_e_voucher_for_review rows) and the sender (frappe.client.get rows).
	items_html() {
		const rows = this.doc.expense_details || [];
		return `
			<ul class="evm-item-cards">${rows.map((row) => this.item_card_html(row)).join("")}</ul>
			<div class="evm-items-total">${esc(
				rows.length === 1 ? __("1 item") : __("{0} items", [rows.length])
			)} · ${__("Total")} <span class="evm-total-amount">${esc(
			format_currency(this.doc.total_amount)
		)}</span></div>`;
	}

	item_card_html(row) {
		const c = config().items;
		const frappe_icon = (name) => frappe.utils.icon(name, "xs");
		const line = (icon_name, text) =>
			text
				? `<div class="evm-item-line">${frappe_icon(icon_name)}<span>${esc(
						text
				  )}</span></div>`
				: "";
		// The code is the title when there is no separate name; then it isn't repeated below.
		const has_name = row.item_name && row.item_name !== row.item_code;
		const meta = [has_name ? row.item_code : "", row.uom, format_date(row.expense_date)]
			.filter(Boolean)
			.join(" · ");
		const places = [row.from_location, row.to_location]
			.filter(Boolean)
			.join(` ${c.range_arrow} `);
		const tags = c.tags
			.filter((t) => row[t.field])
			.map(
				(t) =>
					`<span class="indicator-pill gray no-indicator-dot evm-item-tag"><span class="evm-item-tag-key">${esc(
						__(t.label)
					)}</span>${esc(row[t.field])}</span>`
			)
			.join("");
		const description = strip_html(row.description);
		return `
			<li class="evm-item-card">
				<div class="evm-item-top">
					<span class="evm-item-title">${esc(has_name ? row.item_name : row.item_code || "")}</span>
					<span class="evm-item-amount">${esc(format_currency(row.amount))}</span>
				</div>
				${meta ? `<div class="evm-item-meta">${esc(meta)}</div>` : ""}
				${line(c.icons.dates, format_date_range(row.from_date, row.to_date))}
				${line(c.icons.locations, places)}
				${
					tags || row.address
						? `<div class="evm-item-refs">${tags}${
								row.address
									? `<span class="evm-item-address">${esc(row.address)}</span>`
									: ""
						  }</div>`
						: ""
				}
				${
					description
						? `<div><p class="evm-item-desc is-clamped" style="--evm-desc-lines: ${
								c.description_lines
						  }">${esc(description)}</p>
							<button type="button" class="btn btn-link btn-xs evm-desc-toggle" aria-expanded="false" hidden>${__(
								"more"
							)}</button></div>`
						: ""
				}
				${
					row.attachment
						? `<div class="evm-item-foot"><a class="btn btn-default btn-xs evm-item-receipt" href="${esc(
								row.attachment
						  )}" target="_blank"
							rel="noopener" title="${esc(__("Open receipt"))}">${frappe_icon(c.icons.receipt)}<span>${esc(
								row.attachment.split("/").pop()
						  )}</span></a></div>`
						: ""
				}
			</li>`;
	}

	// "more" only where a description is really cut off; measured while the Items panel is shown.
	update_clamps() {
		this.$root.find("#evm-panel-items .evm-item-desc.is-clamped").each((_, el) => {
			$(el)
				.siblings(".evm-desc-toggle")
				.prop("hidden", el.scrollHeight <= el.clientHeight + 1);
		});
	}

	toggle_description(button) {
		const $desc = $(button).siblings(".evm-item-desc");
		const open = $desc.hasClass("is-clamped");
		$desc.toggleClass("is-clamped", !open);
		$(button)
			.text(open ? __("less") : __("more"))
			.attr("aria-expanded", String(open));
	}

	attachments_html() {
		if (!this.attachments.length)
			return empty_state({ icon: "paperclip", title: __("No attachments") });
		return `<ul class="evm-file-list">${this.attachments
			.map(
				(file) => `
				<li>
					<a class="evm-file" href="${esc(file.file_url)}" target="_blank" rel="noopener">
						<span class="evm-file-icon">${icon("file")}</span>
						<span class="evm-file-name">${esc(file.file_name)}</span>
						${icon("external-link", "evm-file-open")}
					</a>
				</li>`
			)
			.join("")}</ul>`;
	}

	draw_timeline() {
		const $slot = this.$content.find(".evm-timeline-slot");
		if (!$slot.length) return;
		const t = this.timeline;
		if (t.loading && !t.entries) {
			const row = `<div class="evm-tl-skel"><div class="evm-skel evm-tl-skel-dot"></div><div class="evm-skel-lines"><div class="evm-skel evm-skel-line w-40"></div><div class="evm-skel evm-skel-line w-60"></div></div></div>`;
			$slot.html(
				`<div aria-busy="true" aria-label="${__("Loading activity")}">${row.repeat(
					3
				)}</div>`
			);
			return;
		}
		if (t.error) {
			$slot.html(
				callout(
					`${esc(t.error)}<button type="button" class="evm-link evm-timeline-retry">${__(
						"Retry"
					)}</button>`,
					{
						tone: "red",
					}
				)
			);
			return;
		}
		const entries = t.entries || [];
		this.draw_rejection_reason(entries);
		$slot.html(
			`<ol class="evm-timeline" aria-label="${__("Voucher activity")}">${entries
				.map((entry, i) => {
					const look = TIMELINE_LOOKS[entry.action] || {
						label: __("Moved to {0}", [entry.state]),
						icon: "shuffle",
						tone: "gray",
					};
					return `
					<li class="evm-tl-entry">
						${i < entries.length - 1 ? '<span class="evm-tl-line" aria-hidden="true"></span>' : ""}
						<span class="evm-tl-dot evm-tone-${look.tone}">${icon(look.icon)}</span>
						<div class="evm-tl-body">
							<p class="evm-tl-text"><span class="evm-strong">${esc(__(look.label))}</span>
								<span class="evm-muted"> ${__("by")} ${esc(entry.user_name || entry.user)}</span></p>
							<time class="evm-tl-time" datetime="${esc(entry.timestamp)}" title="${esc(
						time_ago(entry.timestamp)
					)}">${esc(format_datetime(entry.timestamp))}</time>
							${entry.remark ? `<p class="evm-tl-remark">${esc(entry.remark)}</p>` : ""}
						</div>
					</li>`;
				})
				.join("")}</ol>`
		);
	}

	// A rejected voucher shows the approver's latest reason above the tabs.
	draw_rejection_reason(entries) {
		const $slot = this.$content.find(".evm-rejection-reason-slot");
		if (!$slot.length) return;
		const latest = [...entries].reverse().find((e) => e.action === "rejection_reason");
		if (this.doc.workflow_state !== "Rejected" || !latest) {
			$slot.empty();
			return;
		}
		$slot.html(
			callout(
				`<div class="evm-strong">${esc(__("Reason for rejection"))}</div>
				<div class="evm-pre-wrap">${esc(latest.remark)}</div>
				<div class="evm-muted">${esc(latest.user_name || latest.user)} · ${esc(
					format_datetime(latest.timestamp)
				)}</div>`,
				{ tone: "red" }
			)
		);
	}

	// Pinned to the bottom of the scroll region while the approver can decide.
	draw_bar() {
		if (!this.can_review || this.decision_result || this.loading || this.error) {
			this.$bar.empty();
			return;
		}
		const loading = this.deciding ? "is-loading" : "";
		this.$bar.html(`
			<div class="evm-decision-bar">
				${
					this.decision_error
						? callout(esc(this.decision_error), {
								tone: "red",
								role: "alert",
								cls: "evm-decision-error",
						  })
						: ""
				}
				<div class="evm-decision-buttons">
					${button({
						label: __("Reject"),
						icon: "circle-x",
						danger: true,
						cls: `evm-decide ${loading}`,
						data: { decision: "Reject" },
						disabled: this.deciding,
					})}
					${button({
						label: __("Approve"),
						icon: "check",
						variant: "primary",
						cls: `evm-decide ${loading}`,
						data: { decision: "Approve" },
						disabled: this.deciding,
					})}
				</div>
			</div>`);
	}

	// ---------------------------------------------------------------- events

	bind_events() {
		this.$root.on("click", ".evm-detail-retry", () => this.load());
		this.$root.on("click", ".evm-timeline-retry", () => this.load_timeline());
		this.$root.on("click", ".evm-decide", (e) => {
			const decision = $(e.currentTarget).attr("data-decision");
			if (decision === "Reject") this.ask_reject_reason();
			else this.decide(decision);
		});
		this.$root.on("click", ".evm-tab", (e) =>
			this.select_tab($(e.currentTarget).attr("data-tab"))
		);
		this.$root.on("click", ".evm-desc-toggle", (e) =>
			this.toggle_description(e.currentTarget)
		);
		this.$root.on("keydown", ".evm-tab", (e) => {
			if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
			e.preventDefault();
			const keys = TABS.map((t) => t.key);
			const delta = e.key === "ArrowRight" ? 1 : -1;
			const next = keys[(keys.indexOf(this.active_tab) + delta + keys.length) % keys.length];
			this.select_tab(next);
			this.$root.find(`#evm-tab-${next}`).trigger("focus");
		});
	}

	// Panels stay rendered (hidden), so switching never refetches the activity.
	select_tab(key) {
		this.active_tab = key;
		this.$root.find(".evm-tab").each((_, el) => {
			const active = $(el).attr("data-tab") === key;
			$(el)
				.toggleClass("active", active)
				.attr({ "aria-selected": String(active), tabindex: active ? 0 : -1 });
		});
		this.$root.find(".evm-panel").each((_, el) => {
			el.hidden = el.id !== `evm-panel-${key}`;
		});
		if (key === "items") this.update_clamps();
	}
}
