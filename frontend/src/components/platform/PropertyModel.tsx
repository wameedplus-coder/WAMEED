import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Building2, Home } from "lucide-react";
import { Empty, Loading, Notice } from "./UI";
import Pagination from "./Pagination";
import type { PageSize } from "./Pagination";
import { tr, numberLocale } from "../../i18n/runtime";
import { realEstateService, PropertyFloorSummary, UnitRecord } from "../../services/realEstateService";

type UnitStatus = "all" | "occupied" | "available" | "maintenance";
const tones = {
  occupied: { color: "#b42318", border: "rgba(180,35,24,.32)", background: "rgba(180,35,24,.08)" },
  available: { color: "#16803c", border: "rgba(22,128,60,.32)", background: "rgba(22,128,60,.08)" },
  maintenance: { color: "#87552b", border: "rgba(135,85,43,.36)", background: "rgba(135,85,43,.09)" },
};

export default function PropertyModel({ propertyId, propertyType }: { propertyId: number; propertyType: string }) {
  const isVilla = propertyType === "villa";
  const [floors, setFloors] = useState<PropertyFloorSummary[]>([]);
  const [selectedFloor, setSelectedFloor] = useState("");
  const [status, setStatus] = useState<UnitStatus>("all");
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState<PageSize>(50);
  const [units, setUnits] = useState<UnitRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState({ total: 0, occupied: 0, available: 0, maintenance: 0 });
  const [loadingFloors, setLoadingFloors] = useState(true);
  const [loadingUnits, setLoadingUnits] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    setLoadingFloors(true);
    realEstateService.getPropertyUnitFloors(propertyId)
      .then((result) => {
        if (!active) return;
        setFloors(result.floors);
        setSelectedFloor((current) => result.floors.some((floor) => floor.floor === current) ? current : result.floors[0]?.floor ?? "");
      })
      .catch((e) => { if (active) setError(e?.response?.data?.detail || tr("Unable to load the visual model.")); })
      .finally(() => { if (active) setLoadingFloors(false); });
    return () => { active = false; };
  }, [propertyId]);

  useEffect(() => {
    if (!selectedFloor && floors.length === 0) return;
    let active = true;
    setLoadingUnits(true);
    setError("");
    realEstateService.getUnitsPage({
      skip: page * pageSize,
      limit: pageSize,
      property_id: propertyId,
      floor: selectedFloor,
      status: status === "all" ? undefined : status,
    }).then((result) => {
      if (!active) return;
      setUnits(result.items);
      setTotal(result.total);
      setCounts(result.counts);
    }).catch((e) => {
      if (!active) return;
      setUnits([]);
      setTotal(0);
      setError(e?.response?.data?.detail || tr("Unable to load units."));
    }).finally(() => { if (active) setLoadingUnits(false); });
    return () => { active = false; };
  }, [propertyId, selectedFloor, status, page, pageSize, floors.length]);

  const selectedFloorIndex = Math.max(0, floors.findIndex((floor) => floor.floor === selectedFloor));
  const visibleStart = Math.max(0, Math.min(floors.length - 10, selectedFloorIndex - 4));
  const visibleFloors = useMemo(() => floors.slice(visibleStart, visibleStart + 10), [floors, visibleStart]);
  const shellWidth = isVilla ? 205 : 220;
  const startX = 74;
  const rowHeight = 42;
  const modelHeight = Math.max(170, visibleFloors.length * rowHeight + 48);
  const selectedSummary = floors.find((floor) => floor.floor === selectedFloor);

  function chooseFloor(floor: string) {
    setSelectedFloor(floor);
    setPage(0);
  }

  if (loadingFloors) return <div className="panel p-5"><Loading /></div>;

  return (
    <section className="panel space-y-5 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-black">{tr(isVilla ? "Villa model" : "Building model")}</h2>
          <p className="mt-1 text-sm muted">{tr("Choose a floor on the model, then select a unit to open its record.")}</p>
        </div>
        <span className="inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs muted">
          {isVilla ? <Home size={15} /> : <Building2 size={15} />}
          {tr("Illustrative model · not to scale")}
        </span>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(250px,.8fr)_minmax(0,1.2fr)]">
        <div className="overflow-auto rounded-2xl border bg-[var(--brand-soft)] p-3">
          {floors.length ? (
            <svg viewBox={`0 0 390 ${modelHeight}`} role="img" aria-label={tr("Interactive floor model")} className="mx-auto block w-full max-w-md">
              <polygon points={`${startX},22 ${startX + shellWidth},22 ${startX + shellWidth + 28},34 ${startX + 28},34`} fill="var(--brand-primary)" opacity=".55" />
              {visibleFloors.map((floor, index) => {
                const y = 38 + index * rowHeight;
                const isSelected = floor.floor === selectedFloor;
                const totalFloor = Math.max(floor.total, 1);
                const segments = [
                  { value: floor.occupied, color: tones.occupied.color },
                  { value: floor.available, color: tones.available.color },
                  { value: floor.maintenance, color: tones.maintenance.color },
                ];
                let x = startX + 12;
                return (
                  <g key={floor.floor || "unassigned"} role="button" tabIndex={0} aria-label={`${tr("Floor")} ${floor.floor || tr("Unspecified floor")}, ${floor.total} ${tr("Units")}`} aria-pressed={isSelected} onClick={() => chooseFloor(floor.floor)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); chooseFloor(floor.floor); } }} className="cursor-pointer">
                    <polygon points={`${startX},${y} ${startX + shellWidth},${y} ${startX + shellWidth},${y + 36} ${startX},${y + 36}`} fill={isSelected ? "var(--brand-primary)" : "var(--surface, white)"} opacity={isSelected ? ".16" : ".92"} stroke={isSelected ? "var(--brand-primary)" : "var(--wameed-border)"} strokeWidth={isSelected ? "2" : "1"} />
                    <polygon points={`${startX + shellWidth},${y} ${startX + shellWidth + 28},${y - 9} ${startX + shellWidth + 28},${y + 27} ${startX + shellWidth},${y + 36}`} fill={isSelected ? "var(--brand-primary)" : "#718096"} opacity=".55" />
                    <text x={startX - 8} y={y + 23} textAnchor="end" fontSize="12" fill="currentColor">{floor.floor || tr("Unspecified floor")}</text>
                    {segments.map((segment) => {
                      const segmentWidth = Math.max(0, (shellWidth - 30) * segment.value / totalFloor);
                      const rect = <rect key={segment.color} x={x} y={y + 7} width={segmentWidth} height="22" rx="3" fill={segment.color} opacity={segment.value ? ".88" : ".08"} />;
                      x += segmentWidth;
                      return rect;
                    })}
                    <text x={startX + shellWidth - 8} y={y + 23} textAnchor="end" fontSize="10" fill="white" fontWeight="700">{floor.total}</text>
                  </g>
                );
              })}
            </svg>
          ) : (
            <div className="flex min-h-48 flex-col items-center justify-center gap-3 text-center">
              {isVilla ? <Home size={35} className="muted" /> : <Building2 size={35} className="muted" />}
              <p className="font-bold">{tr("The model will appear after you register the units and floors.")}</p>
              <Link className="btn btn-primary" to={`/properties/${propertyId}?section=units&setup=units`}>{tr("Add units by floor")}</Link>
            </div>
          )}
          <div className="mt-3 flex flex-wrap justify-center gap-3 text-xs">
            {([["occupied", "Occupied units"], ["available", "Vacant units"], ["maintenance", "Maintenance"]] as const).map(([key, label]) => (
              <span className="inline-flex items-center gap-1.5" key={key}><i className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: tones[key].color }} />{tr(label)}</span>
            ))}
          </div>
        </div>

        <div className="space-y-4">
          {floors.length > 0 && <label className="block max-w-sm space-y-2 text-sm font-bold"><span>{tr("Choose floor")}</span><select className="field" value={selectedFloor} onChange={(event) => chooseFloor(event.target.value)}>{floors.map((floor) => <option value={floor.floor} key={floor.floor || "unassigned"}>{tr("Floor")} {floor.floor || tr("Unspecified floor")} · {floor.total.toLocaleString(numberLocale())} {tr("Units")}</option>)}</select></label>}
          {floors.length > 10 && <p className="text-xs muted">{tr("The model focuses on the selected floor and nearby floors, even in very tall buildings.")}</p>}
          {selectedSummary && <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="font-black">{tr("Floor")} {selectedFloor || tr("Unspecified floor")}</h3><div className="flex flex-wrap gap-2 text-xs"><span className="font-bold text-[#b42318]">{selectedSummary.occupied} {tr("Occupied")}</span><span className="font-bold text-[#16803c]">{selectedSummary.available} {tr("Vacant")}</span><span className="font-bold text-[#87552b]">{selectedSummary.maintenance} {tr("Maintenance")}</span></div></div>}
          <div className="flex flex-wrap gap-2" role="group" aria-label={tr("Filter units by status")}>
            {([["all", "All", counts.total, "#64748b"], ["occupied", "Occupied units", counts.occupied, tones.occupied.color], ["available", "Vacant units", counts.available, tones.available.color], ["maintenance", "Maintenance", counts.maintenance, tones.maintenance.color]] as const).map(([value, label, count, color]) => (
              <button type="button" key={value} className="min-h-10 rounded-xl border px-3 py-2 text-sm font-bold" aria-pressed={status === value} onClick={() => { setStatus(value); setPage(0); }} style={{ color, borderColor: `${color}55`, backgroundColor: status === value ? `${color}18` : "transparent" }}>{tr(label)} <span className="ms-1 tabular-nums">{count.toLocaleString(numberLocale())}</span></button>
            ))}
          </div>
          {error && <Notice message={error} error />}
          {loadingUnits ? <Loading /> : units.length ? <>
            <div className="grid gap-3 sm:grid-cols-2">
              {units.map((unit) => <Link key={unit.id} to={`/units/${unit.id}`} className="rounded-xl border p-4 transition hover:-translate-y-0.5" style={{ borderColor: tones[unit.status].border, backgroundColor: tones[unit.status].background, color: tones[unit.status].color }}>
                <div className="flex items-center justify-between gap-2"><strong>{tr("Unit")} {unit.number}</strong><span className="rounded-full border px-2 py-1 text-xs font-bold" style={{ borderColor: tones[unit.status].border }}>{tr(unit.status === "available" ? "Vacant" : unit.status === "occupied" ? "Occupied" : "Under maintenance")}</span></div>
                {unit.tenant && <p className="mt-2 text-sm">{unit.tenant}</p>}
              </Link>)}
            </div>
            <Pagination
              page={page + 1}
              pageSize={pageSize}
              total={total}
              loading={loadingUnits}
              onPageChange={(nextPage) => setPage(nextPage - 1)}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setPage(0);
              }}
            />
          </> : !error && <Empty>{tr("No units registered on this floor for this filter.")}</Empty>}
        </div>
      </div>
    </section>
  );
}
