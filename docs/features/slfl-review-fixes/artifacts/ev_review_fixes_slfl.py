import json
import os
import sys
import uuid

os.chdir("/home/frappe/slfpl-prodn/sites")
import frappe

frappe.init(site="slfpl.local")
frappe.connect()
frappe.local.flags.in_test = True  # enforce whitelist type hints like a browser request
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
	apps_ = call(W + "get_eligible_approvers", branch=BR, total_amount="500")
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
	r3 = call(
		W + "create_e_voucher", payload=json.dumps(payload), action="send", request_id=str(uuid.uuid4())
	)
	ev2 = r3["name"]
	r4 = call(
		W + "create_e_voucher", payload=json.dumps(payload), action="send", request_id=str(uuid.uuid4())
	)
	ev3 = r4["name"]
	ln = call(
		P + "e_voucher_dashboard_api.get_link_display_names",
		values=json.dumps({"employee": emp, "admin_log": payload_al, "bogus": "x"}),
	)
	check("wizard link names hidden without master permission", not any(ln.values()), str(ln))
	frappe.set_user("Administrator")
	ln = call(
		P + "e_voucher_dashboard_api.get_link_display_names",
		values={"employee": emp, "admin_log": payload_al, "bogus": "x"},
	)
	frappe.set_user(snd)
	check(
		"wizard link names",
		ln.get("employee_name") == frappe.db.get_value("Supplier", emp, "supplier_name")
		and ln.get("admin_log_name") == frappe.db.get_value("Administrative Log", payload_al, "description"),
		str(ln),
	)
	# ---- approver
	frappe.set_user(apr)
	reason = "Bill missing <b>GST</b> & date\nPlease re-upload"
	mod = frappe.db.get_value("E-Voucher", ev, "modified")
	try:
		call(
			W + "submit_review_decision",
			voucher=ev,
			decision="Reject",
			modified=str(mod),
			request_id=str(uuid.uuid4()),
			reason="x" * 1001,
		)
		check("too-long reason refused", False)
	except frappe.ValidationError as e:
		check("too-long reason refused", True, str(e)[:80])
	frappe.clear_messages()
	d = call(
		W + "submit_review_decision",
		voucher=ev,
		decision="Reject",
		modified=str(mod),
		request_id=str(uuid.uuid4()),
		reason="  " + reason + "  ",
	)
	check("rejected", d["workflow_state"] == "Rejected", str(d))
	cm = frappe.get_all(
		"Comment",
		filters={"reference_doctype": "E-Voucher", "reference_name": ev, "comment_type": "Comment"},
		fields=["content", "owner"],
	)
	check("one comment by approver", len(cm) == 1 and cm[0].owner == apr, str(cm))
	print("   stored:", cm and cm[0].content)
	# reject without reason
	mod2 = frappe.db.get_value("E-Voucher", ev2, "modified")
	call(
		W + "submit_review_decision",
		voucher=ev2,
		decision="Reject",
		modified=str(mod2),
		request_id=str(uuid.uuid4()),
		reason="   ",
	)
	check(
		"no comment when blank",
		not frappe.db.exists(
			"Comment", {"reference_doctype": "E-Voucher", "reference_name": ev2, "comment_type": "Comment"}
		),
	)
	# approve ignores reason
	mod3 = frappe.db.get_value("E-Voucher", ev3, "modified")
	call(
		W + "submit_review_decision",
		voucher=ev3,
		decision="Approve",
		modified=str(mod3),
		request_id=str(uuid.uuid4()),
		reason="should be ignored",
	)
	check(
		"approve ignores reason",
		not frappe.db.exists(
			"Comment", {"reference_doctype": "E-Voucher", "reference_name": ev3, "comment_type": "Comment"}
		),
	)
	# ---- sender sees it
	frappe.set_user(snd)
	tl = call(P + "e_voucher_dashboard_api.get_e_voucher_timeline", voucher=ev)
	rr = [e for e in tl if e["action"] == "rejection_reason"]
	check(
		"sender timeline has reason",
		len(rr) == 1 and rr[0]["remark"] == reason,
		json.dumps([(e["action"], e["remark"]) for e in tl]),
	)
	# ---- fake rejection reason from a non-rejecter stays an ordinary comment
	frappe.get_doc("E-Voucher", ev).add_comment("Comment", "Reason for rejection: fake by sender")
	tl = call(P + "e_voucher_dashboard_api.get_e_voucher_timeline", voucher=ev)
	rr = [e for e in tl if e["action"] == "rejection_reason"]
	fake = [e for e in tl if e["action"] == "comment" and "fake by sender" in (e["remark"] or "")]
	check(
		"fake reason not shown as rejection reason",
		len(rr) == 1 and rr[0]["remark"] == reason and len(fake) == 1,
		json.dumps([(e["action"], e["remark"]) for e in tl]),
	)
	# ---- replay recorded but not yet committed -> refuse instead of duplicating
	rid2 = str(uuid.uuid4())
	frappe.cache().set_value("evw:" + snd + ":" + rid2, "EV-NOT-COMMITTED-YET", expires_in_sec=60)
	n_before = frappe.db.count("E-Voucher")
	try:
		call(W + "create_e_voucher", payload=json.dumps(payload), action="send", request_id=rid2)
		check("uncommitted replay refused", False)
	except frappe.ValidationError as e:
		check("uncommitted replay refused", frappe.db.count("E-Voucher") == n_before, str(e)[:80])
	frappe.clear_messages()
	# ---- bulk milestone: no Import Tracking write -> refused; other user's private file -> refused
	BM = "slfl_erp_self_development.slfl_erp_self_development.page.bulk_milestone_update.bulk_milestone_update."
	frappe.set_user("Administrator")
	f = frappe.get_doc(
		{
			"doctype": "File",
			"file_name": "bm_secret_test.csv",
			"is_private": 1,
			"content": "Shipment Number,ETA\nX-1,2026-01-01\n",
		}
	).insert()
	for who, label in ((snd, "bulk milestone needs Shipment 3PL write"),):
		frappe.set_user(who)
		try:
			call(BM + "validate_milestone_upload", file_url=f.file_url)
			check(label, False)
		except frappe.PermissionError:
			check(label, True)
	frappe.set_user("Administrator")
	op = mkuser("bmtest.ops@example.com", ["200D-Shipment Outward Execute"])
	frappe.set_user(op)
	try:
		call(BM + "validate_milestone_upload", file_url=f.file_url)
		check("bulk milestone refuses other user's private file", False)
	except frappe.PermissionError:
		check("bulk milestone refuses other user's private file", True)
	frappe.set_user(snd)
	dn = call(P + "e_voucher_dashboard_api.get_e_voucher_display_names", voucher=ev)
	check(
		"display names incl admin log",
		dn.get("admin_log_name") and dn.get("employee_name") and "project_name" in dn,
		str(dn),
	)
except Exception:
	import traceback

	traceback.print_exc()
	res.append(("FAIL", "exception"))
finally:
	frappe.db.rollback()
	frappe.destroy()
print("SUMMARY", sum(1 for s, _ in res if s == "PASS"), "pass /", len(res))
