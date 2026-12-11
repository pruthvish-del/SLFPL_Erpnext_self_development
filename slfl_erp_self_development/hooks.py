app_name = "slfl_erp_self_development"
app_title = "SLFL ERP Self Development"
app_publisher = "canofy_technologies"
app_description = "This is the production app"
app_email = "suresh.kumar@siddharthalogistics.com"
app_license = "mit"
app_version = "0.1.0-beta"

fixtures = [
	{"dt": "Client Script", "filters": [["dt", "=", "Shipment 3PL"]]},
	# Process Improvement Project: the count cards on the Process Improvement workspace
	{"dt": "Number Card", "filters": [["name", "like", "PIP %"]]},
	# E-Voucher: who may approve their own vouchers
	{"dt": "Role", "filters": [["name", "=", "13D-Evoucher Self Approve"]]},
]

# Apps
# ------------------

# erpnext + slcpl_erpnext_app are checked in install.before_install (slcpl_erpnext_app is
# private, so required_apps can't resolve it; the CI test site has neither).
# required_apps = []

# Each item in the list will be shown as an app in the apps page
# add_to_apps_screen = [
# 	{
# 		"name": "slfl_erp_self_development",
# 		"logo": "/assets/slfl_erp_self_development/logo.png",
# 		"title": "SLFL ERP Self Development",
# 		"route": "/slfl_erp_self_development",
# 		"has_permission": "slfl_erp_self_development.api.permission.has_app_permission"
# 	}
# ]

# Includes in <head>
# ------------------

# include js, css files in header of desk.html
# app_include_css = "/assets/slfl_erp_self_development/css/slfl_erp_self_development.css"
# app_include_js = "/assets/slfl_erp_self_development/js/slfl_erp_self_development.js"

# include js, css files in header of web template
# web_include_css = "/assets/slfl_erp_self_development/css/slfl_erp_self_development.css"
# web_include_js = "/assets/slfl_erp_self_development/js/slfl_erp_self_development.js"

# include custom scss in every website theme (without file extension ".scss")
# website_theme_scss = "slfl_erp_self_development/public/scss/website"

# include js, css files in header of web form
# webform_include_js = {"doctype": "public/js/doctype.js"}
# webform_include_css = {"doctype": "public/css/doctype.css"}

# include js in page
# page_js = {"page" : "public/js/file.js"}

# include js in doctype views
# doctype_js = {"doctype" : "public/js/doctype.js"}
# doctype_list_js = {"doctype" : "public/js/doctype_list.js"}
# doctype_tree_js = {"doctype" : "public/js/doctype_tree.js"}
# doctype_calendar_js = {"doctype" : "public/js/doctype_calendar.js"}

# Svg Icons
# ------------------
# include app icons in desk
# app_include_icons = "slfl_erp_self_development/public/icons.svg"

# Home Pages
# ----------

# application home page (will override Website Settings)
# home_page = "login"

# website user home page (by Role)
# role_home_page = {
# 	"Role": "home_page"
# }

# Generators
# ----------

# automatically create page for each record of this doctype
# website_generators = ["Web Page"]

# Jinja
# ----------

# add methods and filters to jinja environment
# jinja = {
# 	"methods": "slfl_erp_self_development.utils.jinja_methods",
# 	"filters": "slfl_erp_self_development.utils.jinja_filters"
# }

# Installation
# ------------

before_install = "slfl_erp_self_development.install.before_install"
# after_install = "slfl_erp_self_development.install.after_install"

# Uninstallation
# ------------

# before_uninstall = "slfl_erp_self_development.uninstall.before_uninstall"
# after_uninstall = "slfl_erp_self_development.uninstall.after_uninstall"

# Integration Setup
# ------------------
# To set up dependencies/integrations with other apps
# Name of the app being installed is passed as an argument

# before_app_install = "slfl_erp_self_development.utils.before_app_install"
# after_app_install = "slfl_erp_self_development.utils.after_app_install"

# Integration Cleanup
# -------------------
# To clean up dependencies/integrations with other apps
# Name of the app being uninstalled is passed as an argument

# before_app_uninstall = "slfl_erp_self_development.utils.before_app_uninstall"
# after_app_uninstall = "slfl_erp_self_development.utils.after_app_uninstall"

# Desk Notifications
# ------------------
# See frappe.core.notifications.get_notification_config

# notification_config = "slfl_erp_self_development.notifications.get_notification_config"

# Permissions
# -----------
# Permissions evaluated in scripted ways

# permission_query_conditions = {
# 	"Event": "frappe.desk.doctype.event.event.get_permission_query_conditions",
# }
#
# has_permission = {
# 	"Event": "frappe.desk.doctype.event.event.has_permission",
# }

# DocType Class
# ---------------
# Override standard doctype classes

# override_doctype_class = {
# 	"ToDo": "custom_app.overrides.CustomToDo"
# }

# Document Events
# ---------------
# Hook on document methods and events

# E-Voucher (doctype from slcpl_erpnext_app): in-app Notification Log alerts when its workflow state
# changes. Only adds notifications; never blocks the save (failures are logged and swallowed).
doc_events = {
	"E-Voucher": {
		"on_change": "slfl_erp_self_development.slfl_erp_self_development.e_voucher_notifications.notify_on_workflow_change",
		# Self-approval only for holders of 13D-Evoucher Self Approve (Desk form, wizard, mobile).
		"validate": "slfl_erp_self_development.slfl_erp_self_development.e_voucher_rules.validate_self_approval",
	},
}

# doc_events = {
# 	"*": {
# 		"on_update": "method",
# 		"on_cancel": "method",
# 		"on_trash": "method"
# 	}
# }

# Scheduled Tasks
# ---------------

scheduler_events = {
	"daily": [
		# Process Improvement Project: keep Days Left counting down on open projects
		"slfl_erp_self_development.slfl_erp_self_development.doctype.process_improvement_project.process_improvement_project.refresh_days_left",
	],
}

# scheduler_events = {
# 	"all": [
# 		"slfl_erp_self_development.tasks.all"
# 	],
# 	"daily": [
# 		"slfl_erp_self_development.tasks.daily"
# 	],
# 	"hourly": [
# 		"slfl_erp_self_development.tasks.hourly"
# 	],
# 	"weekly": [
# 		"slfl_erp_self_development.tasks.weekly"
# 	],
# 	"monthly": [
# 		"slfl_erp_self_development.tasks.monthly"
# 	],
# }

# Testing
# -------

# before_tests = "slfl_erp_self_development.install.before_tests"

# Overriding Methods
# ------------------------------
#
# override_whitelisted_methods = {
# 	"frappe.desk.doctype.event.event.get_events": "slfl_erp_self_development.event.get_events"
# }
#
# each overriding function accepts a `data` argument;
# generated from the base implementation of the doctype dashboard,
# along with any modifications made in other Frappe apps
# override_doctype_dashboards = {
# 	"Task": "slfl_erp_self_development.task.get_dashboard_data"
# }

# exempt linked doctypes from being automatically cancelled
#
# auto_cancel_exempted_doctypes = ["Auto Repeat"]

# Ignore links to specified DocTypes when deleting documents
# -----------------------------------------------------------

# ignore_links_on_delete = ["Communication", "ToDo"]

# Request Events
# ----------------
# before_request = ["slfl_erp_self_development.utils.before_request"]
# after_request = ["slfl_erp_self_development.utils.after_request"]

# Job Events
# ----------
# before_job = ["slfl_erp_self_development.utils.before_job"]
# after_job = ["slfl_erp_self_development.utils.after_job"]

# User Data Protection
# --------------------

# user_data_fields = [
# 	{
# 		"doctype": "{doctype_1}",
# 		"filter_by": "{filter_by}",
# 		"redact_fields": ["{field_1}", "{field_2}"],
# 		"partial": 1,
# 	},
# 	{
# 		"doctype": "{doctype_2}",
# 		"filter_by": "{filter_by}",
# 		"partial": 1,
# 	},
# 	{
# 		"doctype": "{doctype_3}",
# 		"strict": False,
# 	},
# 	{
# 		"doctype": "{doctype_4}"
# 	}
# ]

# Authentication and authorization
# --------------------------------

# auth_hooks = [
# 	"slfl_erp_self_development.auth.validate"
# ]

# Automatically update python controller files with type annotations for this app.
# export_python_type_annotations = True

# default_log_clearing_doctypes = {
# 	"Logging DocType Name": 30  # days to retain logs
# }

# Translation
# ------------
# List of apps whose translatable strings should be excluded from this app's translations.
# ignore_translatable_strings_from = []
