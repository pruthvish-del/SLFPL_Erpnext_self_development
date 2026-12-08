// Home: "My Vouchers" (sender) and "Vouchers to Review" (approver), as the SPA's Home.vue,
// StatTiles.vue, VoucherListPanel.vue, VoucherFilters.vue and VoucherList.vue (phone layout).
//
// All filtering is server-side (e_voucher_dashboard_api: owner / approver eligibility are
// always enforced there); this screen only sends the filter values. List and stat state live
// at module level, so switching tabs keeps each list's filters and results, and a sequence
// number drops out-of-order responses (a slow earlier search can't overwrite a newer one).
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
	icon,
	observable,
	page_header,
	page_shell,
	skeleton_list,
	spinner,
	status_pill,
} from "./common";

// Per list: the API key in CONFIG.api and the filters it accepts.
const LIST_SPECS = {
	mine: { method: "my_vouchers", filters: ["search", "status", "from_date", "to_date"] },
	review: { method: "vouchers_to_review", filters: ["search", "status"] },
};

function empty_filters() {
	return { search: "", status: "", from_date: "", to_date: "" };
}

function create_list(kind) {
	const spec = LIST_SPECS[kind];
	let seq = 0;
	const list = observable({
		data: null,
		loading: false,
		// Text for a failure with nothing to show; `stale` = earlier rows still shown because
		// a reload failed on the network.
		error: null,
		stale: false,
		filters: empty_filters(),
		allowed_filters: spec.filters,
		get is_filtered() {
			return spec.filters.some((key) => !!list.filters[key]);
		},
		async load() {
			const mine = ++seq;
			list.loading = true;
			list.notify();
			const params = {};
			for (const key of spec.filters) {
				const value =
					typeof list.filters[key] === "string"
						? list.filters[key].trim()
						: list.filters[key];
				if (value) params[key] = value;
			}
			try {
				const rows = await call(config().api[spec.method], params);
				if (mine !== seq) return;
				list.data = rows || [];
				list.error = null;
				list.stale = false;
			} catch (err) {
				if (mine !== seq) return;
				// Offline / unreachable with results already on screen: keep them (the banner
				// explains); otherwise show the reason.
				if (describe_error(err).is_network && list.data) list.stale = true;
				else list.error = error_text(err);
			} finally {
				if (mine === seq) {
					list.loading = false;
					list.notify();
				}
			}
		},
		clear_filters() {
			Object.assign(list.filters, empty_filters());
		},
	});
	return list;
}

function create_stats(kind) {
	let seq = 0;
	const stats = observable({
		data: null,
		error: false,
		async load() {
			const mine = ++seq;
			try {
				const data = await call(config().api.voucher_stats, { kind });
				if (mine !== seq) return;
				stats.data = data;
				stats.error = false;
			} catch (e) {
				// Tiles are secondary: keep the last counts, the list shows the real error.
				if (mine === seq) stats.error = true;
			}
			if (mine === seq) stats.notify();
		},
	});
	return stats;
}

export const voucher_lists = { mine: create_list("mine"), review: create_list("review") };
export const voucher_stats = { mine: create_stats("mine"), review: create_stats("review") };

// A voucher was sent, approved or rejected: re-query every list and stat tile already in
// memory (current filters kept). Ones never loaded are skipped; they load fresh on first visit.
export function refresh_voucher_data() {
	for (const kind of ["mine", "review"]) {
		if (voucher_lists[kind].data) voucher_lists[kind].load();
		if (voucher_stats[kind].data) voucher_stats[kind].load();
	}
}

const COPY = {
	mine: {
		subtitle: "Submit expense claims and track their approval.",
		tiles_label: "My voucher counts",
		empty: {
			icon: "file-plus",
			tone: "blue",
			title: "No vouchers yet",
			text: "You haven't created any E-Vouchers yet.",
		},
		no_match: "Try a different voucher ID, status, or date range.",
		link_label: "View",
	},
	review: {
		subtitle: "Vouchers assigned to you for approval.",
		tiles_label: "Review counts",
		empty: {
			icon: "circle-check",
			tone: "green",
			title: "All caught up",
			text: "Nothing is waiting on your approval right now.",
		},
		no_match: "Try a different voucher ID, or pick another tile above.",
		link_label: "Review",
	},
};

// `status` = the list filter the tile applies when tapped (the server's status values).
// On the review list "" is "Awaiting You", the default; on My Vouchers "" is "All".
function tiles_for(kind) {
	const mine = kind === "mine";
	return [
		{
			key: "total",
			label: mine ? "Total Vouchers" : "Total Assigned",
			icon: "file-text",
			tone: "blue",
			status: mine ? "" : "All",
		},
		{
			key: "approved",
			label: "Approved",
			icon: "circle-check",
			tone: "green",
			status: "Approved",
		},
		{
			key: "pending",
			label: mine ? "Pending" : "Awaiting You",
			icon: "clock",
			tone: "amber",
			status: mine ? "Pending" : "",
		},
		{ key: "rejected", label: "Rejected", icon: "circle-x", tone: "red", status: "Rejected" },
	];
}

class HomeScreen {
	constructor(app, params, kind) {
		this.app = app;
		this.kind = kind;
		this.copy = COPY[kind];
		this.list = voucher_lists[kind];
		this.stats = voucher_stats[kind];
		this.page = 0;
		this.page_data = null;
		this.timer = null;
		this.destroyed = false;
		this.cleanup = [];
	}

	render($el) {
		this.$root = $(
			page_shell(`<div class="evm-home-header"></div><div class="evm-home-body"></div>`)
		).appendTo($el);
		this.$header = this.$root.find(".evm-home-header");
		this.$body = this.$root.find(".evm-home-body");
		this.bind_events();
		this.cleanup.push(
			connection.on_retry(() => {
				const ctx = this.app.context;
				if (ctx.error) ctx.reload().then(() => this.with_context());
				if (this.stats.error) this.stats.load();
				if (this.list.error || this.list.stale) this.list.load();
			})
		);
		this.render_header();
		this.with_context();
	}

	destroy() {
		this.destroyed = true;
		clearTimeout(this.timer);
		this.cleanup.forEach((off) => off());
	}

	// ---------------------------------------------------------------- dashboard context

	with_context() {
		if (this.destroyed) return;
		const ctx = this.app.context;
		if (ctx.data) return this.after_context();
		if (ctx.loading || !ctx.error) {
			this.render_loading();
			const pending = ctx.loading ? ctx.promise : ctx.reload();
			pending.then(() => this.with_context());
			return;
		}
		this.render_context_error();
	}

	after_context() {
		const ctx = this.app.context.data;
		const allowed = this.kind === "mine" ? ctx.can_send : ctx.can_review;
		this.render_header();
		if (!allowed) {
			// A user with only one of the roles is sent to the list they have.
			const other = this.kind === "mine" ? ctx.can_review : ctx.can_send;
			if (other) {
				this.render_loading();
				this.app.replace(...(this.kind === "mine" ? ["review"] : []));
				return;
			}
			this.$body.html(
				card(
					empty_state({
						icon: "lock",
						title: __("No access yet"),
						description: __(
							"You don't have access to E-Vouchers yet. Contact your administrator."
						),
					})
				)
			);
			return;
		}
		this.render_main();
	}

	render_header() {
		const ctx = this.app.context.data;
		const actions =
			this.kind === "mine" && ctx && ctx.can_send
				? button({
						label: __("New Voucher"),
						variant: "primary",
						frappe_icon: "file",
						data: { "evm-go": "new" },
				  })
				: "";
		this.$header.html(page_header({ subtitle: esc(__(this.copy.subtitle)), actions }));
	}

	render_loading() {
		this.$body.html(
			card(
				`<div class="evm-skel-head"><div class="evm-skel evm-skel-bar w-24"></div><div class="evm-skel evm-skel-bar w-32"></div></div>${skeleton_list()}`,
				{ flush: true }
			)
		);
	}

	render_context_error() {
		const problem = describe_error(this.app.context.error);
		this.$body.html(
			card(
				empty_state({
					icon: problem.is_network ? "cloud-off" : "triangle-alert",
					tone: problem.is_network ? "gray" : "red",
					title: problem.is_network ? problem.title : __("Couldn't load the dashboard"),
					description: problem.message,
					action: button({
						label: __("Try again"),
						icon: "rotate-cw",
						cls: "evm-context-retry",
					}),
				})
			)
		);
	}

	// ---------------------------------------------------------------- main view

	render_main() {
		const mine = this.kind === "mine";
		this.$body.html(`
			<div class="evm-stack">
				<ul class="evm-tiles" aria-label="${esc(__(this.copy.tiles_label))}"></ul>
				${card(
					`${this.filters_html(
						mine
					)}<div class="evm-list-meta"></div><div class="evm-list-slot"></div>`,
					{ flush: true }
				)}
			</div>`);
		this.render_tiles();
		this.render_list();
		this.cleanup.push(this.list.subscribe(() => this.render_list()));
		this.cleanup.push(this.stats.subscribe(() => this.render_tiles()));
		// Load once per page (state survives tab switches); filter changes reload.
		if (!this.stats.data) this.stats.load();
		if (!this.list.data) this.list.load();
	}

	render_tiles() {
		const stats = this.stats.data;
		const current = this.list.filters.status;
		this.$body
			.find(".evm-tiles")
			.attr("aria-busy", stats ? null : "true")
			.html(
				tiles_for(this.kind)
					.map((tile) => {
						const active = tile.status === current;
						return `
					<li>
						<button type="button" class="evm-tile ${active ? "active" : ""}" data-status="${esc(tile.status)}"
							aria-pressed="${active}" title="${esc(__("Show {0}", [__(tile.label)]))}">
							<div class="evm-tile-head">
								<span class="evm-tile-icon evm-tone-${tile.tone}">${icon(tile.icon)}</span>
								<span class="evm-tile-label">${esc(__(tile.label))}</span>
							</div>
							<div class="evm-tile-value">${
								stats
									? esc(stats[tile.key])
									: '<span class="evm-skel evm-skel-number"></span>'
							}</div>
						</button>
					</li>`;
					})
					.join("")
			);
	}

	filters_html(mine) {
		const f = this.list.filters;
		const id = `evm-${this.kind}-search`;
		const chips = config()
			.status_filters.map(
				(chip) => `
				<button type="button" class="evm-chip ${
					f.status === chip.value ? "active" : ""
				}" data-status="${esc(chip.value)}"
					aria-pressed="${f.status === chip.value}">
					${chip.color ? `<span class="evm-dot evm-dot-${chip.color}"></span>` : ""}${esc(__(chip.label))}
				</button>`
			)
			.join("");
		return `
			<div class="evm-filters">
				<div class="evm-search">
					<label for="${id}" class="sr-only">${__("Search by voucher ID")}</label>
					${icon("search", "evm-search-icon")}
					<input id="${id}" type="text" inputmode="search" enterkeyhint="search" autocomplete="off"
						maxlength="${config().max_search_length}" placeholder="${__("Search by voucher no.")}"
						class="evm-input evm-search-input" value="${esc(f.search)}">
					<button type="button" class="evm-search-clear" aria-label="${__("Clear search")}" ${
			f.search ? "" : "hidden"
		}>${icon("x")}</button>
				</div>
				${
					mine
						? `<div class="evm-date-range" role="group" aria-label="${__(
								"Date range"
						  )}">
							<label class="evm-date"><span class="sr-only">${__("From date")}</span>
								<input type="date" class="evm-input evm-from-date" title="${__("From date")}" value="${esc(
								f.from_date
						  )}" ${f.to_date ? `max="${esc(f.to_date)}"` : ""}></label>
							<span class="evm-muted" aria-hidden="true">–</span>
							<label class="evm-date"><span class="sr-only">${__("To date")}</span>
								<input type="date" class="evm-input evm-to-date" title="${__("To date")}" value="${esc(
								f.to_date
						  )}" ${f.from_date ? `min="${esc(f.from_date)}"` : ""}></label>
						</div>
						<div class="evm-chips" role="group" aria-label="${__("Filter by status")}">${chips}</div>`
						: ""
				}
			</div>`;
	}

	// Inputs after "Clear filters" (the filter row itself is never re-rendered while typing).
	sync_filter_inputs() {
		const f = this.list.filters;
		this.$body.find(".evm-search-input").val(f.search);
		this.$body.find(".evm-search-clear").prop("hidden", !f.search);
		this.$body
			.find(".evm-from-date")
			.val(f.from_date)
			.attr("max", f.to_date || null);
		this.$body
			.find(".evm-to-date")
			.val(f.to_date)
			.attr("min", f.from_date || null);
		this.$body.find(".evm-chip, .evm-tile").each((_, el) => {
			const active = $(el).attr("data-status") === f.status;
			$(el).toggleClass("active", active).attr("aria-pressed", String(active));
		});
	}

	bind_events() {
		const f = this.list.filters;
		// Typing is debounced; chips and dates apply immediately.
		this.$root.on("input", ".evm-search-input", (e) => {
			f.search = e.target.value;
			this.$body.find(".evm-search-clear").prop("hidden", !f.search);
			this.schedule_load(config().timing.search_debounce_ms);
		});
		this.$root.on("click", ".evm-search-clear", () => {
			f.search = "";
			this.sync_filter_inputs();
			this.$body.find(".evm-search-input").trigger("focus");
			this.schedule_load(config().timing.search_debounce_ms);
		});
		this.$root.on("change", ".evm-from-date, .evm-to-date", () => {
			f.from_date = this.$body.find(".evm-from-date").val() || "";
			f.to_date = this.$body.find(".evm-to-date").val() || "";
			this.sync_filter_inputs();
			this.load_if_valid_range();
		});
		this.$root.on("click", ".evm-chip, .evm-tile", (e) => {
			const value = $(e.currentTarget).attr("data-status") || "";
			if (value === f.status) return;
			f.status = value;
			this.sync_filter_inputs();
			this.load_if_valid_range();
		});
		this.$root.on("click", ".evm-clear-filters", () => {
			this.list.clear_filters();
			this.sync_filter_inputs();
			clearTimeout(this.timer);
			this.list.load();
		});
		this.$root.on("click", ".evm-list-retry", () => this.list.load());
		this.$root.on("click", ".evm-context-retry", () =>
			this.app.context.reload().then(() => this.with_context())
		);
		this.$root.on("click", ".evm-page-prev", () => this.set_page(this.page - 1));
		this.$root.on("click", ".evm-page-next", () => this.set_page(this.page + 1));
	}

	schedule_load(delay) {
		clearTimeout(this.timer);
		this.timer = setTimeout(() => this.list.load(), delay);
	}

	// A half-typed or inverted range would only produce a server error; wait for a valid one.
	load_if_valid_range() {
		const { from_date: from, to_date: to } = this.list.filters;
		if (from && to && from > to) return;
		clearTimeout(this.timer);
		this.list.load();
	}

	set_page(page) {
		this.page = page;
		this.render_list();
		this.app.$scroll.scrollTop(0);
	}

	// ---------------------------------------------------------------- list

	render_list() {
		if (this.destroyed) return;
		const list = this.list;
		// New results (a filter change or reload) start again from the first page.
		if (list.data !== this.page_data) {
			this.page_data = list.data;
			this.page = 0;
		}
		this.$body.find(".evm-list-meta").html(this.meta_html());
		const $slot = this.$body.find(".evm-list-slot");
		if (list.error) {
			$slot.html(
				callout(
					`${esc(list.error)}<button type="button" class="evm-link evm-list-retry">${__(
						"Retry"
					)}</button>`,
					{ tone: "red", cls: "evm-list-error" }
				)
			);
			return;
		}
		const dim = list.data && list.loading;
		$slot.html(
			`<div class="evm-list-body ${
				dim ? "is-dim" : ""
			}">${this.rows_html()}${this.pager_html()}</div>`
		);
	}

	meta_html() {
		const list = this.list;
		if (!list.data || list.error) return "";
		const n = list.data.length;
		const noun = n === 1 ? __("voucher") : __("vouchers");
		let count = list.is_filtered ? __("{0} matching {1}", [n, noun]) : `${n} ${noun}`;
		// Review list: name the tile in use ("Approved · 4 vouchers").
		if (this.kind === "review" && !list.filters.search) {
			const tile = tiles_for("review").find((t) => t.status === list.filters.status);
			if (tile) count = `${__(tile.label)} · ${n} ${noun}`;
		}
		return `
			<div class="evm-list-count" aria-live="polite">
				<span class="evm-list-count-text">
					${
						// stale rows predate the current filters, so don't call them "matching"
						list.stale
							? `<span class="evm-stale">${__("Showing last loaded results")}</span>`
							: esc(count)
					}
					${list.loading ? spinner() : ""}
				</span>
				${
					list.is_filtered
						? `<button type="button" class="evm-text-btn evm-clear-filters">${__(
								"Clear filters"
						  )}</button>`
						: ""
				}
			</div>`;
	}

	rows_html() {
		const list = this.list;
		if (!list.data) return skeleton_list();
		if (list.is_filtered && !list.data.length) {
			return empty_state({
				icon: "search-x",
				title: __("No vouchers match"),
				description: __(this.copy.no_match),
				action: button({ label: __("Clear filters"), cls: "evm-clear-filters" }),
			});
		}
		if (!list.data.length) {
			const empty = this.copy.empty;
			return empty_state({
				icon: empty.icon,
				tone: empty.tone,
				title: __(empty.title),
				description: __(empty.text),
				action:
					this.kind === "mine"
						? button({
								label: __("Create your first voucher"),
								variant: "primary",
								icon: "plus",
								data: { "evm-go": "new" },
						  })
						: "",
			});
		}
		const size = config().list_page_size;
		const rows = list.data.slice(this.page * size, this.page * size + size);
		return `<ul class="evm-voucher-cards">${rows.map((v) => this.card_html(v)).join("")}</ul>`;
	}

	card_html(voucher) {
		const sub = [voucher.order_type, voucher.branch].filter(Boolean).join(" · ") || "—";
		return `
			<li>
				<a class="evm-voucher-card" href="${this.app.route_url("voucher", voucher.name)}"
					aria-label="${esc(`${__(this.link_label(voucher))} ${voucher.name}`)}">
					<div class="evm-min-0">
						<div class="evm-voucher-name">${esc(voucher.name)}</div>
						<div class="evm-voucher-sub">${esc(sub)}</div>
						<div class="evm-voucher-pill">${status_pill(voucher.workflow_state)}</div>
					</div>
					<div class="evm-voucher-right">
						<div class="evm-voucher-amount">${esc(format_currency(voucher.total_amount))}</div>
						<div class="evm-voucher-date">${esc(format_date(voucher.date))}</div>
					</div>
				</a>
			</li>`;
	}

	// "Review" only for what still waits on the approver; decided vouchers are just viewed.
	link_label(voucher) {
		return this.kind === "review" && voucher.workflow_state !== config().pending_state
			? "View"
			: this.copy.link_label;
	}

	// Client-side paging over the rows the list API already returned.
	pager_html() {
		const data = this.list.data;
		const size = config().list_page_size;
		const count = Math.ceil(((data && data.length) || 0) / size);
		if (count <= 1) return "";
		const start = this.page * size;
		const shown = Math.min(size, data.length - start);
		return `
			<div class="evm-pager">
				<span>${__("Showing {0}–{1} of {2}", [start + 1, start + shown, data.length])}</span>
				<nav class="evm-pager-nav" aria-label="${__("Pages")}">
					<button type="button" class="evm-pager-btn evm-page-prev" aria-label="${__("Previous page")}" ${
			this.page === 0 ? "disabled" : ""
		}>${icon("chevron-left")}</button>
					<span class="evm-pager-pos">${this.page + 1} / ${count}</span>
					<button type="button" class="evm-pager-btn evm-page-next" aria-label="${__("Next page")}" ${
			this.page >= count - 1 ? "disabled" : ""
		}>${icon("chevron-right")}</button>
				</nav>
			</div>`;
	}
}

// One class, two routes ("/" = My Vouchers, "/review" = Vouchers to Review).
export class MyVouchersScreen extends HomeScreen {
	constructor(app, params) {
		super(app, params, "mine");
	}
}

export class ReviewScreen extends HomeScreen {
	constructor(app, params) {
		super(app, params, "review");
	}
}
