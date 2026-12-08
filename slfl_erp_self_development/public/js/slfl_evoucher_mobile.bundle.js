// E-Voucher Desk page (page/evoucher_mobile): shared helpers and screens, built by
// `bench build` into one hashed file and loaded with frappe.require("slfl_evoucher_mobile.bundle.js").
// The page's entry file reads everything from this namespace.
import * as common from "./evoucher_mobile/common";
import {
	MyVouchersScreen,
	ReviewScreen,
	refresh_voucher_data,
	voucher_lists,
} from "./evoucher_mobile/home";
import { VoucherDetailScreen } from "./evoucher_mobile/detail";
import { NewVoucherScreen } from "./evoucher_mobile/new_voucher";
import { BellWidget, ProfileDetailsScreen, ProfileScreen, bell } from "./evoucher_mobile/profile";

const ns = frappe.provide("slfl_erp_self_development.evoucher_mobile");
ns.common = common;
// Shared list state: later screens read rows from it and refresh it after a send / decision.
ns.home = { voucher_lists, refresh_voucher_data };
// Notification bell: the top-bar widget and its polling (started / stopped by the entry file).
ns.profile = { bell, BellWidget };
// Screen classes by CONFIG.screens key; each takes (app, params) and has render($el) / destroy().
ns.screens = {
	mine: MyVouchersScreen,
	review: ReviewScreen,
	voucher: VoucherDetailScreen,
	new_voucher: NewVoucherScreen,
	profile: ProfileScreen,
	profile_details: ProfileDetailsScreen,
};
