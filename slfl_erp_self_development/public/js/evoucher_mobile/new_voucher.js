// New Voucher wizard (6 steps), as the SPA's NewVoucher.vue (phone layout):
//   0 Company & Branch · 1 Expense Type · 2 Claimant · 3 Allocation · 4 Expenses · 5 Approver & Review
//
// Thin client over the existing wizard backend (page/e_voucher_wizard/api.py): no business
// rule is re-implemented; create_e_voucher and the E-Voucher controller validate everything
// again on save. One request_id per voucher being created: a retried / double-tapped Send
// returns the voucher already made, and "Create Another" starts a fresh id.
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
	full_form_link,
	icon,
	page_header,
	post,
	status_pill,
	write_error_text,
} from "./common";
import { refresh_voucher_data } from "./home";

// ---------------------------------------------------------------- pure wizard rules (SPA parity)

export function new_request_id() {
	return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function empty_state_values() {
	return {
		order_type: null,
		employee: null,
		employee_address: null,
		actual_supplier_involved: 0,
		actual_supplier: null,
		actual_supplier_address: null,
		project: null,
		admin_log: null,
		transport_approval: null,
		freight_approval: null,
		approver: null,
		rows: [],
	};
}

// A new expense row inherits the voucher-level allocation and address (SPA newRow).
export function new_row(state) {
	return {
		_id: Math.random().toString(36).slice(2),
		expense_date: null,
		item_code: null,
		item_name: "",
		uom: "",
		description: "",
		amount: 0,
		attachment: null,
		_file_docname: null,
		admin_log: state.admin_log,
		project: state.project,
		transport_approval: state.transport_approval,
		freight_approval: state.freight_approval,
		address: state.actual_supplier_address || state.employee_address,
		from_date: null,
		to_date: null,
		from_location: null,
		to_location: null,
		_needs_dates: false,
		_needs_location: false,
	};
}

export function is_administrative(order_type) {
	return order_type === config().administrative_type;
}

export function is_operational(order_type) {
	return !!order_type && order_type.includes(config().wizard.operational_marker);
}

export function item_type_filters(order_type) {
	return config().wizard.item_type_filters[order_type] || {};
}

export function grand_total(state) {
	return state.rows.reduce((sum, r) => sum + (Number(r.amount) || 0), 0);
}

export function row_is_complete(row, state) {
	if (!row.expense_date || !row.item_code || !Number(row.amount)) return false;
	if (is_administrative(state.order_type) && !row.admin_log) return false;
	if (is_operational(state.order_type) && !row.project) return false;
	if (row._needs_dates && !(row.from_date && row.to_date)) return false;
	if (row._needs_location && !(row.from_location && row.to_location)) return false;
	if (!row.uom) return false;
	return true;
}

// Whether "Next" is enabled on `step` (SPA canProceed).
export function can_proceed(step, { bootstrap, state, branch_saving }) {
	switch (step) {
		case 0:
			return (
				!!bootstrap &&
				bootstrap.missing_defaults.length === 0 &&
				!!bootstrap.can_create &&
				!branch_saving
			);
		case 1:
			return !!state.order_type;
		case 2:
			return (
				!!state.employee && (!state.actual_supplier_involved || !!state.actual_supplier)
			);
		case 3:
			if (is_administrative(state.order_type)) return !!state.admin_log;
			if (is_operational(state.order_type)) return !!state.project;
			return true;
		case 4:
			return state.rows.length > 0 && state.rows.every((row) => row_is_complete(row, state));
		default:
			return true;
	}
}

// The create_e_voucher payload (SPA buildPayload). `branch` is not used to set the branch
// (the server uses the user's default); the server refuses the save if it changed meanwhile.
export function build_payload(bootstrap, state) {
	return {
		branch: bootstrap.branch,
		order_type: state.order_type,
		employee: state.employee,
		employee_address: state.employee_address,
		actual_supplier_involved: state.actual_supplier_involved,
		actual_supplier: state.actual_supplier,
		actual_supplier_address: state.actual_supplier_address,
		project: state.project,
		admin_log: state.admin_log,
		transport_approval: state.transport_approval,
		freight_approval: state.freight_approval,
		approver: state.approver,
		expense_details: state.rows.map((r) => ({
			expense_date: r.expense_date,
			description: r.description,
			from_date: r.from_date,
			to_date: r.to_date,
			from_location: r.from_location,
			to_location: r.to_location,
			project: r.project,
			// Inputs give strings; the server sums amounts, so send a number.
			amount: Number(r.amount) || 0,
			attachment: r.attachment,
			admin_log: r.admin_log,
			item_code: r.item_code,
			transport_approval: r.transport_approval,
			freight_approval: r.freight_approval,
			address: r.address,
			_file_docname: r._file_docname,
		})),
	};
}

// ---------------------------------------------------------------- screen

const STEP_META = [
	{
		title: "Confirm company & branch",
		subtitle: "This is where the voucher will be booked.",
		icon: "clipboard-check",
	},
	{ title: "Expense type", subtitle: "What kind of expense are you claiming?", icon: "layers" },
	{ title: "Claimant", subtitle: "Who is being reimbursed or paid.", icon: "user" },
	{ title: "Allocation", subtitle: "Where this expense is charged.", icon: "folder-kanban" },
	{ title: "Expenses", subtitle: "Add each expense line with its receipt.", icon: "receipt" },
];

function confirm_dialog(message) {
	return new Promise((resolve) =>
		frappe.confirm(
			message,
			() => resolve(true),
			() => resolve(false)
		)
	);
}

// The attached receipt's file name, opening the file in a new tab. Only site paths and
// http(s) URLs become links (an uploader "Link" could be anything).
function attachment_link(row) {
	const url = row.attachment;
	let name = row._file_name;
	if (!name) {
		const last = url.split("/").pop() || url;
		try {
			name = decodeURIComponent(last);
		} catch (e) {
			name = last;
		}
	}
	const content = `${icon("circle-check")}<span class="evm-attached-name">${esc(name)}</span>`;
	return /^(\/|https?:\/\/)/i.test(url)
		? `<a class="evm-attached" href="${esc(
				url
		  )}" target="_blank" rel="noopener noreferrer" title="${esc(name)}">${content}</a>`
		: `<span class="evm-attached" title="${esc(name)}">${content}</span>`;
}

export class NewVoucherScreen {
	constructor(app) {
		this.app = app;
		this.step = 0;
		this.bootstrap = null;
		this.bootstrap_loading = true;
		this.bootstrap_error = null;
		this.branch_saving = false;
		this.branch_error = null;
		this.state = empty_state_values();
		this.employee_address_preview = "";
		this.actual_supplier_address_preview = "";
		this.allocation_preview = null;
		this.approvers = [];
		this.approvers_loading = false;
		this.approvers_error = null;
		this.step_issue = null;
		this.saving = false;
		this.save_error = null;
		this.save_result = null;
		this.open_rows = new Set();
		this.request_id = new_request_id();
		this.link_specs = [];
		this.destroyed = false;
		this.cleanup = [];
	}

	render($el) {
		this.$root = $(
			`<div class="evm-wizard"><div class="evm-page evm-wizard-content"></div><div class="evm-wizard-footer-slot"></div></div>`
		).appendTo($el);
		this.$content = this.$root.find(".evm-wizard-content");
		this.$footer = this.$root.find(".evm-wizard-footer-slot");
		this.bind_events();
		this.cleanup.push(
			connection.on_retry(() => {
				if (this.bootstrap_error) return this.load_bootstrap();
				if (this.approvers_error) return this.load_approvers();
				if (this.step_issue && this.step_issue.retry) return this.step_issue.retry();
			})
		);
		this.load_bootstrap();
	}

	destroy() {
		this.destroyed = true;
		this.cleanup.forEach((off) => off());
	}

	// ---------------------------------------------------------------- derived

	get total() {
		return grand_total(this.state);
	}

	get show_branch_picker() {
		return ((this.bootstrap && this.bootstrap.branches) || []).length > 1;
	}

	// A missing branch is only "setup incomplete" when there's nothing to pick from.
	get missing_defaults() {
		const b = this.bootstrap;
		return ((b && b.missing_defaults) || []).filter(
			(d) => d !== "branch" || !(b.branches || []).length
		);
	}

	// Only approvers the server flagged eligible (limit covers the total) and enabled are offered.
	get approver_options() {
		return this.approvers
			.filter((a) => a.eligible && a.enabled)
			.map((a) => ({ label: a.approver_name, value: a.name }));
	}

	get can_proceed() {
		return can_proceed(this.step, {
			bootstrap: this.bootstrap,
			state: this.state,
			branch_saving: this.branch_saving,
		});
	}

	// ---------------------------------------------------------------- data

	async load_bootstrap() {
		const api = config().api;
		this.bootstrap_loading = true;
		this.bootstrap_error = null;
		this.draw();
		try {
			const b = await call(api.bootstrap);
			// Only one branch this user may book in: use it, no picker.
			if (
				b.can_create &&
				b.branches &&
				b.branches.length === 1 &&
				b.branch !== b.branches[0].value
			) {
				this.bootstrap = await post(api.set_session_branch, {
					branch: b.branches[0].value,
				});
			} else {
				this.bootstrap = b;
			}
		} catch (err) {
			this.bootstrap_error = err;
		} finally {
			this.bootstrap_loading = false;
		}
		if (!this.destroyed) this.draw();
	}

	// A background load for the current step; failures show one notice with Retry.
	async guard(label, action) {
		const retry = () => this.guard(label, action);
		try {
			await action();
			if (this.step_issue && this.step_issue.label === label) this.step_issue = null;
			this.draw_issue();
			return true;
		} catch (err) {
			this.step_issue = { label, text: `${label} ${error_text(err)}`, retry };
			this.draw_issue();
			return false;
		}
	}

	// The server's approver list for the current total (get_eligible_approvers decides branch,
	// enabled, threshold, and the user's own record only with the self-approve role). A picked
	// approver that no longer qualifies is cleared.
	async fetch_approvers() {
		this.approvers =
			(await call(config().api.eligible_approvers, {
				branch: this.bootstrap.branch,
				total_amount: this.total,
			})) || [];
		if (
			this.state.approver &&
			!this.approver_options.some((o) => o.value === this.state.approver)
		) {
			this.state.approver = null;
		}
	}

	// Readable names for the picked employee / supplier / admin log / project, for the review
	// step (display only; the IDs are what gets saved). A failure just leaves the IDs shown.
	async load_link_names() {
		const s = this.state;
		const values = {
			employee: s.employee,
			actual_supplier: s.actual_supplier_involved ? s.actual_supplier : null,
			admin_log: is_administrative(s.order_type) ? s.admin_log : null,
			project: is_operational(s.order_type) ? s.project : null,
		};
		const key = JSON.stringify(values);
		if (this.link_names_key === key) return;
		this.link_names_key = key;
		let names = {};
		try {
			names = (await call(config().api.link_names, { values })) || {};
		} catch (err) {
			this.link_names_key = null;
		}
		if (this.destroyed || this.link_names_key !== key) return;
		this.link_names = names;
		if (this.step === 5) this.draw_step();
	}

	// "Name (ID)", or just the ID while no name is known.
	with_name(field, id) {
		const name = (this.link_names || {})[`${field}_name`];
		if (!id) return id;
		return name && name !== id ? `${name} (${id})` : id;
	}

	async load_approvers() {
		this.approvers_loading = true;
		this.approvers_error = null;
		this.draw_step();
		try {
			await this.fetch_approvers();
		} catch (err) {
			this.approvers_error = error_text(err);
		} finally {
			this.approvers_loading = false;
		}
		if (!this.destroyed && this.step === 5) {
			this.draw_step();
			this.draw_footer();
		}
	}

	async save() {
		if (this.saving) return;
		if (!this.state.approver) {
			this.save_error = __("Please select an approver.");
			this.draw_footer();
			return;
		}
		this.saving = true;
		this.save_error = null;
		this.draw_footer();
		if (await this.recheck_approver()) {
			try {
				this.save_result = await post(config().api.create_e_voucher, {
					payload: JSON.stringify(build_payload(this.bootstrap, this.state)),
					action: "send",
					request_id: this.request_id,
				});
				refresh_voucher_data();
			} catch (err) {
				// request_id is reused on retry, so the server creates the voucher at most once.
				this.save_error = write_error_text(
					err,
					__("press Send for Approval again; it won't be submitted twice.")
				);
			}
		}
		this.saving = false;
		if (this.destroyed) return;
		if (this.save_result) {
			this.draw();
			this.app.$scroll.scrollTop(0);
		} else {
			this.draw_footer();
		}
	}

	// Right before Send: re-check the picked approver against the server's current list.
	// Returns false (with the reason in save_error) when the voucher must not be sent yet.
	async recheck_approver() {
		try {
			await this.fetch_approvers();
		} catch (err) {
			this.save_error = error_text(err);
			return false;
		}
		if (this.state.approver) return true;
		// Cleared: the list (and "No eligible approver…" if none qualifies) is shown again.
		this.save_error = __("Please select an approver.");
		this.draw_step();
		return false;
	}

	reset_form() {
		this.step = 0;
		this.state = empty_state_values();
		this.employee_address_preview = "";
		this.actual_supplier_address_preview = "";
		this.allocation_preview = null;
		this.approvers = [];
		this.open_rows.clear();
		this.save_result = null;
		this.save_error = null;
		this.step_issue = null;
		this.request_id = new_request_id();
		this.draw();
		this.app.$scroll.scrollTop(0);
	}

	// ---------------------------------------------------------------- step changes

	set_step(step) {
		this.step = step;
		this.step_issue = null;
		// Expenses: finished rows collapsed, unfinished ones open.
		if (step === 4) {
			this.open_rows.clear();
			this.state.rows.forEach(
				(r) => !row_is_complete(r, this.state) && this.open_rows.add(r._id)
			);
		}
		this.draw();
		this.app.$scroll[0].scrollTo({ top: 0, behavior: "smooth" });
		// Approver & Review: (re)load eligible approvers, since the total may have changed.
		if (step === 5) {
			this.load_approvers();
			this.load_link_names();
		}
	}

	async on_branch_change(value) {
		if (value === this.bootstrap.branch) return;
		// Cleared, or typed text that isn't one of the bookable branches: keep the current branch.
		if (!(this.bootstrap.branches || []).some((o) => o.value === value)) {
			this.draw_step();
			return;
		}
		// Allocation, approver and rows were all looked up for the previous branch.
		const s = this.state;
		const dependent =
			s.admin_log ||
			s.project ||
			s.transport_approval ||
			s.freight_approval ||
			s.approver ||
			s.rows.length;
		if (
			dependent &&
			!(await confirm_dialog(
				__(
					"Changing the branch will clear the allocation, expense rows and approver you picked. Continue?"
				)
			))
		) {
			this.draw_step(); // shows the current branch again
			return;
		}
		this.branch_saving = true;
		this.branch_error = null;
		this.draw_step();
		this.draw_footer();
		try {
			this.bootstrap = await post(config().api.set_session_branch, { branch: value });
			Object.assign(this.state, {
				project: null,
				admin_log: null,
				transport_approval: null,
				freight_approval: null,
				approver: null,
				rows: [],
			});
			this.allocation_preview = null;
			this.approvers = [];
		} catch (err) {
			this.branch_error = write_error_text(err, __("pick the branch again."));
		} finally {
			this.branch_saving = false;
		}
		if (!this.destroyed) this.draw();
	}

	async select_type(type) {
		const s = this.state;
		if (s.order_type === type) return;
		if (
			s.rows.length &&
			!(await confirm_dialog(
				__("Changing the expense type will clear your expense rows. Continue?")
			))
		) {
			return;
		}
		Object.assign(s, {
			order_type: type,
			rows: [],
			project: null,
			admin_log: null,
			transport_approval: null,
			freight_approval: null,
		});
		this.allocation_preview = null;
		this.draw_step();
		this.draw_footer();
	}

	on_employee_change(v) {
		this.state.employee = v;
		this.state.employee_address = null;
		this.employee_address_preview = "";
		this.draw_step();
		this.draw_footer();
		this.autofill_address(v, "employee", "employee_address", (a) =>
			this.on_employee_address_change(a)
		);
	}

	// Fill the address when the supplier has exactly one (the user can still change it).
	// Skipped if the supplier changed or an address was picked while the call ran.
	async autofill_address(supplier, supplier_field, address_field, apply) {
		if (!supplier) return;
		try {
			const address = await call(config().api.only_address, { supplier });
			if (address && this.state[supplier_field] === supplier && !this.state[address_field])
				await apply(address);
		} catch (e) {
			// Auto-fill is a convenience; the user can still pick the address.
		}
	}

	async on_employee_address_change(v) {
		this.state.employee_address = v;
		await this.guard(__("Couldn't load the address preview."), async () => {
			this.employee_address_preview = v
				? await call(config().api.address_preview, { address: v })
				: "";
		});
		this.draw_step();
	}

	on_actual_supplier_change(v) {
		this.state.actual_supplier = v;
		this.state.actual_supplier_address = null;
		this.actual_supplier_address_preview = "";
		this.draw_step();
		this.draw_footer();
		this.autofill_address(v, "actual_supplier", "actual_supplier_address", (a) =>
			this.on_actual_supplier_address_change(a)
		);
	}

	async on_actual_supplier_address_change(v) {
		this.state.actual_supplier_address = v;
		await this.guard(__("Couldn't load the address preview."), async () => {
			this.actual_supplier_address_preview = v
				? await call(config().api.address_preview, { address: v })
				: "";
		});
		this.draw_step();
	}

	set_actual_supplier_involved(on) {
		this.state.actual_supplier_involved = on ? 1 : 0;
		if (!on) {
			this.state.actual_supplier = null;
			this.state.actual_supplier_address = null;
			this.actual_supplier_address_preview = "";
		}
		this.draw_step();
		this.draw_footer();
	}

	async on_allocation_change(field, doctype, v) {
		this.state[field] = v;
		this.state.rows.forEach((r) => (r[field] = v));
		this.draw_footer();
		await this.guard(__("Couldn't load the allocation details."), async () => {
			this.allocation_preview = v
				? await call(config().api.allocation_preview, { doctype, name: v })
				: null;
		});
		this.draw_step();
	}

	// Only an eligible approver is kept; anything else leaves none picked (Send stays blocked).
	on_approver_change(v) {
		this.state.approver = this.approver_options.some((o) => o.value === v) ? v : null;
		this.draw_footer();
	}

	on_approval_change(field, v) {
		this.state[field] = v;
		this.state.rows.forEach((r) => (r[field] = v));
	}

	add_row() {
		// Fold away finished rows; the new, blank row opens ready to fill in.
		this.state.rows.forEach(
			(r) => row_is_complete(r, this.state) && this.open_rows.delete(r._id)
		);
		const row = new_row(this.state);
		this.state.rows.push(row);
		this.open_rows.add(row._id);
		this.draw_step();
		this.draw_footer();
	}

	remove_row(id) {
		this.state.rows = this.state.rows.filter((r) => r._id !== id);
		this.open_rows.delete(id);
		this.draw_step();
		this.draw_footer();
	}

	row(id) {
		return this.state.rows.find((r) => r._id === id);
	}

	async on_item_selected(row, item_code) {
		row.item_code = item_code;
		if (!item_code) {
			Object.assign(row, {
				item_name: "",
				uom: "",
				description: "",
				_needs_dates: false,
				_needs_location: false,
			});
			this.draw_step();
			this.draw_footer();
			return;
		}
		let item_config;
		const ok = await this.guard(
			__("Couldn't load the item's details, so this row can't be completed yet."),
			async () => {
				item_config = await call(config().api.item_config, {
					item_codes: JSON.stringify([item_code]),
				});
			}
		);
		if (ok) {
			const c = item_config && item_config[item_code];
			if (c) {
				row.item_name = c.item_name;
				row.uom = c.stock_uom;
				row.description = row.description || c.description || c.item_name;
				row._needs_dates = !!c.custom_from__to_date;
				row._needs_location = !!c.custom_from__to_location;
			}
		}
		this.draw_step();
		this.draw_footer();
	}

	attach_receipt(row) {
		new frappe.ui.FileUploader({
			...config().wizard.uploader,
			on_success: (file_doc) => {
				if (this.step_issue && this.step_issue.label === "upload") this.step_issue = null;
				row.attachment = file_doc.file_url;
				row._file_docname = file_doc.name;
				row._file_name = file_doc.file_name;
				if (!this.destroyed) {
					this.draw_issue();
					this.draw_step();
				}
			},
		});
	}

	// ---------------------------------------------------------------- render

	draw() {
		this.draw_content();
		this.draw_footer();
	}

	draw_content() {
		const steps = config().wizard.steps;
		const subtitle =
			this.bootstrap && !this.save_result
				? esc(
						__("Step {0} of {1} · {2}", [
							this.step + 1,
							steps.length,
							__(steps[this.step]),
						])
				  )
				: "";
		const header = page_header({
			back: { href: this.app.route_url(), label: __("Cancel") },
			subtitle,
		});
		if (this.bootstrap_loading) return this.$content.html(header + this.loading_html());
		if (this.bootstrap_error) return this.$content.html(header + this.bootstrap_error_html());
		if (this.save_result) return this.$content.html(header + this.success_html());
		this.$content.html(`${header}
			${this.stepper_html()}
			<div class="evm-issue-slot"></div>
			<div class="evm-step-slot"></div>`);
		this.draw_issue();
		this.draw_step();
	}

	loading_html() {
		const dots = config()
			.wizard.steps.map(
				(_, i, all) =>
					`<div class="evm-skel evm-skel-dot"></div>${
						i < all.length - 1 ? '<div class="evm-skel evm-skel-link"></div>' : ""
					}`
			)
			.join("");
		return `
			<div class="evm-stack" aria-busy="true" aria-label="${__("Loading")}">
				<div class="evm-skel-stepper">${dots}</div>
				${card(
					'<div class="evm-skel evm-skel-md w-40"></div><div class="evm-skel evm-skel-block"></div><div class="evm-skel evm-skel-block"></div>'
				)}
			</div>`;
	}

	bootstrap_error_html() {
		const problem = describe_error(this.bootstrap_error);
		return card(
			empty_state({
				icon: problem.is_network ? "cloud-off" : "triangle-alert",
				tone: problem.is_network ? "gray" : "red",
				title: problem.is_network ? problem.title : __("Couldn't start the wizard"),
				description: problem.message,
				action: [
					problem.is_network || problem.kind === "server"
						? button({
								label: __("Try again"),
								icon: "rotate-cw",
								variant: "primary",
								cls: "evm-bootstrap-retry",
						  })
						: "",
					button({ label: __("Back to List"), data: { "evm-go": "" } }),
				].join(""),
			})
		);
	}

	success_html() {
		const r = this.save_result;
		const failures = r.attachment_failures || [];
		const warning = failures.length
			? callout(
					`<p>${__("The voucher was sent without them:")}</p>
					<ul class="evm-bullets">${failures
						.map(
							(f) =>
								`<li>${__("Expense {0}: {1}", [esc(f.row), esc(f.reason)])}</li>`
						)
						.join("")}</ul>
					<p>${__("Add the missing receipts to {0} in ERPNext, or send them to your approver.", [
						esc(r.name),
					])}</p>`,
					{
						tone: "amber",
						title: __("Some receipts couldn't be attached"),
						role: "alert",
						cls: "evm-success-warning",
					}
			  )
			: "";
		return card(`
			<div class="evm-result">
				<span class="evm-result-icon evm-tone-green">${icon("circle-check")}</span>
				<h2 class="evm-result-title">${__("Sent for approval")}</h2>
				<p class="evm-result-sub">${__("{0} is now waiting on the approver.", [
					`<span class="evm-strong">${esc(r.name)}</span>`,
				])}</p>
				<div class="evm-result-pill">${status_pill(config().pending_state)}</div>
				${warning}
				<div class="evm-result-actions">
					${button({
						label: __("Open Voucher"),
						variant: "primary",
						data: { "evm-go": `voucher/${r.name}` },
					})}
					${full_form_link(r.name, { as_button: true })}
					${button({ label: __("Create Another"), cls: "evm-create-another" })}
					${button({ label: __("Back to List"), data: { "evm-go": "" } })}
				</div>
			</div>`);
	}

	stepper_html() {
		const items = config()
			.wizard.steps.map((label, i) => {
				const cls = i < this.step ? "done" : i === this.step ? "current" : "";
				return `
				<li class="evm-step ${cls}">
					<button type="button" class="evm-step-btn" data-step="${i}" ${i < this.step ? "" : "tabindex=-1"}
						${i === this.step ? 'aria-current="step"' : ""} aria-label="${esc(
					__("Step {0}: {1}", [i + 1, __(label)])
				)}">
						<span class="evm-step-dot">${i < this.step ? icon("check") : i + 1}</span>
						<span class="evm-step-label">${esc(__(label))}</span>
					</button>
				</li>`;
			})
			.join("");
		return `<nav class="evm-stepper" aria-label="${__("Progress")}"><ol>${items}</ol></nav>`;
	}

	draw_issue() {
		const issue = this.step_issue;
		this.$content
			.find(".evm-issue-slot")
			.html(
				issue
					? callout(
							`${esc(issue.text)}${
								issue.retry
									? `<button type="button" class="evm-link evm-issue-retry">${__(
											"Retry"
									  )}</button>`
									: ""
							}`,
							{ tone: "amber", role: "alert", cls: "evm-step-issue" }
					  )
					: ""
			);
	}

	draw_step() {
		const $slot = this.$content.find(".evm-step-slot");
		if (!$slot.length) return;
		this.link_specs = [];
		const renderers = [
			this.step0_html,
			this.step1_html,
			this.step2_html,
			this.step3_html,
			this.step4_html,
			this.step5_html,
		];
		$slot.html(renderers[this.step].call(this));
		this.mount_links($slot);
		$slot.find("details.evm-row").on("toggle", (e) => {
			const id = $(e.currentTarget).attr("data-row");
			if (e.currentTarget.open) this.open_rows.add(id);
			else this.open_rows.delete(id);
		});
	}

	step_card(index, body) {
		const meta = STEP_META[index];
		return card(body, {
			title: __(meta.title),
			subtitle: __(meta.subtitle),
			icon: meta.icon,
			cls: "evm-card-open",
		});
	}

	// ---- step 0: company & branch
	step0_html() {
		const b = this.bootstrap;
		if (!b.can_create) {
			return this.step_card(
				0,
				callout(esc(__("You don't have permission to create an E-Voucher.")), {
					tone: "red",
					icon: "lock",
				})
			);
		}
		if (this.missing_defaults.length) {
			return this.step_card(
				0,
				callout(
					esc(
						__(
							"Missing default(s): {0}. Ask your administrator to set these before creating an E-Voucher.",
							[this.missing_defaults.join(", ")]
						)
					),
					{ tone: "red", title: __("Setup incomplete") }
				)
			);
		}
		// Type-to-search over the branches get_bootstrap returns (the ones this user can book in).
		const picker = this.show_branch_picker
			? `<div class="evm-field">
					${this.autocomplete("Branch", b.branches, b.branch, (v) => this.on_branch_change(v), {
						placeholder: __("Choose your branch"),
						disabled: this.branch_saving,
					})}
					${this.branch_error ? `<p class="evm-field-error" role="alert">${esc(this.branch_error)}</p>` : ""}
				</div>`
			: "";
		const items = [
			{ label: "Company", value: b.company, icon: "building-2" },
			...(this.show_branch_picker
				? []
				: [{ label: "Branch", value: b.branch_label, icon: "map-pin" }]),
			{ label: "Date", value: format_date(b.today), icon: "calendar" },
		];
		return this.step_card(
			0,
			`${picker}
			<dl class="evm-preflight">${items
				.map(
					(item) => `
					<div class="evm-preflight-item">
						<span class="evm-preflight-icon">${icon(item.icon)}</span>
						<div class="evm-min-0"><dt>${esc(__(item.label))}</dt><dd>${esc(item.value || "")}</dd></div>
					</div>`
				)
				.join("")}</dl>
			${
				b.branch && b.branch_abbr_missing
					? callout(esc(__("This branch has no abbreviation configured.")), {
							tone: "amber",
							cls: "evm-mt",
					  })
					: ""
			}`
		);
	}

	// ---- step 1: expense type
	step1_html() {
		const meta = config().wizard.type_meta;
		const cards = (this.bootstrap.purchase_types || [])
			.map((type) => {
				const m = meta[type] || { icon: "tag", hint: "" };
				const selected = this.state.order_type === type;
				return `
				<button type="button" role="radio" aria-checked="${selected}" class="evm-type ${
					selected ? "selected" : ""
				}" data-type="${esc(type)}">
					<span class="evm-type-icon">${icon(m.icon)}</span>
					<span class="evm-type-text">
						<span class="evm-type-name">${esc(type)}</span>
						${m.hint ? `<span class="evm-type-hint">${esc(__(m.hint))}</span>` : ""}
					</span>
					${selected ? icon("circle-check", "evm-type-check") : ""}
				</button>`;
			})
			.join("");
		return this.step_card(
			1,
			`<div class="evm-types" role="radiogroup" aria-label="${__(
				"Expense type"
			)}">${cards}</div>`
		);
	}

	// ---- step 2: claimant
	step2_html() {
		const s = this.state;
		const api = config().api;
		const preview = (html) =>
			html
				? `<div class="evm-address-preview">${icon("map-pin")}<div>${html}</div></div>`
				: "";
		let body = this.link(
			"Employee",
			"Supplier",
			s.employee,
			() => ({
				filters: {
					supplier_group: config().wizard.employee_supplier_group,
					custom_active_for_transaction: 1,
				},
			}),
			(v) => this.on_employee_change(v)
		);
		if (s.employee) {
			body += this.link(
				"Employee Address",
				"Address",
				s.employee_address,
				() => ({
					query: api.address_query,
					filters: { employee: s.employee, is_employee: 1 },
				}),
				(v) => this.on_employee_address_change(v)
			);
		}
		body += preview(this.employee_address_preview);
		body += `
			<label class="evm-check">
				<input type="checkbox" class="evm-actual-supplier-toggle" ${
					s.actual_supplier_involved ? "checked" : ""
				}>
				<span>${__("Third-party supplier involved")}</span>
			</label>`;
		if (s.actual_supplier_involved) {
			let nested = this.link(
				"Actual Supplier",
				"Supplier",
				s.actual_supplier,
				() => ({
					filters: { custom_active_for_transaction: 1 },
				}),
				(v) => this.on_actual_supplier_change(v)
			);
			if (s.actual_supplier) {
				nested += this.link(
					"Actual Supplier Address",
					"Address",
					s.actual_supplier_address,
					() => ({
						query: api.address_query,
						filters: { supplier: s.actual_supplier },
					}),
					(v) => this.on_actual_supplier_address_change(v)
				);
			}
			nested += preview(this.actual_supplier_address_preview);
			body += `<div class="evm-nested">${nested}</div>`;
		}
		return this.step_card(2, `<div class="evm-fields">${body}</div>`);
	}

	// ---- step 3: allocation
	step3_html() {
		const s = this.state;
		const branch = this.bootstrap.branch;
		let body = is_administrative(s.order_type)
			? this.link(
					"Administrative Log",
					"Administrative Log",
					s.admin_log,
					() => ({
						filters: { branch, custom_active_for_transaction: 1 },
					}),
					(v) => this.on_allocation_change("admin_log", "Administrative Log", v)
			  )
			: this.link(
					"Project",
					"Project",
					s.project,
					() => ({
						filters: { branch, custom_is_active_for_transaction: 1 },
					}),
					(v) => this.on_allocation_change("project", "Project", v)
			  );
		if (this.allocation_preview && this.allocation_preview.length) {
			// get_allocation_preview returns [{label, value}] in display order.
			body += `<dl class="evm-dl evm-allocation">${this.allocation_preview
				.map(
					({ label, value }) => `<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`
				)
				.join("")}</dl>`;
		}
		const approvals =
			this.link(
				"Transport Approval",
				"Transport Approval",
				s.transport_approval,
				() => ({
					filters: { branch, custom_active_for_transaction: 1 },
				}),
				(v) => this.on_approval_change("transport_approval", v)
			) +
			this.link(
				"Freight Approval",
				"Freight Approval",
				s.freight_approval,
				() => ({
					filters: { branch, custom_active_for_transaction: 1 },
				}),
				(v) => this.on_approval_change("freight_approval", v)
			);
		body += `
			<details class="evm-optional" ${s.transport_approval || s.freight_approval ? "open" : ""}>
				<summary>
					<span class="evm-optional-title">${icon("truck")}<span>${__("Transport / Freight Approval")}
						<span class="evm-muted">${__("(optional)")}</span></span></span>
					${icon("chevron-down", "evm-chevron")}
				</summary>
				<div class="evm-fields evm-optional-body">${approvals}</div>
			</details>`;
		return this.step_card(3, `<div class="evm-fields">${body}</div>`);
	}

	// ---- step 4: expenses
	step4_html() {
		const rows = this.state.rows;
		if (!rows.length) {
			return this.step_card(
				4,
				empty_state({
					icon: "receipt",
					tone: "blue",
					title: __("No expenses yet"),
					description: __("Add at least one expense row to continue."),
					action: button({
						label: __("Add Expense Row"),
						icon: "plus",
						variant: "primary",
						cls: "evm-add-row",
					}),
				})
			);
		}
		const totals = rows
			.map(
				(row, i) => `
				<div class="evm-total-line"><dt>${i + 1}. ${esc(row.item_name || __("Item not selected"))}</dt>
				<dd>${esc(format_currency(Number(row.amount) || 0))}</dd></div>`
			)
			.join("");
		return `
			<div class="evm-stack">
				${rows.map((row, i) => this.row_html(row, i)).join("")}
				<button type="button" class="evm-add-row-dashed evm-add-row">${icon("plus")}${__(
			"Add Expense Row"
		)}</button>
				${card(
					`<dl class="evm-totals">${totals}
						<div class="evm-total-line evm-grand-total"><dt>${__("Grand Total")}
							<span class="evm-muted">· ${rows.length} ${rows.length === 1 ? __("row") : __("rows")}</span></dt>
						<dd class="evm-grand-amount">${esc(format_currency(this.total))}</dd></div>
					</dl>`,
					{ flush: true }
				)}
			</div>`;
	}

	row_summary_line(row, index) {
		const description = row.description !== row.item_name ? row.description : "";
		return [__("Expense {0}", [index + 1]), format_date(row.expense_date), description]
			.filter(Boolean)
			.join(" · ");
	}

	row_badge(row) {
		const complete = row_is_complete(row, this.state);
		return status_pill(null, {
			label: complete ? "Complete" : "Incomplete",
			color: complete ? "green" : "orange",
		});
	}

	row_html(row, index) {
		const s = this.state;
		const branch = this.bootstrap.branch;
		const id = row._id;
		const input = (type, field, label, extra = "") => `
			<div class="evm-field">
				<label class="evm-field-label" for="evm-${field}-${id}">${esc(__(label))}</label>
				<input id="evm-${field}-${id}" type="${type}" class="evm-input" data-row="${id}" data-field="${field}"
					value="${esc(row[field] == null ? "" : row[field])}" ${extra}>
			</div>`;
		let allocation = "";
		if (is_administrative(s.order_type)) {
			allocation = this.link(
				"Administrative Log",
				"Administrative Log",
				row.admin_log,
				() => ({
					filters: { branch, custom_active_for_transaction: 1 },
				}),
				(v) => {
					row.admin_log = v;
					this.refresh_row(row);
				}
			);
		} else if (is_operational(s.order_type)) {
			allocation = this.link(
				"Project",
				"Project",
				row.project,
				() => ({
					filters: { branch, custom_is_active_for_transaction: 1 },
				}),
				(v) => {
					row.project = v;
					this.refresh_row(row);
				}
			);
		}
		const item = this.link(
			"Item",
			"Item",
			row.item_code,
			() => ({
				filters: { custom_applicable_for_evoucher: 1, ...item_type_filters(s.order_type) },
			}),
			(v) => this.on_item_selected(row, v)
		);
		return `
			<div class="evm-row-card">
				<details class="evm-row" data-row="${id}" ${this.open_rows.has(id) ? "open" : ""}>
					<summary class="evm-row-summary">
						<div class="evm-min-0 evm-grow">
							<div class="evm-row-title">${esc(row.item_name || __("Select an item"))}</div>
							<div class="evm-row-sub" data-row-sub="${id}">${esc(this.row_summary_line(row, index))}</div>
						</div>
						<div class="evm-row-side">
							<span class="evm-row-amount" data-row-amount="${id}">${esc(
			format_currency(Number(row.amount) || 0)
		)}</span>
							<span data-row-badge="${id}">${this.row_badge(row)}</span>
						</div>
						${icon("chevron-down", "evm-chevron")}
					</summary>
					<div class="evm-row-body evm-fields">
						${input("date", "expense_date", "Expense Date")}
						${item}
						${input("number", "amount", "Amount", 'inputmode="decimal" step="any" min="0"')}
						${allocation}
						${
							row._needs_dates
								? `<div class="evm-two">${input(
										"date",
										"from_date",
										"From Date"
								  )}${input("date", "to_date", "To Date")}</div>`
								: ""
						}
						${
							row._needs_location
								? `<div class="evm-two">${input(
										"text",
										"from_location",
										"From Location"
								  )}${input("text", "to_location", "To Location")}</div>`
								: ""
						}
						<div class="evm-field">
							<label class="evm-field-label" for="evm-description-${id}">${__("Description")}</label>
							<textarea id="evm-description-${id}" class="evm-input evm-textarea" rows="3" data-row="${id}" data-field="description">${esc(
			row.description || ""
		)}</textarea>
						</div>
						<div class="evm-attach">
							${button({
								label: row.attachment
									? __("Replace Attachment")
									: __("Attach File"),
								icon: "paperclip",
								cls: "evm-attach-btn",
								data: { row: id },
							})}
							${row.attachment ? attachment_link(row) : ""}
						</div>
					</div>
				</details>
				${button({
					icon: "trash-2",
					danger: true,
					cls: "evm-remove-row",
					data: { row: id },
					aria_label: __("Remove expense {0}", [index + 1]),
				})}
			</div>`;
	}

	// Typing in a row updates its summary, badge and the totals without re-rendering inputs.
	refresh_row(row) {
		const index = this.state.rows.indexOf(row);
		this.$content.find(`[data-row-sub="${row._id}"]`).text(this.row_summary_line(row, index));
		this.$content
			.find(`[data-row-amount="${row._id}"]`)
			.text(format_currency(Number(row.amount) || 0));
		this.$content.find(`[data-row-badge="${row._id}"]`).html(this.row_badge(row));
		const $totals = this.$content.find(".evm-totals");
		if ($totals.length) {
			$totals.find(".evm-total-line:not(.evm-grand-total) dd").each((i, el) => {
				$(el).text(format_currency(Number(this.state.rows[i].amount) || 0));
			});
			$totals.find(".evm-grand-amount").text(format_currency(this.total));
		}
		this.draw_footer();
	}

	// ---- step 5: approver & review
	step5_html() {
		const s = this.state;
		const b = this.bootstrap;
		const summary = [
			{ label: "Company", value: b.company },
			{ label: "Branch", value: b.branch_label },
			{ label: "Date", value: format_date(b.today) },
			{ label: "Expense Type", value: s.order_type },
			{ label: "Employee", value: this.with_name("employee", s.employee) },
		];
		if (s.actual_supplier_involved)
			summary.push({
				label: "Actual Supplier",
				value: this.with_name("actual_supplier", s.actual_supplier),
			});
		summary.push(
			is_administrative(s.order_type)
				? { label: "Admin Log", value: this.with_name("admin_log", s.admin_log) }
				: { label: "Project", value: this.with_name("project", s.project) }
		);

		const edit = (step) =>
			button({ label: __("Edit"), icon: "pencil", cls: "evm-edit-step", data: { step } });
		const basic = card(
			`<dl class="evm-kv">${summary
				.map(
					(item) =>
						`<div><dt>${esc(__(item.label))}</dt><dd>${esc(
							item.value || "—"
						)}</dd></div>`
				)
				.join("")}</dl>`,
			{ title: __("Basic Information"), icon: "clipboard-list", actions: edit(1) }
		);
		const items = card(
			`<ul class="evm-item-list">${s.rows
				.map(
					(row) => `
					<li class="evm-item-row">
						<div class="evm-min-0">
							<div class="evm-item-name">${esc(row.item_name || row.item_code)}</div>
							<div class="evm-item-date">${esc(
								[format_date(row.expense_date), row.description]
									.filter(Boolean)
									.join(" · ")
							)}</div>
						</div>
						<div class="evm-item-amount">${esc(format_currency(Number(row.amount) || 0))}</div>
					</li>`
				)
				.join("")}</ul>`,
			{
				title: __("Items ({0})", [s.rows.length]),
				icon: "receipt",
				actions: edit(4),
				flush: true,
				footer: `<div class="evm-total-row evm-total-row-flat"><span>${__(
					"Total Amount"
				)}</span><span class="evm-total-amount">${esc(
					format_currency(this.total)
				)}</span></div>`,
			}
		);

		let approver;
		if (this.approvers_loading) {
			approver = `<div class="evm-skel evm-skel-input" aria-busy="true" aria-label="${__(
				"Loading approvers"
			)}"></div>`;
		} else if (this.approvers_error) {
			approver = empty_state({
				icon: "cloud-off",
				title: __("Couldn't load approvers"),
				description: this.approvers_error,
				action: button({
					label: __("Try again"),
					icon: "rotate-cw",
					cls: "evm-approvers-retry",
				}),
			});
		} else if (!this.approvers.length) {
			approver = empty_state({
				icon: "users",
				title: __("No approvers found"),
				description: __("No approvers found for this branch."),
			});
		} else if (!this.approver_options.length) {
			// Approvers exist, but none has a limit covering the total.
			approver = callout(
				esc(
					__("No approver has a limit covering {0} — contact your admin.", [
						format_currency(this.total),
					])
				),
				{ tone: "amber", title: __("No eligible approver"), role: "alert" }
			);
		} else {
			// Type-to-search over the eligible approvers only (approver_options).
			approver = this.autocomplete(
				"Approver",
				this.approver_options,
				s.approver,
				(v) => this.on_approver_change(v),
				{
					placeholder: __("Choose an approver"),
				}
			);
		}
		return `
			<div class="evm-stack">
				<div>
					<h2 class="evm-section-title">${__("Review & Submit")}</h2>
					<p class="evm-subtitle">${__("Check the details, pick an approver, then send.")}</p>
				</div>
				${basic}
				${items}
				${card(approver, {
					title: __("Select Approver"),
					subtitle: __("Only approvers whose limit covers this total can be chosen."),
					icon: "user-check",
					cls: "evm-card-open", // the dropdown may extend past the card
				})}
			</div>`;
	}

	// Step buttons, pinned to the bottom of the scroll region.
	draw_footer() {
		if (this.bootstrap_loading || this.bootstrap_error || this.save_result) {
			this.$footer.empty();
			return;
		}
		const last = this.step === config().wizard.steps.length - 1;
		const left =
			this.step === 0
				? button({ label: __("Cancel"), data: { "evm-go": "" } })
				: button({ label: __("Back"), icon: "arrow-left", cls: "evm-step-back" });
		const right = last
			? button({
					label: __("Send for Approval"),
					icon: "send",
					variant: "primary",
					cls: `evm-send ${this.saving ? "is-loading" : ""}`,
					disabled: this.saving,
			  })
			: button({
					label: __("Next"),
					icon_right: "arrow-right",
					variant: "primary",
					cls: "evm-step-next",
					disabled: !this.can_proceed,
			  });
		this.$footer.html(`
			<div class="evm-wizard-footer">
				${
					last && this.save_error
						? callout(esc(this.save_error), {
								tone: "red",
								role: "alert",
								cls: "evm-save-error",
						  })
						: ""
				}
				<div class="evm-footer-buttons">${left}${right}</div>
			</div>`);
	}

	// ---------------------------------------------------------------- Link / Autocomplete fields (Desk controls)

	// Return a placeholder; mount_links() turns it into a frappe control after render.
	link(label, doctype, value, get_query, on_change) {
		return this.control_placeholder({
			fieldtype: "Link",
			label,
			doctype,
			value,
			get_query,
			on_change,
		});
	}

	// Autocomplete over our own options ([{label, value}] from the wizard APIs): searches like a
	// Link field but needs no permission on the doctype. The control accepts only a listed value;
	// other typed text comes back as "" and the field is cleared.
	autocomplete(label, options, value, on_change, { placeholder = null, disabled = false } = {}) {
		return this.control_placeholder({
			fieldtype: "Autocomplete",
			label,
			options,
			value,
			on_change,
			placeholder,
			disabled,
		});
	}

	control_placeholder(spec) {
		const id = `evm-link-${this.link_specs.length}`;
		this.link_specs.push({ ...spec, id });
		return `<div class="evm-link-field" id="${id}"></div>`;
	}

	mount_links($slot) {
		for (const spec of this.link_specs) {
			const $parent = $slot.find(`#${spec.id}`);
			if (!$parent.length) continue;
			const autocomplete = spec.fieldtype === "Autocomplete";
			const control = frappe.ui.form.make_control({
				// Link search context (reference_doctype): User Permissions "Applicable For" E-Voucher
				// narrow the options, as Frappe's insert check applies them (expense rows included).
				doctype: config().doctype,
				df: {
					fieldtype: spec.fieldtype,
					fieldname: spec.id.replace(/-/g, "_"),
					label: __(spec.label),
					placeholder: spec.placeholder || __("Search..."),
					// Autocomplete: copies, as the control rewrites each option's label / value in place.
					...(autocomplete
						? {
								options: spec.options.map((o) => ({
									label: o.label,
									value: o.value,
								})),
						  }
						: { options: spec.doctype, get_query: spec.get_query }),
					onchange: () => {
						// Autocomplete: the checked value (control.value), not the typed text.
						const value = (autocomplete ? control.value : control.get_value()) || null;
						if (value === spec.value) return;
						spec.value = value;
						spec.on_change(value);
					},
				},
				parent: $parent,
				render_input: true,
			});
			// Show the current value (Autocomplete shows its label) without firing onchange.
			control.value = spec.value || "";
			control.set_input(spec.value || "");
			if (spec.disabled) control.$input.prop("disabled", true);
		}
	}

	// ---------------------------------------------------------------- events

	bind_events() {
		const $r = this.$root;
		$r.on("click", ".evm-bootstrap-retry", () => this.load_bootstrap());
		$r.on(
			"click",
			".evm-issue-retry",
			() => this.step_issue && this.step_issue.retry && this.step_issue.retry()
		);
		$r.on("click", ".evm-step-btn", (e) => {
			const step = Number($(e.currentTarget).attr("data-step"));
			if (step < this.step) this.set_step(step);
		});
		$r.on("click", ".evm-step-back", () => this.set_step(this.step - 1));
		$r.on("click", ".evm-step-next", () => this.can_proceed && this.set_step(this.step + 1));
		$r.on("click", ".evm-edit-step", (e) =>
			this.set_step(Number($(e.currentTarget).attr("data-step")))
		);
		$r.on("click", ".evm-type", (e) => this.select_type($(e.currentTarget).attr("data-type")));
		$r.on("change", ".evm-actual-supplier-toggle", (e) =>
			this.set_actual_supplier_involved(e.target.checked)
		);
		$r.on("click", ".evm-add-row", () => this.add_row());
		$r.on("click", ".evm-remove-row", (e) =>
			this.remove_row($(e.currentTarget).attr("data-row"))
		);
		$r.on("click", ".evm-attach-btn", (e) => {
			const row = this.row($(e.currentTarget).attr("data-row"));
			if (row) this.attach_receipt(row);
		});
		$r.on("input change", "[data-row][data-field]", (e) => {
			const row = this.row($(e.currentTarget).attr("data-row"));
			if (!row) return;
			// The raw input text, as the SPA's v-model keeps it (amount is coerced in the payload).
			row[$(e.currentTarget).attr("data-field")] = e.target.value;
			this.refresh_row(row);
		});
		$r.on("click", ".evm-approvers-retry", () => this.load_approvers());
		$r.on("click", ".evm-send", () => this.save());
		$r.on("click", ".evm-create-another", () => this.reset_form());
	}
}
