# Copyright (c) 2026, SLFPL and contributors
# For license information, please see license.txt

"""
Rules the E-Voucher wizard, the E-Voucher mobile page and the dashboard share.

The E-Voucher doctype, its controller, workflow and permissions belong to
slcpl_erpnext_app and are used as they are; this app never overrides or patches
them. Everything here only decides what the wizard screens offer. Whatever the
wizard submits still goes through the slcpl_erpnext_app controller and workflow,
which stay the final authority.
"""

import frappe
from frappe import _
from frappe.utils import flt

# Roles slcpl_erpnext_app grants on E-Voucher (Custom DocPerm on the site).
SEND_ROLE = "13A-Evoucher Create"
REVIEW_ROLE = "13B-Evoucher Approve"

# A rejecting approver's optional reason is saved as an ordinary Comment on the voucher,
# starting with this marker; the timeline shows such a comment as the rejection reason.
# Stored untranslated so the marker is the same for every user's language.
REJECTION_REASON_PREFIX = "Reason for rejection: "
REJECTION_REASON_MAX_LENGTH = 1000

# Order type (Purchase Type) -> required Item master values. The same map the
# E-Voucher Desk form uses for its item_code filter (slcpl_erpnext_app e_voucher.js).
ITEM_TYPE_MAP = {
	"Administrative": {"custom_item_type": "Administrative"},
	"Operational Non-Reimbursable": {"custom_item_type": "Operational", "custom_is_reimbursable": 0},
	"Operational Reimbursable": {"custom_item_type": "Operational", "custom_is_reimbursable": 1},
}


def get_approval_block(doc, check_limit=True):
	"""Who the wizard's review screen and "Vouchers to Review" list offer a voucher to.

	Returns (approver_row, None) when the current user may decide, else
	(None, {"reason": code, "message": text}). `check_limit` also requires the approver's
	threshold to cover the total recomputed from the expense rows."""
	user = frappe.session.user

	def block(reason, message):
		return None, {"reason": reason, "message": message}

	if not doc.approver:
		return block("no_approver", _("No approver is assigned to this E-Voucher."))

	approver_row = frappe.db.get_value(
		"E-Voucher Approver",
		doc.approver,
		["name", "approver_name", "approver_user", "threshold_value"],
		as_dict=True,
	)

	if not approver_row:
		return block("no_approver", _("The assigned approver configuration was not found."))

	if approver_row.approver_user != user:
		return block("not_approver", _("You are not the assigned approver for this E-Voucher."))

	# The site's own E-Voucher permissions (roles, User Permissions) still decide whether
	# this user can open the voucher at all; the workflow refuses the action otherwise.
	if not frappe.has_permission("E-Voucher", "read", doc=doc, user=user):
		return block("no_permission", _("You don't have permission to open this E-Voucher."))

	if doc.owner == user:
		return block("own_voucher", _("You cannot approve or reject an E-Voucher you created."))

	claimant_email = frappe.db.get_value("Supplier", doc.employee, "email_id")
	if claimant_email and claimant_email == user:
		return block("own_voucher", _("The claimant cannot approve or reject their own E-Voucher."))

	if check_limit:
		total = sum(flt(row.amount) for row in doc.expense_details)
		if flt(approver_row.threshold_value) < total:
			return block("limit", _("Your approval limit is not sufficient for this E-Voucher."))

	return approver_row, None


def check_approval_eligibility(doc, check_limit=True):
	"""Throwing wrapper around get_approval_block; returns the approver row."""
	approver_row, blocked = get_approval_block(doc, check_limit)
	if blocked:
		frappe.throw(blocked["message"], frappe.PermissionError)
	return approver_row
