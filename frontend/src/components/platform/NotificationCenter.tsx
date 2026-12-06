import { useLanguage } from "../../contexts/LanguageContext";
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Bell, ArrowRight, AlertTriangle, CalendarClock, FileClock, Wrench, Gauge } from "lucide-react";
import { platform } from "../../services/platform";
import { Loading, Notice, useData, money, day } from "./UI";

const actionableTypes = new Set([
  "overdue",
  "renewal",
  "expiring",
  "due",
  "maintenance",
  "meter",
]);

export default function NotificationCenter({
  revision = 0,
}: {
  revision?: number;
}) {
  const { tr, language } = useLanguage();
  const navigate = useNavigate();
  const { data, error, loading, refresh } = useData(platform.followUpAlerts, [
    revision,
  ]);
  useEffect(() => {
    const onAlertsUpdated = () => refresh();
    window.addEventListener("wameed:alerts-updated", onAlertsUpdated);
    return () => window.removeEventListener("wameed:alerts-updated", onAlertsUpdated);
  }, [refresh]);
  const [expanded, setExpanded] = useState(false);
  const rows = (data?.items || []).filter(
    (item: { type: string; is_read?: boolean }) =>
      actionableTypes.has(item.type),
  );
  const visibleRows = expanded ? rows : rows.slice(0, 3);
  const unreadCount = rows.filter(
    (item: { is_read?: boolean }) => !item.is_read,
  ).length;

  const styles: Record<string, { icon: typeof AlertTriangle; tone: string; label: string }> = {
    overdue: {
      icon: AlertTriangle,
      tone: "text-rose-600 bg-rose-500/10",
      label: "Overdue contractual rent",
    },
    due: {
      icon: CalendarClock,
      tone: "text-amber-600 bg-amber-500/10",
      label: "Payment due within 7 days",
    },
    renewal: {
      icon: FileClock,
      tone: "text-orange-600 bg-orange-500/10",
      label: "Contract renewal needs review",
    },
    expiring: {
      icon: CalendarClock,
      tone: "text-sky-600 bg-sky-500/10",
      label: "Contract expiring soon",
    },
    maintenance: {
      icon: Wrench,
      tone: "text-violet-600 bg-violet-500/10",
      label: "Maintenance request needs attention",
    },
    meter: {
      icon: Gauge,
      tone: "text-cyan-700 bg-cyan-500/10",
      label: "Meter reading needs attention",
    },
  };

  return (
    <section className="space-y-4" aria-labelledby="alerts-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="dashboard-icon flex h-10 w-10 items-center justify-center rounded-xl">
            <Bell size={19} aria-hidden="true" />
          </span>
          <div>
            <h2 id="alerts-title" className="text-lg font-black">
              {tr("Needs your attention")}
            </h2>
            <p className="muted mt-0.5 text-xs">
              {tr("Latest alerts needing follow-up")}
            </p>
          </div>
          {!loading && !error && unreadCount > 0 && (
            <span className="dashboard-badge rounded-full px-2.5 py-1 text-xs font-bold">
              {new Intl.NumberFormat(language).format(unreadCount)}
            </span>
          )}
        </div>
        <Link
          to="/alerts"
          className="dashboard-link inline-flex min-h-10 items-center gap-2 rounded-lg px-3 text-sm font-bold"
        >
          {tr("View all notifications")}
          <ArrowRight size={16} aria-hidden="true" />
        </Link>
      </div>

      {loading ? (
        <Loading />
      ) : error ? (
        <div className="dashboard-panel space-y-3 rounded-2xl border p-5">
          <Notice message={error} error />
          <button type="button" className="btn" onClick={refresh}>
            {tr("Retry")}
          </button>
        </div>
      ) : data && (
        <div className="dashboard-panel overflow-hidden rounded-2xl border p-3 sm:p-4">
          {rows.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 px-4 py-9 text-center">
              <span className="dashboard-icon flex h-12 w-12 items-center justify-center rounded-2xl">
                <Bell size={22} aria-hidden="true" />
              </span>
              <p className="text-sm font-bold">
                {tr("Nothing needs your attention based on your current records.")}
              </p>
            </div>
          ) : (
            <ul className="space-y-2">
              {visibleRows.map((alert: any, index: number) => {
                const style = styles[alert.type] || styles.due;
                const Icon = style.icon;
                return (
                  <li key={alert.id || `${alert.type}-${alert.href}-${index}`}>
                    <Link
                      to={alert.href}
                      onClick={async (event) => {
                        event.preventDefault();
                        if (!alert.is_read) {
                          try {
                            await platform.markAlertRead(alert.id);
                            window.dispatchEvent(new Event("wameed:alerts-updated"));
                          } catch {
                            // Continue navigation if marking read fails.
                          }
                        }
                        navigate(alert.href);
                      }}
                      className={`group flex min-w-0 items-center gap-3 rounded-xl border border-[var(--wameed-border)] p-3 transition hover:border-[var(--brand-primary)] hover:bg-[var(--brand-soft)] sm:gap-4 sm:p-4 ${alert.is_read ? "opacity-70" : ""}`}
                    >
                      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${style.tone}`}>
                        <Icon size={19} aria-hidden="true" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className={`flex min-w-0 items-center gap-2 text-sm font-bold ${alert.type === "overdue" ? "text-rose-600 dark:text-rose-400" : ""}`}>
                            {!alert.is_read && <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--brand-primary)]" aria-label={tr("Unread")} />}
                            {tr(alert.title)}
                          </h3>
                          {alert.type === "overdue" && (
                            <span className="rounded-full bg-rose-500/10 px-2 py-0.5 text-[10px] font-bold text-rose-600 dark:text-rose-400">
                              {tr("Overdue")}
                            </span>
                          )}
                        </div>
                        <p className="muted mt-1 break-words text-xs leading-5">
                          {tr(alert.description)}
                        </p>
                        {alert.property_name && (
                          <p className="dashboard-muted mt-1 truncate text-[11px]">
                            {alert.property_name}
                          </p>
                        )}
                        {(alert.amount != null || alert.date) && (
                          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                            {alert.amount != null && (
                              <strong className="font-extrabold tabular-nums">
                                {money(alert.amount)}
                              </strong>
                            )}
                            {alert.date && (
                              <time dateTime={alert.date} className="muted">
                                {day(alert.date)}
                              </time>
                            )}
                          </div>
                        )}
                      </div>
                      <ArrowRight
                        size={17}
                        className="muted shrink-0 transition group-hover:translate-x-[-2px] group-hover:text-[var(--brand-primary)]"
                        aria-hidden="true"
                      />
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
          {rows.length > 3 && (
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => setExpanded(!expanded)}
              className="dashboard-link mt-3 min-h-11 w-full rounded-xl border border-[var(--wameed-border)] p-3 text-sm font-bold transition hover:bg-[var(--brand-soft)]"
            >
              {expanded
                ? tr("Show less")
                : `${tr("Show all alerts")} (${new Intl.NumberFormat(language).format(rows.length)})`}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
