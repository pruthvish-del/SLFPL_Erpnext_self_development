/**
 * E-Voucher Creation Wizard
 * Frappe Page: e-voucher-wizard
 *
 * Implements the 5-step flow from the design doc:
 *   0 Company & Branch  1 Expense Type  2 Claimant  3 Allocation  4 Expenses  5 Approver & Review
 *
 * Server API lives in ./api.py (module slfl_erp_self_development.slfl_erp_self_development.page.e_voucher_wizard.api)
 */

const EVW_API = "slfl_erp_self_development.slfl_erp_self_development.page.e_voucher_wizard.api";
const EVW_ADDRESS_QUERY =
  "slcpl_erpnext_app.slcpl_erpnext_app.doctype.e_voucher.e_voucher.address_query";

const EVW_STEP_LABELS = [
  "Company & Branch",
  "Expense Type",
  "Claimant",
  "Allocation",
  "Expenses",
  "Approver & Review",
];

const EVW_TYPE_COPY = {
  "Operational Reimbursable": {
    desc: __(
      "Job-related spend that gets billed onward to the customer. Needs a Project. Items must be Operational + reimbursable.",
    ),
  },
  "Operational Non-Reimbursable": {
    desc: __(
      "Job-related spend the company absorbs. Needs a Project. Items must be Operational + non-reimbursable.",
    ),
  },
  Administrative: {
    desc: __(
      "Office/overhead spend not tied to a job. Needs an Administrative Log. Items must be Administrative.",
    ),
  },
};

frappe.pages["e-voucher-wizard"].on_page_load = function (wrapper) {
  const page = frappe.ui.make_app_page({
    parent: wrapper,
    title: __("E-Voucher Wizard"),
    single_column: true,
  });

  new EVoucherWizard(page, wrapper);
};

class EVoucherWizard {
  constructor(page, wrapper) {
    this.page = page;
    this.wrapper = $(wrapper);
    this.request_id = frappe.utils.get_random(16);
    this.saving = false;

    this.mode = "create";
    this.review_voucher = null;
    this.review_loading = false;
    this.review_submitting = false;

    const url_params = new URLSearchParams(window.location.search);

    if (url_params.get("mode") === "review" && url_params.get("voucher")) {
      this.mode = "review";
      this.review_voucher = url_params.get("voucher");
    }
    this.state = {
      order_type: null,
      employee: null,
      employee_address: null,
      actual_supplier_involved: 0,
      actual_supplier: null,
      actual_supplier_address: null,
      project: null,
      admin_log: null,
      transport_approval: null,
      freight_approval: null,
      approver: null,
      rows: [],
    };

    this.step = 0;
    this.max_step_reached = 0;
    this.bootstrap = null;

    this.$body = $(`<div class="evw-wrapper">
			<div class="evw-context-bar"></div>
			<div class="evw-step-tracker"></div>
			<div class="evw-step-body"></div>
		</div>`).appendTo(this.page.body);

    this.$footer = $(`<div class="evw-footer-bar">
			<button class="btn btn-default btn-sm evw-btn-back">${__("Back")}</button>
			<button class="btn btn-primary btn-sm evw-btn-next">${__("Next")}</button>
		</div>`).insertBefore(this.$body.find(".evw-step-body"));

    this.$footer.find(".evw-btn-back").on("click", () => this.go_back());
    this.$footer.find(".evw-btn-next").on("click", () => this.go_next());

    this.guard_unload();
    this.load_bootstrap();
  }

  guard_unload() {
    window.addEventListener("beforeunload", (e) => {
      if (this.has_data()) {
        e.preventDefault();
        e.returnValue = "";
      }
    });
  }

  has_data() {
    return !!(
      this.state.order_type ||
      this.state.employee ||
      this.state.rows.length
    );
  }

  // ------------------------------------------------------------------
  // Bootstrap / Company & Branch (step 0)
  // ------------------------------------------------------------------

  load_bootstrap() {
    frappe.call({
      method: `${EVW_API}.get_bootstrap`,
      freeze: true,
      callback: (r) => {
        this.bootstrap = r.message || {};

        if (this.mode === "review") {
          this.load_review_voucher();
          return;
        }

        this.render();
      },
      error: () => {
        this.$body.html(`
                <div class="alert alert-danger">
                    ${__("Unable to load wizard configuration.")}
                </div>
            `);
      },
    });
  }

  load_review_voucher() {
    this.review_loading = true;

    // Ask first, without raising, so a non-approver gets a clear message and lands on the
    // normal form instead of a broken wizard.
    frappe.call({
      method: `${EVW_API}.can_review_e_voucher`,
      args: { voucher: this.review_voucher },
      freeze: true,
      silent: true,
      callback: (r) => {
        const res = r.message || {};
        if (!res.allowed) {
          this.review_loading = false;
          this.leave_review(
            res.message || __("You cannot review this E-Voucher."),
          );
          return;
        }
        this.fetch_review_voucher();
      },
      error: () => {
        this.review_loading = false;
        this.leave_review(__("Unable to load this E-Voucher for review."));
      },
    });
  }

  leave_review(message) {
    const name = this.review_voucher;
    const form_url = `/app/e-voucher/${encodeURIComponent(name)}`;
    let left = false;
    const go = () => {
      if (left) return;
      left = true;
      try {
        // tells the form not to bounce us straight back here
        sessionStorage.setItem(`evw_review_redirect:${name}`, String(Date.now()));
      } catch (e) {}
      window.location.replace(form_url);
    };

    const dialog = frappe.msgprint({
      title: __("Review not available"),
      message,
      indicator: "orange",
    });
    if (dialog && dialog.$wrapper) {
      dialog.onhide = go;
    } else {
      go();
    }
  }

  fetch_review_voucher() {
    frappe.call({
      method: `${EVW_API}.get_e_voucher_for_review`,
      args: {
        voucher: this.review_voucher,
      },
      freeze: true,
      silent: true,
      callback: (r) => {
        this.review_loading = false;

        const voucher = r.message;

        if (!voucher) {
          frappe.throw(__("Unable to load E-Voucher for review."));
          return;
        }

        this.review_voucher_data = voucher;

        this.state.order_type = voucher.order_type;
        this.state.employee = voucher.employee;
        this.state.employee_address = voucher.employee_address;
        this.state.actual_supplier_involved =
          voucher.actual_supplier_involved || 0;
        this.state.actual_supplier = voucher.actual_supplier;
        this.state.actual_supplier_address = voucher.actual_supplier_address;
        this.state.project = voucher.project;
        this.state.admin_log = voucher.admin_log;
        this.state.transport_approval = voucher.transport_approval;
        this.state.freight_approval = voucher.freight_approval;
        this.state.approver = voucher.approver;
        this.state.rows = voucher.expense_details || [];

        this.step = 5;
        this.max_step_reached = 5;

        this.render();
      },
      error: () => {
        this.review_loading = false;
        this.leave_review(__("Unable to load this E-Voucher for review."));
      },
    });
  }

  render() {
    // Safety net: if anything ever re-enters render() synchronously while
    // a render is already in progress (the exact shape of the earlier
    // infinite-loop bug), stop instead of hanging the tab. Legitimate
    // state-driven re-renders always happen from an event callback that
    // runs *after* the current render() call has returned, so this never
    // blocks normal use.
    if (this._rendering) {
      console.warn(
        "EVoucherWizard: re-entrant render() call blocked — check field onchange bindings.",
      );
      return;
    }
    this._rendering = true;
    try {
      this.render_context_bar();
      this.render_step_tracker();
      this.render_step_body();
      this.render_footer();
    } finally {
      this._rendering = false;
    }
  }

  render_context_bar() {
    const b = this.bootstrap || {};
    const chips = [
      [__("Branch"), b.branch_label || b.branch || "—"],
      [__("Company"), b.company || "—"],
      [__("Date"), b.today || "—"],
    ];
    if (this.state.order_type) chips.push([__("Type"), this.state.order_type]);

    this.$body
      .find(".evw-context-bar")
      .html(
        chips
          .map(
            ([label, value]) =>
              `<span class="evw-chip">${label}: <strong>${frappe.utils.escape_html(value)}</strong></span>`,
          )
          .join(""),
      );
  }

  render_step_tracker() {
    const $tracker = this.$body.find(".evw-step-tracker").empty();
    EVW_STEP_LABELS.forEach((label, i) => {
      const cls =
        i === this.step
          ? "evw-step-active"
          : i < this.step
            ? "evw-step-complete"
            : "";
      const $step = $(`<div class="evw-step ${cls}">
				<div class="evw-step-circle">${i < this.step ? "&#10003;" : i}</div>
				<div class="evw-step-label">${label}</div>
			</div>`);
      if (i < this.step) {
        $step.on("click", () => this.goto_step(i));
      }
      $tracker.append($step);
      if (i < EVW_STEP_LABELS.length - 1) {
        $tracker.append(`<div class="evw-step-connector"></div>`);
      }
    });
  }

  goto_step(i) {
    if (i >= 0 && i < EVW_STEP_LABELS.length && i <= this.max_step_reached) {
      this.step = i;
      this.render();
    }
  }

  callout(text, type = "info") {
    return `<div class="evw-callout evw-callout-${type}">
			<span class="evw-guide-icon"></span><span>${text}</span>
		</div>`;
  }

  render_step_body() {
    const $b = this.$body.find(".evw-step-body").empty();

    if (this.mode === "review" && this.step < 5) {
      this.render_review_readonly_step($b);
      return;
    }

    const renderers = [
      () => this.render_preflight($b),
      () => this.render_type_step($b),
      () => this.render_claimant_step($b),
      () => this.render_allocation_step($b),
      () => this.render_expenses_step($b),
      () => this.render_review_step($b),
    ];

    renderers[this.step]();
  }

  render_review_readonly_step($b) {
    const s = this.state;
    const voucher = this.review_voucher_data || {};

    const value = (label, val) => `
        <div style="margin-bottom:12px;">
            <div class="text-muted" style="font-size:12px;">
                ${label}
            </div>
            <div style="font-weight:500;">
                ${frappe.utils.escape_html(val || "-")}
            </div>
        </div>
    `;

    if (this.step === 0) {
      $b.append(`
            <div class="evw-review-readonly">
                <h4>${__("Company & Branch")}</h4>
                ${value(__("Voucher"), voucher.name)}
                ${value(__("Workflow State"), voucher.workflow_state)}
            </div>
        `);
      return;
    }

    if (this.step === 1) {
      $b.append(`
            <div class="evw-review-readonly">
                <h4>${__("Expense Type")}</h4>
                ${value(__("Type"), s.order_type)}
            </div>
        `);
      return;
    }

    if (this.step === 2) {
      $b.append(`
            <div class="evw-review-readonly">
                <h4>${__("Claimant")}</h4>
                ${value(__("Employee"), s.employee)}
                ${value(__("Employee Address"), s.employee_address)}

                ${
                  s.actual_supplier_involved
                    ? `
                            ${value(__("Actual Supplier"), s.actual_supplier)}
                            ${value(__("Actual Supplier Address"), s.actual_supplier_address)}
                        `
                    : ""
                }
            </div>
        `);
      return;
    }

    if (this.step === 3) {
      $b.append(`
            <div class="evw-review-readonly">
                <h4>${__("Allocation")}</h4>

                ${
                  s.order_type === "Administrative"
                    ? value(__("Admin Log"), s.admin_log)
                    : value(__("Project"), s.project)
                }

                ${value(__("Transport Approval"), s.transport_approval)}
                ${value(__("Freight Approval"), s.freight_approval)}
            </div>
        `);
      return;
    }

    if (this.step === 4) {
      const rows = s.rows || [];

      const rows_html = rows.length
        ? rows
            .map(
              (row) => `
                <tr>
                    <td>${frappe.utils.escape_html(row.expense_date || "-")}</td>
                    <td>${frappe.utils.escape_html(row.item_code || "-")}</td>
                    <td class="text-right">
                        ${format_currency(flt(row.amount), "INR")}
                    </td>
                </tr>
            `,
            )
            .join("")
        : `
                <tr>
                    <td colspan="3" class="text-muted text-center">
                        ${__("No expense rows")}
                    </td>
                </tr>
            `;

      $b.append(`
            <div class="evw-review-readonly">
                <h4>${__("Expenses")}</h4>

                <table class="table table-bordered">
                    <thead>
                        <tr>
                            <th>${__("Date")}</th>
                            <th>${__("Item")}</th>
                            <th class="text-right">${__("Amount")}</th>
                        </tr>
                    </thead>

                    <tbody>
                        ${rows_html}
                    </tbody>
                </table>
            </div>
        `);
    }
  }
  // Rebuilds the step body AND re-checks the Next-button gate. Any handler
  // that mutates row/field data (grid edits, item selection, attachments)
  // must use this instead of calling render_step_body() alone — otherwise
  // a row can visibly show "Complete" while Next stays stuck disabled,
  // because render_footer() (which recomputes the gate) never re-ran.
  refresh_step() {
    this.render_step_body();
    this.render_footer();
  }

  render_footer() {
    const $back = this.$footer.find(".evw-btn-back");
    const $next = this.$footer.find(".evw-btn-next");

    $back.toggle(this.step > 0 && this.step < EVW_STEP_LABELS.length);

    if (this.step >= EVW_STEP_LABELS.length - 1 || this.success_shown) {
      $next.hide();
      return;
    }
    $next.show();

    const gate = this.check_gate(this.step);
    $next.prop("disabled", !gate.ok);
    $next.attr("title", gate.ok ? "" : gate.reason || "");
  }

  go_back() {
    if (this.step > 0) {
      this.step -= 1;
      this.render();
    }
  }

  go_next() {
    // Approver & Review is the final step.
    // Never allow navigation beyond Step 5.
    if (this.step >= EVW_STEP_LABELS.length - 1) {
      return;
    }

    const gate = this.check_gate(this.step);
    if (!gate.ok) return;

    this.step += 1;
    this.max_step_reached = Math.max(this.max_step_reached, this.step);

    this.render();
  }

  check_gate(step) {
    if (this.mode === "review") {
      return { ok: true };
    }
    const s = this.state;
    if (step === 0) {
      const missing = (this.bootstrap || {}).missing_defaults || [];
      if (missing.length)
        return {
          ok: false,
          reason: __("Branch/Company session default missing"),
        };
      if (this.bootstrap && this.bootstrap.can_create === false) {
        return {
          ok: false,
          reason: __("You do not have permission to create an E-Voucher"),
        };
      }
      return { ok: true };
    }
    if (step === 1) {
      return s.order_type
        ? { ok: true }
        : { ok: false, reason: __("Select an expense type") };
    }
    if (step === 2) {
      if (!s.employee) return { ok: false, reason: __("Select the employee") };
      if (s.actual_supplier_involved && !s.actual_supplier) {
        return { ok: false, reason: __("Select the actual supplier") };
      }
      return { ok: true };
    }
    if (step === 3) {
      if (s.order_type === "Administrative") {
        return s.admin_log
          ? { ok: true }
          : { ok: false, reason: __("Select an Administrative Log") };
      }
      if (s.order_type && s.order_type.includes("Operational")) {
        return s.project
          ? { ok: true }
          : { ok: false, reason: __("Select a Project") };
      }
      return { ok: true };
    }
    if (step === 4) {
      if (!s.rows.length)
        return { ok: false, reason: __("Add at least one expense row") };
      const bad = s.rows.find((row) => !this.row_is_complete(row));
      if (bad)
        return { ok: false, reason: __("Some rows still need information") };
      return { ok: true };
    }
    return { ok: true };
  }

  // ------------------------------------------------------------------
  // Step 0 — Company & Branch
  // ------------------------------------------------------------------

  render_preflight($b) {
    const b = this.bootstrap;
    if (!b) {
      $b.html(`<div class="evw-empty-state">${__("Loading...")}</div>`);
      return;
    }

    if (b.missing_defaults && b.missing_defaults.length) {
      $b.html(`
				<div class="evw-empty-state">
					<p>${__("Your session has no default {0} set.", [b.missing_defaults.join(" / ")])}</p>
					<a class="btn btn-primary btn-sm" href="/app/session-default-settings">${__("Go to Session Default Settings")}</a>
				</div>
			`);
      return;
    }

    if (b.can_create === false) {
      $b.html(
        `<div class="evw-empty-state">${__("You do not have permission to create an E-Voucher. Please contact your administrator.")}</div>`,
      );
      return;
    }

    $b.html(
      this.callout(
        __(
          "Branch and Company are picked up from your session and cannot be changed here.",
        ),
      ),
    );

    if (b.branch_abbr_missing) {
      $b.append(
        this.callout(
          __(
            "Branch.abbr is not set up on this site — the E-Voucher naming series ({branch_code}) may not render correctly. Ask your administrator to add it.",
          ),
          "warning",
        ),
      );
    }
  }

  // ------------------------------------------------------------------
  // Step 1 — Expense Type
  // ------------------------------------------------------------------

  render_type_step($b) {
    const types = (this.bootstrap && this.bootstrap.purchase_types) || [];
    $b.append(
      this.callout(
        __(
          "Choose the expense type first — it decides everything else in this form.",
        ),
      ),
    );

    const $cards = $(`<div class="evw-type-cards"></div>`).appendTo($b);
    types.forEach((type) => {
      const copy = EVW_TYPE_COPY[type] || { desc: __("") };
      const selected = this.state.order_type === type ? "evw-selected" : "";
      const $card =
        $(`<div class="evw-type-card ${selected}" tabindex="0" role="radio">
				<div class="evw-type-card-title">${frappe.utils.escape_html(type)}</div>
				<div class="evw-type-card-desc">${copy.desc}</div>
			</div>`).appendTo($cards);

      $card.on("click", () => this.select_type(type));
      $card.on("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") this.select_type(type);
      });
    });
  }

  select_type(type) {
    if (type === this.state.order_type) return;

    const has_rows = this.state.rows.length > 0;
    const apply = () => {
      this.state.order_type = type;
      if (has_rows) {
        this.state.rows = [];
        this.state.project = null;
        this.state.admin_log = null;
        this.state.transport_approval = null;
        this.state.freight_approval = null;
      }
      this.render();
    };

    if (has_rows) {
      frappe.confirm(
        __(
          "Changing the type will remove your {0} expense rows, because each type uses different Items. Continue?",
          [this.state.rows.length],
        ),
        apply,
      );
    } else {
      apply();
    }
  }

  // ------------------------------------------------------------------
  // Step 2 — Claimant
  // ------------------------------------------------------------------

  render_claimant_step($b) {
    const s = this.state;
    const $row = $(`<div class="row"></div>`).appendTo($b);
    const $left = $(`<div class="col-sm-6"></div>`).appendTo($row);
    const $right = $(`<div class="col-sm-6"></div>`).appendTo($row);

    this.make_link_field($left, {
      label: __("Employee"),
      fieldtype: "Link",
      options: "Supplier",
      value: s.employee,
      get_query: () => ({
        filters: {
          supplier_group: "Employee",
          custom_active_for_transaction: 1,
        },
      }),
      onchange: (v) => {
        s.employee = v;
        s.employee_address = null;
        this.render();
        this.autofill_address(v, "employee", "employee_address");
      },
    });

    if (s.employee) {
      this.make_link_field($left, {
        label: __("Employee Address"),
        fieldtype: "Link",
        options: "Address",
        value: s.employee_address,
        get_query: () => ({
          query: EVW_ADDRESS_QUERY,
          filters: { employee: s.employee, is_employee: 1 },
        }),
        onchange: (v) => {
          s.employee_address = v;
          this.render();
        },
      });
      if (s.employee_address) {
        this.render_address_preview($left, s.employee_address);
      } else {
        $left.append(
          `<div class="text-muted" style="font-size:12px;margin-top:4px;">${__("No active address? Employee address is optional here but recommended.")}</div>`,
        );
      }
    }

    this.make_check_field($right, {
      label: __("Third-party supplier involved"),
      value: s.actual_supplier_involved,
      onchange: (v) => {
        s.actual_supplier_involved = v ? 1 : 0;
        if (!v) {
          s.actual_supplier = null;
          s.actual_supplier_address = null;
        }
        this.render();
      },
    });

    if (s.actual_supplier_involved) {
      $right.append(
        this.callout(
          __(
            "Ensure the Actual Supplier and its Address are created and approved in ERPNext.",
          ),
        ),
      );
      this.make_link_field($right, {
        label: __("Actual Supplier"),
        fieldtype: "Link",
        options: "Supplier",
        value: s.actual_supplier,
        get_query: () => ({ filters: { custom_active_for_transaction: 1 } }),
        onchange: (v) => {
          s.actual_supplier = v;
          s.actual_supplier_address = null;
          this.render();
          this.autofill_address(v, "actual_supplier", "actual_supplier_address");
        },
      });
      if (s.actual_supplier) {
        this.make_link_field($right, {
          label: __("Actual Supplier Address"),
          fieldtype: "Link",
          options: "Address",
          value: s.actual_supplier_address,
          get_query: () => ({
            query: EVW_ADDRESS_QUERY,
            filters: { supplier: s.actual_supplier },
          }),
          onchange: (v) => {
            s.actual_supplier_address = v;
            this.render();
          },
        });
        if (s.actual_supplier_address)
          this.render_address_preview($right, s.actual_supplier_address);
      }
    } else {
      $right.append(
        `<div class="text-muted" style="font-size:12px;">${__("The system will pay the employee directly.")}</div>`,
      );
    }
  }

  // Fill the address when the supplier has exactly one (the user can still change it).
  // Skipped if the supplier changed or an address was picked while the call ran.
  async autofill_address(supplier, supplier_field, address_field) {
    if (!supplier) return;
    const s = this.state;
    try {
      const r = await frappe.call({
        method: "slfl_erp_self_development.slfl_erp_self_development.page.e_voucher_wizard.api.get_only_address",
        args: { supplier },
      });
      if (r.message && s[supplier_field] === supplier && !s[address_field]) {
        s[address_field] = r.message;
        this.render();
      }
    } catch (e) {
      // Auto-fill is a convenience; the user can still pick the address.
    }
  }

  render_address_preview($el, address) {
    const $preview = $(
      `<div class="evw-address-preview">${__("Loading address...")}</div>`,
    ).appendTo($el);
    frappe.call({
      method: `${EVW_API}.get_address_preview`,
      args: { address },
      callback: (r) => $preview.html(r.message || __("No address on file")),
      error: () =>
        $preview.html(
          `<span class="text-muted">${__("Could not load this address.")}</span>`,
        ),
    });
  }

  // ------------------------------------------------------------------
  // Step 3 — Allocation
  // ------------------------------------------------------------------

  render_allocation_step($b) {
    const s = this.state;
    const branch = (this.bootstrap || {}).branch;


    if (s.order_type === "Administrative") {
      this.make_link_field($b, {
        label: __("Administrative Log"),
        fieldtype: "Link",
        options: "Administrative Log",
        value: s.admin_log,
        get_query: () => ({
          filters: { branch, custom_active_for_transaction: 1 },
        }),
        onchange: (v) => {
          s.admin_log = v;
          this.cascade_to_rows("admin_log", v);
          this.render();
        },
      });
      if (s.admin_log)
        this.render_allocation_detail($b, "Administrative Log", s.admin_log);
      return;
    }

    this.make_link_field($b, {
      label: __("Project"),
      fieldtype: "Link",
      options: "Project",
      value: s.project,
      get_query: () => ({
        filters: { branch, custom_is_active_for_transaction: 1 },
      }),
      onchange: (v) => {
        s.project = v;
        this.cascade_to_rows("project", v);
        this.render();
      },
    });
    if (s.project) this.render_allocation_detail($b, "Project", s.project);

    const $optional = $(
      `<details style="margin-top:12px;"><summary style="cursor:pointer;">${__("Optional approvals")}</summary></details>`,
    ).appendTo($b);

    this.make_link_field($optional, {
      label: __("Transport Approval"),
      fieldtype: "Link",
      options: "Transport Approval",
      value: s.transport_approval,
      get_query: () => ({
        filters: { branch, custom_active_for_transaction: 1 },
      }),
      onchange: (v) => {
        s.transport_approval = v;
        this.cascade_to_rows("transport_approval", v);
      },
    });
    this.make_link_field($optional, {
      label: __("Freight Approval"),
      fieldtype: "Link",
      options: "Freight Approval",
      value: s.freight_approval,
      get_query: () => ({
        filters: { branch, custom_active_for_transaction: 1 },
      }),
      onchange: (v) => {
        s.freight_approval = v;
        this.cascade_to_rows("freight_approval", v);
      },
    });
  }

  render_allocation_detail($el, doctype, name) {
    const $card = $(
      `<dl class="evw-detail-card">${__("Loading...")}</dl>`,
    ).appendTo($el);
    frappe.call({
      method: `${EVW_API}.get_allocation_preview`,
      args: { doctype, name },
      callback: (r) => {
        const details = r.message || [];
        $card.empty();
        if (!details.length) {
          $card.html(
            `<div class="text-muted">${__("No extra details found for this record.")}</div>`,
          );
          return;
        }
        details.forEach(({ label, value }) => {
          $card.append(
            `<dt>${frappe.utils.escape_html(label)}</dt><dd>${frappe.utils.escape_html(value ?? "")}</dd>`,
          );
        });
      },
      error: () => {
        $card.html(
          `<div class="text-muted">${__("Could not load details for this record.")}</div>`,
        );
      },
    });
  }

  cascade_to_rows(fieldname, value) {
    if (!this.state.rows.length) return;
    this.state.rows.forEach((row) => (row[fieldname] = value));
    frappe.show_alert({
      message: __("Applied to all existing rows"),
      indicator: "blue",
    });
  }

  // ------------------------------------------------------------------
  // Step 4 — Expenses grid
  // ------------------------------------------------------------------

  row_is_complete(row) {
    if (!row.expense_date || !row.item_code || !flt(row.amount)) return false;
    if (this.state.order_type === "Administrative" && !row.admin_log)
      return false;
    if (
      this.state.order_type &&
      this.state.order_type.includes("Operational") &&
      !row.project
    )
      return false;
    if (row._needs_dates && !(row.from_date && row.to_date)) return false;
    if (row._needs_location && !(row.from_location && row.to_location))
      return false;
    if (!row.uom) return false;
    return true;
  }

  render_expenses_step($b) {
    const s = this.state;

    if (!s.rows.length) {
      const $empty = $(`<div class="evw-empty-state">
				<p>${__("An expense row is one item, its amount, and (if needed) a receipt.")}</p>
				<button class="btn btn-primary btn-sm evw-add-row">${__("Add expense")}</button>
			</div>`).appendTo($b);
      $empty.find(".evw-add-row").on("click", () => this.add_row());
      return;
    }

    // Persist selection across re-renders (refresh_step() rebuilds the
    // whole tbody on every field edit). Track by row object, not index,
    // since indices shift when rows are added/removed.
    this.selected_rows = this.selected_rows || new Set();
    this.selected_rows.forEach((row) => {
      if (!s.rows.includes(row)) this.selected_rows.delete(row);
    });

    const $table =
      $(`<table class="table table-bordered" style="margin-bottom:8px;">
			<thead><tr>
				<th style="width:32px;"></th>
				<th>${__("Date")}</th><th>${__("Item")}</th><th>${__("Amount")}</th><th>${__("Receipt")}</th><th>${__("Status")}</th>
			</tr></thead>
			<tbody></tbody>
		</table>`).appendTo($b);
    const $tbody = $table.find("tbody");

    s.rows.forEach((row) => {
      const complete = this.row_is_complete(row);
      const checked = this.selected_rows.has(row);
      const $tr = $(`<tr>
				<td style="vertical-align:middle;text-align:center;"><input type="checkbox" class="evw-row-select" ${checked ? "checked" : ""}/></td>
				<td class="evw-cell-date" style="vertical-align:middle;"></td>
				<td class="evw-cell-item" style="vertical-align:middle;"></td>
				<td class="evw-cell-amount" style="vertical-align:middle;"></td>
				<td class="evw-cell-attach" style="vertical-align:middle;"></td>
				<td style="vertical-align:middle;"><span class="indicator-pill ${complete ? "green" : "orange"}"><span>${complete ? __("Complete") : __("Info needed")}</span></span></td>
			</tr>`).appendTo($tbody);

      $tr.find(".evw-row-select").on("change", (e) => {
        if (e.target.checked) this.selected_rows.add(row);
        else this.selected_rows.delete(row);
        this.render_delete_button();
      });

      this.make_inline_date(
        $tr.find(".evw-cell-date"),
        row.expense_date,
        (v) => {
          row.expense_date = v;
          this.refresh_step();
        },
      );

      this.make_inline_link(
        $tr.find(".evw-cell-item"),
        row.item_code,
        "Item",
        () => ({
          filters: {
            custom_applicable_for_evoucher: 1,
            ...(EVW_TYPE_MAP()[s.order_type] || {}),
          },
        }),
        (v) => this.on_item_selected(row, v, $b),
      );

      this.make_inline_currency(
        $tr.find(".evw-cell-amount"),
        row.amount,
        (v) => {
          row.amount = v;
          this.refresh_step();
        },
      );

      this.make_inline_attach($tr.find(".evw-cell-attach"), row, () =>
        this.refresh_step(),
      );

      if (!complete) {
        const $detail = this.render_row_detail_form($tbody, row, $b);
      }
    });

    const $toolbar = $(
      `<div style="display:flex;gap:8px;align-items:center;margin-top:8px;"></div>`,
    ).appendTo($b);
    $(
      `<button class="btn btn-default btn-sm evw-add-row">${__("Add row")}</button>`,
    )
      .appendTo($toolbar)
      .on("click", () => this.add_row());
    this.$delete_btn_container = $toolbar;
    this.render_delete_button();

    this.$total_bar =
      $(`<div style="display:flex;justify-content:space-between;align-items:center;padding:10px 4px;border-top:1px solid var(--border-color);">
			<span class="text-muted">${s.rows.length} ${__("row(s)")}</span>
			<strong class="evw-total-figure">${__("Total")}: ${format_currency(this.calc_total(), "INR")}</strong>
		</div>`).appendTo($b);
  }
  // Shows a red "Delete Row(s)" button only when at least one row checkbox
  // is selected; removes it otherwise. Called on every checkbox change and
  // once right after the toolbar is first built.
  render_delete_button() {
    if (!this.$delete_btn_container) return;
    this.$delete_btn_container.find(".evw-delete-rows").remove();
    const count = this.selected_rows ? this.selected_rows.size : 0;
    if (!count) return;
    $(
      `<button class="btn btn-danger btn-sm evw-delete-rows">${count > 1 ? __("Delete Rows") : __("Delete Row")} (${count})</button>`,
    )
      .appendTo(this.$delete_btn_container)
      .on("click", () => {
        this.state.rows = this.state.rows.filter(
          (row) => !this.selected_rows.has(row),
        );
        this.selected_rows.clear();
        this.refresh_step();
      });
  }

  render_row_detail_form($tbody, row, $b) {
    const needs = [];
    if (row._needs_dates) needs.push(__("From/To Date"));
    if (row._needs_location) needs.push(__("From/To Location"));
    if (this.state.order_type === "Administrative" && !row.admin_log)
      needs.push(__("Admin Log"));
    if (
      this.state.order_type &&
      this.state.order_type.includes("Operational") &&
      !row.project
    )
      needs.push(__("Project"));

    const $tr = $(`<tr><td colspan="6">
			<div class="evw-callout evw-callout-warning">${__("This row needs: {0}", [needs.join(", ") || __("more info")])}</div>
		</td></tr>`).appendTo($tbody);

    if (row._needs_dates) {
      const $wrap = $(`<div style="display:flex;gap:8px;"></div>`).appendTo(
        $tr.find("td"),
      );
      this.make_inline_date(
        $wrap,
        row.from_date,
        (v) => {
          row.from_date = v;
          this.refresh_step();
        },
        __("From Date"),
      );
      this.make_inline_date(
        $wrap,
        row.to_date,
        (v) => {
          row.to_date = v;
          this.refresh_step();
        },
        __("To Date"),
      );
    }
    if (row._needs_location) {
      const $wrap = $(
        `<div style="display:flex;gap:8px;margin-top:6px;"></div>`,
      ).appendTo($tr.find("td"));
      this.make_inline_text(
        $wrap,
        row.from_location,
        (v) => {
          row.from_location = v;
          this.refresh_step();
        },
        __("From Location"),
      );
      this.make_inline_text(
        $wrap,
        row.to_location,
        (v) => {
          row.to_location = v;
          this.refresh_step();
        },
        __("To Location"),
      );
    }
    return $tr;
  }

  add_row() {
    const s = this.state;
    const row = {
      expense_date: frappe.datetime.get_today(),
      item_code: null,
      item_name: null,
      uom: null,
      description: null,
      amount: 0,
      attachment: null,
      from_date: null,
      to_date: null,
      from_location: null,
      to_location: null,
      project: s.project || null,
      admin_log: s.admin_log || null,
      transport_approval: s.transport_approval || null,
      freight_approval: s.freight_approval || null,
      address: s.actual_supplier_address || s.employee_address || null,
      _needs_dates: 0,
      _needs_location: 0,
      _file_docname: null,
    };
    s.rows.push(row);
    this.refresh_step();
  }

  on_item_selected(row, item_code, $b) {
    row.item_code = item_code;
    if (!item_code) {
      this.refresh_step();
      return;
    }
    frappe.call({
      method: `${EVW_API}.get_item_evoucher_config`,
      args: { item_codes: [item_code] },
      callback: (r) => {
        const config = (r.message || {})[item_code] || {};
        row.item_name = config.item_name;
        row.uom = config.stock_uom;
        row.description = config.description;
        row._needs_dates = config.custom_from__to_date ? 1 : 0;
        row._needs_location = config.custom_from__to_location ? 1 : 0;
        this.refresh_step();
      },
      error: () => {
        frappe.show_alert({
          message: __(
            "Could not load item details — please try selecting the item again.",
          ),
          indicator: "red",
        });
        this.refresh_step();
      },
    });
  }

  calc_total() {
    return this.state.rows.reduce((sum, row) => sum + flt(row.amount), 0);
  }

  recalc_total() {
    if (this.$total_bar) {
      this.$total_bar
        .find(".evw-total-figure")
        .text(`${__("Total")} ${format_currency(this.calc_total(), "INR")}`);
    }
  }

  // ------------------------------------------------------------------
  // Step 5 — Approver & Review
  // ------------------------------------------------------------------

  render_review_step($b) {
    if (this.success_shown) {
      this.render_success($b);
      return;
    }

    const s = this.state;
    const total = this.calc_total();

    $b.append(`
        <div style="margin-bottom:16px;">
            <div class="evw-total-figure" style="font-size:28px;">
                ${format_currency(total, "INR")}
            </div>
            <div class="text-muted">
                ${s.rows.length} ${__("row(s)")}
            </div>
        </div>
    `);

    // Review Mode
    if (this.mode === "review") {
      this.render_review_approval_info($b);
      this.render_review_recap($b);
      this.render_review_attachments($b);

      const $actions = $(
        `<div style="margin-top:16px;display:flex;gap:8px;"></div>`,
      ).appendTo($b);

      const $rejectBtn = $(
        `<button class="btn btn-default evw-review-reject">
                ${__("Reject")}
            </button>`,
      ).appendTo($actions);

      const $approveBtn = $(
        `<button class="btn btn-primary evw-review-approve">
                ${__("Approve")}
            </button>`,
      ).appendTo($actions);

      $rejectBtn.on("click", () => {
        this.submit_review_decision("Reject");
      });

      $approveBtn.on("click", () => {
        this.submit_review_decision("Approve");
      });

      this.$reviewActions = $actions;

      this.$reviewErrorBlock = $(
        `<div class="evw-error-block" style="margin-top:12px;"></div>`,
      ).appendTo($b);

      return;
    }

    // Create Mode — the approver choice is its own highlighted section, above and
    // apart from the read-only recap, so it isn't mistaken for part of the summary.
    const $approverSection = $(`
        <div class="evw-approver-section">
            <div class="evw-approver-section-title">
                ${__("Select Approver")} <span class="text-danger">*</span>
            </div>
            <div class="evw-approver-section-help">
                ${__("Choose who will approve this E-Voucher. Only approvers whose limit covers {0} can be selected.", [format_currency(total, "INR")])}
            </div>
            <div class="evw-approver-block"></div>
        </div>
    `).appendTo($b);
    this.load_approvers($approverSection.find(".evw-approver-block"), total);

    $b.append(`
        <div class="evw-section-heading">${__("Review Details")}</div>
        <div class="evw-section-subheading">
            ${__("Check the details below, then send the E-Voucher for approval.")}
        </div>
    `);
    this.render_recap($b);

    const $actions = $(
      `<div style="margin-top:16px;display:flex;gap:8px;"></div>`,
    ).appendTo($b);

    const $sendBtn = $(
      `<button class="btn btn-primary evw-save-send">
            ${__("Send for Approval")}
        </button>`,
    ).appendTo($actions);

    $sendBtn.on("click", () => this.save("send"));

    this.$errorBlock = $(
      `<div class="evw-error-block" style="margin-top:12px;"></div>`,
    ).appendTo($b);
  }

  render_recap($b) {
    const s = this.state;

    const sections = [
      [
        __("Type"),
        () => `
        <div>
          ${frappe.utils.escape_html(s.order_type || "")}
        </div>
      `,
        1,
      ],
      [
        __("Claimant"),
        () => `
        <div>
          ${__("Employee")}: ${frappe.utils.escape_html(s.employee || "")}
        </div>

        ${
          s.actual_supplier_involved
            ? `<div>
                ${__("Actual Supplier")}: ${frappe.utils.escape_html(s.actual_supplier || "")}
              </div>`
            : ""
        }

        ${
          !s.employee_address
            ? this.callout(
                __(
                  "Employee address is not set; creating the Purchase Invoice may run into problems.",
                ),
                "warning",
              )
            : ""
        }
      `,
        2,
      ],
      [
        __("Allocation"),
        () =>
          s.order_type === "Administrative"
            ? `
            <div>
              ${__("Admin Log")}: ${frappe.utils.escape_html(s.admin_log || "")}
            </div>
          `
            : `
            <div>
              ${__("Project")}: ${frappe.utils.escape_html(s.project || "")}
            </div>
          `,
        3,
      ],
      [
        __("Expenses"),
        () => `
        <table class="table table-bordered">
          <thead>
            <tr>
              <th>${__("Date")}</th>
              <th>${__("Item")}</th>
              <th>${__("Amount")}</th>
            </tr>
          </thead>

          <tbody>
            ${
              s.rows.length
                ? s.rows
                    .map(
                      (r) => `
                        <tr>
                          <td>${frappe.utils.escape_html(r.expense_date || "")}</td>
                          <td>${frappe.utils.escape_html(r.item_code || "")}</td>
                          <td>
                            ${format_currency(flt(r.amount), "INR")}
                          </td>
                        </tr>
                      `,
                    )
                    .join("")
                : `
                    <tr>
                      <td colspan="3" class="text-muted text-center">
                        ${__("No expense rows")}
                      </td>
                    </tr>
                  `
            }
          </tbody>
        </table>
      `,
        4,
      ],
    ];

    sections.forEach(([label, render, stepIndex]) => {
      const $card = $(`
      <div class="evw-recap-card">
        <div class="evw-recap-card-header">
          <strong>${label}</strong>
          <a href="#" class="evw-edit-link">${__("Edit")}</a>
        </div>

        <div class="evw-recap-body"></div>
      </div>
    `).appendTo($b);

      $card.find(".evw-recap-body").html(render());

      $card.find(".evw-edit-link").on("click", (e) => {
        e.preventDefault();
        this.goto_step(stepIndex);
      });
    });
  }

  render_review_approval_info($b) {
    const voucher = this.review_voucher_data || {};
    const approver = voucher.approver_info || {};

    $b.append(`
        <div class="evw-review-approval-info" style="margin-bottom:16px;">
            <div class="card" style="padding:14px;">
                <div style="font-weight:600;margin-bottom:10px;">
                    ${__("Approval Information")}
                </div>

                <div style="margin-bottom:8px;">
                    <span class="text-muted">
                        ${__("Assigned Approver")}:
                    </span>
                    <strong>
                        ${frappe.utils.escape_html(
                          approver.approver_name || voucher.approver || "-",
                        )}
                    </strong>
                </div>

                <div>
                    <span class="text-muted">
                        ${__("Approval Limit")}:
                    </span>
                    <strong>
                        ${format_currency(approver.threshold_value || 0, "INR")}
                    </strong>
                </div>
            </div>
        </div>
    `);
  }

  render_review_attachments($b) {
    const attachments = (this.review_voucher_data || {}).attachments || [];

    const rows = attachments.length
      ? attachments
          .map(
            (file) => `
            <div style="padding:8px 0;border-bottom:1px solid #eee;">
                <a
                    href="${frappe.utils.escape_html(file.file_url || "#")}"
                    target="_blank"
                    rel="noopener noreferrer"
                >
                    ${frappe.utils.escape_html(file.file_name || file.name || "-")}
                </a>
            </div>
        `,
          )
          .join("")
      : `
            <div class="text-muted">
                ${__("No attachments")}
            </div>
        `;

    $b.append(`
        <div class="evw-recap-card" style="margin-top:12px;">
            <div class="evw-recap-card-header">
                <strong>${__("Attachments")}</strong>
            </div>

            <div class="evw-recap-body">
                ${rows}
            </div>
        </div>
    `);
  }

  submit_review_decision(decision) {
    if (this.review_submitting) {
      return;
    }

    this.review_submitting = true;

    if (this.$reviewActions) {
      this.$reviewActions.find("button").prop("disabled", true);
    }

    if (this.$reviewErrorBlock) {
      this.$reviewErrorBlock.empty();
    }

    frappe.call({
      method: `${EVW_API}.submit_review_decision`,
      args: {
        voucher: this.review_voucher,
        decision: decision,
        modified: this.review_voucher_data?.modified,
        request_id: this.request_id,
      },
      freeze: true,
      callback: (r) => {
        this.review_submitting = false;

        const result = r.message || {};
        this.last_result = result;

        // Decision has already been successfully processed.
        // Keep the Review step in the success state even if
        // the user goes back and comes to Review again.
        // this.success_shown = true;

        if (this.$reviewActions) {
          this.$reviewActions.hide();
        }

        this.render_success(this.$body.find(".evw-step-body").empty());
      },
      error: (err) => {
        this.review_submitting = false;

        if (this.$reviewActions) {
          this.$reviewActions.find("button").prop("disabled", false);
        }

        const message = err?.message || __("Unable to process this E-Voucher.");

        if (this.$reviewErrorBlock) {
          this.$reviewErrorBlock.html(`
                    <div class="alert alert-danger">
                        ${frappe.utils.escape_html(message)}
                    </div>
                `);
        }
      },
    });
  }

  load_approvers($el, total) {
    $el.html(
      `<div class="text-muted">${__("Loading eligible approvers...")}</div>`,
    );
    frappe.call({
      method: `${EVW_API}.get_eligible_approvers`,
      args: { branch: (this.bootstrap || {}).branch, total_amount: total },
      callback: (r) => {
        const approvers = r.message || [];
        $el.empty();

        // A choice made earlier may no longer be valid (total raised past its limit,
        // branch changed): drop it so the user must pick again.
        const kept = approvers.find((a) => a.name === this.state.approver);
        if (this.state.approver && !(kept && kept.eligible)) {
          this.state.approver = null;
        }
        $el
          .closest(".evw-approver-section")
          .toggleClass("is-selected", !!this.state.approver);

        if (!approvers.length) {
          $el.html(
            this.callout(
              __(
                "No E-Voucher Approver is configured for this branch. Please ask the accounts team to set one up.",
              ),
              "warning",
            ),
          );
          return;
        }
        if (!approvers.some((a) => a.eligible)) {
          const nearest = approvers
            .slice(0, 2)
            .map((a) => `${a.approver_name} (₹${a.threshold_value})`)
            .join(", ");
          $el.html(
            this.callout(
              __(
                "No approver's limit covers this total. Nearest limits: {0}. Consider splitting the claim.",
                [nearest],
              ),
              "warning",
            ),
          );
        }

        const $wrapper = $(
          `<div class="evw-approver-picker" style="position:relative;"></div>`,
        ).appendTo($el);

        const selected_approver = approvers.find(
          (a) => a.name === this.state.approver,
        );

        const selected_label = selected_approver
          ? selected_approver.approver_name || selected_approver.name
          : "";

        const $input = $(
          `<div
      class="form-control evw-approver-input"
      style="
        cursor:pointer;
        min-height:38px;
        display:flex;
        align-items:center;
        justify-content:space-between;
        background:#fff;
      "
  >
      <span class="evw-approver-value ${selected_label ? "" : "text-muted"}">
          ${
            selected_label
              ? frappe.utils.escape_html(selected_label)
              : __("Select Approver")
          }
      </span>
      <span class="text-muted">⌄</span>
  </div>`,
        ).appendTo($wrapper);

        const $dropdown = $(
          `<div
      class="evw-approver-dropdown"
      style="
        display:none;
        position:absolute;
        z-index:1000;
        left:0;
        right:0;
        top:42px;
        background:#fff;
        border:1px solid #d1d8dd;
        border-radius:8px;
        box-shadow:0 4px 12px rgba(0,0,0,.12);
        padding:8px;
      "
  ></div>`,
        ).appendTo($wrapper);

        const $list = $(
          `<div style="max-height:260px;overflow-y:auto;"></div>`,
        ).appendTo($dropdown);

        approvers.forEach((a) => {
          const selected = this.state.approver === a.name;
          const noLimitSet = !(flt(a.threshold_value) > 0);

          let badge_class;
          let status_text;

          if (a.eligible) {
            badge_class = "green";
            status_text = __("Eligible");
          } else if (noLimitSet) {
            badge_class = "gray";
            status_text = __("No approval limit set");
          } else {
            badge_class = "orange";
            status_text = __("Not eligible for this amount");
          }

          const $item = $(
            `<div
        class="evw-approver-option"
        style="
          padding:10px 8px;
          border-radius:8px;
          cursor:${a.eligible ? "pointer" : "not-allowed"};
          ${selected ? "background:#f5f7f9;" : ""}
          ${!a.eligible ? "opacity:.65;" : ""}
        "
    >
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;">
            <div>
                <div style="font-weight:600;">
                    ${frappe.utils.escape_html(a.approver_name || a.name)}
                </div>

                <div
                    class="text-muted"
                    style="font-size:12px;margin-top:2px;"
                >
                    ${frappe.utils.escape_html(a.name)}
                </div>
            </div>

            <span class="indicator-pill ${badge_class}">
                ${status_text}
            </span>
        </div>
    </div>`,
          ).appendTo($list);

          if (a.eligible) {
            $item.on("click", () => {
              this.state.approver = a.name;
              $wrapper.closest(".evw-approver-section").addClass("is-selected");

              $input
                .find(".evw-approver-value")
                .removeClass("text-muted")
                .text(a.approver_name || a.name);

              $dropdown.hide();
            });
          }
        });

        $(
          `<div
      class="text-muted"
      style="
        padding:10px 8px 4px;
        font-size:12px;
        border-top:1px solid #e5e7eb;
        margin-top:4px;
      "
  >
      ${__("Select an eligible approver")}
  </div>`,
        ).appendTo($dropdown);

        $input.on("click", (e) => {
          e.stopPropagation();

          $(".evw-approver-dropdown").not($dropdown).hide();

          $dropdown.toggle();
        });

        // Rebound on every render of this step, so drop the previous handler first.
        $(document).off("click.evwApprover").on("click.evwApprover", (e) => {
          if (!$(e.target).closest(".evw-approver-picker").length) {
            $dropdown.hide();
          }
        });
      },
      error: () => {
        $el.html(
          `<div class="text-muted">${__("Could not load approvers — please retry.")}</div>`,
        );
      },
    });
  }

  render_review_recap($b) {
    const s = this.state;
    const voucher = this.review_voucher_data || {};

    const section = (label, content) => `
    <div class="evw-recap-card">
      <div class="evw-recap-card-header">
        <strong>${label}</strong>
      </div>
      <div class="evw-recap-body">
        ${content}
      </div>
    </div>
  `;

    const value = (label, val) => `
    <div style="margin-bottom:10px;">
      <div class="text-muted" style="font-size:12px;margin-bottom:2px;">
        ${label}
      </div>
      <div style="font-weight:500;">
        ${
          val
            ? frappe.utils.escape_html(val)
            : `<span class="text-muted">${__("Not provided")}</span>`
        }
      </div>
    </div>
  `;

    // ------------------------------------------------------------
    // Type
    // ------------------------------------------------------------

    $b.append(section(__("Type"), value(__("Order Type"), s.order_type)));

    // ------------------------------------------------------------
    // Claimant
    // ------------------------------------------------------------

    const $claimant = $(
      section(
        __("Claimant"),
        `
        <div style="margin-bottom:10px;">
          <div class="text-muted" style="font-size:12px;margin-bottom:2px;">
            ${__("Employee")}
          </div>
          <div style="font-weight:500;">
            ${frappe.utils.escape_html(s.employee || __("Not provided"))}
          </div>
          <div
            class="evw-review-employee-name text-muted"
            style="font-size:12px;margin-top:2px;"
          >
            ${__("Loading employee details...")}
          </div>
        </div>

        <div style="margin-bottom:10px;">
          <div class="text-muted" style="font-size:12px;margin-bottom:4px;">
            ${__("Employee Address")}
          </div>

          <div class="evw-review-employee-address">
            ${
              s.employee_address
                ? `<span class="text-muted">${__("Loading address...")}</span>`
                : `<span class="text-muted">${__("Not provided")}</span>`
            }
          </div>
        </div>

        ${
          s.actual_supplier_involved
            ? `
              <div style="margin-bottom:10px;">
                <div class="text-muted" style="font-size:12px;margin-bottom:2px;">
                  ${__("Actual Supplier")}
                </div>
                <div style="font-weight:500;">
                  ${frappe.utils.escape_html(s.actual_supplier || __("Not provided"))}
                </div>
              </div>

              <div>
                <div class="text-muted" style="font-size:12px;margin-bottom:4px;">
                  ${__("Actual Supplier Address")}
                </div>
                <div class="evw-review-supplier-address">
                  ${
                    s.actual_supplier_address
                      ? `<span class="text-muted">${__("Loading address...")}</span>`
                      : `<span class="text-muted">${__("Not provided")}</span>`
                  }
                </div>
              </div>
            `
            : ""
        }
      `,
      ),
    ).appendTo($b);

    // Employee name: `employee` links to a Supplier, and the review payload carries its name.
    $claimant
      .find(".evw-review-employee-name")
      .html(
        voucher.employee_name
          ? frappe.utils.escape_html(voucher.employee_name)
          : `<span class="text-muted">${__("Name not available")}</span>`,
      );

    // Employee address
    if (s.employee_address) {
      frappe.call({
        method: `${EVW_API}.get_address_preview`,
        args: {
          address: s.employee_address,
        },
        callback: (r) => {
          $claimant
            .find(".evw-review-employee-address")
            .html(
              r.message ||
                `<span class="text-muted">${__("Address details not available")}</span>`,
            );
        },
        error: () => {
          $claimant
            .find(".evw-review-employee-address")
            .html(
              `<span class="text-muted">${__("Address details not available")}</span>`,
            );
        },
      });
    }

    // Actual supplier address
    if (s.actual_supplier_address) {
      frappe.call({
        method: `${EVW_API}.get_address_preview`,
        args: {
          address: s.actual_supplier_address,
        },
        callback: (r) => {
          $claimant
            .find(".evw-review-supplier-address")
            .html(
              r.message ||
                `<span class="text-muted">${__("Address details not available")}</span>`,
            );
        },
        error: () => {
          $claimant
            .find(".evw-review-supplier-address")
            .html(
              `<span class="text-muted">${__("Address details not available")}</span>`,
            );
        },
      });
    }

    // ------------------------------------------------------------
    // Allocation
    // ------------------------------------------------------------

    const allocation_name =
      s.order_type === "Administrative" ? s.admin_log : s.project;

    const allocation_doctype =
      s.order_type === "Administrative" ? "Administrative Log" : "Project";

    const allocation_label =
      s.order_type === "Administrative"
        ? __("Administrative Log")
        : __("Project");

    const $allocation = $(
      section(
        __("Allocation"),
        `
        <div style="margin-bottom:12px;">
          <div class="text-muted" style="font-size:12px;margin-bottom:2px;">
            ${allocation_label}
          </div>

          <div style="font-weight:600;">
            ${
              allocation_name
                ? frappe.utils.escape_html(allocation_name)
                : `<span class="text-muted">${__("Not provided")}</span>`
            }
          </div>
        </div>

        <div class="evw-review-allocation-details">
          ${
            allocation_name
              ? `<span class="text-muted">${__("Loading details...")}</span>`
              : `<span class="text-muted">${__("No allocation selected")}</span>`
          }
        </div>

        <div style="margin-top:14px;">
          <div
            style="
              display:flex;
              justify-content:space-between;
              align-items:center;
              margin-bottom:8px;
            "
          >
            <span class="text-muted">${__("Transport Approval")}</span>
            ${
              s.transport_approval
                ? `<strong>${frappe.utils.escape_html(s.transport_approval)}</strong>`
                : `<span class="text-muted">${__("Not provided")}</span>`
            }
          </div>

          <div
            style="
              display:flex;
              justify-content:space-between;
              align-items:center;
            "
          >
            <span class="text-muted">${__("Freight Approval")}</span>
            ${
              s.freight_approval
                ? `<strong>${frappe.utils.escape_html(s.freight_approval)}</strong>`
                : `<span class="text-muted">${__("Not provided")}</span>`
            }
          </div>
        </div>
      `,
      ),
    ).appendTo($b);

    // Project / Administrative Log details
    if (allocation_name) {
      frappe.call({
        method: `${EVW_API}.get_allocation_preview`,
        args: {
          doctype: allocation_doctype,
          name: allocation_name,
        },
        callback: (r) => {
          const details = r.message || [];

          const rows = details
            .map(({ label: key, value: val }) => {
              if (val === null || val === undefined || val === "") {
                return "";
              }

              return `
              <div
                style="
                  display:flex;
                  gap:16px;
                  padding:6px 0;
                  border-bottom:1px solid #f0f0f0;
                "
              >
                <div
                  class="text-muted"
                  style="width:35%;font-size:12px;"
                >
                  ${frappe.utils.escape_html(key)}
                </div>

                <div style="flex:1;">
                  ${frappe.utils.escape_html(String(val))}
                </div>
              </div>
            `;
            })
            .join("");

          $allocation
            .find(".evw-review-allocation-details")
            .html(
              rows ||
                `<span class="text-muted">${__("No additional details available")}</span>`,
            );
        },
        error: () => {
          $allocation
            .find(".evw-review-allocation-details")
            .html(
              `<span class="text-muted">${__("Could not load allocation details")}</span>`,
            );
        },
      });
    }

    // ------------------------------------------------------------
    // Expenses
    // ------------------------------------------------------------

    const rows_html = (s.rows || [])
      .map((r) => {
        const travel_period =
          r.from_date || r.to_date
            ? `
              <div>
                ${frappe.utils.escape_html(r.from_date || "")}
                <span class="text-muted"> → </span>
                ${frappe.utils.escape_html(r.to_date || "")}
              </div>
            `
            : `<span class="text-muted">${__("Not applicable")}</span>`;

        const route =
          r.from_location || r.to_location
            ? `
              <div>
                ${frappe.utils.escape_html(r.from_location || "")}
                <span class="text-muted"> → </span>
                ${frappe.utils.escape_html(r.to_location || "")}
              </div>
            `
            : `<span class="text-muted">${__("Not applicable")}</span>`;

        return `
        <tr>
          <td style="vertical-align:top;">
            ${frappe.utils.escape_html(r.expense_date || "")}
          </td>

          <td style="vertical-align:top;">
            <div style="font-weight:600;">
              ${frappe.utils.escape_html(r.item_name || r.item_code || "")}
            </div>

            ${
              r.description
                ? `
                  <div
                    class="text-muted"
                    style="font-size:12px;margin-top:3px;"
                  >
                    ${frappe.utils.escape_html(r.description)}
                  </div>
                `
                : ""
            }
          </td>

          <td style="vertical-align:top;">
            ${travel_period}
          </td>

          <td style="vertical-align:top;">
            ${route}
          </td>

          <td
            class="text-right"
            style="vertical-align:top;white-space:nowrap;"
          >
            ${format_currency(flt(r.amount), "INR")}
          </td>
        </tr>
      `;
      })
      .join("");

    $b.append(
      section(
        __("Expenses"),
        `
        <div style="overflow-x:auto;">
          <table
            class="table table-bordered"
            style="margin-bottom:0;"
          >
            <thead>
              <tr>
                <th>${__("Date")}</th>
                <th>${__("Item")}</th>
                <th>${__("Travel Period")}</th>
                <th>${__("Route")}</th>
                <th class="text-right">${__("Amount")}</th>
              </tr>
            </thead>

            <tbody>
              ${
                rows_html ||
                `
                  <tr>
                    <td
                      colspan="5"
                      class="text-muted text-center"
                    >
                      ${__("No expense rows")}
                    </td>
                  </tr>
                `
              }
            </tbody>
          </table>
        </div>
      `,
      ),
    );
  }

  render_success($b) {
    const r = this.last_result || {};
    const is_review = this.mode === "review";

    if (is_review) {
      const decision = r.decision;
      const is_approved = decision === "Approve";
      const voucher_name = r.name || this.review_voucher;

      $b.html(`
            <div class="evw-success-screen" style="text-align:center;padding:60px 20px;">
                <div style="
                    width:64px;
                    height:64px;
                    margin:0 auto 20px;
                    border-radius:50%;
                    display:flex;
                    align-items:center;
                    justify-content:center;
                    background:${is_approved ? "#e6f4ea" : "#fff0f0"};
                    color:${is_approved ? "#188038" : "#d93025"};
                    font-size:32px;
                    font-weight:600;
                ">
                    ${is_approved ? "&#10003;" : "&#10005;"}
                </div>

                <h2 style="margin-bottom:8px;">
                    ${
                      is_approved
                        ? __("E-Voucher Approved Successfully")
                        : __("E-Voucher Rejected")
                    }
                </h2>

                <p class="text-muted" style="margin-bottom:20px;">
                    ${
                      is_approved
                        ? __(
                            "The E-Voucher {0} has been approved successfully.",
                            [voucher_name],
                          )
                        : __("The E-Voucher {0} has been rejected.", [
                            voucher_name,
                          ])
                    }
                </p>

                <div style="margin-bottom:20px;">
                    <span class="indicator-pill ${is_approved ? "green" : "red"}">
                        ${voucher_name} · ${decision}
                    </span>
                </div>

                <p class="text-muted">
                    ${
                      is_approved
                        ? __(
                            "The approval decision has been recorded successfully.",
                          )
                        : __(
                            "The rejection decision has been recorded successfully.",
                          )
                    }
                </p>
                <div style="margin-top:24px;">
                  <a
                    class="btn btn-primary btn-sm"
                    href="/app/e-voucher"
                  >
                    ${__("Back to the List")}
                  </a>
                </div>
            </div>
        `);

      return;
    }

    const sentOk = r.workflow_state === "Sent for Approval" && !r.send_error;
    const badgeColor = sentOk
      ? "green"
      : r.workflow_state === "Draft"
        ? "orange"
        : "gray";

    const heading = sentOk
      ? __("Sent for approval successfully!")
      : __("Voucher saved, but not sent yet");

    const subtext = sentOk
      ? __("Your E-Voucher {0} has been created and sent to the approver.", [
          r.name,
        ])
      : r.send_error
        ? __(
            "The voucher was saved as a draft, but sending it for approval failed: {0}. You can send it from the E-Voucher form.",
            [r.send_error],
          )
        : __("Your E-Voucher {0} has been saved.", [r.name]);

    // Receipts the server couldn't attach (create_e_voucher's attachment_failures).
    const failures = r.attachment_failures || [];
    const failures_html = failures.length
      ? this.callout(
          `${__("Some receipts couldn't be attached; the voucher was sent without them:")}<br>${failures
            .map((f) => frappe.utils.escape_html(__("Expense {0}: {1}", [f.row, f.reason])))
            .join("<br>")}`,
          "warning",
        )
      : "";

    $b.html(`<div class="evw-success-screen">
        <div class="evw-success-icon">&#10003;</div>
        <h3>${heading}</h3>
        <p class="text-muted" style="margin-top:4px;">${subtext}</p>
        <div style="margin:12px 0;"><span class="indicator-pill ${badgeColor}">${r.name} · ${r.workflow_state}</span></div>
        ${failures_html}
        <p>${__("Total")} ${format_currency(this.calc_total(), "INR")}</p>
        <div style="margin-top:16px;display:flex;gap:8px;justify-content:center;">
            <a class="btn btn-primary btn-sm" href="${r.route}">${__("Open E-Voucher")}</a>
            <button class="btn btn-default btn-sm evw-create-another">${__("Create another")}</button>
            <a class="btn btn-default btn-sm" href="/app/e-voucher">${__("Back to list")}</a>
        </div>
    </div>`);

    $b.find(".evw-create-another").on("click", () => this.reset_for_new());
  }

  reset_for_new() {
    const branch = this.state.branch;
    this.state = {
      order_type: null,
      employee: null,
      employee_address: null,
      actual_supplier_involved: 0,
      actual_supplier: null,
      actual_supplier_address: null,
      project: null,
      admin_log: null,
      transport_approval: null,
      freight_approval: null,
      approver: null,
      rows: [],
    };
    this.success_shown = false;
    this.step = 1;
    this.max_step_reached = 1;
    this.request_id = frappe.utils.get_random(16);
    this.render();
  }

  // ------------------------------------------------------------------
  // Save
  // ------------------------------------------------------------------

  build_payload() {
    const s = this.state;
    const rows = s.rows.map((row) => {
      const copy = {};
      Object.keys(row).forEach((k) => {
        if (!k.startsWith("_")) copy[k] = row[k];
      });
      copy._file_docname = row._file_docname;
      return copy;
    });
    return {
      order_type: s.order_type,
      employee: s.employee,
      employee_address: s.employee_address,
      actual_supplier_involved: s.actual_supplier_involved,
      actual_supplier: s.actual_supplier,
      actual_supplier_address: s.actual_supplier_address,
      project: s.project,
      admin_log: s.admin_log,
      transport_approval: s.transport_approval,
      freight_approval: s.freight_approval,
      approver: s.approver,
      expense_details: rows,
    };
  }

  save(action) {
    if (this.saving) return;
    if (!this.state.approver) {
      frappe.show_alert({
        message: __("Please select an approver"),
        indicator: "orange",
      });
      return;
    }
    this.saving = true;
    this.$body.find(".evw-save-send").prop("disabled", true);
    if (this.$errorBlock) this.$errorBlock.empty();

    frappe.call({
      method: `${EVW_API}.create_e_voucher`,
      args: {
        payload: JSON.stringify(this.build_payload()),
        action,
        request_id: this.request_id,
      },
      silent: true, // we show the server's message ourselves, so Frappe's own dialog would double up
      callback: (r) => {
        this.saving = false;
        const result = r.message;
        if (!result) return;

        // the server answered with a message instead of throwing
        const failure = result.error || result.send_error || (!result.name && result.message);
        if (failure) {
          this.$body.find(".evw-save-send").prop("disabled", false);
          this.show_save_error([String(failure)]);
          return;
        }

        this.last_result = result;
        this.success_shown = true;
        this.render_step_body();
        this.render_footer();
      },
      error: (r) => {
        this.saving = false;
        this.$body.find(".evw-save-send").prop("disabled", false);
        // Wizard state is left untouched so the user can fix the problem and Send again.
        this.show_save_error(this.parse_server_messages(r));
      },
    });
  }

  // _server_messages is a JSON string of JSON strings: '["{\\"message\\": \\"...\\"}"]'
  parse_server_messages(r) {
    const body = (r && r.responseJSON) || r || {};
    const raw = body._server_messages;
    if (!raw) return [];

    let entries;
    try {
      entries = typeof raw === "string" ? JSON.parse(raw) : raw;
    } catch (e) {
      return [];
    }

    return (Array.isArray(entries) ? entries : [entries])
      .map((entry) => {
        try {
          const parsed = typeof entry === "string" ? JSON.parse(entry) : entry;
          return parsed && parsed.message ? String(parsed.message) : "";
        } catch (e) {
          return typeof entry === "string" ? entry : "";
        }
      })
      .filter(Boolean);
  }

  show_save_error(messages) {
    // Plain text only: strip the markup the server puts in (<b>...</b>), then escape.
    const texts = (messages || [])
      .map((m) => frappe.utils.escape_html(strip_html(m).trim()))
      .filter(Boolean);
    const html = texts.length
      ? texts.join("<br>")
      : frappe.utils.escape_html(__("Something went wrong while saving."));

    frappe.msgprint({
      title: __("Could not send"),
      message: html,
      indicator: "red",
    });

    if (this.$errorBlock) {
      this.$errorBlock.html(
        `<div class="evw-callout evw-callout-warning">${html}</div>`,
      );
    }
  }

  // ------------------------------------------------------------------
  // Small field-control helpers (Frappe control wrappers)
  // ------------------------------------------------------------------

  make_link_field($el, { label, options, value, get_query, onchange }) {
    // The label is the control's own (df.label), so it sits directly above the input
    // with Frappe's standard form spacing. A separate <label> plus an empty df.label
    // left a blank label line (Frappe renders "&nbsp;") between the two.
    const $wrap = $(`<div class="evw-field"></div>`).appendTo($el);
    // Use df.onchange, not the raw "awesomplete-selectcomplete" DOM event.
    // Frappe only calls df.onchange once it has finished internally
    // validating the selection and committing the real docname — reading
    // control.get_value() directly off the DOM event could catch it
    // mid-commit and grab the wrong value (e.g. the display label instead
    // of the doc name), which is what caused the "No extra details" /
    // field-resets-itself bug on Project.
    //
    // Frappe also calls df.onchange on our OWN programmatic set_value()
    // below (not just real user picks), which previously caused an
    // infinite render loop. Guard against that by comparing the new
    // value to the last value we ourselves set — only fire the caller's
    // onchange when it's a genuine change.
    //
    // get_query MUST be passed inside df at construction time. Frappe's
    // Link control wires its awesomplete search source to df.get_query
    // while the control is being built — assigning control.df.get_query
    // afterward is too late and the field silently shows no suggestions.
    let lastKnownValue = value || "";
    const control = frappe.ui.form.make_control({
      parent: $wrap,
      // Link search context (reference_doctype), so User Permissions scoped to
      // E-Voucher narrow the options as on the E-Voucher Desk form.
      doctype: "E-Voucher",
      df: {
        fieldtype: "Link",
        options,
        label,
        fieldname: frappe.scrub(label),
        get_query,
        onchange: () => {
          const v = control.get_value();
          if (v === lastKnownValue) return;
          lastKnownValue = v;
          onchange(v);
        },
      },
      render_input: true,
    });
    control.set_value(value || "");
    return control;
  }

  make_check_field($el, { label, value, onchange }) {
    const $wrap = $(
      `<div class="checkbox" style="margin-bottom:8px;"><label><input type="checkbox" ${value ? "checked" : ""}/> ${label}</label></div>`,
    ).appendTo($el);
    $wrap.find("input").on("change", (e) => onchange(e.target.checked));
  }

  make_inline_date($el, value, onchange, placeholder) {
    const $input = $(
      `<input type="date" class="form-control input-sm" value="${value || ""}" placeholder="${placeholder || ""}"/>`,
    ).appendTo($el);
    $input.on("change", (e) => onchange(e.target.value));
  }

  make_inline_text($el, value, onchange, placeholder) {
    const $input = $(
      `<input type="text" class="form-control input-sm" value="${value || ""}" placeholder="${placeholder || ""}"/>`,
    ).appendTo($el);
    $input.on("change", (e) => onchange(e.target.value));
  }

  make_inline_currency($el, value, onchange) {
    const $input = $(
      `<input type="number" step="0.001" class="form-control input-sm" value="${value || 0}"/>`,
    ).appendTo($el);
    $input.on("change", (e) => onchange(flt(e.target.value)));
  }

  make_inline_link($el, value, doctype, get_query, onchange) {
    const $wrap = $(`<div></div>`).appendTo($el);
    let lastKnownValue = value || "";
    const control = frappe.ui.form.make_control({
      parent: $wrap,
      // Frappe checks expense-row links against User Permissions for the parent
      // doctype (has_user_permission), so search in that same context.
      doctype: "E-Voucher",
      df: {
        fieldtype: "Link",
        options: doctype,
        label: "",
        get_query,
        onchange: () => {
          const v = control.get_value();
          if (v === lastKnownValue) return;
          lastKnownValue = v;
          onchange(v);
        },
      },
      render_input: true,
      // Renders a bare <input> with none of the label/help-text wrapper
      // markup a normal field gets — this is what actually matches the
      // row height of the plain <input> cells (Date/Amount) exactly.
      only_input: true,
    });
    control.set_value(value || "");
    // Fallback cleanup in case only_input still leaves wrapper markup on
    // an older Frappe version — strip anything that adds extra height.
    $wrap.find(".control-label, .help-box").remove();
    $wrap
      .find(".control-input-wrapper, .control-input")
      .css({ margin: 0, padding: 0 });
    $wrap.css("margin", 0);
    $wrap.find("input").css({ marginTop: 0, marginBottom: 0 });
  }

  make_inline_attach($el, row, onuploaded) {
    const $btn = $(
      `<button class="btn btn-xs btn-default">${row.attachment ? __("Replace") : __("Attach")}</button>`,
    ).appendTo($el);
    $btn.on("click", () => {
      new frappe.ui.FileUploader({
        allow_multiple: false,
        on_success: (file_doc) => {
          row.attachment = file_doc.file_url;
          row._file_docname = file_doc.name;
          row._file_name = file_doc.file_name;
          onuploaded();
        },
      });
    });
    // Show which file is attached; opens it in a new tab.
    const link = evw_attachment_link(row);
    if (link) $el.append(`<div class="evw-attachment-link">${link}</div>`);
  }
}

// Link to a row's uploaded receipt: its file name, opening the file in a new tab.
// Only site paths and http(s) URLs become links (an uploader "Link" could be anything).
function evw_attachment_link(row) {
  const url = row.attachment;
  if (!url) return "";
  let name = row._file_name;
  if (!name) {
    const last = url.split("/").pop() || url;
    try {
      name = decodeURIComponent(last);
    } catch (e) {
      name = last;
    }
  }
  const safe = /^(\/|https?:\/\/)/i.test(url);
  const label = frappe.utils.escape_html(name);
  const content = `${frappe.utils.icon("attachment", "xs")}<span>${label}</span>`;
  return safe
    ? `<a href="${frappe.utils.escape_html(url)}" target="_blank" rel="noopener noreferrer" title="${label}">${content}</a>`
    : `<span title="${label}">${content}</span>`;
}

function EVW_TYPE_MAP() {
  return {
    Administrative: { custom_item_type: "Administrative" },
    "Operational Non-Reimbursable": {
      custom_item_type: "Operational",
      custom_is_reimbursable: 0,
    },
    "Operational Reimbursable": {
      custom_item_type: "Operational",
      custom_is_reimbursable: 1,
    },
  };
}
