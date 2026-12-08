// Shared helpers for the E-Voucher Desk page (page/evoucher_mobile).
//
// - call():       frappe.call with the SPA's network behaviour (utils/api.js): every request
//                 has a timeout, reads (GET) get two quick automatic retries, writes (POST)
//                 never retry on their own. Errors come back with a `kind` (see below) and are
//                 shown inline by the screens, so frappe.call runs `silent`.
// - errors:       the SPA's user-facing error copy (utils/errors.js).
// - connection:   app-wide online / offline state behind the connection banner
//                 (data/connection.js): screens register how to reload themselves.
// - UI builders:  HTML for the shared pieces (card, empty state, callout, buttons,
//                 status pill, page header, skeleton).
// CONFIG comes from the page's entry file (evoucher_mobile.js), set before this bundle loads.

const NAMESPACE = "slfl_erp_self_development.evoucher_mobile";

export function config() {
	return frappe.provide(NAMESPACE).CONFIG;
}

export function esc(value) {
	return frappe.utils.escape_html(value == null ? "" : String(value));
}

// ---------------------------------------------------------------- icons (Lucide, as in the SPA)

const ICONS = {
	receipt:
		'<path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z"/><path d="M16 8h-6a2 2 0 1 0 0 4h4a2 2 0 1 1 0 4H8"/><path d="M12 17.5v-11"/>',
	"file-text":
		'<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/>',
	"clipboard-check":
		'<rect width="8" height="4" x="8" y="2" rx="1" ry="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="m9 14 2 2 4-4"/>',
	"circle-user":
		'<circle cx="12" cy="12" r="10"/><circle cx="12" cy="10" r="3"/><path d="M7 20.662V19a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v1.662"/>',
	bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
	"chevron-right": '<path d="m9 18 6-6-6-6"/>',
	"chevron-left": '<path d="m15 18-6-6 6-6"/>',
	"chevron-down": '<path d="m6 9 6 6 6-6"/>',
	"arrow-left": '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
	"arrow-right": '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
	plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
	"log-out":
		'<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" x2="9" y1="12" y2="12"/>',
	lock: '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
	"triangle-alert":
		'<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
	"circle-alert":
		'<circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/>',
	info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
	"shield-check":
		'<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/>',
	"wifi-off":
		'<path d="M12 20h.01"/><path d="M8.5 16.429a5 5 0 0 1 7 0"/><path d="M5 12.859a10 10 0 0 1 5.17-2.69"/><path d="M19 12.859a10 10 0 0 0-2.007-1.523"/><path d="M2 8.82a15 15 0 0 1 4.177-2.643"/><path d="M22 8.82a15 15 0 0 0-11.288-3.764"/><path d="m2 2 20 20"/>',
	"cloud-off":
		'<path d="m2 2 20 20"/><path d="M5.782 5.782A7 7 0 0 0 9 19h8.5a4.5 4.5 0 0 0 1.307-.193"/><path d="M21.532 16.5A4.5 4.5 0 0 0 17.5 10h-1.79A7.008 7.008 0 0 0 10 5.07"/>',
	"rotate-cw":
		'<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/>',
	"file-plus":
		'<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M9 15h6"/><path d="M12 18v-6"/>',
	"circle-check": '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
	"circle-x": '<circle cx="12" cy="12" r="10"/><path d="m15 9-6 6"/><path d="m9 9 6 6"/>',
	clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
	search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
	"search-x":
		'<path d="m13.5 8.5-5 5"/><path d="m8.5 8.5 5 5"/><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
	x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
	check: '<path d="M20 6 9 17l-5-5"/>',
	user: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
	file: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/>',
	"external-link":
		'<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
	paperclip:
		'<path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/>',
	send: '<path d="M14.536 21.686a.5.5 0 0 0 .937-.024l6.5-19a.496.496 0 0 0-.635-.635l-19 6.5a.5.5 0 0 0-.024.937l7.93 3.18a2 2 0 0 1 1.112 1.11z"/><path d="m21.854 2.147-10.94 10.939"/>',
	"message-square": '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
	"key-round":
		'<path d="M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z"/><circle cx="16.5" cy="7.5" r=".5" fill="currentColor"/>',
	"bell-off":
		'<path d="M10.268 21a2 2 0 0 0 3.464 0"/><path d="M17 17H4a1 1 0 0 1-.74-1.673C4.59 13.956 6 12.499 6 8a6 6 0 0 1 .258-1.742"/><path d="m2 2 20 20"/><path d="M8.668 3.01A6 6 0 0 1 18 8c0 2.687.77 4.653 1.707 6.05"/>',
	"sun-moon":
		'<path d="M12 8a2.83 2.83 0 0 0 4 4 4 4 0 1 1-4-4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.9 4.9 1.4 1.4"/><path d="m17.7 17.7 1.4 1.4"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.3 17.7-1.4 1.4"/><path d="m19.1 4.9-1.4 1.4"/>',
	"building-2":
		'<path d="M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z"/><path d="M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2"/><path d="M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2"/><path d="M10 6h4"/><path d="M10 10h4"/><path d="M10 14h4"/><path d="M10 18h4"/>',
	"map-pin":
		'<path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3"/>',
	calendar:
		'<path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/>',
	layers: '<path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"/><path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65"/><path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65"/>',
	"folder-kanban":
		'<path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.93a2 2 0 0 1-1.66-.9l-.82-1.2A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2Z"/><path d="M8 10v4"/><path d="M12 10v2"/><path d="M16 10v6"/>',
	briefcase:
		'<path d="M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/><rect width="20" height="14" x="2" y="6" rx="2"/>',
	"hard-hat":
		'<path d="M10 10V5a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v5"/><path d="M14 6a6 6 0 0 1 6 6v3"/><path d="M4 15v-3a6 6 0 0 1 6-6"/><rect x="2" y="15" width="20" height="4" rx="1"/>',
	wallet: '<path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1"/><path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4"/>',
	tag: '<path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z"/><circle cx="7.5" cy="7.5" r=".5" fill="currentColor"/>',
	truck: '<path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/><path d="M15 18H9"/><path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14"/><circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/>',
	"trash-2":
		'<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/>',
	pencil: '<path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/><path d="m15 5 4 4"/>',
	"user-check":
		'<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><polyline points="16 11 18 13 22 9"/>',
	users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
	"clipboard-list":
		'<rect width="8" height="4" x="8" y="2" rx="1" ry="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="M12 11h4"/><path d="M12 16h4"/><path d="M8 11h.01"/><path d="M8 16h.01"/>',
	shuffle:
		'<path d="m18 14 4 4-4 4"/><path d="m18 2 4 4-4 4"/><path d="M2 18h1.973a4 4 0 0 0 3.3-1.7l5.454-7.6a4 4 0 0 1 3.3-1.7H22"/><path d="M2 6h1.972a4 4 0 0 1 3.6 2.2"/><path d="M22 18h-6.041a4 4 0 0 1-3.3-1.8l-.359-.45"/>',
};

export function icon(name, cls = "") {
	const body = ICONS[name] || ICONS.info;
	return `<svg class="evm-icon ${cls}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

// Screens add the icons they need here, so this file keeps one icon() helper.
export function register_icons(map) {
	Object.assign(ICONS, map);
}

// ---------------------------------------------------------------- format (SPA utils/format.js)

let currency_formatter = null;
let date_formatter = null;

export function format_currency(value) {
	if (!currency_formatter) {
		const { currency, currency_locale } = config().format;
		currency_formatter = new Intl.NumberFormat(currency_locale, {
			style: "currency",
			currency,
			maximumFractionDigits: 2,
		});
	}
	return currency_formatter.format(Number(value) || 0);
}

// Frappe dates arrive as "YYYY-MM-DD". Build the Date from parts so it stays on the same
// calendar day in every timezone (new Date("YYYY-MM-DD") is UTC).
export function format_date(value) {
	if (!value) return "";
	const [y, m, d] = String(value).slice(0, 10).split("-").map(Number);
	if (!y || !m || !d) return String(value);
	if (!date_formatter) {
		date_formatter = new Intl.DateTimeFormat(config().format.date_locale, {
			day: "numeric",
			month: "short",
			year: "numeric",
		});
	}
	return date_formatter.format(new Date(y, m - 1, d));
}

let short_date_formatter = null;

// "24 Nov → 25 Nov 2026": the year is written once when both dates share it; with only one
// date, just that date.
export function format_date_range(from, to) {
	if (!from || !to) return format_date(from || to);
	const arrow = config().items.range_arrow;
	if (String(from).slice(0, 4) !== String(to).slice(0, 4))
		return `${format_date(from)} ${arrow} ${format_date(to)}`;
	if (!short_date_formatter) {
		short_date_formatter = new Intl.DateTimeFormat(config().format.date_locale, {
			day: "numeric",
			month: "short",
		});
	}
	const [y, m, d] = String(from).slice(0, 10).split("-").map(Number);
	return `${short_date_formatter.format(new Date(y, m - 1, d))} ${arrow} ${format_date(to)}`;
}

// Frappe datetimes ("YYYY-MM-DD HH:mm:ss") are wall-clock times in the *site's* time zone,
// not the browser's: convert with the zone in Desk's boot (fallback: browser zone).
function zone_offset_ms(epoch_ms, time_zone) {
	const parts = Object.fromEntries(
		new Intl.DateTimeFormat("en-US", {
			timeZone: time_zone,
			hourCycle: "h23",
			year: "numeric",
			month: "2-digit",
			day: "2-digit",
			hour: "2-digit",
			minute: "2-digit",
			second: "2-digit",
		})
			.formatToParts(new Date(epoch_ms))
			.map((p) => [p.type, p.value])
	);
	const as_utc = Date.UTC(
		parts.year,
		parts.month - 1,
		parts.day,
		parts.hour,
		parts.minute,
		parts.second
	);
	return as_utc - Math.floor(epoch_ms / 1000) * 1000;
}

export function parse_server_datetime(value) {
	if (!value) return null;
	const m = String(value).match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
	if (!m) return new Date(value);
	const [, y, mo, d, h, mi, s] = m.map(Number);
	const time_zone = frappe.boot.time_zone && frappe.boot.time_zone.system;
	if (!time_zone) return new Date(y, mo - 1, d, h, mi, s);
	const wall_as_utc = Date.UTC(y, mo - 1, d, h, mi, s);
	try {
		return new Date(wall_as_utc - zone_offset_ms(wall_as_utc, time_zone));
	} catch (e) {
		return new Date(y, mo - 1, d, h, mi, s);
	}
}

const RELATIVE_UNITS = [
	["year", 31536000],
	["month", 2592000],
	["day", 86400],
	["hour", 3600],
	["minute", 60],
];

export function time_ago(value) {
	const then = parse_server_datetime(value);
	if (!then || Number.isNaN(then.getTime())) return "";
	const relative = new Intl.RelativeTimeFormat(config().format.relative_locale, {
		numeric: "auto",
	});
	const seconds = Math.round((then.getTime() - Date.now()) / 1000);
	for (const [unit, size] of RELATIVE_UNITS) {
		if (Math.abs(seconds) >= size) return relative.format(Math.round(seconds / size), unit);
	}
	return __("just now");
}

// "22 Sept 2026, 5:17 pm" in the viewer's own time zone.
export function format_datetime(value) {
	const date = parse_server_datetime(value);
	if (!date || Number.isNaN(date.getTime())) return "";
	return new Intl.DateTimeFormat(config().format.date_locale, {
		day: "numeric",
		month: "short",
		year: "numeric",
		hour: "numeric",
		minute: "2-digit",
		hour12: true,
	}).format(date);
}

// ---------------------------------------------------------------- tiny observable

// State objects shared between screens (lists, stats…) tell the current screen to redraw.
export function observable(target) {
	const listeners = new Set();
	target.subscribe = (fn) => {
		listeners.add(fn);
		return () => listeners.delete(fn);
	};
	target.notify = () => listeners.forEach((fn) => fn(target));
	return target;
}

// ---------------------------------------------------------------- errors (SPA utils/errors.js)

//   offline      browser has no network at all
//   unreachable  network is up but the server didn't answer (down, gateway, timeout)
//   session      logged out / session expired
//   server       server answered with an unexpected failure (5xx)
//   rejected     server refused the request with its own message (validation, permission)
export const NETWORK_KINDS = new Set(["offline", "unreachable"]);

const ERROR_COPY = {
	offline: {
		title: "You're offline",
		message: "Check your Wi-Fi or mobile data. We'll try again as soon as you're back online.",
	},
	unreachable: {
		title: "Can't reach the server",
		message:
			"The E-Voucher server isn't responding right now. It may be restarting — please try again in a moment.",
	},
	session: {
		title: "Signed out",
		message: "Your session has ended. Please sign in again.",
	},
	server: {
		title: "Something went wrong",
		message:
			"The server couldn't complete this request. Please try again; if it keeps happening, contact your administrator.",
	},
	rejected: {
		title: "Couldn't complete this",
		message: "The request was not accepted.",
	},
};

// Frappe messages can contain markup; <br> separates sentences.
export function strip_html(text) {
	if (!text) return "";
	return String(text)
		.split(/<br\s*\/?>/i)
		.map((line) => {
			const doc = new DOMParser().parseFromString(line, "text/html");
			return (doc.body.textContent || "").replace(/\s+/g, " ").trim();
		})
		.filter(Boolean)
		.map((line, i, lines) =>
			i < lines.length - 1 && !/[.!?:;]$/.test(line) ? `${line}.` : line
		)
		.join(" ");
}

function offline_kind() {
	return navigator.onLine === false ? "offline" : "unreachable";
}

export function classify_error(err) {
	if (err && err.kind) return err.kind;
	const status = err && err.status;
	if (!status) return offline_kind();
	if ([502, 503, 504].includes(status)) return "unreachable";
	if (status === 401 || err.exc_type === "SessionExpired" || err.session_expired)
		return "session";
	if (status >= 500) return "server";
	if (status >= 400) return "rejected";
	return offline_kind();
}

// { kind, title, message, is_network } for display.
export function describe_error(err) {
	const kind = classify_error(err);
	const copy = ERROR_COPY[kind];
	const server = ((err && err.messages) || []).map(strip_html).find(Boolean) || "";
	const message = kind === "rejected" ? server || __(copy.message) : __(copy.message);
	return { kind, title: __(copy.title), message, is_network: NETWORK_KINDS.has(kind) };
}

// Short single-line text for inline callouts.
export function error_text(err) {
	const { kind, title, message } = describe_error(err);
	return kind === "rejected" ? message : `${title}. ${message}`;
}

// For writes: a network failure means we don't know whether the server applied it.
export function write_error_text(err, retry_safe_hint = "") {
	const { kind, is_network } = describe_error(err);
	if (!is_network) return error_text(err);
	const lead = kind === "offline" ? __("You're offline.") : __("Couldn't reach the server.");
	return `${lead} ${__("We couldn't confirm this went through")}${
		retry_safe_hint ? ` — ${retry_safe_hint}` : "."
	}`;
}

// ---------------------------------------------------------------- connection (SPA data/connection.js)

export const connection = {
	// "ok" | "offline" | "unreachable"
	status: navigator.onLine === false ? "offline" : "ok",
	retrying: false,
	_subscribers: new Set(),
	_handlers: new Map(), // reload function -> scope ("app" or "screen")

	subscribe(fn) {
		this._subscribers.add(fn);
		return () => this._subscribers.delete(fn);
	},
	_notify() {
		this._subscribers.forEach((fn) => fn(this));
	},
	report_failure(kind) {
		this.status = kind === "offline" ? "offline" : "unreachable";
		this._notify();
	},
	report_success() {
		if (this.status === "ok" && !this.retrying) return;
		this.status = "ok";
		this.retrying = false;
		this._notify();
	},
	set_retrying(value) {
		if (this.retrying === value) return;
		this.retrying = value;
		this._notify();
	},
	// Register a reload for the banner's Retry / back-online. Screen handlers are dropped
	// when the screen changes (clear_scope("screen")).
	on_retry(fn, scope = "screen") {
		this._handlers.set(fn, scope);
		return () => this._handlers.delete(fn);
	},
	clear_scope(scope) {
		for (const [fn, s] of this._handlers) if (s === scope) this._handlers.delete(fn);
	},
	async retry_now() {
		if (this.retrying) return;
		this.set_retrying(true);
		try {
			await Promise.allSettled([...this._handlers.keys()].map((fn) => fn()));
		} finally {
			this.set_retrying(false);
		}
	},
};

window.addEventListener("offline", () => connection.report_failure("offline"));
window.addEventListener("online", () => {
	if (connection.status !== "ok") connection.retry_now();
});

// The banner's Retry always probes the server once, so it clears as soon as it answers.
connection.on_retry(() => call(config().api.ping).catch(() => {}), "app");

// ---------------------------------------------------------------- requests

function parse_json(text) {
	try {
		return JSON.parse(text);
	} catch (e) {
		return null;
	}
}

function network_error() {
	const error = new Error("Network request failed");
	error.kind = offline_kind();
	return error;
}

function build_error(xhr) {
	if (!xhr || !xhr.status) return network_error();
	const data = xhr.responseJSON || parse_json(xhr.responseText) || {};
	const messages = (data._server_messages ? parse_json(data._server_messages) || [] : [])
		.map((m) => {
			const parsed = parse_json(m);
			return parsed && typeof parsed === "object" ? parsed.message : m;
		})
		.filter(Boolean);
	if (!messages.length && data._error_message) messages.push(data._error_message);
	if (!messages.length && data.exception) messages.push(data.exception);
	const error = new Error(messages[0] || data.exc_type || `Request failed (${xhr.status})`);
	error.messages = messages;
	error.exc_type = data.exc_type;
	error.status = xhr.status;
	error.session_expired = data.session_expired;
	error.kind = classify_error(error);
	return error;
}

function send(method, args, type) {
	return new Promise((resolve, reject) => {
		let settled = false;
		const request = frappe.call({ method, args, type, silent: true });
		const timer = setTimeout(() => {
			if (settled) return;
			settled = true;
			if (request && request.abort) request.abort();
			reject(network_error());
		}, config().timing.request_timeout_ms);
		request.then(
			(data) => {
				if (settled) return;
				settled = true;
				clearTimeout(timer);
				resolve(data ? data.message : undefined);
			},
			(xhr) => {
				if (settled) return;
				settled = true;
				clearTimeout(timer);
				reject(build_error(xhr));
			}
		);
	});
}

// call(method, args, { type: "GET" | "POST" }) -> Promise of r.message.
export async function call(method, args = {}, { type = "GET" } = {}) {
	const delays = type === "GET" ? config().timing.get_retry_delays_ms : [];
	for (let attempt = 0; ; attempt++) {
		try {
			const result = await send(method, args, type);
			connection.report_success();
			return result;
		} catch (err) {
			if (!NETWORK_KINDS.has(err.kind)) {
				// The server answered; the connection itself is fine.
				if (err.status) connection.report_success();
				throw err;
			}
			connection.report_failure(err.kind);
			if (attempt >= delays.length || err.kind === "offline") {
				connection.set_retrying(false);
				throw err;
			}
			connection.set_retrying(true);
			await new Promise((r) => setTimeout(r, delays[attempt]));
		}
	}
}

export function post(method, args = {}) {
	return call(method, args, { type: "POST" });
}

// ---------------------------------------------------------------- UI builders (HTML strings)

const TONES = ["gray", "blue", "green", "red", "amber", "orange"];

function attrs_html(attrs = {}) {
	return Object.entries(attrs)
		.filter(([, v]) => v !== false && v != null)
		.map(([k, v]) => (v === true ? k : `${k}="${esc(v)}"`))
		.join(" ");
}

// Screen wrapper (padding); the shell itself sets the phone-width column.
export function page_shell(inner) {
	return `<div class="evm-page">${inner}</div>`;
}

// Frappe's own buttons, so the look follows Desk and its dark mode:
//   variant "primary" -> btn btn-primary (main action), "default" -> btn btn-default.
//   danger: true      -> Frappe's danger text (text-danger) on a default button.
//   icon              -> a Lucide icon from ICONS; frappe_icon -> frappe.utils.icon(name).
// .evm-btn only adds the 44px touch target and icon spacing (no colours).
export function button({
	label = "",
	icon: icon_name = null,
	frappe_icon = null,
	icon_right = null,
	variant = "default",
	danger = false,
	cls = "",
	data = {},
	attrs = {},
	type = "button",
	disabled = false,
	aria_label = null,
} = {}) {
	const data_attrs = Object.fromEntries(Object.entries(data).map(([k, v]) => [`data-${k}`, v]));
	const lead = frappe_icon
		? frappe.utils.icon(frappe_icon, "sm")
		: icon_name
		? icon(icon_name)
		: "";
	return `<button type="${type}" class="btn btn-${variant} evm-btn ${
		danger ? "text-danger" : ""
	} ${cls}" ${attrs_html({
		...data_attrs,
		...attrs,
		disabled,
		"aria-label": aria_label,
	})}>${lead}${label ? `<span>${esc(label)}</span>` : ""}${
		icon_right ? icon(icon_right) : ""
	}</button>`;
}

// The screen title lives in the top bar, so the header holds only an optional back link,
// status badge, subtitle (trusted markup) and actions.
export function page_header({ subtitle = "", back = null, badge = "", actions = "" }) {
	const main =
		back || badge || subtitle
			? `<div class="evm-page-header-main">
				${
					back
						? `<a class="evm-icon-btn evm-back" href="${esc(
								back.href
						  )}" aria-label="${esc(back.label)}" title="${esc(back.label)}">${icon(
								"arrow-left"
						  )}</a>`
						: ""
				}
				<div class="evm-min-0">
					${badge ? `<div class="evm-title-row">${badge}</div>` : ""}
					${subtitle ? `<p class="evm-subtitle">${subtitle}</p>` : ""}
				</div>
			</div>`
			: "<div></div>";
	return `
		<div class="evm-page-header">
			${main}
			${actions ? `<div class="evm-page-header-actions">${actions}</div>` : ""}
		</div>`;
}

// A voucher's full Desk form (frappe.utils.get_form_link -> /app/e-voucher/<name>), opened in a
// new tab (CONFIG.full_form) so this page stays open. Desk's normal permission rules apply there.
export function form_url(name) {
	return frappe.utils.get_form_link(config().doctype, name);
}

// "Open full form" link with a Frappe icon; `label` replaces the text (e.g. the voucher number),
// `as_button` gives it Frappe's default button look (for rows of buttons).
export function full_form_link(
	name,
	{ label = null, icon: with_icon = true, as_button = false } = {}
) {
	const c = config().full_form;
	const text = __("Open full form");
	return `<a class="${as_button ? "btn btn-default evm-btn" : "evm-form-link"}" href="${esc(
		form_url(name)
	)}" target="${esc(c.target)}" rel="noopener" title="${esc(text)}">${
		with_icon ? frappe.utils.icon(c.icon, "sm") : ""
	}<span>${esc(label || text)}</span></a>`;
}

export function card(
	body,
	{
		title = "",
		subtitle = "",
		icon: icon_name = null,
		actions = "",
		footer = "",
		flush = false,
		cls = "",
	} = {}
) {
	const header =
		title || actions
			? `<header class="evm-card-header">
					<div class="evm-card-heading">
						${icon_name ? `<span class="evm-card-icon">${icon(icon_name)}</span>` : ""}
						<div class="evm-min-0">
							<h2 class="evm-card-title">${esc(title)}</h2>
							${subtitle ? `<p class="evm-card-subtitle">${esc(subtitle)}</p>` : ""}
						</div>
					</div>
					${actions ? `<div class="evm-card-actions">${actions}</div>` : ""}
				</header>`
			: "";
	return `<section class="evm-card ${cls}">${header}<div class="${
		flush ? "" : "evm-card-body"
	}">${body}</div>${
		footer ? `<footer class="evm-card-footer">${footer}</footer>` : ""
	}</section>`;
}

export function empty_state({
	icon: icon_name,
	title,
	description = "",
	tone = "gray",
	action = "",
}) {
	return `
		<div class="evm-empty">
			<span class="evm-empty-icon evm-tone-${TONES.includes(tone) ? tone : "gray"}">${icon(
		icon_name
	)}</span>
			<h3 class="evm-empty-title">${esc(title)}</h3>
			${description ? `<p class="evm-empty-text">${esc(description)}</p>` : ""}
			${action ? `<div class="evm-empty-action">${action}</div>` : ""}
		</div>`;
}

const CALLOUT_ICONS = {
	blue: "info",
	gray: "info",
	green: "shield-check",
	amber: "triangle-alert",
	red: "circle-alert",
};

// `html` is trusted markup built by the caller (escape any data with esc()).
export function callout(
	html,
	{ tone = "blue", title = "", icon: icon_name = null, role = "status", cls = "" } = {}
) {
	return `
		<div class="evm-callout evm-callout-${tone} ${cls}" role="${role}">
			${icon(icon_name || CALLOUT_ICONS[tone] || "info", "evm-callout-icon")}
			<div class="evm-min-0">
				${title ? `<p class="evm-callout-title">${esc(title)}</p>` : ""}
				<div>${html}</div>
			</div>
		</div>`;
}

// Desk indicator pill for a workflow_state (or an explicit label + colour).
export function status_pill(state, { label = null, color = null } = {}) {
	const mapped = config().status[state] || { label: state || __("Unknown"), color: "gray" };
	return `<span class="indicator-pill ${color || mapped.color} evm-pill">${esc(
		__(label || mapped.label)
	)}</span>`;
}

export function spinner(cls = "") {
	return `<span class="evm-spinner ${cls}" role="status" aria-label="${__("Loading")}"></span>`;
}

export function skeleton_list(rows = 4) {
	const row = `
		<div class="evm-skel-row">
			<div class="evm-skel evm-skel-avatar"></div>
			<div class="evm-skel-lines"><div class="evm-skel evm-skel-line w-40"></div><div class="evm-skel evm-skel-line w-60"></div></div>
		</div>`;
	return `<div class="evm-skel-list" aria-busy="true" aria-label="${__("Loading")}">${row.repeat(
		rows
	)}</div>`;
}

export function connection_banner() {
	if (connection.status === "ok") return "";
	const offline = connection.status === "offline";
	return `
		<div class="evm-banner" role="status" aria-live="polite">
			<div class="evm-banner-inner">
				${icon(offline ? "wifi-off" : "cloud-off", "evm-banner-icon")}
				<p class="evm-banner-text">
					<strong>${offline ? __("You're offline.") : __("Connection issue.")}</strong>
					${
						offline
							? __("Check your Wi-Fi or mobile data.")
							: __("Can't reach the server — check your network.")
					}
					${connection.retrying ? `<span class="evm-muted"> ${__("Retrying…")}</span>` : ""}
				</p>
				${button({
					label: __("Retry"),
					icon: "rotate-cw",
					cls: "evm-retry",
					disabled: connection.retrying,
				})}
			</div>
		</div>`;
}
