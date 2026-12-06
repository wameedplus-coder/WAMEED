import { useEffect, useState } from "react";
import { Link, useSearchParams, useLocation } from "react-router-dom";
import {
  DoorOpen,
  LayoutGrid,
  Users,
  Wrench,
  Building2,
} from "lucide-react";
import { Loading, PageHead, Notice, Empty } from "../components/platform/UI";
import Pagination from "../components/platform/Pagination";
import type { PageSize } from "../components/platform/Pagination";
import FilterChipBar, { filterChipTones } from "../components/platform/FilterChipBar";
import ListSearchBar from "../components/platform/ListSearchBar";
import { useLanguage } from "../contexts/LanguageContext";
import { tr, direction } from "../i18n/runtime";
import { realEstateService, UnitRecord } from "../services/realEstateService";

const statuses = [
  { value: "all", label: "All units", icon: LayoutGrid },
  { value: "occupied", label: "Occupied units", icon: Users },
  { value: "available", label: "Vacant units", icon: DoorOpen },
  { value: "maintenance", label: "Maintenance", icon: Wrench },
] as const;

type UnitStatus = (typeof statuses)[number]["value"];

function isUnitStatus(value: string): value is UnitStatus {
  return statuses.some((item) => item.value === value);
}

function statusLabel(status: UnitRecord["status"]) {
  if (status === "occupied") return tr("Occupied");
  if (status === "available") return tr("Vacant");
  return tr("Under maintenance");
}

export default function Units() {
  useLanguage();
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const rawStatus = params.get("status") || "all";
  const selected: UnitStatus = isUnitStatus(rawStatus) ? rawStatus : "all";
  const query = params.get("q") || "";
  const rawPropertyId = Number(params.get("property_id") || "");
  const propertyId = Number.isSafeInteger(rawPropertyId) && rawPropertyId > 0
    ? rawPropertyId
    : undefined;
  const [searchText, setSearchText] = useState(query);

  const rawPageSize = Number(params.get("page_size") || "20");
  const pageSize: PageSize = ([20, 50, 100] as number[]).includes(rawPageSize)
    ? (rawPageSize as PageSize)
    : 20;
  const rawPage = Number(params.get("page") || "1");
  const currentPage =
    Number.isSafeInteger(rawPage) && rawPage > 0 ? rawPage : 1;

  const [items, setItems] = useState<UnitRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState({
    all: 0,
    occupied: 0,
    available: 0,
    maintenance: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => setSearchText(query), [query]);

  useEffect(() => {
    const nextQuery = searchText.trim();
    if (nextQuery === query) return;
    const timer = window.setTimeout(() => {
      setParams((current) => {
        const next = new URLSearchParams(current);
        if (nextQuery) next.set("q", nextQuery);
        else next.delete("q");
        next.delete("page");
        return next;
      }, { replace: true });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [searchText, query, setParams]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");

    realEstateService.getUnitsPage({
      skip: (currentPage - 1) * pageSize,
      limit: pageSize,
      status: selected === "all" ? undefined : selected,
      property_id: propertyId,
      q: query || undefined,
    })
      .then((result) => {
        if (!active) return;
        setItems(result.items);
        setTotal(result.total);
        setCounts({
          all: result.counts.total,
          occupied: result.counts.occupied,
          available: result.counts.available,
          maintenance: result.counts.maintenance,
        });
      })
      .catch((e) => {
        if (active) {
          setError(e?.response?.data?.detail || tr("Unable to load units."));
          setItems([]);
          setTotal(0);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [currentPage, pageSize, selected, propertyId, query]);

  function goToPage(nextPage: number) {
    const next = new URLSearchParams(params);
    if (nextPage <= 1) next.delete("page");
    else next.set("page", String(nextPage));
    setParams(next, { replace: true });
  }

  function changePageSize(size: PageSize) {
    const next = new URLSearchParams(params);
    next.set("page_size", String(size));
    next.delete("page");
    setParams(next, { replace: true });
  }

  function clearFilters() {
    setSearchText("");
    setParams((current) => {
      const next = new URLSearchParams(current);
      ["q", "status", "property_id", "floor", "page"].forEach((key) => next.delete(key));
      return next;
    }, { replace: true });
  }

  return (
    <div dir={direction()} className="mx-auto max-w-7xl space-y-5">
      <PageHead icon={DoorOpen} title={tr("Units")} />
<section className="space-y-3">
        <ListSearchBar
          label={tr("Search units")}
          placeholder={tr("Search units")}
          clearSearchLabel={tr("Clear search")}
          clearFiltersLabel={tr("Clear filters")}
          value={searchText}
          hasFilters={Boolean(query || propertyId || selected !== "all")}
          onChange={setSearchText}
          onClearFilters={clearFilters}
        />
        <FilterChipBar
          label={tr("Units")}
          value={selected}
          options={statuses.map(({ value, label, icon }) => ({
            value,
            label: tr(label),
            count: counts[value],
            icon,
            tone: value === "all" ? "neutral" : value,
          }))}
          onChange={(value) => {
            const next = new URLSearchParams(params);
            if (selected === value || value === "all") next.delete("status");
            else next.set("status", value);
            next.delete("page");
            setParams(next, { replace: true });
          }}
        />
        <p className="dashboard-muted text-xs">
          {tr("Units are grouped by their current status.")}
        </p>
      </section>

      {error && <Notice message={error} error />}

      {loading ? <Loading /> : items.length === 0 ? (
        <Empty>
          {query
            ? tr("No units match your search.")
            : selected === "all"
            ? tr("No units found.")
            : tr("No units in this status.")}
        </Empty>
      ) : (
        <div className="space-y-3">
          {items.map((unit) => {
            const status = unit.status;
            const tone = filterChipTones[status];

            return (
              <Link
                key={unit.id}
                to={`/units/${unit.id}`} state={{ from: `/units${location.search}` }}
                className="dashboard-panel dashboard-interactive flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4 transition"
                style={{
                  borderColor: tone.border,
                  background: `linear-gradient( to left, ${tone.background}, transparent 72%)`,
                }}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl"
                    style={{
                      color: tone.color,
                      backgroundColor: tone.background,
                      border: `1px solid ${tone.border}`,
                    }}
                  >
                    <DoorOpen className="h-5 w-5" />
                  </span>

                  <div className="min-w-0">
                    <p className="font-black">
                      {tr("Unit")} {unit.number}
                    </p>
                    <p className="dashboard-muted mt-1 flex items-center gap-1.5 truncate text-sm">
                      <Building2 className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{unit.property_name}</span>
                    </p>
                  </div>
                </div>

                <span
                  className="inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-extrabold"
                  style={{
                    color: tone.color,
                    backgroundColor: tone.background,
                    borderColor: tone.border,
                  }}
                >
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: tone.color }}
                  />
                  {statusLabel(status)}
                </span>
              </Link>
            );
          })}
        </div>
      )}

      {!loading && total > 0 && (
        <Pagination
          page={currentPage}
          pageSize={pageSize}
          total={total}
          loading={loading}
          onPageChange={goToPage}
          onPageSizeChange={changePageSize}
        />
      )}
    </div>
  );
}
