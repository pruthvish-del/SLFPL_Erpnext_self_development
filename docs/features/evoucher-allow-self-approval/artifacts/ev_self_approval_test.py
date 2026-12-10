"""E-Voucher self-approval test: only holders of 13D-Evoucher Self Approve may self-approve,
on the wizard/mobile APIs and on the plain Desk path (insert + apply_workflow). All rolled back.

Run from bench root: env/bin/python -I <this file> [site]   (default slfpl.local)
"""

import json
import os
import sys
import uuid

SITE = sys.argv[1] if len(sys.argv) > 1 else "slfpl.local"
os.chdir("/home/frappe/slfpl-prodn/sites")
import frappe

frappe.init(site=SITE)
frappe.connect()
from frappe.model.workflow import apply_workflow
from frappe.utils import today

P = "slfl_erp_self_development.slfl_erp_self_development."
W = P + "page.e_voucher_wizard.api."
SELF_ROLE = "13D-Evoucher Self Approve"
BR = "Panvel - FTWZ"
CO = "Siddhartha Logistics FTWZ Private Limited"
res = []


def call(m, **kw):
	return frappe.call(m, **kw)


def check(label, cond, extra=""):
	res.append(("PASS" if cond else "FAIL", label))
	print("PASS" if cond else "FAIL", label, extra)


def raises(fn):
	try:
		fn()
		return None
	except Exception as e:
		frappe.local.message_log = []
		return e


ev_before = frappe.db.count("E-Voucher")
try:
	frappe.set_user("Administrator")
	check("role 13D exists", frappe.db.exists("Role", SELF_ROLE))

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
		frappe.defaults.set_user_default("company", CO, u.name)
		return u.name

	def mkapprover(user, name):
		return (
			frappe.get_doc(
				{
					"doctype": "E-Voucher Approver",
					"approver_user": user,
					"approver_name": name,
					"branch": BR,
					"threshold_value": 100000,
				}
			)
			.insert(ignore_permissions=True)
			.name
		)

	def permit(user, approvers):
		for a in approvers:
			frappe.get_doc(
				{
					"doctype": "User Permission",
					"user": user,
					"allow": "E-Voucher Approver",
					"for_value": a,
					"applicable_for": "E-Voucher",
					"apply_to_all_doctypes": 0,
				}
			).insert(ignore_permissions=True)

	base = ["13A-Evoucher Create", "13B-Evoucher Approve", "Employee"]
	mgr = mkuser("evtest.mgr@example.com", [*base, SELF_ROLE])  # higher management
	appr = mkuser("evtest.appr@example.com", base)  # ordinary approver
	sender = mkuser("evtest.sender@example.com", ["13A-Evoucher Create", "Employee"])
	a_mgr, a_appr = mkapprover(mgr, "EV Test Manager"), mkapprover(appr, "EV Test Approver")
	permit(mgr, [a_mgr, a_appr])
	permit(appr, [a_appr, a_mgr])
	permit(sender, [a_mgr, a_appr])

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
	emp2 = frappe.db.get_value("Supplier", {"custom_active_for_transaction": 1, "name": ["!=", emp]}, "name")
	frappe.db.set_value("Supplier", emp, "email_id", "nobody@example.com")
	al = frappe.db.get_value("Administrative Log", {"branch": BR, "custom_active_for_transaction": 1}, "name")

	def payload(approver, employee=emp):
		return {
			"branch": BR,
			"order_type": "Administrative",
			"admin_log": al,
			"employee": employee,
			"approver": approver,
			"expense_details": [
				{
					"item_code": item,
					"expense_date": today(),
					"amount": 500,
					"description": "self-approval test",
					"admin_log": al,
				}
			],
		}

	def wiz_create(approver, employee=emp):
		return call(
			W + "create_e_voucher",
			payload=json.dumps(payload(approver, employee)),
			action="send",
			request_id=str(uuid.uuid4()),
		)["name"]

	def wiz_approve(ev):
		mod = frappe.db.get_value("E-Voucher", ev, "modified")
		call(
			W + "submit_review_decision",
			voucher=ev,
			decision="Approve",
			modified=str(mod),
			request_id=str(uuid.uuid4()),
		)
		return frappe.db.get_value("E-Voucher", ev, ["workflow_state", "docstatus"], as_dict=True)

	def approvers_for(user):
		frappe.set_user(user)
		call(W + "set_session_branch", branch=BR)
		return [a["name"] for a in call(W + "get_eligible_approvers", branch=BR, total_amount=500)]

	# ---- higher management (has 13D): may self-approve
	names = approvers_for(mgr)
	check("13D: own approver offered", a_mgr in names, str(names))
	ev1 = wiz_create(a_mgr)
	check("13D: can review own voucher", call(W + "can_review_e_voucher", voucher=ev1).get("allowed"))
	st = wiz_approve(ev1)
	check("13D: approved own voucher (wizard/mobile)", st.docstatus == 1, str(st))

	# ---- ordinary approver (no 13D): may not
	names = approvers_for(appr)
	check("no 13D: own approver NOT offered", a_appr not in names and a_mgr in names, str(names))
	e = raises(lambda: wiz_create(a_appr))
	check("no 13D: wizard refuses self as approver", e is not None, repr(e)[:120])
	frappe.set_user(appr)
	doc = frappe.get_doc({"doctype": "E-Voucher", "company": CO, **payload(a_appr)})
	e = raises(lambda: doc.insert())
	check(
		"no 13D: Desk form refuses self as approver",
		e is not None and "own E-Voucher" in str(e),
		repr(e)[:120],
	)

	# claimant = ordinary approver, voucher created by someone else
	frappe.set_user("Administrator")
	frappe.db.set_value("Supplier", emp2, "email_id", appr)
	frappe.set_user(sender)
	call(W + "set_session_branch", branch=BR)
	e = raises(lambda: wiz_create(a_appr, emp2))
	check("no 13D: claimant can't be the approver", e is not None, repr(e)[:120])

	# a voucher already pending with the ordinary approver as owner (created before the rule, via db)
	frappe.set_user(appr)
	ev2 = wiz_create(a_mgr)  # allowed: approver is someone else
	frappe.db.set_value("E-Voucher", ev2, "approver", a_appr, update_modified=False)  # simulate legacy data
	cr = call(W + "can_review_e_voucher", voucher=ev2)
	check(
		"no 13D: review blocked on own voucher",
		not cr.get("allowed") and cr.get("reason") == "own_voucher",
		str(cr),
	)
	d = frappe.get_doc("E-Voucher", ev2)
	e = raises(lambda: apply_workflow(d, "Approve"))
	check(
		"no 13D: Desk workflow Approve on own voucher refused",
		e is not None and "own E-Voucher" in str(e),
		repr(e)[:120],
	)

	# ---- normal flow unaffected: sender -> ordinary approver
	frappe.set_user(sender)
	ev3 = wiz_create(a_appr)
	frappe.set_user(appr)
	st = wiz_approve(ev3)
	check("normal approval still works", st.docstatus == 1, str(st))
except Exception:
	import traceback

	traceback.print_exc()
	res.append(("FAIL", "exception"))
finally:
	frappe.db.rollback()
	frappe.set_user("Administrator")
	check("rolled back (E-Voucher count unchanged)", frappe.db.count("E-Voucher") == ev_before)
	frappe.destroy()
print("SUMMARY", sum(1 for s, _ in res if s == "PASS"), "pass /", len(res))
