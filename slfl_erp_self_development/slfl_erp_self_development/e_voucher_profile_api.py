# Copyright (c) 2026, SLFPL and contributors
# For license information, please see license.txt

"""
"My Profile" API for the E-Voucher frontend.

Both methods act only on `frappe.session.user`; neither takes a user argument,
so a caller can't read or edit anyone else's profile by changing the request.
Only the fields in EDITABLE_FIELDS can ever be written — email/username,
roles, enabled, user type, branch defaults and E-Voucher approval authority
(E-Voucher Approver rows) are shown read-only or not at all.

Passwords are deliberately not handled here: the frontend links to Frappe's
own /update-password page.
"""

import frappe
from frappe import _
from frappe.utils import validate_phone_number

from slfl_erp_self_development.slfl_erp_self_development.e_voucher_dashboard_api import get_dashboard_context

EDITABLE_FIELDS = ("first_name", "middle_name", "last_name", "mobile_no", "phone")
MAX_NAME_LENGTH = 140


def _current_user():
	user = frappe.session.user
	if user == "Guest":
		raise frappe.PermissionError
	return user


@frappe.whitelist()
def get_my_profile():
	user = _current_user()
	doc = frappe.get_cached_doc("User", user)

	branch = frappe.defaults.get_user_default("branch")
	branch_label = frappe.db.get_value("Branch", branch, "branch") if branch else None

	context = get_dashboard_context()
	claimant = frappe.db.get_value("Supplier", {"email_id": user}, ["name", "supplier_name"], as_dict=True)
	approver_rows = frappe.get_all(
		"E-Voucher Approver",
		filters={"approver_user": user},
		fields=["branch", "threshold_value"],
		order_by="branch asc",
	)

	return {
		"email": doc.name,
		"full_name": doc.full_name,
		"first_name": doc.first_name,
		"middle_name": doc.middle_name,
		"last_name": doc.last_name,
		"mobile_no": doc.mobile_no,
		"phone": doc.phone,
		"user_image": doc.user_image,
		# read-only context
		"branch": branch_label or branch,
		"company": frappe.defaults.get_user_default("company"),
		"can_send": context["can_send"],
		"can_review": context["can_review"],
		"claimant": claimant,
		"approver_limits": approver_rows,
	}


@frappe.whitelist(methods=["POST"])
def update_my_profile(
	first_name: str | None = None,
	middle_name: str | None = None,
	last_name: str | None = None,
	mobile_no: str | None = None,
	phone: str | None = None,
):
	user = _current_user()
	values = {
		"first_name": first_name,
		"middle_name": middle_name,
		"last_name": last_name,
		"mobile_no": mobile_no,
		"phone": phone,
	}
	values = {k: (v or "").strip() for k, v in values.items()}

	if not values["first_name"]:
		frappe.throw(_("First name is required."), title=_("Missing First Name"))
	for field in ("first_name", "middle_name", "last_name"):
		if len(values[field]) > MAX_NAME_LENGTH:
			frappe.throw(_("{0} is too long.").format(_(frappe.unscrub(field))))
	for field, label in (("mobile_no", _("Mobile")), ("phone", _("Phone"))):
		if values[field] and not validate_phone_number(values[field]):
			frappe.throw(
				_("{0} is not a valid phone number.").format(label), title=_("Invalid {0}").format(label)
			)

	doc = frappe.get_doc("User", user)
	for field in EDITABLE_FIELDS:
		doc.set(field, values[field])
	# A user editing their own record; the allowlist above is the permission
	# boundary (DocType permissions only grant User write to System Manager).
	doc.save(ignore_permissions=True)

	return get_my_profile()
