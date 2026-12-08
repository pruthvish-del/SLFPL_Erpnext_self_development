import json
import os
import sys
import uuid

os.chdir("/home/frappe/slfpl-prodn/sites")
import frappe

frappe.init(site="slfpl.local")
frappe.connect()
from frappe.utils import today

P = "slfl_erp_self_development.slfl_erp_self_development."
W = P + "page.e_voucher_wizard.api."


def call(m, **kw):
	return frappe.call(m, **kw)


res = []


def check(label, cond, extra=""):
	res.append(("PASS" if cond else "FAIL", label))
	print(("PASS" if cond else "FAIL"), label, extra)


BR = "Panvel - FTWZ"
CO = "Siddhartha Logistics FTWZ Private Limited"
try:
	frappe.set_user("Administrator")

	def mkuser(email, roles):
		u = frappe.get_doc(
			{
				"doctype": "User",
				"email": email,
				"first_name": email.split("@")[0],
				"send_welcome_email": 0,
				"user_type": "System User",
			}
		).insert(ignore_permissions=True)
		u.add_roles(*roles)
		return u.name

	snd = mkuser("evtest.sender@example.com", ["13A-Evoucher Create", "Employee"])
	apr = mkuser("evtest.approver@example.com", ["13B-Evoucher Approve", "Employee"])
	approver = (
		frappe.get_doc(
			{
				"doctype": "E-Voucher Approver",
				"approver_user": apr,
				"approver_name": "EV Test Approver",
				"branch": BR,
				"threshold_value": 100000,
			}
		)
		.insert(ignore_permissions=True)
		.name
	)
	item = frappe.db.get_value(
		"Item",
		{
			"custom_item_type": "Administrative",
			"disabled": 0,
			"custom_from__to_date": 0,
			"custom_from__to_location": 0,
		},
		"name",
	)
	frappe.db.set_value("Item", item, "custom_applicable_for_evoucher", 1)
	emp = frappe.db.get_value(
		"Supplier", {"custom_active_for_transaction": 1, "supplier_group": "Employee"}, "name"
	) or frappe.db.get_value("Supplier", {"custom_active_for_transaction": 1}, "name")
	for u in (snd, apr):
		frappe.defaults.set_user_default("company", CO, u)
	# ---- sender
	frappe.set_user(snd)
	call(W + "set_session_branch", branch=BR)
	boot = call(W + "get_bootstrap")
	check("bootstrap", bool(boot), str(list(boot.keys()))[:200])
	apps_ = call(W + "get_eligible_approvers", branch=BR, total_amount=500)
	check("eligible approvers include test approver", approver in json.dumps(apps_, default=str))
	check(
		"item config",
		call(W + "get_item_evoucher_config", item_codes=json.dumps([item]))
		.get(item, {})
		.get("custom_applicable_for_evoucher")
		== 1,
	)
	payload_al = frappe.db.get_value(
		"Administrative Log", {"branch": BR, "custom_active_for_transaction": 1}, "name"
	)
	payload = {
		"branch": BR,
		"order_type": "Administrative",
		"admin_log": frappe.db.get_value(
			"Administrative Log", {"branch": BR, "custom_active_for_transaction": 1}, "name"
		),
		"employee": emp,
		"approver": approver,
		"expense_details": [
			{
				"item_code": item,
				"expense_date": today(),
				"amount": 500,
				"description": "e2e test",
				"admin_log": payload_al,
			}
		],
	}
	rid = str(uuid.uuid4())
	r = call(W + "create_e_voucher", payload=json.dumps(payload), action="send", request_id=rid)
	ev = r["name"]
	check("create+send", r["workflow_state"] not in (None, "Draft"), str(r))
	frappe.local.cache = {}  # new HTTP request
	r2 = call(W + "create_e_voucher", payload=json.dumps(payload), action="send", request_id=rid)
	check(
		"replay returns same voucher",
		r2["name"] == ev,
		str(r2) + " key=" + str(frappe.cache().get_value("evw_req:" + snd + ":" + rid)),
	)
	mine = call(P + "e_voucher_dashboard_api.get_my_vouchers")
	check("my vouchers lists it", ev in json.dumps(mine, default=str))
	check("my stats", bool(call(P + "e_voucher_dashboard_api.get_voucher_stats", kind="mine")))
	check("sender cannot review own", not call(W + "can_review_e_voucher", voucher=ev).get("allowed"))
	check("profile", bool(call(P + "e_voucher_profile_api.get_my_profile")))
	# ---- approver
	frappe.set_user(apr)
	check(
		"approver bell has alert",
		ev in json.dumps(call(P + "e_voucher_notifications.get_bell_notifications"), default=str),
	)
	rv = call(P + "e_voucher_dashboard_api.get_vouchers_to_review")
	check("to-review lists it", ev in json.dumps(rv, default=str))
	check("review stats", bool(call(P + "e_voucher_dashboard_api.get_voucher_stats", kind="review")))
	cr = call(W + "can_review_e_voucher", voucher=ev)
	check("can_review allowed", cr.get("allowed"), str(cr))
	det = call(W + "get_e_voucher_for_review", voucher=ev)
	check("review detail", bool(det))
	mod = frappe.db.get_value("E-Voucher", ev, "modified")
	d = call(
		W + "submit_review_decision",
		voucher=ev,
		decision="Approve",
		modified=str(mod),
		request_id=str(uuid.uuid4()),
	)
	st = frappe.db.get_value("E-Voucher", ev, ["workflow_state", "docstatus"], as_dict=True)
	check("approved + submitted", st.docstatus == 1, str(st))
	tl = call(P + "e_voucher_dashboard_api.get_e_voucher_timeline", voucher=ev)
	check("timeline", bool(tl), str(tl)[:200])
	check("display names", bool(call(P + "e_voucher_dashboard_api.get_e_voucher_display_names", voucher=ev)))
except Exception:
	import traceback

	traceback.print_exc()
	res.append(("FAIL", "exception"))
finally:
	frappe.db.rollback()
	frappe.destroy()
print("SUMMARY", sum(1 for s, _ in res if s == "PASS"), "pass /", len(res))
