# Copyright (c) 2026, SLFPL and contributors
# For license information, please see license.txt

import os

import frappe
from frappe import _

# Apps this app needs on the site that Frappe's required_apps can't resolve (see hooks.py).
# The E-Voucher doctypes, workflow and permissions the wizard uses come from slcpl_erpnext_app.
SITE_REQUIRED_APPS = ("slcpl_erpnext_app",)

# Apps that ship the same E-Voucher pages (e-voucher-wizard, evoucher_mobile); a site can hold only one.
CONFLICTING_APPS = ("slc_self_dev",)


def before_install():
	"""Stop the install with a clear message when a prerequisite app is missing, or when another app
	on the site already provides the E-Voucher pages."""
	installed = frappe.get_installed_apps()
	# GitHub Actions (CI=true) installs on a bare Frappe site that can't have the private
	# slcpl_erpnext_app; only there the prerequisite check is skipped.
	missing = [] if os.environ.get("CI") else [app for app in SITE_REQUIRED_APPS if app not in installed]
	if missing:
		frappe.throw(
			_("Install {0} on this site before installing SLFL ERP Self Development.").format(
				", ".join(missing)
			),
			title=_("Missing Required App"),
		)
	clashing = [app for app in CONFLICTING_APPS if app in installed]
	if clashing:
		frappe.throw(
			_("{0} is installed on this site and already provides the E-Voucher pages.").format(
				", ".join(clashing)
			),
			title=_("Conflicting App"),
		)
