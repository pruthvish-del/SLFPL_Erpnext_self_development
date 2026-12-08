// Profile, My Profile (edit) and the notification bell, as the SPA's Profile.vue,
// ProfileDetails.vue, NotificationBell.vue / NotificationPanel.vue and data/notifications.js.
//
// Profile reads and writes only the session user (e_voucher_profile_api.py). The bell reads
// the session user's E-Voucher Notification Logs (e_voucher_notifications.py) and polls only
// while this page is shown: bell.start() on page show, bell.stop() on leave (entry file).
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
	icon,
	observable,
	page_header,
	page_shell,
	post,
	status_pill,
	time_ago,
	write_error_text,
} from "./common";
import { refresh_voucher_data } from "./home";

// ---------------------------------------------------------------- me (SPA data/me.js)

export const me = observable({ profile: null, failed: false });
let me_inflight = null;

export function load_me() {
	if (me.profile || me_inflight) return me_inflight || Promise.resolve();
	me_inflight = call(config().api.my_profile)
		.then((data) => {
			me.profile = data;
			me.failed = false;
		})
		.catch(() => (me.failed = true))
		.finally(() => {
			me_inflight = null;
			me.notify();
		});
	return me_inflight;
}

function set_me(profile) {
	me.profile = profile;
	me.notify();
}

function role_pills(profile) {
	return [
		profile.can_send ? status_pill(null, { label: "Sender", color: "blue" }) : "",
		profile.can_review ? status_pill(null, { label: "Approver", color: "green" }) : "",
	].join("");
}

function avatar(name, image) {
	return frappe.avatar(null, "avatar-large evm-avatar", name, image || null);
}

// ---------------------------------------------------------------- notifications (SPA data/notifications.js)

export const notifications = observable({
	items: [],
	unread: 0,
	loading: false,
	loaded: false,
	error: null,
});

let inflight = null;
let seen = null; // names already shown; null until the first load
// Mark-as-read updates the list optimistically. A list read sent before (or while) a write ran
// describes the old state, so it is dropped, and the write fetches again once it has landed.
let write_epoch = 0;
let pending_writes = 0;
let refetch = false;

// Every E-Voucher notification is a state change made by someone else, so a new one means
// the lists on screen may be out of date.
function notice_new(items) {
	const names = items.map((item) => item.name);
	if (seen && names.some((name) => !seen.has(name))) refresh_voucher_data();
	seen = new Set([...(seen || []), ...names]);
}

export function refresh_notifications() {
	if (inflight) return inflight;
	const epoch = write_epoch;
	notifications.loading = true;
	notifications.notify();
	inflight = call(config().api.bell_notifications) // whitelisted for GET only
		.then(({ items, unread }) => {
			if (epoch !== write_epoch || pending_writes) return;
			notifications.items = items || [];
			notice_new(notifications.items);
			notifications.unread = unread || 0;
			notifications.error = null;
			notifications.loaded = true;
		})
		.catch((err) => {
			if (epoch !== write_epoch || pending_writes) return;
			notifications.error = error_text(err);
		})
		.finally(() => {
			notifications.loading = false;
			inflight = null;
			notifications.notify();
			if (refetch) {
				refetch = false;
				refresh_notifications();
			}
		});
	return inflight;
}

async function mark_read(name) {
	write_epoch++;
	pending_writes++;
	try {
		await post(config().api.mark_bell_read, name ? { name } : {});
	} finally {
		pending_writes--;
		if (inflight) refetch = true;
		else refresh_notifications();
	}
}

export async function mark_notification_read(item) {
	if (item.read) return;
	item.read = 1;
	notifications.unread = Math.max(0, notifications.unread - 1);
	notifications.notify();
	await mark_read(item.name).catch(() => {});
}

// Only E-Voucher notifications, but all unread ones, not just the loaded 20.
export async function mark_all_notifications_read() {
	for (const item of notifications.items) item.read = 1;
	notifications.unread = 0;
	notifications.notify();
	await mark_read().catch(() => {});
}

// Polling lifecycle: everything start() sets up, stop() removes (no timers on other Desk pages).
const polling = { timer: null, on_focus: null, on_realtime: null, retry_off: null };

export const bell = {
	get running() {
		return !!polling.timer;
	},
	start() {
		if (polling.timer) return;
		refresh_notifications();
		polling.retry_off = connection.on_retry(
			() => notifications.error && refresh_notifications(),
			"app"
		);
		polling.timer = setInterval(() => {
			if (document.visibilityState === "visible") refresh_notifications();
		}, config().timing.notification_poll_ms);
		polling.on_focus = () => refresh_notifications();
		window.addEventListener("focus", polling.on_focus);
		// Frappe publishes a realtime "notification" event when a log is created for this user.
		polling.on_realtime = () => refresh_notifications();
		if (frappe.realtime && frappe.realtime.on)
			frappe.realtime.on(config().bell.realtime_event, polling.on_realtime);
	},
	stop() {
		if (!polling.timer) return;
		clearInterval(polling.timer);
		window.removeEventListener("focus", polling.on_focus);
		if (frappe.realtime && frappe.realtime.off)
			frappe.realtime.off(config().bell.realtime_event, polling.on_realtime);
		if (polling.retry_off) polling.retry_off();
		Object.assign(polling, {
			timer: null,
			on_focus: null,
			on_realtime: null,
			retry_off: null,
		});
	},
};

// Bell button in the top bar + its panel (also opened from Profile → Notifications).
export class BellWidget {
	constructor(app, $slot) {
		this.app = app;
		this.open = false;
		this.$slot = $slot;
		this.$slot.html(`
			<button type="button" class="evm-icon-btn evm-bell-btn" aria-haspopup="dialog"></button>
			<div class="evm-bell-panel" role="dialog" aria-label="${__("Notifications")}" hidden></div>`);
		this.$btn = this.$slot.find(".evm-bell-btn");
		this.$panel = this.$slot.find(".evm-bell-panel");
		this.$btn.on("click", () => (this.open ? this.close() : this.show()));
		this.$panel.on("click", ".evm-mark-all", () => mark_all_notifications_read());
		this.$panel.on("click", "[data-notification]", (e) =>
			this.open_item($(e.currentTarget).attr("data-notification"))
		);
		this.on_outside = (e) => {
			if (
				this.open &&
				!this.$slot[0].contains(e.target) &&
				!$(e.target).closest(".evm-open-notifications").length
			)
				this.close();
		};
		this.on_key = (e) => e.key === "Escape" && this.close();
		notifications.subscribe(() => this.draw());
		this.draw();
	}

	show() {
		refresh_notifications();
		this.open = true;
		this.$panel.prop("hidden", false);
		this.$btn.attr("aria-expanded", "true");
		document.addEventListener("click", this.on_outside, true);
		document.addEventListener("keydown", this.on_key);
		this.draw();
	}

	close() {
		this.open = false;
		this.$panel.prop("hidden", true);
		this.$btn.attr("aria-expanded", "false");
		document.removeEventListener("click", this.on_outside, true);
		document.removeEventListener("keydown", this.on_key);
	}

	open_item(name) {
		const item = notifications.items.find((n) => n.name === name);
		if (!item) return;
		mark_notification_read(item);
		this.close();
		this.app.go("voucher", item.document_name);
	}

	draw() {
		const n = notifications;
		const max = config().bell.badge_max;
		this.$btn
			.attr(
				"aria-label",
				n.unread ? __("Notifications, {0} unread", [n.unread]) : __("Notifications")
			)
			.html(
				`${icon("bell")}${
					n.unread
						? `<span class="evm-badge" aria-hidden="true">${
								n.unread > max ? `${max}+` : n.unread
						  }</span>`
						: ""
				}`
			);
		if (!this.open) return;
		let body;
		if (!n.loaded && n.loading) {
			const row = `<div class="evm-tl-skel"><div class="evm-skel evm-tl-skel-dot"></div><div class="evm-skel-lines"><div class="evm-skel evm-skel-line w-60"></div><div class="evm-skel evm-skel-line w-40"></div></div></div>`;
			body = `<div class="evm-panel-pad" aria-busy="true">${row.repeat(3)}</div>`;
		} else if (n.error && !n.items.length) {
			body = `<p class="evm-bell-error">${esc(n.error)}</p>`;
		} else if (!n.items.length) {
			body = empty_state({
				icon: "bell-off",
				title: __("No notifications"),
				description: __(
					"You'll see updates here when vouchers are sent, approved, or rejected."
				),
			});
		} else {
			body = `<ul class="evm-bell-list">${n.items
				.map((item) => this.item_html(item))
				.join("")}</ul>`;
		}
		this.$panel.html(`
			<div class="evm-bell-head">
				<h2>${__("Notifications")}</h2>
				${
					n.unread
						? `<button type="button" class="evm-text-btn evm-mark-all">${__(
								"Mark all as read"
						  )}</button>`
						: ""
				}
			</div>
			<div class="evm-bell-body">${body}</div>`);
	}

	item_html(item) {
		const subject = item.subject || "";
		const b = config().bell;
		const kind = subject.includes(b.approved_marker)
			? { icon: "circle-check", tone: "green" }
			: subject.includes(b.rejected_marker)
			? { icon: "circle-x", tone: "red" }
			: { icon: "send", tone: "amber" };
		return `
			<li>
				<button type="button" class="evm-bell-item ${item.read ? "" : "unread"}" data-notification="${esc(
			item.name
		)}">
					<span class="evm-tl-dot evm-tone-${kind.tone}">${icon(kind.icon)}</span>
					<span class="evm-bell-text">
						<span class="evm-bell-subject">${esc(subject)}</span>
						<span class="evm-bell-time">${esc(time_ago(item.creation))}</span>
					</span>
					${item.read ? "" : `<span class="evm-unread-dot" aria-label="${__("Unread")}"></span>`}
				</button>
			</li>`;
	}
}

// Desk's own theme switcher (light / dark / automatic), saved on the user like Desk's.
function open_theme_switcher() {
	if (!frappe.theme_switcher) frappe.theme_switcher = new frappe.ui.ThemeSwitcher();
	frappe.theme_switcher.show();
}

// ---------------------------------------------------------------- Profile

export class ProfileScreen {
	constructor(app) {
		this.app = app;
		this.cleanup = [];
		this.logging_out = false;
	}

	render($el) {
		this.$root = $(page_shell(`<div class="evm-stack evm-profile"></div>`)).appendTo($el);
		this.$body = this.$root.find(".evm-profile");
		this.$root.on(
			"click",
			".evm-open-notifications",
			() => this.app.bell_widget && this.app.bell_widget.show()
		);
		this.$root.on("click", ".evm-appearance", () => open_theme_switcher());
		this.$root.on("click", ".evm-logout", () => {
			this.logging_out = true;
			this.draw();
			frappe.app.logout();
		});
		this.cleanup.push(
			me.subscribe(() => this.draw()),
			notifications.subscribe(() => this.draw_menu())
		);
		load_me();
		this.draw();
	}

	destroy() {
		this.cleanup.forEach((off) => off());
	}

	draw() {
		const p = me.profile;
		const name = (p && (p.full_name || p.email)) || frappe.session.user;
		const identity =
			!p && !me.failed
				? `<div class="evm-identity" aria-busy="true"><div class="evm-skel evm-skel-avatar-lg"></div><div class="evm-skel-lines"><div class="evm-skel evm-skel-md w-40"></div><div class="evm-skel evm-skel-sm w-24 evm-mt-8"></div></div></div>`
				: `<div class="evm-identity">
					${avatar(name, p && p.user_image)}
					<div class="evm-min-0">
						<div class="evm-identity-name">${esc(name)}</div>
						<div class="evm-identity-email">${esc((p && p.email) || frappe.session.user)}</div>
						${p ? `<div class="evm-pills">${role_pills(p)}</div>` : ""}
					</div>
				</div>`;
		this.$body.html(`
			${card(identity)}
			${card('<nav class="evm-menu-slot" aria-label="Profile"></nav>', { flush: true })}
			${card(`
				<div class="evm-setting">
					<div class="evm-min-0">
						<div class="evm-setting-title">${__("Appearance")}</div>
						<div class="evm-setting-hint">${__("Light, dark or automatic, as in the rest of ERPNext.")}</div>
					</div>
					${button({ label: __("Change"), icon: "sun-moon", cls: "evm-appearance" })}
				</div>`)}
			${button({
				label: this.logging_out ? __("Logging out…") : __("Log Out"),
				icon: "log-out",
				danger: true,
				cls: "evm-logout evm-btn-block",
				disabled: this.logging_out,
			})}`);
		this.draw_menu();
	}

	draw_menu() {
		const unread = notifications.unread;
		const max = config().bell.badge_max;
		const items = [
			{
				label: "My Profile",
				hint: "Name, contact numbers and work details",
				icon: "user",
				href: this.app.route_url("profile", "details"),
			},
			{
				label: "Notifications",
				hint: "Voucher sent, approved and rejected updates",
				icon: "bell",
				cls: "evm-open-notifications",
				badge: unread,
			},
			// Frappe's own secure page: a plain link outside /app, so a full page load (as the SPA).
			{
				label: "Change Password",
				hint: "On the secure ERP page",
				icon: "key-round",
				href: config().links.change_password,
			},
		];
		this.$body.find(".evm-menu-slot").html(
			`<ul class="evm-menu">${items
				.map((item) => {
					const inner = `
						<span class="evm-menu-icon">${icon(item.icon)}</span>
						<span class="evm-menu-text"><span class="evm-menu-label">${esc(__(item.label))}</span>
							<span class="evm-menu-hint">${esc(__(item.hint))}</span></span>
						${
							item.badge
								? `<span class="evm-badge evm-badge-inline" aria-label="${esc(
										__("{0} unread", [item.badge])
								  )}">${item.badge > max ? `${max}+` : item.badge}</span>`
								: ""
						}
						${icon("chevron-right", "evm-menu-chevron")}`;
					return `<li>${
						item.href
							? `<a class="evm-menu-item" href="${esc(item.href)}">${inner}</a>`
							: `<button type="button" class="evm-menu-item ${item.cls}">${inner}</button>`
					}</li>`;
				})
				.join("")}</ul>`
		);
	}
}

// ---------------------------------------------------------------- My Profile (edit)

export class ProfileDetailsScreen {
	constructor(app) {
		this.app = app;
		this.profile = null;
		this.loading = true;
		this.load_error = null;
		this.saving = false;
		this.save_error = null;
		this.saved = false;
		this.form = Object.fromEntries(config().profile_fields.map((f) => [f, ""]));
		this.cleanup = [];
	}

	render($el) {
		this.$root = $(
			page_shell('<div class="evm-details-head"></div><div class="evm-details-body"></div>')
		).appendTo($el);
		this.$root.find(".evm-details-head").html(
			page_header({
				back: { href: this.app.route_url("profile"), label: __("Back to Profile") },
			})
		);
		this.$body = this.$root.find(".evm-details-body");
		this.$root.on("input", "[data-profile-field]", (e) => {
			this.form[$(e.currentTarget).attr("data-profile-field")] = e.target.value;
			// Editing again hides the "updated" confirmation.
			if (this.dirty) this.saved = false;
			this.draw_actions();
		});
		this.$root.on("submit", "form", (e) => {
			e.preventDefault();
			this.save();
		});
		this.$root.on("click", ".evm-profile-discard", () => this.reset());
		this.$root.on("click", ".evm-profile-retry", () => this.load());
		this.cleanup.push(connection.on_retry(() => this.load_error && this.load()));
		this.load();
	}

	destroy() {
		this.cleanup.forEach((off) => off());
	}

	get dirty() {
		return (
			!!this.profile &&
			config().profile_fields.some((f) => (this.form[f] || "") !== (this.profile[f] || ""))
		);
	}

	fill(data) {
		this.profile = data;
		set_me(data); // keep Profile's name / avatar current after a save
		for (const f of config().profile_fields) this.form[f] = data[f] || "";
	}

	async load() {
		this.loading = true;
		this.load_error = null;
		this.draw();
		try {
			this.fill(await call(config().api.my_profile));
		} catch (err) {
			this.load_error = err;
		} finally {
			this.loading = false;
		}
		this.draw();
	}

	reset() {
		this.fill(this.profile);
		this.save_error = null;
		this.draw();
	}

	async save() {
		if (!this.dirty || this.saving) return;
		this.saving = true;
		this.save_error = null;
		this.draw_actions();
		try {
			this.fill(await post(config().api.update_my_profile, { ...this.form }));
			this.saved = true;
		} catch (err) {
			this.save_error = write_error_text(
				err,
				__("check your connection and press Save Changes again.")
			);
		} finally {
			this.saving = false;
		}
		this.draw();
	}

	draw() {
		if (this.loading) {
			const bar = (cls) => `<div class="evm-skel ${cls}"></div>`;
			this.$body.html(`<div class="evm-stack" aria-busy="true" aria-label="${__("Loading")}">
				${card(
					`<div class="evm-identity">${bar(
						"evm-skel-avatar-lg"
					)}<div class="evm-skel-lines">${bar("evm-skel-md w-40")}${bar(
						"evm-skel-sm w-28 evm-mt-8"
					)}</div></div>`
				)}
				${card(`<div class="evm-fields">${bar("evm-skel-input").repeat(4)}</div>`)}
			</div>`);
			return;
		}
		if (this.load_error) {
			const problem = describe_error(this.load_error);
			this.$body.html(
				card(
					empty_state({
						icon: problem.is_network ? "cloud-off" : "triangle-alert",
						tone: problem.is_network ? "gray" : "red",
						title: problem.is_network
							? problem.title
							: __("Couldn't load your profile"),
						description: problem.message,
						action: button({ label: __("Try again"), cls: "evm-profile-retry" }),
					})
				)
			);
			return;
		}
		const p = this.profile;
		const name = p.full_name || p.email;
		const field = (key, label, extra = "") => `
			<div class="evm-field">
				<label class="evm-field-label" for="evm-pf-${key}">${esc(__(label))}</label>
				<input id="evm-pf-${key}" class="evm-input" data-profile-field="${key}" value="${esc(
			this.form[key]
		)}" ${extra}>
			</div>`;
		const work = [
			{ label: "Company", value: p.company },
			{ label: "Branch", value: p.branch },
			{
				label: "E-Voucher Access",
				value: [p.can_send && __("Sender"), p.can_review && __("Approver")]
					.filter(Boolean)
					.join(", "),
			},
			{
				label: "Claimant Record",
				value: p.claimant && (p.claimant.supplier_name || p.claimant.name),
			},
		];
		const limits = (p.approver_limits || []).length
			? `<div class="evm-limits">
					<div class="evm-caps">${__("Approval limits")}</div>
					<ul>${p.approver_limits
						.map(
							(r) =>
								`<li><span>${esc(r.branch)}</span><span class="evm-strong">${esc(
									format_currency(r.threshold_value)
								)}</span></li>`
						)
						.join("")}</ul>
				</div>`
			: "";
		this.$body.html(`
			<form class="evm-stack" novalidate>
				${card(`
					<div class="evm-identity">
						${avatar(name, p.user_image)}
						<div class="evm-min-0">
							<div class="evm-identity-name">${esc(name)}</div>
							<div class="evm-identity-email">${esc(p.email)}</div>
							<div class="evm-pills">${role_pills(p)}</div>
						</div>
					</div>`)}
				${card(
					`<div class="evm-fields">
						${field("first_name", "First Name", 'autocomplete="given-name" required')}
						${field("middle_name", "Middle Name", 'autocomplete="additional-name"')}
						${field("last_name", "Last Name", 'autocomplete="family-name"')}
						${field("mobile_no", "Mobile", 'type="tel" autocomplete="tel" inputmode="tel"')}
						${field("phone", "Phone", 'type="tel" inputmode="tel"')}
						<div class="evm-field">
							<div class="evm-field-label">${__("Email")}</div>
							<div class="evm-readonly" title="${esc(
								__("Your email is your login and can't be changed here.")
							)}">
								${icon("lock")}<span>${esc(p.email)}</span>
							</div>
						</div>
					</div>
					<div class="evm-profile-message"></div>`,
					{
						title: __("Personal details"),
						subtitle: __("Your name and contact numbers."),
						icon: "user",
						footer: '<div class="evm-footer-buttons evm-profile-actions"></div>',
					}
				)}
				${card(
					`<dl class="evm-dl evm-work">${work
						.map(
							(item) =>
								`<div><dt class="evm-caps">${esc(__(item.label))}</dt><dd>${esc(
									item.value || "—"
								)}</dd></div>`
						)
						.join("")}</dl>${limits}`,
					{
						title: __("Work details"),
						subtitle: __("Managed by your administrator."),
						icon: "building-2",
					}
				)}
			</form>`);
		this.draw_actions();
	}

	draw_actions() {
		const dirty = this.dirty;
		const message = this.save_error
			? callout(esc(this.save_error), { tone: "red", role: "alert" })
			: this.saved && !dirty
			? callout(esc(__("Profile updated.")), { tone: "green", icon: "circle-check" })
			: "";
		this.$body
			.find(".evm-profile-message")
			.html(message ? `<div class="evm-mt">${message}</div>` : "");
		this.$body.find(".evm-profile-actions").html(
			button({
				label: __("Discard"),
				cls: "evm-profile-discard",
				disabled: !dirty || this.saving,
			}) +
				button({
					label: __("Save Changes"),
					icon: "check",
					variant: "primary",
					type: "submit",
					cls: this.saving ? "is-loading" : "",
					disabled: !dirty || !(this.form.first_name || "").trim() || this.saving,
				})
		);
	}
}
