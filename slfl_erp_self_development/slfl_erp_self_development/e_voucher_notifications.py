# Copyright (c) 2026, SLFPL and contributors
# For license information, please see license.txt

"""
In-app notifications for E-Voucher workflow transitions, via Frappe's native
Notification Log (the Desk bell and the E-Voucher app's bell both read it).

Hooked on E-Voucher `on_change` (doc_events), which runs after every save *and*
submit, so it sees all three transitions:

  Draft/Rejected -> Sent for Approval   notify the assigned approver
  Sent for Approval -> Approved         notify the sender (voucher owner)
  Sent for Approval -> Rejected         notify the sender (voucher owner)

It fires only when `workflow_state` actually changes in this save, so a replayed
or no-op save can't produce a duplicate. The approver is resolved through the
same E-Voucher Approver.approver_user link get_approval_block uses.

Type "Alert" is Frappe's built-in in-app type: it's in Frappe's
notification_skip_email_types, so these never send email.

A notification failure is logged and swallowed — it must never block the
approval workflow itself.
"""

import frappe
from frappe import _
from frappe.desk.doctype.notification_log.notification_log import make_notification_logs
from frappe.utils import fmt_money, get_fullname

NOTIFICATION_TYPE = "Alert"


def notify_on_workflow_change(doc, method=None):
	if not doc.has_value_changed("workflow_state"):
		return

	try:
		recipient, subject = _recipient_and_subject(doc)
		actor = frappe.session.user
		if not recipient or recipient == actor:
			return

		make_notification_logs(
			{
				"type": NOTIFICATION_TYPE,
				"document_type": doc.doctype,
				"document_name": doc.name,
				"from_user": actor,
				"subject": subject,
			},
			[recipient],
		)
	except Exception:
		frappe.log_error(title=f"E-Voucher notification failed for {doc.name}")


def _recipient_and_subject(doc):
	state = doc.workflow_state
	actor_name = get_fullname(frappe.session.user)

	if state == "Sent for Approval":
		approver_user = (
			frappe.db.get_value("E-Voucher Approver", doc.approver, "approver_user") if doc.approver else None
		)
		amount = fmt_money(doc.total_amount, currency="INR")
		return approver_user, _("E-Voucher {0} ({1}) from {2} is waiting for your approval").format(
			doc.name, amount, actor_name
		)

	if state == "Approved":
		return doc.owner, _("Your E-Voucher {0} was approved by {1}").format(doc.name, actor_name)

	if state == "Rejected":
		# E-Voucher has no rejection-reason field today, so there's no reason to include.
		return doc.owner, _("Your E-Voucher {0} was rejected by {1}").format(doc.name, actor_name)

	return None, None


### The E-Voucher page's bell (public/js/evoucher_mobile/profile.js)
# Scoped to the session user's own rows here, not through Notification Log's
# permission hook: that hook returns no condition for Administrator, so
# frappe.client.get_list showed Administrator every user's notifications while
# Frappe's mark_as_read only updates rows whose for_user is the session user, and
# marking them read silently did nothing.

BELL_FILTERS = {"document_type": "E-Voucher"}
BELL_LIMIT = 20


@frappe.whitelist(methods=["GET"])
def get_bell_notifications():
	"""The session user's latest E-Voucher notifications and their unread count,
	read together so the list and the badge always agree."""
	filters = {**BELL_FILTERS, "for_user": frappe.session.user}
	items = frappe.get_all(
		"Notification Log",
		filters=filters,
		fields=["name", "subject", "document_name", "read", "creation", "from_user"],
		order_by="creation desc, name desc",
		limit=BELL_LIMIT,
	)
	unread = frappe.db.count("Notification Log", {**filters, "read": 0})
	return {"items": items, "unread": unread}


@frappe.whitelist(methods=["POST"])
def mark_bell_notifications_read(name: str | None = None):
	"""Mark one (`name`) or all of the session user's E-Voucher notifications read.
	All means every unread one, not only the 20 the bell has loaded. Other ERP
	notifications are left alone (Frappe's mark_all_as_read would clear them too)."""
	filters = {**BELL_FILTERS, "for_user": frappe.session.user, "read": 0}
	if name:
		filters["name"] = name
	frappe.db.set_value("Notification Log", filters, "read", 1, update_modified=False)
