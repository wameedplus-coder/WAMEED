
import CashTrend from "../components/platform/CashTrend";
import CalendarWidget from "../components/platform/CalendarWidget";
import {
  numberLocale,
  dateLocale,
  tr,
  direction,
} from "../i18n/runtime";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  Building2,
  KeyRound,
  LayoutGrid,
  Activity,
  Clock3,
  AlertCircle,
  RefreshCw,
  Wrench,
  FilePlus2,
  FileText,
  CheckCircle2,
  Eye,
  EyeOff,
  Users,
  Wallet,
  Gauge,
} from "lucide-react";
import { usePermissions } from "../contexts/PermissionsContext";
import NotificationCenter from "../components/platform/NotificationCenter";
import {
  ContractRecord,
  DashboardSummary,
  RecentActivityRecord,
  realEstateService,
} from "../services/realEstateService";

const number = (value: number) =>
  new Intl.NumberFormat(numberLocale(), {
    maximumFractionDigits: 2,
  }).format(value);

const upcomingDate = (value: string) =>
  new Intl.DateTimeFormat(dateLocale(), {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Riyadh",
  }).format(new Date(`${value}T12:00:00`));

export default function Dashboard() {
  const { can } = usePermissions();

  const [now, setNow] = useState(() => new Date());
  const [summary, setSummary] =
    useState<DashboardSummary | null>(null);
  const [contracts, setContracts] = useState<ContractRecord[]>([]);
  const [recentActivity, setRecentActivity] =
    useState<RecentActivityRecord[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [updatedAt, setUpdatedAt] =
    useState<Date | null>(null);

  const [showPortfolioValues, setShowPortfolioValues] = useState(true);

  const mounted = useRef(false);

  useEffect(() => {
    const timer = window.setInterval(
      () => setNow(new Date()),
      60_000,
    );

    return () => window.clearInterval(timer);
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const result =
        await realEstateService.getDashboardSummary();
      let contractRows: ContractRecord[] = [];
      if (can("contracts")) {
        try {
          contractRows = await realEstateService.getContracts();
        } catch {
          contractRows = [];
        }
      }

      let activityRows: RecentActivityRecord[] = [];
      try {
        activityRows = await realEstateService.getRecentActivity();
      } catch {
        activityRows = [];
      }

      if (mounted.current) {
        setSummary(result);
        setContracts(contractRows);
        setRecentActivity(activityRows);
        setUpdatedAt(new Date());
      }
    } catch (e: unknown) {
      if (mounted.current) {
        const detail = (
          e as {
            response?: {
              data?: {
                detail?: unknown;
              };
            };
          }
        )?.response?.data?.detail;

        setError(
          typeof detail === "string"
            ? detail
            : tr(
                "Unable to load the dashboard. Check your connection and try again.",
              ),
        );
      }
    } finally {
      if (mounted.current) {
        setLoading(false);
      }
    }
  }, [can]);

  useEffect(() => {
    mounted.current = true;
    void refresh();

    return () => {
      mounted.current = false;
    };
  }, [refresh]);

  const primaryActions = [
    {
      title: "Add property",
      href: "/properties?action=create",
      icon: Building2,
      allowed: can("properties", "create"),
    },
    {
      title: "Lease a unit",
      href: "/contracts?action=create",
      icon: FilePlus2,
      allowed: can("contracts", "create"),
    },
    {
      title: "Add tenant",
      href: "/tenants?action=create",
      icon: Users,
      allowed: can("tenants", "create"),
    },
    {
      title: "Record payment",
      href: "/payments?action=create",
      icon: Wallet,
      allowed: can("payments", "create"),
    },
    {
      title: "Record expense",
      href: "/payments?action=create&tab=expenses",
      icon: Wallet,
      allowed: can("expenses", "create"),
    },
    {
      title: "Record meter reading",
      href: "/calculation",
      icon: Gauge,
      allowed: can("meters", "create"),
    },
  ].filter((item) => item.allowed);





  return (
    <div
      className="wameed-dashboard mx-auto max-w-7xl space-y-7"
      dir={direction()}
    >
      {/* Welcome, date, quick actions and refresh */}
      <header className="dashboard-welcome dashboard-header-layout relative rounded-[1.5rem] border p-4 sm:p-5">
        <div className="dashboard-header-grid">
          <div className="dashboard-header-tools">


            {summary && (
                        <section
                          aria-labelledby="portfolio-summary-title"
                          className="dashboard-panel flex h-full min-w-0 flex-col overflow-hidden rounded-2xl border"
                        >
                          <div className="flex items-center justify-between gap-3 border-b dashboard-divider px-4 py-3">
                            <h2 id="portfolio-summary-title" className="text-base font-black">
                              {tr("Portfolio summary")}
                            </h2>
                            <button
                              type="button"
                              onClick={() => setShowPortfolioValues((value) => !value)}
                              aria-label={tr(showPortfolioValues ? "Hide values" : "Show values")}
                              title={tr(showPortfolioValues ? "Hide values" : "Show values")}
                              className="dashboard-muted inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition hover:bg-black/5 dark:hover:bg-white/10"
                            >
                              {showPortfolioValues
                                ? <Eye className="h-4 w-4" aria-hidden="true" />
                                : <EyeOff className="h-4 w-4" aria-hidden="true" />}
                            </button>
                          </div>

                          {(() => {
                            const availableUnits = summary.units - summary.maintenance_units;
                            const occupancyPercent = availableUnits > 0
                              ? Math.min(100, Math.max(0, Math.round((summary.occupied_units / availableUnits) * 100)))
                              : 0;

                            return (
                              <>
                                <div className="border-b dashboard-divider px-4 py-4">
                                  <div className="flex items-center justify-between gap-4">
                                    <div className="min-w-0">
                                      <p className="dashboard-muted text-xs font-semibold">
                                        {tr("Occupancy rate")}
                                      </p>
                                      <strong className="mt-1 block text-3xl font-black tabular-nums" dir="ltr">
                                        {showPortfolioValues
                                          ? availableUnits > 0 ? `${occupancyPercent}%` : "—"
                                          : "••••"}
                                      </strong>
                                    </div>
                                    <div className="flex min-w-0 flex-1 flex-col gap-2">
                                      <div
                                        className="h-3 w-full overflow-hidden rounded-full"
                                        style={{ backgroundColor: "rgba(128, 148, 170, 0.18)" }}
                                        role="progressbar"
                                        aria-label={tr("Occupancy rate")}
                                        aria-valuemin={0}
                                        aria-valuemax={100}
                                        aria-valuenow={occupancyPercent}
                                      >
                                        <div
                                          className="h-full rounded-full transition-all duration-500"
                                          style={{
                                            width: `${showPortfolioValues ? occupancyPercent : 0}%`,
                                            backgroundColor: "#1B5795",
                                          }}
                                        />
                                      </div>
                                      <p className="dashboard-muted text-xs text-end">
                                        {tr("Occupied units")} / {tr("Vacant units")}
                                      </p>
                                    </div>
                                  </div>

                                  <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                                    <Link
                                      to="/units?status=occupied"
                                      className="flex min-w-0 items-center gap-2 rounded-xl border px-3 py-3 transition hover:brightness-[0.98]"
                                      style={{ backgroundColor: "rgba(27,87,149,.09)", borderColor: "rgba(27,87,149,.25)" }}
                                    >
                                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
                                        style={{ backgroundColor: "rgba(27,87,149,.13)", color: "#1B5795" }}>
                                        <Building2 className="h-4 w-4" aria-hidden="true" />
                                      </span>
                                      <span className="flex min-w-0 flex-1 flex-col gap-1">
                                        <span className="text-xs font-semibold" style={{ color: "#1B5795" }}>
                                          {tr("Occupied units")}
                                        </span>
                                        <strong className="text-lg font-black tabular-nums" style={{ color: "#102D4E" }} dir="ltr">
                                          {showPortfolioValues ? number(summary.occupied_units) : "••••"}
                                        </strong>
                                      </span>
                                    </Link>

                                    <Link
                                      to="/units?status=available"
                                      className="flex min-w-0 items-center gap-2 rounded-xl border px-3 py-3 transition hover:brightness-[0.98]"
                                      style={{ backgroundColor: "rgba(22,133,162,.09)", borderColor: "rgba(22,133,162,.25)" }}
                                    >
                                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
                                        style={{ backgroundColor: "rgba(22,133,162,.13)", color: "#1685A2" }}>
                                        <KeyRound className="h-4 w-4" aria-hidden="true" />
                                      </span>
                                      <span className="flex min-w-0 flex-1 flex-col gap-1">
                                        <span className="text-xs font-semibold" style={{ color: "#1685A2" }}>
                                          {tr("Vacant units")}
                                        </span>
                                        <strong className="text-lg font-black tabular-nums" style={{ color: "#102D4E" }} dir="ltr">
                                          {showPortfolioValues ? number(summary.vacant_units) : "••••"}
                                        </strong>
                                      </span>
                                    </Link>

                                    <Link
                                      to="/units?status=maintenance"
                                      className="flex min-w-0 items-center gap-2 rounded-xl border px-3 py-3 transition hover:brightness-[0.98]"
                                      style={{ backgroundColor: "rgba(217,145,35,.09)", borderColor: "rgba(217,145,35,.28)" }}
                                    >
                                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
                                        style={{ backgroundColor: "rgba(217,145,35,.14)", color: "#B7791F" }}>
                                        <Wrench className="h-4 w-4" aria-hidden="true" />
                                      </span>
                                      <span className="flex min-w-0 flex-1 flex-col gap-1">
                                        <span className="text-xs font-semibold" style={{ color: "#B7791F" }}>
                                          {tr("Maintenance units")}
                                        </span>
                                        <strong className="text-lg font-black tabular-nums" style={{ color: "#102D4E" }} dir="ltr">
                                          {showPortfolioValues ? number(summary.maintenance_units) : "••••"}
                                        </strong>
                                      </span>
                                    </Link>
                                  </div>
                                </div>

                                <div className="flex flex-1 flex-col divide-y dashboard-divider">
                                  {([
                                    ["Properties", summary.properties, "/properties"],
                                    ["Total units", summary.units, "/units"],
                                  ] as const).map(([label, value, href]) => (
                                    <Link
                                      key={label}
                                      to={href}
                                      className={`dashboard-row portfolio-metric-tile portfolio-metric-${label === "Properties" ? "properties" : "units"} flex items-center justify-between gap-3 px-4 py-2.5 transition`}
                                    >
                                      <span className="portfolio-metric-icon" aria-hidden="true">
                                        {label === "Properties"
                                          ? <Building2 className="h-4 w-4" />
                                          : <LayoutGrid className="h-4 w-4" />}
                                      </span>
                                      <span className="portfolio-metric-label">{tr(label)}</span>
                                      <strong className="portfolio-metric-value tabular-nums" dir="ltr">
                                        {showPortfolioValues ? number(value) : "••••"}
                                      </strong>
                                    </Link>
                                  ))}
                                </div>
                              </>
                            );
                          })()}
                        </section>
                      )}



            {primaryActions.length > 0 && (
              <section
                aria-label={tr("Quick actions")}
                className="dashboard-quick-actions dashboard-header-actions dashboard-panel flex min-w-0 flex-col overflow-hidden rounded-2xl border p-4"
              >
                <div className="dashboard-quick-actions-list">
                  {primaryActions.map(({ title, href, icon: Icon }) => (
                    <Link
                      key={href}
                      to={href}
                      className="dashboard-quick-action group"
                    >
                      <span className="dashboard-quick-action-icon">
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <span className="text-xs font-bold">{tr(title)}</span>
                      <ArrowRight
                        className="dashboard-quick-action-arrow"
                        aria-hidden="true"
                      />
                    </Link>
                  ))}
                </div>
              </section>
            )}

            {/* Contracts summary: second row, second card */}
            {can("contracts") && (
              <section
                aria-labelledby="contracts-summary-title"
                className="dashboard-panel flex min-w-0 flex-col overflow-hidden rounded-2xl border"
              >
                <div className="flex items-center justify-between gap-3 border-b dashboard-divider px-5 py-4">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="dashboard-icon flex h-10 w-10 shrink-0 items-center justify-center rounded-xl">
                      <FileText className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <h2 id="contracts-summary-title" className="text-base font-black">
                        {tr("Contracts")}
                      </h2>
                      <p className="dashboard-muted mt-1 text-xs">
                        {tr("Contracts overview")}
                      </p>
                    </div>
                  </div>
                  <Link
                    to="/contracts"
                    className="dashboard-link shrink-0 rounded-lg px-2 py-1.5 text-xs font-bold transition hover:bg-black/5 dark:hover:bg-white/5"
                  >
                    {tr("View all")}
                  </Link>
                </div>

                {(() => {
                  const todayInRiyadh = new Intl.DateTimeFormat("en-CA", {
                    timeZone: "Asia/Riyadh",
                    year: "numeric",
                    month: "2-digit",
                    day: "2-digit",
                  }).format(now);

                  const daysUntilEnd = (value: string) => {
                    if (!value) return Number.POSITIVE_INFINITY;
                    const end = Date.parse(`${value.slice(0, 10)}T00:00:00Z`);
                    const today = Date.parse(`${todayInRiyadh}T00:00:00Z`);
                    return Math.ceil((end - today) / 86400000);
                  };

                  const actualStatus = (contract: ContractRecord) =>
                    contract.status === "active" &&
                    daysUntilEnd(contract.end_date) < 0
                      ? "expired"
                      : contract.status;

                  const isExpiringSoon = (contract: ContractRecord) => {
                    if (actualStatus(contract) !== "active") return false;
                    const remaining = daysUntilEnd(contract.end_date);
                    return remaining >= 0 && remaining <= 30;
                  };

                  const items = [
                    {
                      status: "active",
                      label: "Active",
                      count: contracts.filter((contract) =>
                        actualStatus(contract) === "active" &&
                        !isExpiringSoon(contract)
                      ).length,
                      color: "text-[#1B5795] dark:text-[#8CD8EB]",
                      dot: "bg-[#1B5795] dark:bg-[#8CD8EB]",
                    },
                    {
                      status: "expiring",
                      label: "Expiring soon",
                      count: contracts.filter(isExpiringSoon).length,
                      color: "text-[#B7791F] dark:text-[#E7B65F]",
                      dot: "bg-[#B7791F] dark:bg-[#E7B65F]",
                    },
                    {
                      status: "upcoming",
                      label: "Upcoming",
                      count: contracts.filter((contract) =>
                        actualStatus(contract) === "upcoming"
                      ).length,
                      color: "text-[#168BA8] dark:text-[#65C8DF]",
                      dot: "bg-[#168BA8] dark:bg-[#65C8DF]",
                    },
                    {
                      status: "expired",
                      label: "Expired",
                      count: contracts.filter((contract) =>
                        actualStatus(contract) === "expired"
                      ).length,
                      color: "text-slate-500 dark:text-slate-400",
                      dot: "bg-slate-400 dark:bg-slate-500",
                    },
                  ];

                  return (
                    <div className="space-y-3 p-4">
                      <div className="grid grid-cols-2 gap-4">
                        {items.map((item) => {
                          const total = items.reduce((sum, entry) => sum + entry.count, 0);
                          const percentage = total > 0 ? (item.count / total) * 100 : 0;
                          const palette = item.status === "active"
                            ? { card: "border-[#1B5795]/25 bg-[rgba(27,87,149,.09)] hover:bg-[rgba(27,87,149,.13)] dark:border-[#6D9BCB]/40 dark:bg-[rgba(27,87,149,.22)] dark:hover:bg-[rgba(27,87,149,.30)]", icon: "bg-[#1B5795] text-white shadow-sm dark:bg-[#3979B5] dark:text-white", bar: "bg-[#1B5795]" }
                            : item.status === "expiring"
                            ? { card: "border-[rgba(217,145,35,.28)] bg-[rgba(217,145,35,.09)] hover:bg-[rgba(217,145,35,.14)] dark:border-[#D9A34D]/40 dark:bg-[rgba(183,121,31,.20)] dark:hover:bg-[rgba(183,121,31,.28)]", icon: "bg-[#B7791F] text-white shadow-sm dark:bg-[#C18A32] dark:text-white", bar: "bg-[#B7791F]" }
                            : item.status === "upcoming"
                            ? { card: "border-[rgba(14,116,144,.28)] bg-[rgba(14,116,144,.09)] hover:bg-[rgba(14,116,144,.14)] dark:border-[#4D9EAD]/40 dark:bg-[rgba(14,116,144,.20)] dark:hover:bg-[rgba(14,116,144,.28)]", icon: "bg-[#0E7490] text-white shadow-sm dark:bg-[#16859B] dark:text-white", bar: "bg-[#0E7490]" }
                            : { card: "border-[rgba(16,45,78,.22)] bg-[rgba(16,45,78,.06)] hover:bg-[rgba(16,45,78,.10)] dark:border-[#829BB5]/35 dark:bg-[rgba(16,45,78,.35)] dark:hover:bg-[rgba(16,45,78,.45)]", icon: "bg-[#102D4E] text-white shadow-sm dark:bg-[#42617F] dark:text-white", bar: "bg-[#102D4E]" };

                          return (
                            <Link
                              key={item.status}
                              to={`/contracts?status=${item.status}`}
                              className={`group flex min-h-[150px] min-w-0 flex-col justify-between rounded-2xl border p-3.5 text-start transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1B5795] dark:focus-visible:ring-[#8CD8EB] ${palette.card}`}
                            >
                              <div className="flex min-w-0 items-center gap-2">
                                <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${palette.icon}`}>
                                  <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                    {item.status === "active" && <><circle cx="12" cy="12" r="9" /><path d="m8 12 2.5 2.5L16 9" /></>}
                                    {item.status === "expiring" && <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>}
                                    {item.status === "upcoming" && <><rect x="3" y="4" width="18" height="17" rx="2" /><path d="M16 2v4M8 2v4M3 10h18" /></>}
                                    {item.status === "expired" && <><path d="M4 7h16M10 11v6m4-6v6M5 7l1 14h12l1-14M9 7V4h6v3" /></>}
                                  </svg>
                                </span>
                                <span className="dashboard-muted min-w-0 truncate text-xs font-semibold">
                                  {tr(item.label)}
                                </span>
                              </div>
                              <div className="mt-3">
                                <strong className={`block text-3xl font-black leading-none tracking-tight tabular-nums text-black dark:text-black sm:text-4xl`}>
                                  {number(item.count)}
                                </strong>
                              </div>
                              <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-black/[0.07] dark:bg-white/[0.10]">
                                <div
                                  className={`h-full rounded-full transition-all duration-300 ${palette.bar}`}
                                  style={{ width: `${percentage}%` }}
                                />
                              </div>
                            </Link>
                          );
                        })}
                      </div>
                      <div className="flex items-center justify-between gap-4 rounded-2xl border border-[#F1F2F4] bg-[#FCFCFD] px-4 py-3.5 dark:border-[#374151] dark:bg-[#202833]">
                        <div className="flex min-w-0 items-center gap-3">
                          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#F1F2F4] text-[#AEB4BC] dark:bg-[#303A46] dark:text-[#D1D5DB]">
                            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                              <path d="M7 3h7l5 5v13H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z" />
                              <path d="M14 3v6h5M9 14h6M9 18h6" />
                            </svg>
                          </span>
                          <span className="dashboard-muted min-w-0 text-sm font-bold">
                            {tr("Total contracts")}
                          </span>
                        </div>
                        <strong className="shrink-0 text-2xl font-black leading-none tracking-tight tabular-nums text-[#AEB4BC] dark:text-[#D1D5DB] sm:text-3xl">
                          {number(items.reduce((sum, item) => sum + item.count, 0))}
                        </strong>
                      </div>
                    </div>
                  );
                })()}
              </section>
            )}

          </div>

          <div className="dashboard-header-refresh">
            <button
              type="button"
              onClick={() => void refresh()}
              disabled={loading}
              aria-label={tr("Refresh data")}
              data-tooltip={tr("Refresh data")}
              className="dashboard-button dashboard-refresh-icon inline-flex items-center justify-center rounded-lg border disabled:cursor-wait disabled:opacity-60"
            >
              <RefreshCw
                className={`h-4 w-4 ${loading ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
            </button>



            {updatedAt && (
              <p className="dashboard-muted text-xs" role="status" dir="ltr">
                {updatedAt.toLocaleTimeString(numberLocale(), {
                  hour: "2-digit",
                  minute: "2-digit",
                  timeZone: "Asia/Riyadh",
                })}
              </p>
            )}
          </div>
        </div>
      </header>




      {/* Error */}
      {error && (
        <div
          role="alert"
          className="dashboard-error flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-5"
        >
          <div className="flex items-start gap-3">
            <AlertCircle
              className="mt-0.5 h-5 w-5 shrink-0"
              aria-hidden="true"
            />
            <div>
              <p className="font-bold">
                {tr("Unable to")}{" "}
                {summary ? tr("Refresh") : tr("Load")}{" "}
                {tr("Data")}
              </p>
              <p className="mt-1 text-sm">{tr(error)}</p>
            </div>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={() => void refresh()}
            className="min-h-11 rounded-xl border border-current px-4 py-2 text-sm font-bold disabled:opacity-50"
          >
            {tr("Retry")}
          </button>
        </div>
      )}

      {/* Loading */}
      {!summary && loading && (
        <section
          aria-label={tr("Loading your dashboard")}
          role="status"
          aria-busy="true"
          className="space-y-5"
        >
          <span className="sr-only">
            {tr("Loading your dashboard")}
          </span>

          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-4">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <div
                key={i}
                className="dashboard-panel animate-pulse rounded-2xl p-5"
              >
                <div className="dashboard-skeleton h-4 w-24 rounded" />
                <div className="dashboard-skeleton mt-6 h-9 w-16 rounded" />
                <div className="dashboard-skeleton mt-4 h-3 w-3/4 rounded" />
              </div>
            ))}
          </div>
        </section>
      )}

      {summary && (
        <div className="space-y-8" aria-busy={loading}>
          {/* Attention and financial overview */}
          <div className="grid grid-cols-1 items-stretch gap-5 md:grid-cols-2">
            {/* Needs attention */}
            {can("contracts") && (
              <section
                aria-labelledby="attention-title"
                className="dashboard-panel flex min-w-0 flex-col overflow-hidden rounded-2xl border"
              >
                <div className="flex items-center justify-between gap-3 border-b dashboard-divider px-4 py-3">
                  <div className="min-w-0">
                    <h2 id="attention-title" className="text-base font-black">
                      {tr("Needs attention")}
                    </h2>
                    <p className="dashboard-muted mt-0.5 text-xs">
                      {tr("Items that may need your follow-up")}
                    </p>
                  </div>
                  <Link
                    to="/contracts"
                    className="dashboard-link shrink-0 text-xs font-bold"
                  >
                    {tr("View all")}
                  </Link>
                </div>

                {(() => {
                  const todayInRiyadh = new Intl.DateTimeFormat("en-CA", {
                    timeZone: "Asia/Riyadh",
                    year: "numeric",
                    month: "2-digit",
                    day: "2-digit",
                  }).format(now);

                  const daysUntilEnd = (value: string) => {
                    if (!value) return Number.POSITIVE_INFINITY;
                    const end = Date.parse(`${value.slice(0, 10)}T00:00:00Z`);
                    const today = Date.parse(`${todayInRiyadh}T00:00:00Z`);
                    return Math.ceil((end - today) / 86400000);
                  };

                  const actualStatus = (contract: ContractRecord) =>
                    contract.status === "active" &&
                    daysUntilEnd(contract.end_date) < 0
                      ? "expired"
                      : contract.status;

                  const attentionContracts = contracts
                    .filter((contract) =>
                      actualStatus(contract) === "expired" ||
                      actualStatus(contract) === "upcoming"
                    )
                    .sort((a, b) => {
                      const aStatus = actualStatus(a);
                      const bStatus = actualStatus(b);
                      if (aStatus !== bStatus) {
                        return aStatus === "expired" ? -1 : 1;
                      }
                      return a.end_date.localeCompare(b.end_date);
                    });

                  return (
                    <div className="space-y-3 p-4">
                      <p className="dashboard-muted text-xs font-semibold">
                        {tr("Items that may need your follow-up")}
                      </p>
                      {attentionContracts.length > 0 ? (
                        <div className="divide-y dashboard-divider border-t dashboard-divider">
                          {attentionContracts.slice(0, 3).map((contract) => {
                            const status = actualStatus(contract);

                            return (
                              <Link
                                key={contract.id}
                                to={`/contracts/${contract.id}`}
                                className="dashboard-row flex min-w-0 items-center justify-between gap-3 px-1 py-3"
                              >
                                <div className="flex min-w-0 items-center gap-2.5">
                                  <span className="dashboard-icon flex h-8 w-8 shrink-0 items-center justify-center rounded-lg">
                                    <FileText className="h-4 w-4" aria-hidden="true" />
                                  </span>
                                  <div className="min-w-0">
                                    <p className="truncate text-xs font-bold">
                                      {contract.tenant_name}
                                    </p>
                                    <p className="dashboard-muted mt-0.5 truncate text-[11px]">
                                      {contract.property_name}
                                    </p>
                                  </div>
                                </div>
                                <div className="shrink-0 text-end">
                                  <span className="block text-[11px] font-bold">
                                    {tr(status === "expired" ? "Expired" : "Upcoming")}
                                  </span>
                                  <span className="dashboard-muted mt-0.5 block text-[10px]">
                                    {upcomingDate(
                                      (status === "expired"
                                        ? contract.end_date
                                        : contract.start_date).slice(0, 10)
                                    )}
                                  </span>
                                </div>
                              </Link>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="flex items-center gap-2 border-t dashboard-divider px-1 pt-3">
                          <CheckCircle2 className="h-5 w-5 shrink-0 dashboard-positive" />
                          <p className="text-xs font-semibold">
                            {tr("No contracts need attention")}
                          </p>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </section>
            )}


            {/* Recent activity */}
            {(can("properties") || can("units") || can("tenants") ||
              can("contracts") || can("payments") || can("expenses") ||
              can("maintenance") || can("meters")) && (
              <section
                aria-labelledby="recent-activity-title"
                className="dashboard-panel flex min-w-0 flex-col overflow-hidden rounded-2xl border"
              >
                <div className="flex items-center gap-3 border-b dashboard-divider px-4 py-3">
                  <span className="dashboard-icon flex h-9 w-9 shrink-0 items-center justify-center rounded-xl">
                    <Activity className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <h2 id="recent-activity-title" className="text-base font-black">
                      {tr("Recent activity")}
                    </h2>
                    <p className="dashboard-muted mt-0.5 text-xs">
                      {tr("Latest changes across your portfolio")}
                    </p>
                  </div>
                  <Link
                    to="/reports/activity"
                    className="ms-auto shrink-0 text-xs font-bold text-[var(--brand-link)] hover:underline"
                  >
                    {tr("View all")}
                  </Link>
                </div>

                {recentActivity.length > 0 ? (
                  <div className="divide-y dashboard-divider">
                    {recentActivity.slice(0, 5).map((item) => {
                      const actionLabels: Record<string, string> = {
                        "property.create": "Created property",
                        "property.update": "Updated property",
                        "property.delete": "Deleted property",
                        "property.archive": "Archived property",
                        "property.restore": "Restored property",
                        "unit.create": "Created unit",
                        "unit.update": "Updated unit",
                        "unit.delete": "Deleted unit",
                        "unit.archive": "Archived unit",
                        "unit.restore": "Restored unit",
                        "tenant.create": "Created tenant",
                        "tenant.update": "Updated tenant",
                        "tenant.delete": "Deleted tenant",
                        "tenant.archive": "Archived tenant",
                        "tenant.restore": "Restored tenant",
                        "contract.create": "Created contract",
                        "contract.unit": "Linked unit to contract",
                        "contract.renew": "Renewed contract",
                        "contract.delete": "Deleted contract",
                        "contract.archive": "Archived contract",
                        "contract.restore": "Restored contract",
                        "payment.create": "Recorded payment",
                        "payment.update": "Updated payment",
                        "payment.delete": "Deleted payment",
                        "payment.archive": "Archived payment",
                        "payment.restore": "Restored payment",
                        "expense.create": "Recorded expense",
                        "expense.update": "Updated expense",
                        "expense.delete": "Deleted expense",
                        "expense.archive": "Archived expense",
                        "expense.restore": "Restored expense",
                        "maintenance.create": "Created maintenance request",
                        "maintenance.update": "Updated maintenance request",
                        "maintenance.archive": "Archived maintenance request",
                        "maintenance.restore": "Restored maintenance request",
                        "maintenance.permanent_delete": "Permanently deleted maintenance request",
                      };

                      const timestamp = new Date(item.created_at);
                      const dateLabel = Number.isNaN(timestamp.getTime())
                        ? ""
                        : new Intl.DateTimeFormat(dateLocale(), {
                            day: "numeric",
                            month: "short",
                            hour: "numeric",
                            minute: "2-digit",
                            timeZone: "Asia/Riyadh",
                          }).format(timestamp);

                      return (
                        <div
                          key={item.id}
                          className="dashboard-row flex min-w-0 items-center justify-between gap-3 px-4 py-2.5"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span className="dashboard-icon flex h-8 w-8 shrink-0 items-center justify-center rounded-lg">
                              <Clock3 className="h-4 w-4" aria-hidden="true" />
                            </span>
                            <div className="min-w-0">
                              <p className="truncate text-xs font-bold">
                                {tr(actionLabels[item.action] || "Updated record")}
                              </p>
                              <p className="dashboard-muted mt-0.5 truncate text-[11px]">
                                {item.target_name || tr("Record")}
                              </p>
                            </div>
                          </div>
                          <span className="dashboard-muted shrink-0 text-[10px] tabular-nums">
                            {dateLabel}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="px-4 py-5">
                    <p className="dashboard-muted text-xs font-semibold">
                      {tr("No recent activity")}
                    </p>
                  </div>
                )}
              </section>
            )}

            {/* Calendar beside needs attention */}
            {(can("contracts") || can("payments") || can("maintenance")) && (
              <CalendarWidget />
            )}
          </div>
        </div>
      )}

      {/* Financial trend and notifications */}
      <div className="grid grid-cols-1 items-stretch gap-5 md:grid-cols-2">
        {can("contracts") &&
          can("payments") &&
          can("expenses") && (
            <CashTrend revision={updatedAt?.getTime() || 0} />
          )}
        <NotificationCenter revision={updatedAt?.getTime()} />
      </div>

      {/* Empty properties */}
      {summary && summary.properties === 0 && (
        <section className="dashboard-panel flex flex-wrap items-center justify-between gap-5 rounded-2xl border border-dashed p-6">
          <div className="flex items-start gap-4">
            <span className="dashboard-icon rounded-xl p-3">
              <Building2
                className="h-6 w-6"
                aria-hidden="true"
              />
            </span>

            <div>
              <h2 className="font-black">
                {tr(
                  "Your workspace is ready. Start with your properties.",
                )}
              </h2>

              <p className="dashboard-muted mt-2 max-w-lg text-sm leading-7">
                {tr(
                  "Your account has no properties yet. Metrics will appear automatically as you add your actual records.",
                )}
              </p>
            </div>
          </div>

          <Link
            to="/properties"
            className="dashboard-primary inline-flex min-h-11 items-center gap-2 rounded-xl px-5 py-3 text-sm font-bold"
          >
            {tr("Go to properties")}
            <ArrowRight
              className="h-4 w-4"
              aria-hidden="true"
            />
          </Link>
        </section>
      )}
    </div>
  );
}
