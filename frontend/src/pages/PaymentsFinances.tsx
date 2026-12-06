import QuietSection from "../components/platform/QuietSection";
import { businessDay, businessDateTimeIso } from "../utils/businessDate";
import AddButton from "../components/platform/AddButton";
import Pagination from "../components/platform/Pagination";
import type { PageSize } from "../components/platform/Pagination";
import { Wallet as PageTitleIcon, Receipt, FileText, TrendingUp, Pencil } from "lucide-react";
import LocalizedInput from "../components/platform/LocalizedInput";
import { useLanguage as useUiLanguage } from "../contexts/LanguageContext";
import { tr, direction } from "../i18n/runtime";
import { FormEvent, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { realEstateService } from "../services/realEstateService";
import { platform } from "../services/platform";
import { usePermissions } from "../contexts/PermissionsContext";
import {
  Empty,
  Loading,
  Notice,
  PageHead,
  Modal,
  errorText,
  money,
  day,
  useData,
} from "../components/platform/UI";
import Attachments from "../components/platform/Attachments";
function dateTimeLocal(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export default function PaymentsFinances() {
  useUiLanguage();
  const [params, setParams] = useSearchParams();
  const { can, loading: permissionsLoading } = usePermissions();
  const { data, error, loading, refresh } = useData(async () => {
    const [properties, contracts, payments, expenses] = await Promise.all([
      can("properties") ? realEstateService.getProperties() : [],
      can("contracts") ? realEstateService.getContracts() : [],
      can("payments") ? realEstateService.getPayments() : [],
      can("expenses") ? realEstateService.getExpenses() : [],
    ]);
    return { properties, contracts, payments, expenses };
  }, [permissionsLoading]);
  const property = params.get("property_id") || "";
  const from = params.get("from") || "";
  const to = params.get("to") || "";
  const category = params.get("category") || "";
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [failure, setFailure] = useState(""),
    [tab, setTab] = useState(
      params.get("expense") || params.get("unit_id") ? "expenses" : "payments",
    ),
    [formOpen, setFormOpen] = useState(false),
    [units, setUnits] = useState<any[]>([]);
  const [editingRecord, setEditingRecord] = useState<{ type: "payments" | "expenses"; id: number } | null>(null);
  const [recordsPage, setRecordsPage] = useState(1);
  const [recordsPageSize, setRecordsPageSize] = useState<PageSize>(20);

  useEffect(() => {
    const view = params.get("view");
    if (view === "payments" || view === "expenses") setTab(view);
  }, [params]);

  const createRequested = params.get("action") === "create";
  const canCreatePayment = can("payments", "create");
  const canCreateExpense = can("expenses", "create");
  const paymentBlank = {
    contract_id: params.get("contract_id") || "",
    amount: "",
    paid_at: "",
    method: "bank_transfer",
    transaction_code: "",
    notes: "",
  };
  const expenseBlank = {
    property_id: params.get("property_id") || "",
    unit_id: params.get("unit_id") || "",
    amount: "",
    category: "Maintenance",
    spent_at: "",
    description: "",
    invoice_reference: "",
  };
  const [payment, setPayment] = useState(paymentBlank),
    [expense, setExpense] = useState(expenseBlank);
  const [paymentWizardStep, setPaymentWizardStep] = useState(1);

  useEffect(() => {
    if (!createRequested || permissionsLoading) return;

    const expenseRequested = params.get("tab") === "expenses";

    if (expenseRequested) {
      if (!canCreateExpense) return;
      setTab("expenses");
      setExpense(expenseBlank);
    } else {
      if (!canCreatePayment) return;
      setTab("payments");
      setPayment(paymentBlank);
    }

    setFailure("");
    setFormOpen(true);

    const next = new URLSearchParams(params);
    next.delete("action");
    setParams(next, { replace: true });
  }, [
    createRequested,
    permissionsLoading,
    canCreatePayment,
    canCreateExpense,
    params,
    setParams,
  ]);

  useEffect(() => {
    if (expense.property_id)
      platform
        .property(expense.property_id)
        .then((p) => setUnits(p.units))
        .catch(() => setUnits([]));
    else setUnits([]);
  }, [expense.property_id]);
  useEffect(() => {
    if (!loading && data && params.get("expense")) {
      document
        .getElementById(`expense-${params.get("expense")}`)
        ?.scrollIntoView({ block: "center" });
    }
  }, [data, loading, params]);
  const filterDate = (value: string) => {
    const d = businessDay(value);
    return (!from || d >= from) && (!to || d <= to);
  };
  const payments = (data?.payments || []).filter(
    (p) =>
      filterDate(p.paid_at) &&
      (!params.get("contract_id") ||
        String(p.contract_id) === params.get("contract_id")) &&
      (!property ||
        data?.contracts.find((c) => c.id === p.contract_id)?.property_id ===
          Number(property)),
  );
  const expenses = (data?.expenses || []).filter(
    (e) =>
      filterDate(e.spent_at) &&
      (!property || e.property_id === Number(property)) &&
      (!category || e.category === category) &&
      (!params.get("unit_id") ||
        String((e as any).unit_id) === params.get("unit_id")),
  );
  useEffect(() => setRecordsPage(1), [tab, property, from, to, category, params]);
  const visiblePayments = payments.slice(
    (recordsPage - 1) * recordsPageSize,
    recordsPage * recordsPageSize,
  );
  const visibleExpenses = expenses.slice(
    (recordsPage - 1) * recordsPageSize,
    recordsPage * recordsPageSize,
  );
  // Financial overview uses only the shared date and property filters.
  // Contract, unit, and category filters remain exclusive to their record lists.
  const summaryPayments = (data?.payments || []).filter(
    (p) =>
      filterDate(p.paid_at) &&
      (!property ||
        data?.contracts.find((c) => c.id === p.contract_id)?.property_id ===
          Number(property)),
  );
  const summaryExpenses = (data?.expenses || []).filter(
    (e) =>
      filterDate(e.spent_at) &&
      (!property || e.property_id === Number(property)),
  );
  const totalCollected = summaryPayments.reduce((sum, item) => sum + item.amount, 0);
  const totalSpent = summaryExpenses.reduce((sum, item) => sum + item.amount, 0);
  const showCashNet = can("payments") && can("expenses");

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFailure("");
    try {
      if (tab === "payments") {
        const payload = {
          amount: Number(payment.amount),
          paid_at: businessDateTimeIso(payment.paid_at),
          method: payment.method || null,
          transaction_code: payment.transaction_code.trim() || null,
          notes: payment.notes.trim() || null,
        };

        if (editingRecord?.type === "payments") {
          await realEstateService.updatePayment(editingRecord.id, payload);
        } else {
          await realEstateService.createPayment({
            ...payload,
            contract_id: Number(payment.contract_id),
          });
        }
        setPayment(paymentBlank);
      } else {
        const payload = {
          property_id: Number(expense.property_id),
          unit_id: expense.unit_id ? Number(expense.unit_id) : null,
          amount: Number(expense.amount),
          spent_at: businessDateTimeIso(expense.spent_at),
          category: expense.category.trim(),
          description: expense.description.trim() || null,
          invoice_reference: expense.invoice_reference.trim() || null,
        };

        if (editingRecord?.type === "expenses") {
          await realEstateService.updateExpense(editingRecord.id, payload);
        } else {
          await realEstateService.createExpense(payload);
        }
        setExpense(expenseBlank);
      }

      const wasEditing = Boolean(editingRecord);
      setMessage(
        wasEditing
          ? tr("Changes saved")
          : tab === "payments"
            ? tr("Payment saved")
            : tr("Expense saved. You can now attach its invoice below the record."),
      );
      setEditingRecord(null);
      setFailure("");
      setPaymentWizardStep(1);
      setFormOpen(false);
      refresh();
    } catch (e) {
      setFailure(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  const current = tab === "payments" ? payment : expense;
  function set(key: string, value: string) {
    if (tab === "payments") setPayment({ ...payment, [key]: value });
    else setExpense({ ...expense, [key]: value });
  }
  return (
    <section
      className="quiet-workspace finance-workspace mx-auto max-w-7xl space-y-5"
      dir={direction()}
    >
      <PageHead
        icon={PageTitleIcon}
        title={tr("Collections & expenses")}
        description={tr(
          "Actual financial records linked to your properties and contracts, with private invoice attachments.",
        )}
      >
        {can(tab, "create") && (
          <AddButton
            onClick={() => {
              setFailure("");
              setEditingRecord(null);
              if (tab === "payments") setPayment(paymentBlank);
              else setExpense(expenseBlank);
              setFormOpen(true);
            }}
          >
            {tr(tab === "payments" ? "Record payment" : "Record expense")}
          </AddButton>
        )}
      </PageHead>
      <Notice message={message} />
      <Notice message={error || failure} error />
      {(can("payments") || can("expenses")) && (
        <section
          className="finance-stats-grid grid grid-cols-3 gap-2 sm:gap-3"
          aria-label={tr("Financial overview")}
        >
          {can("payments") && (
            <article className="finance-stat-card finance-stat-collected">
              <div className="finance-stat-top">
                <div className="finance-stat-icon">
                  <Receipt size={21} strokeWidth={1.9} />
                </div>
                <span className="finance-stat-label">{tr("Cash collected")}</span>
              </div>
              <strong className="finance-stat-value" dir="ltr">
                {money(totalCollected)}
              </strong>
              <span className="finance-stat-accent" aria-hidden="true" />
            </article>
          )}

          {can("expenses") && (
            <article className="finance-stat-card finance-stat-expenses">
              <div className="finance-stat-top">
                <div className="finance-stat-icon">
                  <FileText size={21} strokeWidth={1.9} />
                </div>
                <span className="finance-stat-label">{tr("Recorded expenses")}</span>
              </div>
              <strong className="finance-stat-value" dir="ltr">
                {money(totalSpent)}
              </strong>
              <span className="finance-stat-accent" aria-hidden="true" />
            </article>
          )}

          {showCashNet && (
            <article className={`finance-stat-card finance-stat-net ${totalCollected - totalSpent >= 0 ? "is-positive" : "is-negative"}`}>
              <div className="finance-stat-top">
                <div className="finance-stat-icon">
                  <TrendingUp size={21} strokeWidth={1.9} />
                </div>
                <span className="finance-stat-label">{tr("Net cash flow")}</span>
              </div>
              <strong className="finance-stat-value" dir="ltr">
                {money(totalCollected - totalSpent)}
              </strong>
              <span className="finance-stat-accent" aria-hidden="true" />
            </article>
          )}

          <p className="text-xs muted col-span-3">
            {tr("Financial overview filter note")}
          </p>
        </section>
      )}

      <nav className="finance-section-switch" aria-label={tr("Financial section")}>
        <button
          type="button"
          className={`finance-section-option ${tab === "payments" ? "is-active" : ""}`}
          aria-pressed={tab === "payments"}
          onClick={() => {
            setTab("payments");
            setFormOpen(false);
            setEditingRecord(null);
            const next = new URLSearchParams(params);
            next.set("view", "payments");
            next.delete("unit_id");
            setParams(next, { replace: true });
          }}
        >
          <Receipt size={17} strokeWidth={2} />
          <span>{tr("Rent collections")}</span>
          <span className="finance-section-count">{payments.length}</span>
        </button>

        <button
          type="button"
          className={`finance-section-option ${tab === "expenses" ? "is-active" : ""}`}
          aria-pressed={tab === "expenses"}
          onClick={() => {
            setTab("expenses");
            setFormOpen(false);
            setEditingRecord(null);
            const next = new URLSearchParams(params);
            next.set("view", "expenses");
            next.delete("contract_id");
            setParams(next, { replace: true });
          }}
        >
          <FileText size={17} strokeWidth={2} />
          <span>{tr("Expenses & invoices")}</span>
          <span className="finance-section-count">{expenses.length}</span>
        </button>
      </nav>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm">
          {" "}
          {tr("Filtered total:")}{" "}
          <strong>
            {money(
              (tab === "payments" ? payments : expenses).reduce(
                (sum, p) => sum + p.amount,
                0,
              ),
            )}
          </strong>
        </p>
        <Link
          className="min-h-11 inline-flex items-center text-sm font-bold muted"
          to="/reports"
        >
          {tr("Report center")}
        </Link>
      </div>
      {formOpen && (
        <Modal
          title={tr(
            editingRecord
              ? tab === "payments" ? "Edit rent payment" : "Edit expense"
              : tab === "payments"
                ? "Record rent payment"
                : "Record a property or unit expense",
          )}
          onClose={() => {
            if (!busy) {
              if (tab === "payments") setPayment(paymentBlank);
              else setExpense(expenseBlank);
              setFailure("");
              setPaymentWizardStep(1);
              setEditingRecord(null);
              setFormOpen(false);
            }
          }}
        >
          <form
            className="space-y-5"
            onSubmit={(e) => {
              if (tab === "payments" && paymentWizardStep < 3) {
                e.preventDefault();
                if (paymentWizardStep === 1 && !e.currentTarget.checkValidity()) {
                  e.currentTarget.reportValidity();
                  return;
                }
                setPaymentWizardStep((step) => Math.min(3, step + 1));
                return;
              }
              void save(e);
            }}
          >
            {tab === "payments" && (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm font-bold">{tr("Record rent payment")}</span>
                  <span className="text-sm font-bold text-[var(--brand-primary)]">
                    {paymentWizardStep} / 3
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 sm:gap-3">
                  {["Contract", "Payment method", "Review"].map((label, index) => {
                    const step = index + 1;
                    const completed = paymentWizardStep >= step;
                    const currentStep = paymentWizardStep === step;
                    return (
                      <div
                        key={label}
                        className="flex min-w-0 flex-col items-center gap-2"
                        aria-current={currentStep ? "step" : undefined}
                      >
                        <div
                          className="h-1.5 w-full rounded-full transition-colors duration-300"
                          style={{
                            backgroundColor: completed
                              ? "var(--brand-primary)"
                              : "var(--wameed-border)",
                          }}
                        />
                        <span
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-black"
                          style={{
                            backgroundColor: completed
                              ? "var(--brand-primary)"
                              : "var(--wameed-border)",
                            color: completed
                              ? "var(--brand-on-dark)"
                              : "var(--brand-muted)",
                            outline: currentStep ? "2px solid var(--brand-primary)" : "none",
                            outlineOffset: "2px",
                          }}
                        >
                          {step}
                        </span>
                        <span
                          className="w-full min-w-0 break-words text-center text-[9px] font-bold leading-4 sm:text-xs"
                          style={{
                            color: currentStep
                              ? "var(--brand-primary)"
                              : "var(--brand-muted)",
                          }}
                        >
                          {tr(label)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {tab === "payments" ? (
              <>
                {paymentWizardStep === 1 && (
                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className="text-sm sm:col-span-2">
                      {tr("Contract")}
                      <select
                        className="field"
                        required
                        disabled={editingRecord?.type === "payments"}
                        value={payment.contract_id}
                        onChange={(e) => set("contract_id", e.target.value)}
                      >
                        <option value="">{tr("Select contract")}</option>
                        {data?.contracts.map((c) => (
                          <option key={c.id} value={c.id}>
                            #{c.id} · {c.tenant_name} · {c.property_name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="text-sm">
                      {tr("Amount")}
                      <LocalizedInput
                        className="field"
                        type="number"
                        lang="en"
                        min="0.01"
                        step="0.01"
                        required
                        value={payment.amount}
                        onChange={(e) => set("amount", e.target.value)}
                      />
                    </label>
                    <label className="text-sm">
                      {tr("Payment date")}
                      <LocalizedInput
                        className="field"
                        type="datetime-local"
                        required
                        value={payment.paid_at}
                        onChange={(e) => set("paid_at", e.target.value)}
                      />
                    </label>
                  </div>
                )}

                {paymentWizardStep === 2 && (
                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className="text-sm">
                      {tr("Payment method")}
                      <select
                        className="field"
                        value={payment.method}
                        onChange={(e) => set("method", e.target.value)}
                      >
                        <option value="bank_transfer">{tr("Bank transfer")}</option>
                        <option value="cash">{tr("Cash")}</option>
                        <option value="card">{tr("Card")}</option>
                        <option value="other">{tr("Other")}</option>
                      </select>
                    </label>
                    <label className="text-sm">
                      {tr("Transaction reference (optional)")}
                      <LocalizedInput
                        className="field"
                        type="text"
                        value={payment.transaction_code}
                        onChange={(e) => set("transaction_code", e.target.value)}
                      />
                    </label>
                    <label className="text-sm sm:col-span-2">
                      {tr("Notes")}
                      <LocalizedInput
                        className="field"
                        type="text"
                        value={payment.notes}
                        onChange={(e) => set("notes", e.target.value)}
                      />
                    </label>
                  </div>
                )}

                {paymentWizardStep === 3 && (
                  <section className="rounded-xl border border-[var(--wameed-border)] p-4 text-sm">
                    <h3 className="mb-4 font-bold">{tr("Review")}</h3>
                    <dl className="space-y-3">
                      <div className="flex justify-between gap-3">
                        <dt className="muted">{tr("Contract")}</dt>
                        <dd className="text-end font-semibold">
                          {(() => {
                            const contract = data?.contracts.find(
                              (c) => String(c.id) === payment.contract_id
                            );
                            return contract
                              ? `#${contract.id} · ${contract.tenant_name} · ${contract.property_name}`
                              : "—";
                          })()}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-3">
                        <dt className="muted">{tr("Amount")}</dt>
                        <dd className="font-semibold">{payment.amount || "—"}</dd>
                      </div>
                      <div className="flex justify-between gap-3">
                        <dt className="muted">{tr("Payment date")}</dt>
                        <dd className="text-end">{payment.paid_at || "—"}</dd>
                      </div>
                      <div className="flex justify-between gap-3">
                        <dt className="muted">{tr("Payment method")}</dt>
                        <dd className="text-end">{tr(
                          payment.method === "bank_transfer"
                            ? "Bank transfer"
                            : payment.method === "cash"
                              ? "Cash"
                              : payment.method === "card"
                                ? "Card"
                                : "Other"
                        )}</dd>
                      </div>
                      {payment.transaction_code && (
                        <div className="flex justify-between gap-3">
                          <dt className="muted">{tr("Transaction reference (optional)")}</dt>
                          <dd className="text-end">{payment.transaction_code}</dd>
                        </div>
                      )}
                      {payment.notes && (
                        <div className="border-t border-[var(--wameed-border)] pt-3">
                          <dt className="muted mb-1">{tr("Notes")}</dt>
                          <dd>{payment.notes}</dd>
                        </div>
                      )}
                    </dl>
                  </section>
                )}
              </>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <label className="text-sm">
                  {tr("Property")}
                  <select
                    className="field"
                    required
                    value={expense.property_id}
                    onChange={(e) =>
                      setExpense({
                        ...expense,
                        property_id: e.target.value,
                        unit_id: "",
                      })
                    }
                  >
                    <option value="">{tr("Select property")}</option>
                    {data?.properties.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                </label>
                <label className="text-sm">
                  {tr("Unit (optional)")}
                  <select
                    className="field"
                    value={expense.unit_id}
                    onChange={(e) => set("unit_id", e.target.value)}
                  >
                    <option value="">{tr("Whole property")}</option>
                    {units.map((u) => (
                      <option key={u.id} value={u.id}>{u.number}</option>
                    ))}
                  </select>
                </label>
                {[
                  ["amount", tr("Amount"), "number"],
                  ["spent_at", tr("Date"), "datetime-local"],
                  ["category", tr("Category"), "text"],
                  ["invoice_reference", tr("Invoice number (optional)"), "text"],
                  ["description", tr("Description"), "text"],
                ].map(([key, label, type]) => (
                  <label className="text-sm" key={key}>
                    {label}
                    <LocalizedInput
                      className="field"
                      type={type}
                      lang={type === "number" ? "en" : undefined}
                      min={type === "number" ? "0.01" : undefined}
                      step={type === "number" ? "0.01" : undefined}
                      required={["amount", "spent_at", "category"].includes(key)}
                      value={(current as any)[key]}
                      onChange={(e) => set(key, e.target.value)}
                    />
                  </label>
                ))}
              </div>
            )}

            <Notice message={failure} error />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {tab === "payments" && paymentWizardStep > 1 && (
                  <button
                    type="button"
                    className="btn"
                    disabled={busy}
                    onClick={() => setPaymentWizardStep((step) => Math.max(1, step - 1))}
                  >
                    {tr("Previous")}
                  </button>
                )}
                <button
                  type="button"
                  className="btn"
                  disabled={busy}
                  onClick={() => {
                    if (tab === "payments") {
                      setPayment(paymentBlank);
                      setPaymentWizardStep(1);
                    } else {
                      setExpense(expenseBlank);
                    }
                    setFailure("");
                    setEditingRecord(null);
                    setFormOpen(false);
                  }}
                >
                  {tr("Cancel")}
                </button>
              </div>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={busy}
              >
                {busy
                  ? tr("Saving…")
                  : tab === "payments" && paymentWizardStep < 3
                    ? tr("Next")
                    : editingRecord
                      ? tr("Save changes")
                      : tr("Save record")}
              </button>
            </div>
          </form>
        </Modal>
      )}
      {loading || permissionsLoading ? (
        <Loading />
      ) : tab === "payments" ? (
        payments.length === 0 ? (
          <Empty>{tr("No matching payment records.")}</Empty>
        ) : (
          <div className="finance-record-grid grid items-start gap-4 lg:grid-cols-2">
            {visiblePayments.map((p) => (
              <article key={p.id} className="panel finance-record-card finance-payment-card min-w-0 space-y-4 rounded-2xl p-5">
                <div className="finance-record-header flex items-start justify-between gap-3">
                  <div className="finance-record-identity min-w-0">
                    <Link
                      className="finance-record-primary-link break-words font-bold text-[var(--brand-link)]"
                      to={`/contracts/${p.contract_id}`}
                    >
                      {p.tenant_name} · {tr("Contract #")}
                      {p.contract_id}
                    </Link>
                    <p className="finance-record-subtitle muted mt-2 break-words text-sm">
                      {p.property_name}
                    </p>
                  </div>
                  <div className="finance-record-amount shrink-0 rounded-xl bg-[var(--brand-soft)] px-3 py-2 text-end">
                    <strong className="finance-record-total block text-lg font-black tabular-nums">
                      {money(p.amount)}
                    </strong>
                    <span className="finance-record-date muted mt-1 block text-xs">{day(p.paid_at)}</span>
                  </div>
                </div>
                <QuietSection title={tr("Payment details")} className="finance-record-details">
                  <dl className="finance-record-fields grid gap-3 text-sm sm:grid-cols-2">
                    <div className="min-w-0">
                      <dt className="muted text-xs">{tr("Payment method")}</dt>
                      <dd className="mt-1 font-semibold">
                        {tr(
                          (
                            {
                              bank_transfer: "Bank transfer",
                              cash: "Cash",
                              card: "Card",
                              other: "Other",
                            } as Record<string, string>
                          )[p.method || ""] ||
                            p.method ||
                            "—",
                        )}
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="muted text-xs">{tr("Reference")}</dt>
                      <dd className="mt-1 break-words font-semibold">
                        {p.transaction_code || "—"}
                      </dd>
                    </div>
                    {p.notes && (
                      <div className="sm:col-span-2">
                        <dt className="muted text-xs">{tr("Notes")}</dt>
                        <dd className="mt-1 break-words">{p.notes}</dd>
                      </div>
                    )}
                  </dl>
                </QuietSection>
                {can("payments", "update") && (
                  <div className="flex justify-end border-t border-[var(--wameed-border)] pt-3">
                    <button
                      type="button"
                      className="finance-edit-button"
                      title={tr("Edit")}
                      aria-label={tr("Edit")}
                      onClick={() => {
                        setTab("payments");
                        setPayment({
                          contract_id: String(p.contract_id),
                          amount: String(p.amount),
                          paid_at: dateTimeLocal(p.paid_at),
                          method: p.method || "bank_transfer",
                          transaction_code: p.transaction_code || "",
                          notes: p.notes || "",
                        });
                        setEditingRecord({ type: "payments", id: p.id });
                        setPaymentWizardStep(1);
                        setFailure("");
                        setFormOpen(true);
                      }}
                    >
                      <Pencil size={15} />
                    </button>
                  </div>
                )}
              </article>
            ))}
          </div>
        )
      ) : expenses.length === 0 ? (
        <Empty>{tr("No matching expenses.")}</Empty>
      ) : (
        <div className="finance-record-grid grid items-start gap-4 lg:grid-cols-2">
          {visibleExpenses.map((e) => (
            <article
              key={e.id}
              id={`expense-${e.id}`}
              className={`panel finance-record-card finance-expense-card min-w-0 space-y-4 rounded-2xl p-5 ${params.get("expense") === String(e.id) ? "ring-2 ring-[var(--brand-highlight)]" : ""}`}
            >
              <div className="finance-record-header flex items-start justify-between gap-3">
                <div className="finance-record-identity min-w-0">
                  <h2 className="break-words font-bold">{tr(e.category)}</h2>
                  <Link
                    className="finance-record-primary-link mt-2 inline-block break-words text-sm text-[var(--brand-link)] underline"
                    to={`/properties/${e.property_id}`}
                  >
                    {e.property_name}
                  </Link>
                </div>
                <div className="finance-record-amount shrink-0 rounded-xl bg-[var(--brand-soft)] px-3 py-2 text-end">
                  <strong className="finance-record-total block text-lg font-black tabular-nums">
                    {money(e.amount)}
                  </strong>
                  <span className="finance-record-date muted mt-1 block text-xs">{day(e.spent_at)}</span>
                </div>
              </div>
              <QuietSection title={tr("Expense details")} className="finance-record-details">
                <div className="space-y-3">
                  <div className="finance-record-invoice rounded-xl border border-[var(--wameed-border)] px-3 py-2">
                    <p className="muted text-xs">{tr("Invoice:")}</p>
                    <p className="mt-1 break-words text-sm font-semibold">
                      {e.invoice_reference || tr("Not recorded")}
                    </p>
                  </div>
                  {e.description && (
                    <p className="finance-record-description break-words text-sm muted">{e.description}</p>
                  )}
                  {(e as any).unit_id && (
                    <Link
                      to={`/units/${(e as any).unit_id}`}
                      className="finance-record-unit-link inline-block text-sm font-semibold text-[var(--brand-link)] underline"
                    >
                      {tr("Linked unit")}
                    </Link>
                  )}
                  <div className="border-t border-[var(--wameed-border)] pt-3">
                    <p className="mb-2 text-xs font-semibold muted">{tr("Invoice attachments")}</p>
                    <Attachments resource="expenses" id={e.id} />
                  </div>
                </div>
              </QuietSection>
              {can("expenses", "update") && (
                <div className="flex justify-end border-t border-[var(--wameed-border)] pt-3">
                  <button
                    type="button"
                    className="finance-edit-button"
                    title={tr("Edit")}
                    aria-label={tr("Edit")}
                    onClick={() => {
                      setTab("expenses");
                      setExpense({
                        property_id: String(e.property_id),
                        unit_id: String((e as any).unit_id || ""),
                        amount: String(e.amount),
                        category: e.category || "",
                        spent_at: dateTimeLocal(e.spent_at),
                        description: e.description || "",
                        invoice_reference: e.invoice_reference || "",
                      });
                      setEditingRecord({ type: "expenses", id: e.id });
                      setFailure("");
                      setFormOpen(true);
                    }}
                  >
                    <Pencil size={15} />
                  </button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
      {!loading && !permissionsLoading && (tab === "payments" ? payments.length : expenses.length) > 0 && (
        <Pagination
          page={recordsPage}
          pageSize={recordsPageSize}
          total={tab === "payments" ? payments.length : expenses.length}
          loading={loading}
          onPageChange={setRecordsPage}
          onPageSizeChange={(size) => {
            setRecordsPageSize(size);
            setRecordsPage(1);
          }}
        />
      )}
      <QuietSection title={tr("Meter bills")}>
        <p className="muted my-3 text-sm">
          {" "}
          {tr(
            "View saved readings and bills for each meter in the Meters section.",
          )}{" "}
        </p>
        <Link className="btn" to="/calculation">
          {" "}
          {tr("Open meters & bills")}{" "}
        </Link>
      </QuietSection>
    </section>
  );
}
