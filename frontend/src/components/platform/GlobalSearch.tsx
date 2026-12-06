import { useLanguage as useUiLanguage } from "../../contexts/LanguageContext";
import { tr } from "../../i18n/runtime";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { Search, X, SlidersHorizontal } from "lucide-react";
import api from "../../services/api";
import { realEstateService, PropertyRecord, ContractRecord, UnitRecord } from "../../services/realEstateService";
import { errorText } from "./UI";

const searchable = (q: string) =>
  q.trim().length >= 2 || /^[0-9٠-٩]+$/.test(q.trim());

type Hit = {
  id: number;
  type: string;
  title: string;
  subtitle: string;
  href: string;
};

type FilterOption = { value: string; label: string };

export default function GlobalSearch() {
  useUiLanguage();

  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [properties, setProperties] = useState<PropertyRecord[]>([]);
  const [expenseCategories, setExpenseCategories] = useState<string[]>([]);
  const [financeContracts, setFinanceContracts] = useState<ContractRecord[]>([]);
  const [financeUnits, setFinanceUnits] = useState<UnitRecord[]>([]);
  const ref = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasTypedRef = useRef(false);
  const location = useLocation();
  const [params, setParams] = useSearchParams();

  const closeSearch = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setOpen(false);
    setFilterOpen(false);
  };

  const openSearch = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    hasTypedRef.current = false;
    setFilterOpen(false);
    setOpen(true);

    if (!query.trim()) {
      timerRef.current = setTimeout(() => {
        setOpen(false);
        setFilterOpen(false);
        timerRef.current = null;
      }, 15000);
    }
  };

  useEffect(() => {
    Promise.all([
      realEstateService.getProperties().catch(() => [] as PropertyRecord[]),
      realEstateService.getHistoricalProperties().catch(() => [] as PropertyRecord[]),
    ]).then(([active, historical]) => {
      const unique = new Map<number, PropertyRecord>();
      [...active, ...historical].forEach((property) => unique.set(property.id, property));
      setProperties(Array.from(unique.values()));
    });

    realEstateService.getExpenses().then((rows) => {
      setExpenseCategories(
        Array.from(new Set(rows.map((row) => row.category).filter(Boolean)))
          .sort((a, b) => a.localeCompare(b)),
      );
    }).catch(() => {});

    Promise.all([
      realEstateService.getContracts().catch(() => [] as ContractRecord[]),
      realEstateService.getUnits().catch(() => [] as UnitRecord[]),
    ]).then(([contracts, units]) => {
      setFinanceContracts(contracts);
      setFinanceUnits(units);
    });
  }, []);

  useEffect(() => {
    closeSearch();
  }, [location.pathname]);

  useEffect(() => {
    setQuery(
      location.pathname === "/alerts" ? params.get("q") || "" : "",
    );
  }, [location.pathname]);

  useEffect(() => {
    if (!open) return;

    inputRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeSearch();
    };

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!searchable(query)) {
      setHits([]);
      setBusy(false);
      return;
    }

    const controller = new AbortController();
    setBusy(true);
    setError("");

    const timer = setTimeout(() => {
      api
        .get<{ items: Hit[] }>(
          `/api/real-estate/search?q=${encodeURIComponent(query.trim())}`,
          { signal: controller.signal },
        )
        .then((r) => {
          setHits(r.items);
          setBusy(false);
        })
        .catch((e) => {
          if (!controller.signal.aborted) {
            setError(errorText(e));
            setBusy(false);
          }
        });
    }, 300);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  const path = location.pathname;
  const isProperties = path === "/properties";
  const isUnits = path === "/units";
  const isTenants = path === "/tenants";
  const isContracts = path === "/contracts";
  const isMaintenance = path === "/maintenance";
  const isPayments = path === "/payments";
  const isAlerts = path === "/alerts";
  const isReports = path === "/reports";
  const isMeters = path === "/calculation";

  const updateFilter = (key: string, value: string) => {
    const next = new URLSearchParams(params);

    if (!value) next.delete(key);
    else next.set(key, value);

    // Changing the property invalidates a previously selected contract or unit.
    if (key === "property_id") {
      next.delete("contract_id");
      next.delete("unit_id");
    }

    // Switching the financial view clears only the incompatible record filter.
    if (key === "view") {
      if (value === "expenses") next.delete("contract_id");
      if (value === "payments") next.delete("unit_id");
    }

    setParams(next, { replace: true });
  };

  const propertyOptions: FilterOption[] = properties.map((p) => ({
    value: String(p.id),
    label: p.name,
  }));

  const statusOptions: FilterOption[] = isUnits
    ? [
        { value: "all", label: tr("All units") },
        { value: "occupied", label: tr("Occupied units") },
        { value: "available", label: tr("Vacant units") },
        { value: "maintenance", label: tr("Maintenance") },
      ]
    : isTenants
      ? [
          { value: "active", label: tr("Active") },
          { value: "upcoming", label: tr("Upcoming") },
          { value: "expiring", label: tr("Expiring soon") },
          { value: "without_contract", label: tr("Without contract") },
          { value: "former", label: tr("Former tenant") },
        ]
      : isContracts
        ? [
            { value: "active", label: tr("Active") },
            { value: "upcoming", label: tr("Upcoming") },
            { value: "expiring", label: tr("Expiring soon") },
            { value: "expired", label: tr("Expired") },
            { value: "cancelled", label: tr("Cancelled") },
            { value: "inactive", label: tr("Inactive") },
          ]
        : isMaintenance
          ? [
              { value: "open", label: tr("Open") },
              { value: "in_progress", label: tr("In progress") },
              { value: "completed", label: tr("Completed") },
            ]
          : [];

  const cities = Array.from(
    new Set(properties.map((p) => p.city).filter((v): v is string => !!v)),
  ).sort((a, b) => a.localeCompare(b));

  const hasFilters =
    isProperties || isUnits || isTenants || isContracts ||
    isMaintenance || isPayments || isAlerts || isReports || isMeters;

  const activeFilterCount = Array.from(params.entries()).filter(([key, value]) => {
    if (["action", "record", "expense"].includes(key)) {
      return false;
    }
    if (
      (key === "contract_id" || key === "unit_id") &&
      !isPayments
    ) {
      return false;
    }
    if (key === "status" && isUnits && value === "all") return false;
    if (key === "archived" && value !== "true") return false;
    return [
      "archived", "city", "status", "property_id", "from", "to",
      "category", "period", "property", "q", "kind", "preset",
      "start", "end", "view", "contract_id", "unit_id",
    ].includes(key) &&
    !!value &&
    !(key === "preset" && value === "6") &&
    !(key === "view" && value === "payments");
  }).length;

  const renderSelect = (
    label: string,
    key: string,
    options: FilterOption[],
    placeholder?: string,
  ) => (
    <label className="block min-w-0 space-y-1 text-xs font-bold">
      <span>{tr(label)}</span>
      <select
        className="field w-full"
        value={params.get(key) || ""}
        onChange={(e) => updateFilter(key, e.target.value)}
      >
        <option value="">{tr(placeholder || "All")}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <div ref={ref} className="global-search relative shrink-0">
      <button
        type="button"
        className="global-search-trigger btn relative inline-flex h-11 w-11 items-center justify-center p-0"
        aria-label={tr("Global search")}
        title={tr("Global search")}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => open ? closeSearch() : openSearch()}
      >
        <svg
          className="global-search-trigger-icon"
          viewBox="0 0 40 40"
          width="25"
          height="25"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
        >
          <circle cx="17" cy="17" r="11.5"
            fill="currentColor" fillOpacity=".08"
            stroke="currentColor" strokeWidth="2.2" />
          <path d="M25.5 25.5L34 34"
            stroke="currentColor" strokeWidth="2.8"
            strokeLinecap="round" />
        </svg>
      </button>

      {open && (
        <div
          className="global-search-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeSearch();
          }}
        >
          <section
            className="global-search-dialog panel"
            role="dialog"
            aria-modal="true"
            aria-labelledby="global-search-title"
            dir="auto"
          >
            <div className="global-search-heading">
              <div className="min-w-0">
                <h2 id="global-search-title" className="text-base font-bold">
                  {tr("Global search")}
                </h2>
                <p className="muted mt-1 text-xs">
                  {tr("Search properties, tenants, contracts or units…")}
                </p>
              </div>
              <button
                type="button"
                className="btn inline-flex h-10 w-10 shrink-0 items-center justify-center p-0"
                aria-label={tr("Close")}
                title={tr("Close")}
                onClick={closeSearch}
              >
                <X size={19} />
              </button>
            </div>

      <div className="relative global-search-input-wrap">
        <span
          className="global-search-icon pointer-events-none absolute start-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg"
          aria-hidden="true"
        >
          <Search className="h-4 w-4" strokeWidth={2.25} />
        </span>

        <input
          ref={inputRef}
          aria-label={tr("Global search")}
          aria-expanded={open}
          aria-controls="global-search-results"
          autoComplete="off"
          placeholder={tr("Search properties, tenants, contracts or units…")}
          value={query}
          onChange={(e) => {
            const value = e.target.value;
            if (!hasTypedRef.current) {
              hasTypedRef.current = true;
              if (timerRef.current) {
                clearTimeout(timerRef.current);
                timerRef.current = null;
              }
            }
            setQuery(value);

            if (path === "/alerts") {
              const next = new URLSearchParams(params);
              if (value.trim()) next.set("q", value);
              else next.delete("q");
              setParams(next, { replace: true });
            }
          }}
          className="field pe-20 ps-10"
        />

        {hasFilters && (
          <button
              type="button"
              aria-label={tr("Filters")}
            aria-expanded={filterOpen}
            title={tr("Filters")}
            onClick={() => {
              setFilterOpen((value) => !value);
            }}
            className={`absolute end-10 top-1 flex h-9 w-9 items-center justify-center rounded-lg ${
              filterOpen || activeFilterCount
                ? "text-[var(--brand-link)] bg-[var(--brand-soft)]"
                : "muted hover:bg-[var(--brand-soft)]"
            }`}
          >
            <SlidersHorizontal size={17} />
            {activeFilterCount > 0 && (
              <span className="absolute -end-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--brand-primary)] px-1 text-[10px] font-bold text-white">
                {activeFilterCount}
              </span>
            )}
          </button>        )}

        {query && (
          <button
            type="button"
            aria-label={tr("Clear search")}
            onClick={() => {
              setQuery("");
              setHits([]);
              if (path === "/alerts") updateFilter("q", "");
            }}
            className="absolute end-1 top-1 flex h-9 w-9 items-center justify-center"
          >
            <X size={16} />
          </button>
        )}
      </div>

      {filterOpen && hasFilters && (
        <div className="panel global-search-filters mt-3 space-y-3 p-4 shadow-none">
          <div className="flex items-center justify-between gap-3">
            <strong className="text-sm">{tr("Filters")}</strong>
            <button
              type="button"
              className="text-xs font-bold text-[var(--brand-link)]"
              onClick={() => {
                const next = new URLSearchParams(params);
                const keysToClear = isProperties
                  ? ["archived", "city"]
                  : isUnits
                    ? ["status"]
                    : isTenants || isContracts || isMaintenance
                      ? ["property_id", "status"]
                      : isPayments
                        ? ["property_id", "from", "to", "category", "contract_id", "unit_id"]
                        : isAlerts
                          ? ["property", "category", "period", "q"]
                          : isReports
                            ? ["kind", "preset", "start", "end", "property_id", "status", "category"]
                            : isMeters
                              ? ["property_id"]
                              : [];

                keysToClear.forEach((key) => next.delete(key));

                if (isPayments) {
                  const currentView =
                    params.get("view") ||
                    (params.get("expense") || params.get("unit_id")
                      ? "expenses"
                      : "payments");
                  next.set("view", currentView);
                }

                if (isReports) next.set("preset", "6");

                if (isAlerts) {
                  setQuery("");
                  setHits([]);
                  setError("");
                }

                setParams(next, { replace: true });
              }}
            >
              {tr("Clear filters")}
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {isProperties && (
              <>
                {renderSelect("Property records", "archived", [
                  { value: "false", label: tr("Active properties") },
                  { value: "true", label: tr("Archived properties") },
                ], "Active properties")}
                {renderSelect("City", "city", cities.map((city) => ({
                  value: city, label: city,
                })), "All cities")}
              </>
            )}

            {isUnits && renderSelect("Status", "status", statusOptions, "All units")}

            {isMeters && renderSelect(
              "Property",
              "property_id",
              propertyOptions,
              "All properties",
            )}

            {(isTenants || isContracts || isMaintenance) && (
              <>
                {renderSelect("Property", "property_id", propertyOptions, "All properties")}
                {renderSelect("Status", "status", statusOptions, "All statuses")}
              </>
            )}

            {isPayments && (
              <>
                {renderSelect("View", "view", [
                  { value: "payments", label: tr("Rent collections") },
                  { value: "expenses", label: tr("Expenses & invoices") },
                ], "Rent collections")}
                {renderSelect("Property", "property_id", propertyOptions, "All properties")}

                {(params.get("view") || (params.get("expense") || params.get("unit_id") ? "expenses" : "payments")) !== "expenses" && renderSelect(
                  "Contract",
                  "contract_id",
                  financeContracts
                    .filter((contract) =>
                      !params.get("property_id") ||
                      String(contract.property_id) === params.get("property_id")
                    )
                    .map((contract) => ({
                      value: String(contract.id),
                      label: `${tr("Contract #")}${contract.id} · ${contract.tenant_name}`,
                    })),
                  "All contracts",
                )}

                {(params.get("view") || (params.get("expense") || params.get("unit_id") ? "expenses" : "payments")) === "expenses" && renderSelect(
                  "Unit",
                  "unit_id",
                  financeUnits
                    .filter((unit) =>
                      !params.get("property_id") ||
                      String(unit.property_id) === params.get("property_id")
                    )
                    .map((unit) => ({
                      value: String(unit.id),
                      label: `${unit.property_name} · ${tr("Unit")} ${unit.number}`,
                    })),
                  "All units",
                )}

                <label className="block space-y-1 text-xs font-bold">
                  <span>{tr("From")}</span>
                  <input
                    type="date"
                    className="field w-full"
                    value={params.get("from") || ""}
                    onChange={(e) => updateFilter("from", e.target.value)}
                  />
                </label>
                <label className="block space-y-1 text-xs font-bold">
                  <span>{tr("To")}</span>
                  <input
                    type="date"
                    className="field w-full"
                    min={params.get("from") || undefined}
                    value={params.get("to") || ""}
                    onChange={(e) => updateFilter("to", e.target.value)}
                  />
                </label>
                {(params.get("view") || (params.get("expense") || params.get("unit_id") ? "expenses" : "payments")) === "expenses" && (
                  <label className="block space-y-1 text-xs font-bold">
                    <span>{tr("Category")}</span>
                    <select
                      className="field w-full"
                      value={params.get("category") || ""}
                      onChange={(e) => updateFilter("category", e.target.value)}
                    >
                      <option value="">{tr("All categories")}</option>
                      {expenseCategories.map((category) => (
                        <option key={category} value={category}>{category}</option>
                      ))}
                    </select>
                  </label>
                )}
              </>
            )}

            {isAlerts && (
              <>
                {renderSelect("Property", "property", propertyOptions, "All properties")}
                {renderSelect("Alert categories", "category", [
                  { value: "payments", label: tr("Payment follow-up") },
                  { value: "contracts", label: tr("Contract follow-up") },
                  { value: "maintenance", label: tr("Maintenance follow-up") },
                  { value: "meters", label: tr("Meter reading needs attention") },
                ], "All alerts")}
                {renderSelect("Due date", "period", [
                  { value: "late", label: tr("Overdue only") },
                  { value: "today", label: tr("Due today") },
                  { value: "7", label: tr("Next 7 days") },
                  { value: "30", label: tr("Next 30 days") },
                ], "All dates")}
              </>
            )}

            {isReports && (
              <>
                {renderSelect("Report type", "kind", [
                  { value: "monthly", label: tr("Monthly report") },
                  { value: "annual", label: tr("Annual report") },
                  { value: "revenue", label: tr("Revenue") },
                  { value: "expenses", label: tr("Expenses") },
                  { value: "collections", label: tr("Collections") },
                  { value: "overdue", label: tr("Overdue rent") },
                  { value: "contracts", label: tr("Contracts") },
                  { value: "properties", label: tr("Properties & units") },
                  { value: "performance", label: tr("Property performance") },
                ], "Monthly report")}
                {renderSelect("Period", "preset", [
                  { value: "6", label: tr("Last 6 months") },
                  { value: "12", label: tr("Last 12 months") },
                  { value: "year", label: tr("This year") },
                  { value: "custom", label: tr("Custom period") },
                ], "Last 6 months")}
                {params.get("preset") === "custom" && (
                  <>
                    <label className="block space-y-1 text-xs font-bold">
                      <span>{tr("From")}</span>
                      <input
                        type="date"
                        className="field w-full"
                        value={params.get("start") || ""}
                        onChange={(e) => updateFilter("start", e.target.value)}
                      />
                    </label>
                    <label className="block space-y-1 text-xs font-bold">
                      <span>{tr("To")}</span>
                      <input
                        type="date"
                        className="field w-full"
                        min={params.get("start") || undefined}
                        value={params.get("end") || ""}
                        onChange={(e) => updateFilter("end", e.target.value)}
                      />
                    </label>
                  </>
                )}
                {renderSelect("Property", "property_id", propertyOptions, "All properties")}
                {params.get("kind") === "contracts" && renderSelect("Contract status", "status", [
                  { value: "active", label: tr("Active") },
                  { value: "upcoming", label: tr("Upcoming") },
                  { value: "expired", label: tr("Expired") },
                  { value: "cancelled", label: tr("Cancelled") },
                  { value: "inactive", label: tr("Inactive") },
                ], "All statuses")}
                {params.get("kind") === "expenses" && (
                  <label className="block space-y-1 text-xs font-bold">
                    <span>{tr("Expense category")}</span>
                    <select
                      className="field w-full"
                      value={params.get("category") || ""}
                      onChange={(e) => updateFilter("category", e.target.value)}
                    >
                      <option value="">{tr("All categories")}</option>
                      {expenseCategories.map((category) => (
                        <option key={category} value={category}>{category}</option>
                      ))}
                    </select>
                  </label>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {open && searchable(query) && (
        <div
          id="global-search-results"
          className="panel search-results global-search-results mt-3 max-h-[48dvh] overflow-y-auto p-2"
          aria-label={tr("Search results")}
        >
          {busy ? (
            <p role="status" className="p-4 text-sm muted">{tr("Searching…")}</p>
          ) : error ? (
            <p role="alert" className="p-4 text-sm text-red-600">{tr(error)}</p>
          ) : hits.length === 0 ? (
            <p className="p-4 text-sm muted">
              {tr("No matching results within your permitted records.")}
            </p>
          ) : (
            <>
              {[
                "Property", "Unit", "Tenant", "Contract",
                "Meter", "Payment", "Expense", "Maintenance",
              ].map((type) => {
                const group = hits.filter((h) => h.type === type);
                return group.length > 0 ? (
                  <section key={tr(type)}>
                    <h2 className="px-3 py-2 text-xs font-bold muted">{tr(type)}</h2>
                    {group.map((hit) => (
                      <Link
                        key={`${tr(type)}-${hit.id}`}
                        to={hit.href}
                        className="block rounded-xl p-3 hover:bg-[var(--brand-soft)]"
                      >
                        <span className="block break-words text-sm font-bold">
                          {hit.type === "Contract"
                            ? tr("Contract #") + hit.id
                            : hit.type === "Payment"
                              ? tr("Collection #") + hit.id
                              : hit.type === "Unit"
                                ? tr("Unit ") + hit.title.replace(/^Unit /, "")
                                : hit.title}
                        </span>
                        <span className="muted mt-1 block break-words text-xs">
                          {hit.type === "Meter"
                            ? tr(hit.subtitle)
                            : hit.type === "Maintenance"
                              ? tr(({ open: "Open", in_progress: "In progress", completed: "Completed" } as Record<string, string>)[hit.subtitle] || hit.subtitle)
                              : hit.subtitle}
                        </span>
                      </Link>
                    ))}
                  </section>
                ) : null;
              })}
              <p className="muted p-3 text-xs">
                {tr("Up to 10 results per type. Refine your search to find other records.")}
              </p>
            </>
          )}
        </div>
      )}
          </section>
        </div>
      )}
    </div>
  );
}
