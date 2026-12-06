import AddButton from "../components/platform/AddButton";
import FilterChipBar from "../components/platform/FilterChipBar";
import Pagination from "../components/platform/Pagination";
import type { PageSize } from "../components/platform/Pagination";
import {
  Users as TenantsTitleIcon,
  FileText as ContractsTitleIcon,
  FileText,
  CheckCircle2,
  Clock3,
  AlertTriangle,
  CalendarX2,
  LayoutGrid,
} from "lucide-react";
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
  Modal,
  Notice,
  PageHead,
  errorText,
  money,
  day,
  useData,
} from "../components/platform/UI";
const states: Record<string, string> = {
  get active() {
    return tr("Active");
  },
  get upcoming() {
    return tr("Upcoming");
  },
  get inactive() {
    return tr("Inactive");
  },
  get cancelled() {
    return tr("Cancelled");
  },
  get expired() {
    return tr("Expired");
  },
};
function List({ kind }: { kind: "tenants" | "contracts" }) {
  useUiLanguage();
  const [params, setParams] = useSearchParams();
  const { can, loading: permissionsLoading } = usePermissions();
  const { data, error, loading, refresh } = useData(async () => {
    const [properties, tenants, contracts] = await Promise.all([
      can("properties") ? realEstateService.getProperties() : [],
      can("tenants") ? realEstateService.getTenants() : [],
      can("contracts") ? realEstateService.getContracts() : [],
    ]);
    return { properties, tenants, contracts };
  }, [permissionsLoading]);
  const property = params.get("property_id") || "";
  const status = params.get("status") || "";
  const [open, setOpen] = useState(false);
  const [recordsPage, setRecordsPage] = useState(1);
  const [recordsPageSize, setRecordsPageSize] = useState<PageSize>(20);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [failure, setFailure] = useState("");
  const [units, setUnits] = useState<any[]>([]);
  const createRequested = params.get("action") === "create";
  const canCreate = can(kind, "create");
  useEffect(() => {
    if (!createRequested || permissionsLoading || !canCreate) return;
    resetBusinessForm();

    if (kind === "contracts") {
      const requestedProperty = params.get("property_id") || "";
      const requestedTenant = params.get("tenant_id") || "";
      const requestedUnit = params.get("unit_id") || "";

      setForm({
        ...contractBlank,
        property_id: requestedProperty,
        tenant_id: requestedTenant,
        unit_id: requestedUnit,
      });

      setWizardStep(requestedProperty ? 2 : 1);
    }

    setOpen(true);
    const next = new URLSearchParams(params);
    next.delete("action");
    setParams(next, { replace: true });
  }, [createRequested, permissionsLoading, canCreate, params, setParams]);
  const tenantBlank = {
    name: "",
    phone: "",
    email: "",
    national_id: "",
  };
  const contractBlank = {
    property_id: "",
    tenant_id: "",
    unit_id: "",
    start_date: "",
    end_date: "",
    monthly_rent: "",
    deposit_amount: "0",
    notes: "",
  };
  const newTenantBlank = {
    name: "",
    phone: "",
    email: "",
    national_id: "",
  };
  const [form, setForm] = useState<Record<string, string>>(
    kind === "tenants" ? tenantBlank : contractBlank,
  );
  const [tenantMode, setTenantMode] = useState<"existing" | "new">("existing");
  const [newTenantForm, setNewTenantForm] = useState(newTenantBlank);
  const [createdTenant, setCreatedTenant] = useState<any | null>(null);
  const [wizardStep, setWizardStep] = useState(1);
  const [renewalContract, setRenewalContract] = useState<any | null>(null);
  const [renewalPeriod, setRenewalPeriod] = useState("1");
  const [renewalEndDate, setRenewalEndDate] = useState("");
  const [renewalRent, setRenewalRent] = useState("");
  const [renewalBusy, setRenewalBusy] = useState(false);
  const [renewalFailure, setRenewalFailure] = useState("");


  function resetBusinessForm() {
    setForm(kind === "tenants" ? tenantBlank : contractBlank);
    setTenantMode("existing");
    setNewTenantForm(newTenantBlank);
    setCreatedTenant(null);
    setWizardStep(1);
    setFailure("");
  }
  const totalSteps = kind === "tenants" ? 2 : 4;
  const stepLabels =
    kind === "tenants"
      ? ["Tenant information", "Review"]
      : ["Property and unit", "Tenant", "Contract terms", "Review"];

  useEffect(() => {
    if (kind === "contracts" && form.property_id)
      platform
        .unitsByProperty(form.property_id)
        .then((rows) => setUnits(Array.isArray(rows) ? rows : []))
        .catch(() => setUnits([]));
    else setUnits([]);
  }, [form.property_id, kind]);
  async function save(e: FormEvent) {
    e.preventDefault();

    if (wizardStep < totalSteps) {
      const currentForm = e.currentTarget as HTMLFormElement;
      if (!currentForm.checkValidity()) {
        currentForm.reportValidity();
        return;
      }

      if (kind === "contracts" && wizardStep === 2 && tenantMode === "new") {
        setBusy(true);
        setFailure("");
        try {
          const created = await realEstateService.createTenant({
            name: newTenantForm.name.trim(),
            phone: newTenantForm.phone || null,
            email: newTenantForm.email || null,
            national_id: newTenantForm.national_id || null,
          });
          setCreatedTenant(created);
          setForm((previous) => ({
            ...previous,
            tenant_id: String(created.id),
          }));
          setTenantMode("existing");
          setNewTenantForm(newTenantBlank);
          setWizardStep(3);
          refresh();
        } catch (error) {
          setFailure(errorText(error));
        } finally {
          setBusy(false);
        }
        return;
      }

      setWizardStep((step) => step + 1);
      return;
    }

    setBusy(true);
    setFailure("");
    try {
      if (kind === "tenants") {
        await realEstateService.createTenant({
          name: form.name.trim(),
          phone: form.phone || null,
          email: form.email || null,
          national_id: form.national_id || null,
        });
      } else {
        await realEstateService.createContract({
          property_id: Number(form.property_id),
          tenant_id: Number(form.tenant_id),
          unit_id: form.unit_id ? Number(form.unit_id) : null,
          start_date: new Date(form.start_date).toISOString(),
          end_date: new Date(form.end_date).toISOString(),
          monthly_rent: Number(form.monthly_rent),
          deposit_amount: Number(form.deposit_amount),
          notes: form.notes || null,
        });
      }
      setMessage(
        kind === "tenants" ? tr("Tenant saved") : tr("Contract saved"),
      );
      resetBusinessForm();
      setOpen(false);
      refresh();
    } catch (e) {
      setFailure(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  const list = (kind === "tenants" ? data?.tenants : data?.contracts) || [];

  const todayInRiyadh = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Riyadh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

  function daysUntilEnd(value: string) {
    if (!value) return Number.POSITIVE_INFINITY;
    const end = Date.parse(`${value.slice(0, 10)}T00:00:00Z`);
    const today = Date.parse(`${todayInRiyadh}T00:00:00Z`);
    return Math.ceil((end - today) / 86400000);
  }


  function addDaysToDate(value: string, days: number) {
    const [year, month, date] = value.slice(0, 10).split("-").map(Number);
    const result = new Date(Date.UTC(year, month - 1, date + days));
    return result.toISOString().slice(0, 10);
  }

  function endDateAfterMonths(start: string, months: number) {
    const [year, month, date] = start.split("-").map(Number);
    const targetMonth = new Date(Date.UTC(year, month - 1 + months, 1));
    const targetYear = targetMonth.getUTCFullYear();
    const targetMonthIndex = targetMonth.getUTCMonth();
    const lastDay = new Date(
      Date.UTC(targetYear, targetMonthIndex + 1, 0)
    ).getUTCDate();

    const end = new Date(Date.UTC(
      targetYear,
      targetMonthIndex,
      Math.min(date, lastDay)
    ));
    end.setUTCDate(end.getUTCDate() - 1);
    return end.toISOString().slice(0, 10);
  }

  const renewalStartDate = renewalContract
    ? addDaysToDate(renewalContract.end_date, 1)
    : "";

  function openRenewal(r: any) {
    setRenewalContract(r);
    setRenewalPeriod("1");
    setRenewalRent(String(r.monthly_rent));
    setRenewalFailure("");
    setRenewalEndDate("");
  }

  useEffect(() => {
    if (!renewalContract || renewalPeriod === "custom") return;
    setRenewalEndDate(
      endDateAfterMonths(renewalStartDate, Number(renewalPeriod))
    );
  }, [renewalContract, renewalPeriod]);

  async function submitRenewal(e: FormEvent) {
    e.preventDefault();
    if (!renewalContract || !renewalEndDate) return;

    if (renewalEndDate <= renewalStartDate) {
      setRenewalFailure(tr("Choose an end date after the start date."));
      return;
    }

    if (!renewalRent || Number(renewalRent) <= 0) {
      setRenewalFailure(tr("Enter a valid monthly rent."));
      return;
    }

    setRenewalBusy(true);
    setRenewalFailure("");

    try {
      await realEstateService.renewContract(renewalContract.id, {
        start_date: renewalStartDate,
        end_date: renewalEndDate,
        monthly_rent: Number(renewalRent),
      });

      setMessage(tr("Renewal saved as a new contract"));
      setRenewalContract(null);
      refresh();
    } catch (error) {
      setRenewalFailure(errorText(error));
    } finally {
      setRenewalBusy(false);
    }
  }

  function actualContractStatus(r: any) {
    if (r.status === "active" && daysUntilEnd(r.end_date) < 0) {
      return "expired";
    }
    return r.status;
  }

  function isExpiringSoon(r: any) {
    if (actualContractStatus(r) !== "active") return false;
    const remaining = daysUntilEnd(r.end_date);
    return remaining >= 0 && remaining <= 30;
  }

  function tenantStatus(tenant: any) {
    const linked = (data?.contracts || []).filter(
      (contract: any) => String(contract.tenant_id) === String(tenant.id)
    );

    if (linked.length === 0) return "without_contract";

    const active = linked.filter(
      (contract: any) => actualContractStatus(contract) === "active"
    );

    if (active.length > 0) {
      return active.some((contract: any) => isExpiringSoon(contract))
        ? "expiring"
        : "active";
    }

    if (linked.some(
      (contract: any) => actualContractStatus(contract) === "upcoming"
    )) return "upcoming";

    return "former";
  }

  const tenantCounts = kind === "tenants" ? {
    active: list.filter((r: any) => tenantStatus(r) === "active").length,
    expiring: list.filter((r: any) => tenantStatus(r) === "expiring").length,
    upcoming: list.filter((r: any) => tenantStatus(r) === "upcoming").length,
    without_contract: list.filter((r: any) => tenantStatus(r) === "without_contract").length,
    former: list.filter((r: any) => tenantStatus(r) === "former").length,
  } : null;

  const contractCounts = kind === "contracts" ? {
    active: list.filter((r: any) =>
      actualContractStatus(r) === "active" && !isExpiringSoon(r)
    ).length,
    upcoming: list.filter((r: any) =>
      actualContractStatus(r) === "upcoming"
    ).length,
    expiring: list.filter((r: any) => isExpiringSoon(r)).length,
    expired: list.filter((r: any) =>
      actualContractStatus(r) === "expired"
    ).length,
  } : null;

  const filtered = list.filter((r: any) => {
    const actualStatus = kind === "contracts"
      ? actualContractStatus(r)
      : tenantStatus(r);

    const matchesStatus = !status ||
      (kind === "contracts" && status === "expiring"
        ? isExpiringSoon(r)
        : actualStatus === status);

    const tenantMatchesProperty =
      kind !== "tenants" ||
      String(r.property_id ?? "") === property ||
      (data?.contracts || []).some(
        (contract: any) =>
          String(contract.tenant_id) === String(r.id) &&
          String(contract.property_id) === property,
      );

    return (
      (!property || (
        kind === "tenants"
          ? tenantMatchesProperty
          : String(r.property_id) === property
      )) &&
      matchesStatus
    );
  });

  if (kind === "contracts") {
    filtered.sort((a: any, b: any) =>
      daysUntilEnd(a.end_date) - daysUntilEnd(b.end_date)
    );
  } else {
    const priority: Record<string, number> = {
      expiring: 0,
      without_contract: 1,
      upcoming: 2,
      active: 3,
      former: 4,
    };
    filtered.sort((a: any, b: any) =>
      priority[tenantStatus(a)] - priority[tenantStatus(b)]
    );
  }

  useEffect(() => setRecordsPage(1), [kind, property, status]);
  const filteredPage = filtered.slice(
    (recordsPage - 1) * recordsPageSize,
    recordsPage * recordsPageSize,
  );

  const fields =
    kind === "tenants"
      ? [
          ["name", tr("Tenant name"), "text"],
          ["phone", tr("Phone"), "tel"],
          ["email", tr("Email address"), "email"],
          ["national_id", tr("ID number"), "text"],
        ]
      : [
          ["start_date", tr("Contract start"), "date"],
          ["end_date", tr("Contract end"), "date"],
          ["monthly_rent", tr("Monthly rent"), "number"],
          ["deposit_amount", tr("Security deposit"), "number"],
          ["notes", tr("Notes"), "text"],
        ];
  return (
    <section
      className={`quiet-workspace business-lists-workspace ${kind === "contracts" ? "contracts-workspace" : ""} mx-auto max-w-7xl space-y-5`}
      dir={direction()}
    >
      <PageHead
        icon={kind === "tenants" ? TenantsTitleIcon : ContractsTitleIcon}
        title={kind === "tenants" ? tr("Tenants") : tr("Contracts")}
        description={
          kind === "tenants"
            ? tr("Registered tenants, their profiles and linked contracts.")
            : tr("Your registered contracts, dates, installments and renewals.")
        }
      >
        {can(kind, "create") && (
          <AddButton
            onClick={() => {
              resetBusinessForm();
              setOpen(true);
            }}
          >
            {kind === "tenants" ? tr("Add tenant") : tr("Add contract")}
          </AddButton>
        )}
      </PageHead>
      <Notice message={message} />
      <Notice message={error || failure} error />
      {kind === "tenants" && tenantCounts && (
        <FilterChipBar
          label={tr("Tenants")}
          value={status || "all"}
          options={[
            { value: "all", label: tr("All tenants"), count: list.length, icon: LayoutGrid },
            { value: "active", label: tr("Active"), count: tenantCounts.active, icon: CheckCircle2, tone: "available" as const },
            { value: "expiring", label: tr("Expiring soon"), count: tenantCounts.expiring, icon: AlertTriangle, tone: "maintenance" as const },
            { value: "upcoming", label: tr("Upcoming"), count: tenantCounts.upcoming, icon: Clock3, tone: "neutral" as const },
            { value: "without_contract", label: tr("Without contract"), count: tenantCounts.without_contract, icon: FileText, tone: "occupied" as const },
            { value: "former", label: tr("Former tenant"), count: tenantCounts.former, icon: CalendarX2, tone: "neutral" as const },
          ]}
          onChange={(value) => {
            const next = new URLSearchParams(params);
            if (value === "all" || status === value) next.delete("status");
            else next.set("status", value);
            setParams(next, { replace: true });
          }}
        />
      )}
      {kind === "contracts" && contractCounts && (
        <FilterChipBar
          label={tr("Contracts")}
          value={status || "all"}
          options={[
            { value: "all", label: tr("All contracts"), count: list.length, icon: LayoutGrid },
            { value: "active", label: tr("Active"), count: contractCounts.active, icon: CheckCircle2, tone: "available" as const },
            { value: "upcoming", label: tr("Upcoming"), count: contractCounts.upcoming, icon: Clock3, tone: "neutral" as const },
            { value: "expiring", label: tr("Expiring soon"), count: contractCounts.expiring, icon: AlertTriangle, tone: "maintenance" as const },
            { value: "expired", label: tr("Expired"), count: contractCounts.expired, icon: CalendarX2, tone: "occupied" as const },
          ]}
          onChange={(value) => {
            const next = new URLSearchParams(params);
            if (value === "all" || status === value) next.delete("status");
            else next.set("status", value);
            setParams(next, { replace: true });
          }}
        />
      )}

      {loading || permissionsLoading ? (
        <Loading />
      ) : !can(kind) ? (
        <Notice
          message={tr("You do not have permission to view this section.")}
          error
        />
      ) : filtered.length === 0 ? (
        <Empty>
          {" "}
          {tr(
            "No matching records. Adjust your filters or add a record if your role allows it.",
          )}{" "}
        </Empty>
      ) : (
        <div className={kind === "contracts" ? "contracts-record-list space-y-3" : "space-y-3"}>
          {filteredPage.map((r: any) => (
            <div
              key={r.id}
              className={`panel quiet-record flex flex-col gap-3 p-4 sm:flex-row sm:items-center ${kind === "contracts" ? "contract-record" : ""}`}
            >
              <Link
                to={`/${kind}/${r.id}`}
                className={`grid min-w-0 flex-1 gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center ${kind === "contracts" ? "contract-record-link" : ""}`}
              >
              <div className="min-w-0 space-y-1">
                <h2 className="break-words font-black">
                  {kind === "tenants"
                    ? r.name
                    : `${tr("Contract #")}${r.id} · ${r.tenant_name}`}
                </h2>
                {kind === "contracts" ? (
                  <p className="muted break-words text-sm">
                    {r.property_name ||
                      r.property?.name ||
                      data?.properties.find((p) => p.id === r.property_id)
                        ?.name ||
                      tr("View property")}
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
                    {(() => {
                      const linked = (data?.contracts || [])
                        .filter((contract: any) =>
                          String(contract.tenant_id) === String(r.id)
                        )
                        .reduce((items: any[], contract: any) => {
                          if (
                            contract.property_id &&
                            !items.some(
                              (item) =>
                                String(item.id) === String(contract.property_id)
                            )
                          ) {
                            items.push({
                              id: contract.property_id,
                              name:
                                contract.property_name ||
                                data?.properties.find(
                                  (p) => String(p.id) === String(contract.property_id)
                                )?.name ||
                                tr("View property"),
                            });
                          }
                          return items;
                        }, []);

                      if (
                        r.property_id &&
                        !linked.some(
                          (item: any) =>
                            String(item.id) === String(r.property_id)
                        )
                      ) {
                        linked.push({
                          id: r.property_id,
                          name:
                            r.property_name ||
                            r.property?.name ||
                            data?.properties.find(
                              (p) => String(p.id) === String(r.property_id)
                            )?.name ||
                            tr("View property"),
                        });
                      }

                      return linked.length ? (
                        linked.map((item: any) => (
                          <Link
                            key={item.id}
                            className="muted underline underline-offset-4"
                            to={`/properties/${item.id}`}
                            onClick={(event) => event.stopPropagation()}
                          >
                            {item.name}
                          </Link>
                        ))
                      ) : (
                        <span className="muted">
                          {tr("Without linked property")}
                        </span>
                      );
                    })()}
                  </div>
                )}
                {kind === "tenants" && r.phone && (
                  <p className="muted text-xs">
                    <bdi dir="ltr">{r.phone}</bdi>
                  </p>
                )}
                {kind === "tenants" && (
                  <div className="contract-meta flex flex-wrap items-center gap-2 pt-1">

                    {(() => {
                      const current = tenantStatus(r);
                      const tone =
                        current === "active"
                          ? { color: "#1B5795", bg: "rgba(27,87,149,.09)", border: "rgba(27,87,149,.25)" }
                          : current === "expiring"
                            ? { color: "#B7791F", bg: "rgba(217,145,35,.10)", border: "rgba(217,145,35,.30)" }
                            : current === "upcoming"
                              ? { color: "#1685A2", bg: "rgba(22,133,162,.09)", border: "rgba(22,133,162,.25)" }
                              : { color: "#64748B", bg: "rgba(100,116,139,.09)", border: "rgba(100,116,139,.25)" };
                      const label =
                        current === "without_contract" ? "Without contract"
                        : current === "former" ? "Former tenant"
                        : current === "expiring" ? "Expiring soon"
                        : current === "upcoming" ? "Upcoming"
                        : "Active";
                      return (
                        <span
                          className="contract-status-badge inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-bold"
                          style={{
                            color: tone.color,
                            backgroundColor: tone.bg,
                            borderColor: tone.border,
                          }}
                        >
                          {tr(label)}
                        </span>
                      );
                    })()}
                  </div>
                )}
                {kind === "contracts" && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {(() => {
                      const expiring = isExpiringSoon(r);
                      const currentStatus = actualContractStatus(r);
                      const tone = expiring
                        ? { color: "#B7791F", bg: "rgba(217,145,35,.10)", border: "rgba(217,145,35,.30)" }
                        : currentStatus === "active"
                          ? { color: "#1B5795", bg: "rgba(27,87,149,.09)", border: "rgba(27,87,149,.25)" }
                          : currentStatus === "upcoming"
                            ? { color: "#1685A2", bg: "rgba(22,133,162,.09)", border: "rgba(22,133,162,.25)" }
                            : { color: "#64748B", bg: "rgba(100,116,139,.09)", border: "rgba(100,116,139,.25)" };

                      return (
                        <span
                          className="inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-bold"
                          style={{
                            color: tone.color,
                            backgroundColor: tone.bg,
                            borderColor: tone.border,
                          }}
                        >
                          {tr(expiring ? "Expiring soon" : (states[currentStatus] || currentStatus))}
                        </span>
                      );
                    })()}
                  </div>
                )}
                {kind === "contracts" && (() => {
                  const currentStatus = actualContractStatus(r);
                  const remaining = daysUntilEnd(r.end_date);
                  const start = Date.parse(`${String(r.start_date).slice(0, 10)}T00:00:00Z`);
                  const end = Date.parse(`${String(r.end_date).slice(0, 10)}T00:00:00Z`);
                  const today = Date.parse(`${todayInRiyadh}T00:00:00Z`);
                  const totalDays = Math.max(1, Math.ceil((end - start) / 86400000));
                  const elapsedDays = Math.max(0, Math.ceil((today - start) / 86400000));
                  const progress = Math.min(100, Math.max(0, Math.round((elapsedDays / totalDays) * 100)));

                  let detail = "";
                  if (currentStatus === "active") {
                    detail = remaining === 0
                      ? tr("Ends today")
                      : tr("Days remaining: {days}").replace("{days}", String(remaining));
                  } else if (currentStatus === "upcoming") {
                    const untilStart = daysUntilEnd(r.start_date);
                    detail = tr("Starts in: {days}").replace("{days}", String(Math.max(0, untilStart)));
                  } else {
                    detail = tr("Ended: {days} days ago").replace("{days}", String(Math.abs(remaining)));
                  }

                  return (
                    <div className={`contract-duration contract-duration-${currentStatus}`}>
                      <div className="contract-duration-dates">
                        <div className="contract-duration-date">
                          <span>{tr("Start date")}</span>
                          <strong>{day(r.start_date)}</strong>
                        </div>
                        <div className="contract-duration-date contract-duration-date-end">
                          <span>{tr("End date")}</span>
                          <strong>{day(r.end_date)}</strong>
                        </div>
                      </div>
                      {currentStatus === "active" && Number.isFinite(start) && Number.isFinite(end) && (
                        <>
                          <div className="contract-duration-heading">
                            <span>{tr("Contract progress")}</span>
                            <strong>{progress}%</strong>
                          </div>
                          <div
                            className="contract-duration-track"
                            role="progressbar"
                            aria-label={tr("Contract progress")}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-valuenow={progress}
                          >
                            <span style={{ width: `${progress}%` }} />
                          </div>
                        </>
                      )}
                      <p>{detail}</p>
                    </div>
                  );
                })()}
              </div>
              <div className={`flex flex-wrap items-center gap-4 sm:justify-end ${kind === "contracts" ? "contract-record-finance" : ""}`}>
                {kind === "contracts" && (
                  <div>
                    <span className="muted block text-xs">
                      {tr("Monthly rent")}
                    </span>
                    <strong className="text-sm">{money(r.monthly_rent)}</strong>
                  </div>
                )}
                <span className="text-xs font-bold text-[var(--brand-link)]">
                  {tr("View details")}
                </span>
              </div>
              </Link>
              {kind === "contracts" &&
                can("contracts", "create") &&
                (actualContractStatus(r) === "expired" || isExpiringSoon(r)) && (
                  <button
                    type="button"
                    className="btn btn-primary shrink-0 contract-renew-action"
                    onClick={() => openRenewal(r)}
                  >
                    {tr("Renew contract")}
                  </button>
                )}
            </div>
          ))}
        </div>
      )}
      {!loading && filtered.length > 0 && (
        <Pagination
          page={recordsPage}
          pageSize={recordsPageSize}
          total={filtered.length}
          loading={loading}
          onPageChange={setRecordsPage}
          onPageSizeChange={(size) => {
            setRecordsPageSize(size);
            setRecordsPage(1);
          }}
        />
      )}
      {open && (
        <Modal
          title={kind === "tenants" ? tr("Add tenant") : tr("Create contract")}
          onClose={() => {
            if (!busy) {
              resetBusinessForm();
              setOpen(false);
            }
          }}
        >
          <form className="grid gap-5" onSubmit={save}>
            <div className="grid gap-2">
              <div
                className="grid gap-2"
                style={{
                  gridTemplateColumns: `repeat(${totalSteps}, minmax(0, 1fr))`,
                }}
              >
                {stepLabels.map((label, index) => (
                  <div key={label} className="min-w-0 text-center">
                    <div
                      className={`mx-auto flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold ${
                        wizardStep >= index + 1
                          ? "bg-[var(--brand-link)] text-white"
                          : "border border-[var(--border)] muted"
                      }`}
                    >
                      {index + 1}
                    </div>
                    <p className="mt-2 text-xs leading-5 muted">
                      {tr(label)}
                    </p>
                  </div>
                ))}
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-[var(--surface-muted)]">
                <div
                  className="h-full rounded-full bg-[var(--brand-link)] transition-all"
                  style={{ width: `${(wizardStep / totalSteps) * 100}%` }}
                />
              </div>
              <p className="text-xs muted">
                {tr("Step")} {wizardStep} / {totalSteps}
              </p>
            </div>

            {((kind === "tenants" && wizardStep === 1) ||
              (kind === "contracts" && wizardStep === 3)) && (
              <div className="grid gap-4 sm:grid-cols-2">
                {fields
                  .filter(([key]) =>
                    kind === "tenants"
                      ? ["name", "phone", "email", "national_id"].includes(key)
                      : ["start_date", "end_date", "monthly_rent", "deposit_amount", "notes"].includes(key),
                  )
                  .map(([key, label, type]) => (
                    <label className="text-sm" key={key}>
                      {label}
                      <LocalizedInput
                        className="field"
                        required={[
                          "name",
                          "start_date",
                          "end_date",
                          "monthly_rent",
                        ].includes(key)}
                        type={type}
                        lang={["number", "tel"].includes(type) ? "en" : undefined}
                        min={type === "number" ? 0 : undefined}
                        step={type === "number" ? "0.01" : undefined}
                        value={form[key] || ""}
                        onChange={(e) =>
                          setForm({ ...form, [key]: e.target.value })
                        }
                      />
                    </label>
                  ))}
              </div>
            )}

            {kind === "contracts" && wizardStep === 1 && (
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="text-sm">
                  {tr("Property")}
                  <select
                    className="field"
                    required
                    value={form.property_id}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        property_id: e.target.value,
                        unit_id: "",
                      })
                    }
                  >
                    <option value="">{tr("Select property")}</option>
                    {data?.properties.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>

                {kind === "contracts" && (
                  <label className="text-sm">
                    {tr("Unit")}
                    <select
                      className="field"
                      value={form.unit_id}
                      onChange={(e) =>
                        setForm({ ...form, unit_id: e.target.value })
                      }
                    >
                      <option value="">{tr("Link later")}</option>
                      {units.map((u) => (
                        <option value={u.id} key={u.id}>
                          {u.number} ·{" "}
                          {u.status === "occupied"
                            ? tr("Occupied")
                            : u.status === "maintenance"
                              ? tr("Maintenance")
                              : tr("Available")}
                        </option>
                      ))}
                    </select>
                  </label>
                )}


              </div>
            )}

            {kind === "contracts" && wizardStep === 2 && (
              <div className="grid gap-4">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className={`btn ${tenantMode === "existing" ? "btn-primary" : ""}`}
                    onClick={() => setTenantMode("existing")}
                  >
                    {tr("Existing tenant")}
                  </button>
                  <button
                    type="button"
                    className={`btn ${tenantMode === "new" ? "btn-primary" : ""}`}
                    onClick={() => setTenantMode("new")}
                  >
                    {tr("Add new tenant")}
                  </button>
                </div>

                {tenantMode === "existing" ? (
                  <label className="text-sm">
                    {tr("Tenant")}
                    <select
                      className="field"
                      required
                      value={form.tenant_id}
                      onChange={(e) =>
                        setForm({ ...form, tenant_id: e.target.value })
                      }
                    >
                      <option value="">{tr("Select tenant")}</option>
                      {data?.tenants.map((tenant) => (
                        <option value={tenant.id} key={tenant.id}>
                          {tenant.name}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <div className="grid gap-4 sm:grid-cols-2">
                    {([
                      ["name", "Tenant name", "text"],
                      ["phone", "Phone", "tel"],
                      ["email", "Email address", "email"],
                      ["national_id", "ID number", "text"],
                    ] as const).map(([key, label, type]) => (
                      <label className="text-sm" key={key}>
                        {tr(label)}
                        <LocalizedInput
                          className="field"
                          type={type}
                          required={key === "name"}
                          lang={key === "phone" ? "en" : undefined}
                          value={newTenantForm[key]}
                          onChange={(e) =>
                            setNewTenantForm((previous) => ({
                              ...previous,
                              [key]: e.target.value,
                            }))
                          }
                        />
                      </label>
                    ))}
                    <p className="text-xs muted sm:col-span-2">
                      {tr("The tenant will be saved before you enter the contract terms.")}
                    </p>
                  </div>
                )}
              </div>
            )}

            {wizardStep === totalSteps && (
              <div className="rounded-xl border border-[var(--border)] p-4">
                <h3 className="mb-3 text-sm font-semibold">
                  {tr("Review")}
                </h3>
                <div className="grid gap-3 sm:grid-cols-2">
                  {(kind === "tenants"
                    ? [
                        [tr("Tenant name"), form.name],
                        [tr("Phone"), form.phone],
                        [tr("Email address"), form.email],
                        [tr("ID number"), form.national_id],
                      ]
                    : [
                        [
                          tr("Property"),
                          data?.properties.find(
                            (p) => String(p.id) === form.property_id,
                          )?.name,
                        ],
                        [
                          tr("Tenant"),
                          data?.tenants.find(
                            (t) => String(t.id) === form.tenant_id,
                          )?.name || createdTenant?.name,
                        ],
                        [
                          tr("Unit"),
                          units.find(
                            (u) => String(u.id) === form.unit_id,
                          )?.number || tr("Link later"),
                        ],
                        [tr("Contract start"), form.start_date],
                        [tr("Contract end"), form.end_date],
                        [tr("Monthly rent"), form.monthly_rent],
                        [tr("Security deposit"), form.deposit_amount],
                        [tr("Notes"), form.notes],
                      ]
                  ).map(([label, value], index) => (
                    <div key={index} className="min-w-0">
                      <p className="text-xs muted">{label}</p>
                      <p className="break-words text-sm font-medium">
                        {value || "—"}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-3">
              <Notice message={failure} error />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="btn"
                    disabled={busy}
                    onClick={() => {
                        resetBusinessForm();
                        setOpen(false);
                      }}
                  >
                    {tr("Cancel")}
                  </button>
                  <button
                    type="button"
                    className="btn"
                    disabled={busy || wizardStep === 1}
                    onClick={() => setWizardStep((step) => Math.max(1, step - 1))}
                  >
                    {tr("Previous")}
                  </button>
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="btn btn-primary"
                >
                  {wizardStep < totalSteps
                    ? tr("Next")
                    : busy
                      ? tr("Saving…")
                      : tr("Save record")}
                </button>
              </div>
            </div>
          </form>
        </Modal>
      )}

      {renewalContract && (
        <Modal
          title={tr("Renew contract")}
          onClose={() => {
            if (!renewalBusy) {
              setRenewalContract(null);
              setRenewalFailure("");
            }
          }}
        >
          <form className="grid gap-4" onSubmit={submitRenewal}>
            <div className="rounded-xl border border-[var(--border)] p-3">
              <p className="font-bold">
                {tr("Contract")} #{renewalContract.id}
              </p>
              <p className="muted mt-1 text-sm">
                {tr("Current contract ends")}: {String(renewalContract.end_date).slice(0, 10)}
              </p>
            </div>

            <div className="grid gap-2">
              <label className="text-sm font-bold" htmlFor="renewal-period">
                {tr("Renewal period")}
              </label>
              <select
                id="renewal-period"
                className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-3"
                value={renewalPeriod}
                onChange={(e) => setRenewalPeriod(e.target.value)}
              >
                <option value="1">{tr("One month")}</option>
                <option value="2">{tr("Two months")}</option>
                <option value="6">{tr("Six months")}</option>
                <option value="12">{tr("One year")}</option>
                <option value="custom">{tr("Choose a custom end date")}</option>
              </select>
            </div>

            <div className="grid gap-2">
              <label className="text-sm font-bold" htmlFor="renewal-start">
                {tr("New start date")}
              </label>
              <input
                id="renewal-start"
                type="date"
                readOnly
                value={renewalStartDate}
                className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-3"
              />
              <p className="muted text-xs">
                {tr("The new contract starts the day after the current contract ends.")}
              </p>
            </div>

            <div className="grid gap-2">
              <label className="text-sm font-bold" htmlFor="renewal-end">
                {tr("New end date")}
              </label>
              <input
                id="renewal-end"
                type="date"
                required
                min={renewalStartDate ? addDaysToDate(renewalStartDate, 1) : undefined}
                value={renewalEndDate}
                onChange={(e) => setRenewalEndDate(e.target.value)}
                readOnly={renewalPeriod !== "custom"}
                className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-3"
              />
            </div>

            <div className="grid gap-2">
              <label className="text-sm font-bold" htmlFor="renewal-rent">
                {tr("New monthly rent")}
              </label>
              <input
                id="renewal-rent"
                type="number"
                min="0.01"
                step="0.01"
                required
                value={renewalRent}
                onChange={(e) => setRenewalRent(e.target.value)}
                className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-3"
              />
            </div>

            <Notice message={renewalFailure} error />

            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                className="btn"
                disabled={renewalBusy}
                onClick={() => {
                  setRenewalContract(null);
                  setRenewalFailure("");
                }}
              >
                {tr("Cancel")}
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={renewalBusy || !renewalEndDate}
              >
                {renewalBusy ? tr("Saving…") : tr("Confirm renewal")}
              </button>
            </div>
          </form>
        </Modal>
      )}

    </section>
  );
}
export function TenantsPage() {
  useUiLanguage();
  return <List kind="tenants" />;
}
export function ContractsPage() {
  useUiLanguage();
  return <List kind="contracts" />;
}
