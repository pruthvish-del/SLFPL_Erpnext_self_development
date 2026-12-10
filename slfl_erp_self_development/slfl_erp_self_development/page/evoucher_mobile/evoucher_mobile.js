// E-Voucher Mobile: the E-Voucher app as one Desk page (phone layout of the E-Voucher Wizard).
//
// Screens are sub-routes of this page (CONFIG.screens):
//   /app/evoucher_mobile                    My Vouchers
//   /app/evoucher_mobile/review             Vouchers to Review
//   /app/evoucher_mobile/new                New Voucher wizard
//   /app/evoucher_mobile/voucher/<name>     Voucher detail, Approve / Reject
//   /app/evoucher_mobile/profile            Profile
//   /app/evoucher_mobile/profile/details    My Profile (edit)
//
// Mobile-only: a top bar (screen title) and a bottom nav on every screen width; wider screens
// show the same phone layout as one centered column (CONFIG.max_width_px).
//
// Desk keeps this page object for the whole session, so every show re-reads the route and
// re-renders the screen. Desk's top bar, page head and sidebar are hidden on this page only
// (body class CONFIG.body_class, see evoucher_mobile.css) and come back on leave.
//
// The screens live in public/js/evoucher_mobile/ and load as one Frappe bundle
// (CONFIG.bundle), so every `bench build` serves them under a new hashed URL.
// Reads and writes go only through the existing whitelisted methods in CONFIG.api.

const CONFIG = {
	page: "evoucher_mobile",
	title: "E-Voucher",
	bundle: "slfl_evoucher_mobile.bundle.js",
	namespace: "slfl_erp_self_development.evoucher_mobile",
	// Desk-hiding class on <body> (only while this page is shown) and the page's CSS root.
	body_class: "evm-desk-hidden",
	root_class: "evm-app",
	// The voucher doctype; its full Desk form (/app/e-voucher/<name>) opens in a new tab,
	// so this page stays open.
	doctype: "E-Voucher",
	full_form: { icon: "external-link", target: "_blank" },

	// The site's E-Voucher roles (slcpl_erpnext_app Custom DocPerm; e_voucher_rules.SEND_ROLE / REVIEW_ROLE).
	roles: {
		send: "13A-Evoucher Create",
		review: "13B-Evoucher Approve",
		admin: "System Manager",
	},

	api: {
		ping: "frappe.ping",
		// e_voucher_dashboard_api.py
		dashboard_context:
			"slfl_erp_self_development.slfl_erp_self_development.e_voucher_dashboard_api.get_dashboard_context",
		my_vouchers:
			"slfl_erp_self_development.slfl_erp_self_development.e_voucher_dashboard_api.get_my_vouchers",
		vouchers_to_review:
			"slfl_erp_self_development.slfl_erp_self_development.e_voucher_dashboard_api.get_vouchers_to_review",
		voucher_stats:
			"slfl_erp_self_development.slfl_erp_self_development.e_voucher_dashboard_api.get_voucher_stats",
		timeline:
			"slfl_erp_self_development.slfl_erp_self_development.e_voucher_dashboard_api.get_e_voucher_timeline",
		display_names:
			"slfl_erp_self_development.slfl_erp_self_development.e_voucher_dashboard_api.get_e_voucher_display_names",
		link_names:
			"slfl_erp_self_development.slfl_erp_self_development.e_voucher_dashboard_api.get_link_display_names",
		// page/e_voucher_wizard/api.py
		bootstrap:
			"slfl_erp_self_development.slfl_erp_self_development.page.e_voucher_wizard.api.get_bootstrap",
		set_session_branch:
			"slfl_erp_self_development.slfl_erp_self_development.page.e_voucher_wizard.api.set_session_branch",
		can_review:
			"slfl_erp_self_development.slfl_erp_self_development.page.e_voucher_wizard.api.can_review_e_voucher",
		voucher_for_review:
			"slfl_erp_self_development.slfl_erp_self_development.page.e_voucher_wizard.api.get_e_voucher_for_review",
		submit_review_decision:
			"slfl_erp_self_development.slfl_erp_self_development.page.e_voucher_wizard.api.submit_review_decision",
		address_preview:
			"slfl_erp_self_development.slfl_erp_self_development.page.e_voucher_wizard.api.get_address_preview",
		only_address:
			"slfl_erp_self_development.slfl_erp_self_development.page.e_voucher_wizard.api.get_only_address",
		allocation_preview:
			"slfl_erp_self_development.slfl_erp_self_development.page.e_voucher_wizard.api.get_allocation_preview",
		item_config:
			"slfl_erp_self_development.slfl_erp_self_development.page.e_voucher_wizard.api.get_item_evoucher_config",
		eligible_approvers:
			"slfl_erp_self_development.slfl_erp_self_development.page.e_voucher_wizard.api.get_eligible_approvers",
		create_e_voucher:
			"slfl_erp_self_development.slfl_erp_self_development.page.e_voucher_wizard.api.create_e_voucher",
		// slcpl_erpnext_app (only through frappe.desk.search.search_link)
		address_query:
			"slcpl_erpnext_app.slcpl_erpnext_app.doctype.e_voucher.e_voucher.address_query",
		// e_voucher_profile_api.py
		my_profile:
			"slfl_erp_self_development.slfl_erp_self_development.e_voucher_profile_api.get_my_profile",
		update_my_profile:
			"slfl_erp_self_development.slfl_erp_self_development.e_voucher_profile_api.update_my_profile",
		// e_voucher_notifications.py
		bell_notifications:
			"slfl_erp_self_development.slfl_erp_self_development.e_voucher_notifications.get_bell_notifications",
		mark_bell_read:
			"slfl_erp_self_development.slfl_erp_self_development.e_voucher_notifications.mark_bell_notifications_read",
		// Frappe core
		search_link: "frappe.desk.search.search_link",
		get_doc: "frappe.client.get",
		get_list: "frappe.client.get_list",
	},

	// Same numbers as the SPA (utils/api.js, VoucherListPanel, LinkField, data/notifications.js).
	timing: {
		request_timeout_ms: 20000,
		get_retry_delays_ms: [1500, 4000],
		search_debounce_ms: 300,
		link_debounce_ms: 250,
		notification_poll_ms: 60000,
	},
	list_page_size: 20,
	link_page_length: 20,
	max_search_length: 140,

	// Notification bell (e_voucher_notifications.py). Icon tint by the subject the server wrote.
	bell: {
		badge_max: 9,
		realtime_event: "notification",
		approved_marker: "was approved",
		rejected_marker: "was rejected",
	},

	// Profile edit (e_voucher_profile_api.EDITABLE_FIELDS).
	profile_fields: ["first_name", "middle_name", "last_name", "mobile_no", "phone"],

	// Mobile-only page: on wider screens the app is one centered column of this width.
	max_width_px: 480,

	// Money and dates as the SPA shows them (utils/format.js).
	format: {
		currency: "INR",
		currency_locale: "en-IN",
		date_locale: "en-GB",
		relative_locale: "en",
	},
	// Expense type whose allocation is an Administrative Log (others use a Project).
	administrative_type: "Administrative",

	// New Voucher wizard (SPA NewVoucher.vue).
	wizard: {
		steps: [
			"Company & Branch",
			"Expense Type",
			"Claimant",
			"Allocation",
			"Expenses",
			"Approver & Review",
		],
		// Order types containing this word are charged to a Project.
		operational_marker: "Operational",
		employee_supplier_group: "Employee",
		// Item filters per order type (the same map as e_voucher_rules.ITEM_TYPE_MAP).
		item_type_filters: {
			Administrative: { custom_item_type: "Administrative" },
			"Operational Non-Reimbursable": {
				custom_item_type: "Operational",
				custom_is_reimbursable: 0,
			},
			"Operational Reimbursable": {
				custom_item_type: "Operational",
				custom_is_reimbursable: 1,
			},
		},
		// Card icon + hint per purchase type (others: "tag", no hint).
		type_meta: {
			Administrative: { icon: "briefcase", hint: "Charged to an Administrative Log" },
			"Operational Non-Reimbursable": {
				icon: "hard-hat",
				hint: "Project expense, non-reimbursable",
			},
			"Operational Reimbursable": { icon: "wallet", hint: "Project expense, reimbursable" },
		},
		// Receipts: private, one file, no file browser / web link (as the SPA's uploader).
		uploader: {
			allow_multiple: false,
			disable_file_browser: true,
			allow_web_link: false,
			allow_take_photo: false,
			allow_toggle_private: false,
			allow_google_drive: false,
			make_attachments_public: false,
		},
	},

	// Voucher detail > Items: one compact card per expense row.
	items: {
		// frappe.utils.icon names (Frappe's own sprite).
		icons: { dates: "calendar", locations: "map", receipt: "attachment" },
		range_arrow: "→",
		// Allocation / approval references, shown as small gray tags in this order.
		tags: [
			{ field: "admin_log", label: "Admin Log" },
			{ field: "project", label: "Project" },
			{ field: "transport_approval", label: "Transport" },
			{ field: "freight_approval", label: "Freight" },
		],
		// Description lines shown before "more".
		description_lines: 2,
	},

	// workflow_state -> label and Desk indicator colour (SPA utils/voucherStatus.js).
	status: {
		Draft: { label: "Draft", color: "gray" },
		"Sent for Approval": { label: "Pending", color: "orange" },
		Approved: { label: "Approved", color: "green" },
		Rejected: { label: "Rejected", color: "red" },
		Paid: { label: "Paid", color: "blue" },
	},
	pending_state: "Sent for Approval",
	// Status chips on My Vouchers; values are what get_my_vouchers' STATUS_FILTERS accepts.
	status_filters: [
		{ value: "", label: "All" },
		{ value: "Draft", label: "Draft", color: "gray" },
		{ value: "Pending", label: "Pending", color: "orange" },
		{ value: "Approved", label: "Approved", color: "green" },
		{ value: "Rejected", label: "Rejected", color: "red" },
	],

	// Sub-routes. `section` = the nav item highlighted ("list" = the list it was opened from);
	// `bottom_nav` = show the bottom nav (top-level screens only); `label` = top bar title
	// (otherwise the highlighted nav item's label, or the voucher name).
	screens: {
		mine: { path: [], section: "mine", bottom_nav: true },
		review: { path: ["review"], section: "review", bottom_nav: true },
		new_voucher: { path: ["new"], section: "mine", label: "New Voucher" },
		voucher: { path: ["voucher", ":name"], section: "list" },
		profile: { path: ["profile"], section: "profile", bottom_nav: true },
		profile_details: { path: ["profile", "details"], section: "profile" },
	},
	default_screen: "mine",

	// Bottom navigation; `label` is the top bar title, `short` the nav text;
	// `requires` is a flag from get_dashboard_context.
	nav: [
		{
			key: "mine",
			label: "My Vouchers",
			short: "Vouchers",
			icon: "file-text",
			requires: "can_send",
		},
		{
			key: "review",
			label: "Vouchers to Review",
			short: "To Review",
			icon: "clipboard-check",
			requires: "can_review",
		},
		{ key: "profile", label: "Profile", short: "Profile", icon: "circle-user" },
	],

	links: {
		change_password: "/update-password",
	},
};

// Never keep this page's script in the browser. Desk saves a page in localStorage
// ("_page:<name>") and, without developer mode, keeps using that copy after a deploy.
// Removing it here (it is saved just before this script runs) makes every full load fetch
// the current script (same fix as wms_mobile).
try {
	localStorage.removeItem(`_page:${CONFIG.page}`);
} catch (e) {
	// private mode / storage blocked: nothing is kept anyway
}

frappe.pages[CONFIG.page].on_page_load = function (wrapper) {
	const page = frappe.ui.make_app_page({
		parent: wrapper,
		title: __(CONFIG.title),
		single_column: true,
	});
	wrapper.evoucher_mobile = new EVoucherMobile(wrapper, page);
	// Leaving for any Desk route must bring Desk's top bar back and stop the bell's polling.
	$(wrapper).on("hide", () => {
		evm_set_desk_hidden(false);
		wrapper.evoucher_mobile.stop_background();
	});
	$(document).on(`page-change.${CONFIG.page}`, () => {
		const here = frappe.get_route()[0] === CONFIG.page;
		evm_set_desk_hidden(here);
		if (!here) wrapper.evoucher_mobile.stop_background();
	});
};

frappe.pages[CONFIG.page].on_page_show = function (wrapper) {
	evm_set_desk_hidden(true);
	wrapper.evoucher_mobile && wrapper.evoucher_mobile.show();
};

function evm_set_desk_hidden(on) {
	document.body.classList.toggle(CONFIG.body_class, !!on);
}

class EVoucherMobile {
	constructor(wrapper, page) {
		this.wrapper = wrapper;
		this.page = page;
		this.screen = null;
		this.last_list = null;
		this.$root = $(`<div class="${CONFIG.root_class}"></div>`).appendTo(this.page.main);
		this.$root[0].style.setProperty("--evm-max-width", `${CONFIG.max_width_px}px`);

		this.ns = frappe.provide(CONFIG.namespace);
		this.ns.CONFIG = CONFIG;
		this.ready = frappe.require(CONFIG.bundle);

		// get_dashboard_context, shared by the shell (nav) and Home (which list to show).
		this.context = {
			data: null,
			loading: false,
			error: null,
			reload: () => this.load_context(),
		};
	}

	// ---------------------------------------------------------------- routing

	show() {
		this.route = evm_parse_route(frappe.get_route().slice(1));
		this.ready.then(() => {
			if (!evm_has_any_role()) return this.render_no_access();
			if (!this.$shell) this.build_shell();
			if (!this.context.data && !this.context.loading) this.load_context();
			// Only while this page is shown: started on every show, stopped on leave.
			if (frappe.get_route()[0] === CONFIG.page) this.ns.profile.bell.start();
			this.render();
		});
	}

	// Timers and listeners that must not keep running on other Desk pages.
	stop_background() {
		if (this.ns.profile) this.ns.profile.bell.stop();
		if (this.bell_widget) this.bell_widget.close();
	}

	render() {
		const { common } = this.ns;
		if (this.screen && this.screen.destroy) this.screen.destroy();
		this.screen = null;
		if (this.bell_widget) this.bell_widget.close();
		common.connection.clear_scope("screen");

		const meta = CONFIG.screens[this.route.key];
		if (meta.section === "mine" || meta.section === "review") this.last_list = meta.section;
		this.update_chrome();

		this.$screen.empty();
		this.$scroll.scrollTop(0);
		const Screen = this.ns.screens && this.ns.screens[this.route.key];
		if (!Screen) {
			this.$screen.html(
				common.page_shell(
					common.card(
						common.empty_state({
							icon: "triangle-alert",
							title: __("This screen isn't available"),
							description: __("Go back to the list and try again."),
							action: common.button({
								label: __("Back to List"),
								data: { "evm-go": "" },
							}),
						})
					)
				)
			);
			return;
		}
		this.screen = new Screen(this, this.route.params);
		this.screen.render(this.$screen);
	}

	// Go to a sub-route: go() = My Vouchers, go("voucher", name), go("profile", "details").
	go(...parts) {
		frappe.set_route(CONFIG.page, ...parts.filter((p) => p !== "" && p != null));
	}

	// Same as go(), but replaces the current history entry (a redirect, not a step back).
	replace(...parts) {
		history.replaceState(
			null,
			null,
			this.route_url(...parts.filter((p) => p !== "" && p != null))
		);
		frappe.router.route();
	}

	route_url(...parts) {
		return `/app/${[CONFIG.page, ...parts].map((p) => encodeURIComponent(p)).join("/")}`;
	}

	load_context() {
		const { common } = this.ns;
		this.context.loading = true;
		const request = common
			.call(CONFIG.api.dashboard_context)
			.then((data) => {
				this.context.data = data;
				this.context.error = null;
			})
			.catch((err) => {
				console.error("[e-voucher] get_dashboard_context failed:", err);
				this.context.error = err;
			})
			.finally(() => {
				this.context.loading = false;
				if (this.$shell) this.update_chrome();
			});
		this.context.promise = request;
		return request;
	}

	// ---------------------------------------------------------------- shell

	build_shell() {
		const { common } = this.ns;
		this.$root.html(`
			<div class="evm-shell">
				<header class="evm-topbar">
					<h1 class="evm-topbar-title"></h1>
					<div class="evm-topbar-actions">
						<div class="evm-bell-slot"></div>
					</div>
				</header>
				<div class="evm-banner-slot"></div>
				<main class="evm-scroll"><div class="evm-screen"></div></main>
				<nav class="evm-bottom-nav" aria-label="${__("Main")}"></nav>
			</div>
		`);
		this.$shell = this.$root.find(".evm-shell");
		this.$scroll = this.$root.find(".evm-scroll");
		this.$screen = this.$root.find(".evm-screen");

		// Links inside the page that Desk's router doesn't see as <a href> (buttons).
		this.$root.on("click", "[data-evm-go]", (e) => {
			e.preventDefault();
			const target = String($(e.currentTarget).attr("data-evm-go") || "");
			this.go(...target.split("/"));
		});
		this.$root.on("click", ".evm-retry", () => common.connection.retry_now());

		this.bell_widget = new this.ns.profile.BellWidget(this, this.$root.find(".evm-bell-slot"));
		common.connection.subscribe(() => this.render_banner());
		this.render_banner();
	}

	update_chrome() {
		const { common } = this.ns;
		const meta = CONFIG.screens[this.route.key];
		const items = this.nav_items();
		const active = this.active_section(items);

		const link = (item) => `
			<li>
				<a class="evm-bottom-link ${item.key === active ? "active" : ""}" href="${this.route_url(
			...CONFIG.screens[item.key].path
		)}" ${item.key === active ? 'aria-current="page"' : ""}>
					<span class="evm-nav-icon">${common.icon(item.icon)}</span>
					<span class="evm-nav-label">${common.esc(__(item.short))}</span>
				</a>
			</li>`;
		this.$root
			.find(".evm-bottom-nav")
			.html(`<ul>${items.map(link).join("")}</ul>`)
			.toggle(!!meta.bottom_nav);

		const $title = this.$root.find(".evm-topbar-title");
		if (this.route.key === "voucher") {
			// The voucher number links to its full Desk form (new tab).
			$title.html(
				common.full_form_link(this.route.params.name, {
					label: this.route.params.name,
					icon: false,
				})
			);
			return;
		}
		$title.text(
			meta.label
				? __(meta.label)
				: __((items.find((i) => i.key === active) || {}).label || CONFIG.title)
		);
	}

	nav_items() {
		const ctx = this.context.data || {};
		return CONFIG.nav.filter((item) => !item.requires || ctx[item.requires]);
	}

	// A voucher page keeps the list it was opened from highlighted; opened directly
	// (link, notification, reload) it highlights the first list this user has.
	active_section(items) {
		const section = CONFIG.screens[this.route.key].section;
		if (section !== "list") return section;
		const lists = items.filter((i) => i.key !== "profile").map((i) => i.key);
		return lists.includes(this.last_list) ? this.last_list : lists[0];
	}

	render_banner() {
		const { common } = this.ns;
		this.$root.find(".evm-banner-slot").html(common.connection_banner());
	}

	// Page roles keep everyone else out of the page itself; this covers a role removed
	// while the session was open.
	render_no_access() {
		const { common } = this.ns;
		this.$shell = null;
		this.$root.off().html(
			`<div class="evm-standalone">${common.page_shell(
				common.card(
					common.empty_state({
						icon: "lock",
						title: __("No access yet"),
						description: __(
							"You don't have access to E-Vouchers yet. Contact your administrator."
						),
					})
				)
			)}</div>`
		);
	}
}

// ["voucher", "EVCHR-…"] -> { key: "voucher", params: { name: "EVCHR-…" } }. Unknown -> default.
function evm_parse_route(parts) {
	for (const [key, meta] of Object.entries(CONFIG.screens)) {
		if (meta.path.length !== parts.length) continue;
		const params = {};
		const match = meta.path.every((segment, i) => {
			if (segment.startsWith(":")) {
				// frappe.get_route() already returns decoded segments.
				params[segment.slice(1)] = parts[i];
				return !!parts[i];
			}
			return segment === parts[i];
		});
		if (match) return { key, params };
	}
	return { key: CONFIG.default_screen, params: {} };
}

function evm_has_any_role() {
	return Object.values(CONFIG.roles).some((role) => frappe.user_roles.includes(role));
}
