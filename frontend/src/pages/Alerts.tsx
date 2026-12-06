import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  Bell,
  CalendarClock,
  FileClock,
  Wrench,
  Gauge,
  RefreshCw,
  ArrowUpLeft,
} from "lucide-react";
import { useLanguage } from "../contexts/LanguageContext";
import { tr, direction, numberLocale } from "../i18n/runtime";
import { platform } from "../services/platform";
import Pagination from "../components/platform/Pagination";
import type { PageSize } from "../components/platform/Pagination";
import FilterChipBar from "../components/platform/FilterChipBar";
import {
  PageHead,
  Loading,
  Notice,
  Empty,
  useData,
  day,
  money,
} from "../components/platform/UI";
type Alert = {
  id: string;
  type: string;
  title: string;
  description: string;
  href: string;
  date: string | null;
  amount: number | null;
  property_id: number | null;
  property_name: string | null;
  days_until: number | null;
  is_overdue: boolean;
  is_read?: boolean;
};
const groups: Record<string, string[]> = {
  payments: ["overdue", "due"],
  contracts: ["renewal", "expiring"],
  maintenance: ["maintenance"],
  meters: ["meter"],
};
const supported = new Set(Object.values(groups).flat());
const groupFor = (type: string) =>
  Object.keys(groups).find((g) => groups[g].includes(type)) || "";
export default function Alerts() {
  useLanguage();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<PageSize>(20);
  const navigate = useNavigate();
  const { data, error, loading, refresh } = useData(
    platform.followUpAlerts,
    [],
  );
  useEffect(() => {
    const onAlertsUpdated = () => refresh();
    window.addEventListener("wameed:alerts-updated", onAlertsUpdated);
    return () => window.removeEventListener("wameed:alerts-updated", onAlertsUpdated);
  }, [refresh]);
  const [params, setParams] = useSearchParams();
  const group = Object.keys(groups).includes(params.get("category") || "")
    ? params.get("category")!
    : "all";
  const period = ["late", "today", "7", "30"].includes(
    params.get("period") || "",
  )
    ? params.get("period")!
    : "all";
  const property = params.get("property") || "";
  const query = params.get("q") || "";
  const items: Alert[] = useMemo(
    () =>
      (data?.items || []).filter(
        (a: Alert) => supported.has(a.type),
      ),
    [data],
  );
  const visible = items
    .filter(
      (a) =>
        (group === "all" || groupFor(a.type) === group) &&
        (!property || String(a.property_id) === property) &&
        (!query ||
          `${a.title} ${tr(a.title)} ${a.description} ${a.property_name || ""}`
            .toLocaleLowerCase()
            .includes(query.toLocaleLowerCase())) &&
        (period === "all" ||
          (a.days_until !== null &&
            (period === "late"
              ? a.days_until < 0
              : period === "today"
                ? a.days_until === 0
                : a.days_until >= 0 && a.days_until <= Number(period)))),
    )
    .sort(
      (a, b) =>
        Number(b.is_overdue) - Number(a.is_overdue) ||
        (a.date || "9999").localeCompare(b.date || "9999") ||
        a.id.localeCompare(b.id),
    );
  useEffect(() => setPage(1), [group, period, property, query]);
  const visiblePage = visible.slice((page - 1) * pageSize, page * pageSize);
  const count = (category: string) =>
    items.filter((a) => category === "all" || groupFor(a.type) === category)
      .length;
  return (
    <section
      className="quiet-workspace mx-auto max-w-7xl space-y-5"
      dir={direction()}
    >
      <PageHead
        icon={Bell}
        title={tr("Follow-up alerts")}
        description={tr(
          "Upcoming and overdue payments, contract renewals and maintenance follow-ups in one place.",
        )}
      >
        <button
          type="button"
          className="btn inline-flex items-center gap-2"
          disabled={loading}
          onClick={refresh}
        >
          <RefreshCw size={17} />
          {tr("Refresh alerts")}
        </button>
      </PageHead>
      <Notice message={tr(error)} error />
      {loading ? (
        <Loading />
      ) : (
        data && (
          <>
            <p className="text-sm muted">
              {tr("Based on your saved records as of")} {day(data.as_of)}.{" "}
              {tr(
                "Payment alerts cover the next 7 days, contracts the next 30 days, and maintenance the next 7 days. Overdue records remain visible until resolved.",
              )}
            </p>
            <FilterChipBar
              label={tr("Alert categories")}
              value={group}
              options={[
                { value: "all", label: tr("All alerts"), count: count("all"), icon: Bell },
                { value: "payments", label: tr("Payment follow-up"), count: count("payments"), icon: CalendarClock, tone: "occupied" as const },
                { value: "contracts", label: tr("Contract follow-up"), count: count("contracts"), icon: FileClock, tone: "maintenance" as const },
                { value: "maintenance", label: tr("Maintenance follow-up"), count: count("maintenance"), icon: Wrench, tone: "maintenance" as const },
                { value: "meters", label: tr("Meter reading needs attention"), count: count("meters"), icon: Gauge, tone: "occupied" as const },
              ]}
              onChange={(value) => {
                const next = new URLSearchParams(params);
                if (value === "all") next.delete("category");
                else next.set("category", value);
                setParams(next, { replace: true });
              }}
            />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p role="status" className="text-sm muted">
                {tr("Matching alerts")}:{" "}
                {visible.length.toLocaleString(numberLocale())}
              </p>
            </div>
            {visible.length ? (
              <ul className="space-y-3">
                {visiblePage.map((a) => (
                  <li key={a.id}>
                    <Link
                      to={a.href}
                      onClick={async (event) => {
                        event.preventDefault();
                        if (!a.is_read) {
                          try {
                            await platform.markAlertRead(a.id);
                            window.dispatchEvent(new Event("wameed:alerts-updated"));
                          } catch {
                            // Continue navigation if marking read fails.
                          }
                        }
                        navigate(a.href);
                      }}
                      className={`panel flex items-center justify-between gap-3 p-4 transition hover:border-[var(--brand-primary)] sm:p-5 ${a.is_read ? "opacity-70" : ""}`}
                    >
                      <div className="min-w-0 flex-1 space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="flex items-center gap-2 text-sm font-black">
                            {!a.is_read && <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--brand-primary)]" aria-label={tr("Unread")} />}
                            {tr(
                              a.type === "maintenance" && a.is_overdue
                                ? "Overdue maintenance request"
                                : a.title,
                            )}
                          </h2>
                          <span
                            className={`rounded-full px-2 py-1 text-xs font-bold ${a.is_overdue ? "bg-red-500/10 text-red-600" : "bg-emerald-500/10 text-emerald-700"}`}
                          >
                            {tr(
                              a.is_overdue
                                ? "Overdue"
                                : a.days_until === 0
                                  ? "Due today"
                                  : "Upcoming",
                            )}
                          </span>
                        </div>
                        <p className="muted break-words text-sm leading-6">
                          {tr(a.description)}
                          {a.type === "maintenance" && a.property_name
                            ? ` · ${a.property_name}`
                            : ""}
                        </p>
                        <div className="flex flex-wrap items-center gap-3 text-sm">
                          {a.date && (
                            <time dateTime={a.date}>{day(a.date)}</time>
                          )}
                          {a.amount !== null && (
                            <strong>
                              {tr("Remaining amount")}: {money(a.amount)}
                            </strong>
                          )}
                        </div>
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700">
                          {tr(
                            a.type === "maintenance"
                              ? "Open maintenance request"
                              : "Open contract",
                          )}
                          <ArrowUpLeft
                            size={15}
                            className="rtl:rotate-0 ltr:rotate-90"
                          />
                        </span>
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty>
                {tr(
                  items.length
                    ? "No alerts match these filters."
                    : "No payment, contract or maintenance alerts need follow-up right now.",
                )}
              </Empty>
            )}
            <p className="text-xs leading-6 muted">
              {tr(
                "Alerts update from your records. Recorded payments are allocated to the oldest installments first. Completing maintenance or updating a contract removes alerts when they no longer apply.",
              )}
            </p>
          </>
        )
      )}
      {!loading && error && (
        <button className="btn" onClick={refresh}>
          {tr("Retry")}
        </button>
      )}
      {!loading && !error && visible.length > 0 && (
        <Pagination
          page={page}
          pageSize={pageSize}
          total={visible.length}
          loading={loading}
          onPageChange={setPage}
          onPageSizeChange={(size) => {
            setPageSize(size);
            setPage(1);
          }}
        />
      )}
    </section>
  );
}
