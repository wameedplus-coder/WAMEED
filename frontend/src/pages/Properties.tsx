import { useEffect, useRef, useState, FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  Building2,
  MapPin,
  DoorOpen,
  LayoutGrid,
  Users,
  Wrench,
} from "lucide-react";
import AddButton from "../components/platform/AddButton";
import RecordLifecycleActions from "../components/platform/RecordLifecycleActions";
import Pagination from "../components/platform/Pagination";
import type { PageSize } from "../components/platform/Pagination";
import FilterChipBar from "../components/platform/FilterChipBar";
import ListSearchBar from "../components/platform/ListSearchBar";
import SaudiLocationPicker from "../components/platform/SaudiLocationPicker";
import {
  Loading,
  PageHead,
  Modal,
  Notice,
  money,
} from "../components/platform/UI";
import { useLanguage } from "../contexts/LanguageContext";
import { usePermissions } from "../contexts/PermissionsContext";
import { tr, direction, numberLocale } from "../i18n/runtime";
import {
  PropertyRecord,
  PropertyUnitSummary,
  realEstateService,
} from "../services/realEstateService";

const unitStatuses = [
  { value: "all", label: "All", icon: LayoutGrid },
  { value: "occupied", label: "Occupied units", icon: Users },
  { value: "available", label: "Vacant units", icon: DoorOpen },
  { value: "maintenance", label: "Maintenance", icon: Wrench },
] as const;

type UnitStatus = (typeof unitStatuses)[number]["value"];

function isUnitStatus(value: string): value is UnitStatus {
  return unitStatuses.some((item) => item.value === value);
}
const initial = {
  name: "",
  description: "",
  property_type: "apartment",
  address: "",
  city: "",
  area: "",
  district: "",
  region_id: null as number | null,
  city_id: null as number | null,
  district_id: null as number | null,
  total_units: "0",
  monthly_rent: "0",
  floors: "1",
  units_per_floor: "",
  starting_floor: "1",
  setup_units: true,
};
const floorCode = (value: number) => value < 0
  ? `B${String(Math.abs(value)).padStart(2, "0")}`
  : String(value).padStart(2, "0");
export default function Properties() {
  useLanguage();
  const { can, loading: permissionsLoading } = usePermissions();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const createRequested = params.get("action") === "create";
  const archived = params.get("archived") === "true";
  const city = params.get("city") || "";
  const query = params.get("q") || "";
  const rawUnitStatus = params.get("unit_status") || "all";
  const selectedUnitStatus: UnitStatus = isUnitStatus(rawUnitStatus)
    ? rawUnitStatus
    : "all";

  function setArchived(value: boolean) {
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (value) next.set("archived", "true");
      else next.delete("archived");
      next.delete("city");
      next.delete("unit_status");
      return next;
    }, { replace: true });
  }

  function setCity(value: string) {
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (value) next.set("city", value);
      else next.delete("city");
      return next;
    }, { replace: true });
  }
  function setSearchQuery(value: string) {
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (value) next.set("q", value);
      else next.delete("q");
      return next;
    }, { replace: true });
  }
  function clearListFilters() {
    setParams((current) => {
      const next = new URLSearchParams(current);
      ["q", "city", "unit_status"].forEach((key) => next.delete(key));
      return next;
    }, { replace: true });
  }
  const [items, setItems] = useState<PropertyRecord[]>([]);
  const [unitSummaries, setUnitSummaries] = useState<PropertyUnitSummary[]>([]);
  const [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [saveError, setSaveError] = useState("");
  const [form, setForm] = useState(() => {
    try {
      const draft = localStorage.getItem("wameed-property-draft");
      return draft ? { ...initial, ...JSON.parse(draft) } : initial;
    } catch {
      return initial;
    }
  });
  const [open, setOpen] = useState(false);
  const [wizardStep, setWizardStep] = useState(1);
  const [busy, setBusy] = useState(false);
  const [propertiesPage, setPropertiesPage] = useState(1);
  const [propertiesPageSize, setPropertiesPageSize] = useState<PageSize>(20);
  const version = useRef(0);

  useEffect(() => {
    if (open) {
      localStorage.setItem("wameed-property-draft", JSON.stringify(form));
    }
  }, [form, open]);

  useEffect(() => {
    if (!createRequested || permissionsLoading) return;

    if (can("properties", "create")) {
      setArchived(false);
      setForm(initial);
      localStorage.removeItem("wameed-property-draft");
      setSaveError("");
      setWizardStep(1);
      setOpen(true);
    }

    const next = new URLSearchParams(params);
    next.delete("action");
    setParams(next, { replace: true });
  }, [createRequested, permissionsLoading, can, params, setParams]);
  async function load() {
    const request = ++version.current;
    setError("");
    try {
      const rowsRequest = archived
        ? realEstateService.getArchivedProperties()
        : realEstateService.getProperties();
      const summariesRequest = archived
        ? Promise.resolve([] as PropertyUnitSummary[])
        : realEstateService.getPropertyUnitSummaries().catch(() => [] as PropertyUnitSummary[]);
      const [rows, summaries] = await Promise.all([rowsRequest, summariesRequest]);
      if (request === version.current) {
        setItems(rows);
        setUnitSummaries(summaries);
      }
    } catch (e: any) {
      if (request === version.current)
        setError(e?.response?.data?.detail || tr("Unable to load properties."));
    } finally {
      if (request === version.current) setLoading(false);
    }
  }
  useEffect(() => {
    setLoading(true);
    void load();
    return () => {
      ++version.current;
    };
  }, [archived]);
  function nextWizardStep() {
    if (wizardStep === 1 && form.name.trim().length < 2) {
      setSaveError(tr("Property name") + ": " + tr("Required"));
      return;
    }
    if (wizardStep === 3) {
      const floors = Number(form.floors);
      const unitsPerFloor = form.setup_units ? Number(form.units_per_floor) : 0;
      if (!Number.isInteger(floors) || floors < 1 || floors > 100) {
        setSaveError(tr("Enter a floor count from 1 to 100."));
        return;
      }
      if (form.setup_units && (!Number.isInteger(unitsPerFloor) || unitsPerFloor < 1 || unitsPerFloor > 100)) {
        setSaveError(tr("Enter 1 to 100 units per floor, or choose to add units later."));
        return;
      }
      if (floors * unitsPerFloor > 10000) {
        setSaveError(tr("This setup supports up to 10,000 units per building."));
        return;
      }
      const startingFloor = Number(form.starting_floor);
      if (!Number.isInteger(startingFloor) || startingFloor < -10 || startingFloor > 999) {
        setSaveError(tr("Enter a valid starting floor."));
        return;
      }
    }
    setSaveError("");
    setWizardStep((step) => Math.min(4, step + 1));
  }

  function previousWizardStep() {
    setSaveError("");
    setWizardStep((step) => Math.max(1, step - 1));
  }

  async function submit(e: FormEvent) {
    e.preventDefault();

    // Enter advances the wizard instead of saving prematurely.
    if (wizardStep < 4) {
      nextWizardStep();
      return;
    }

    // Final validation before creating the property.
    if (form.name.trim().length < 2) {
      setWizardStep(1);
      setSaveError(tr("Property name") + ": " + tr("Required"));
      return;
    }

    if (busy) return;

    setBusy(true);
    setSaveError("");
    try {
      const floorCount = Number(form.floors);
      const unitsPerFloor = form.setup_units ? Number(form.units_per_floor) : 0;
      const units = Array.from({ length: floorCount * unitsPerFloor }, (_, index) => {
        const floorNumber = Number(form.starting_floor) + Math.floor(index / unitsPerFloor);
        const numberOnFloor = (index % unitsPerFloor) + 1;
        return { number: `${floorCode(floorNumber)}-${String(numberOnFloor).padStart(3, "0")}`, floor: String(floorNumber), status: "available" as const };
      });
      const created = await realEstateService.createPropertySetup({
        property: {
          name: form.name,
          description: form.description,
          property_type: form.property_type,
          address: form.address,
          city: form.city,
          area: form.area,
          district: form.district,
          region_id: form.region_id,
          city_id: form.city_id,
          district_id: form.district_id,
          floor: floorCount,
          total_units: units.length,
          monthly_rent: Number(form.monthly_rent),
        },
        units,
      });
      setForm(initial);
      localStorage.removeItem("wameed-property-draft");
      setWizardStep(1);
      setOpen(false);
      setCity("");
      if (archived) setArchived(false);
      else await load();
      navigate(`/properties/${created.id}?section=${units.length ? "model" : "units"}${units.length ? "" : "&setup=units"}`);
    } catch (e: any) {
      setSaveError(
        e?.response?.data?.detail || tr("Unable to save the property."),
      );
    } finally {
      setBusy(false);
    }
  }
  const cityPropertyIds = new Set(
    items.filter((p) => !city || p.city === city).map((p) => p.id),
  );

  const unitCounts = {
    all: unitSummaries.filter((row) => cityPropertyIds.has(row.property_id)).reduce((sum, row) => sum + row.total, 0),
    occupied: unitSummaries.filter((row) => cityPropertyIds.has(row.property_id)).reduce((sum, row) => sum + row.occupied, 0),
    available: unitSummaries.filter((row) => cityPropertyIds.has(row.property_id)).reduce((sum, row) => sum + row.available, 0),
    maintenance: unitSummaries.filter((row) => cityPropertyIds.has(row.property_id)).reduce((sum, row) => sum + row.maintenance, 0),
  };

  const matchingPropertyIds =
    selectedUnitStatus === "all"
      ? null
      : new Set(
          unitSummaries
            .filter((row) => row[selectedUnitStatus] > 0 && cityPropertyIds.has(row.property_id))
            .map((row) => row.property_id),
        );

  const searchTerm = query.trim().toLocaleLowerCase();
  const visible = items.filter((p) => {
    const searchable = [p.name, p.area, p.city, p.district, p.address]
      .filter(Boolean)
      .join(" ")
      .toLocaleLowerCase();
    return (
      (!city || p.city === city) &&
      (!matchingPropertyIds || matchingPropertyIds.has(p.id)) &&
      (!searchTerm || searchable.includes(searchTerm))
    );
  });
  useEffect(() => setPropertiesPage(1), [archived, city, selectedUnitStatus, query]);
  const visiblePage = visible.slice(
    (propertiesPage - 1) * propertiesPageSize,
    propertiesPage * propertiesPageSize,
  );
  return (
    <div
      dir={direction()}
      className="property-workspace mx-auto max-w-7xl space-y-5"
    >
      <PageHead
        icon={Building2}
        title={tr(archived ? "Archived properties" : "Properties")}
      >
        <button type="button" className="btn" onClick={() => setArchived(!archived)}>
          {tr(archived ? "Back to properties" : "View archived properties")}
        </button>
        {can("properties", "create") && (
          <AddButton
            onClick={() => {
              setForm(initial);
              localStorage.removeItem("wameed-property-draft");
              setSaveError("");
              setWizardStep(1);
              setOpen(true);
            }}
          >
            {tr("Add property")}
          </AddButton>
        )}
      </PageHead>
      <ListSearchBar
        label={tr("Search properties")}
        placeholder={tr("Search by name or location")}
        clearSearchLabel={tr("Clear search")}
        clearFiltersLabel={tr("Clear filters")}
        value={query}
        hasFilters={Boolean(query || city || selectedUnitStatus !== "all")}
        onChange={setSearchQuery}
        onClearFilters={clearListFilters}
      />
      {!archived && (
        <>
        <p className="text-xs muted">{tr("Filter buildings by unit status")}</p>
        <FilterChipBar
          label={tr("Filter buildings by unit status")}
          value={selectedUnitStatus}
          options={unitStatuses.map((item) => ({
            value: item.value,
            label: tr(item.label),
            count: unitCounts[item.value],
            icon: item.icon,
            tone: item.value === "all" ? "neutral" : item.value,
          }))}
          onChange={(value) => {
            setParams((current) => {
              const next = new URLSearchParams(current);
              if (value === "all" || value === selectedUnitStatus) next.delete("unit_status");
              else next.set("unit_status", value);
              return next;
            }, { replace: true });
          }}
        />
        </>
      )}
      <Notice message={tr(error)} error />
      <div className="text-sm">
        <p role="status" className="muted">
          {loading
            ? tr("Loading…")
            : `${tr("Properties shown")}: ${visible.length.toLocaleString(numberLocale())}`}
        </p>
      </div>
      {loading ? (
        <Loading />
      ) : !error && visible.length === 0 ? (
        <div className="panel space-y-2 p-8 text-center">
          <Building2 className="mx-auto muted" size={26} />
          <p className="font-bold">
            {tr(
              items.length
                ? "No properties match your search."
                : archived
                  ? "No archived properties."
                  : "No properties registered yet.",
            )}
          </p>
          <p className="text-sm muted">
            {tr(
              items.length
                ? "Try another name or clear the filters."
                : archived
                  ? "Archived records will appear here."
                  : "Add your first property to start organizing its units.",
            )}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {visiblePage.map((p) => (
            <article
              key={p.id}
              className="panel property-record flex items-center gap-1 pe-2"
            >
              <Link
                to={`/properties/${p.id}`}
                className="property-record-link grid min-w-0 flex-1 gap-4 p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:p-5"
              >
                <div className="flex min-w-0 items-start gap-3">
                  <span className="property-record-icon flex h-10 w-10 shrink-0 items-center justify-center rounded-xl">
                    <Building2 size={20} />
                  </span>
                  <div className="min-w-0 space-y-1">
                    <h2 className="break-words font-black">{p.name}</h2>
                    <p className="muted flex items-start gap-1 text-xs leading-5">
                      <MapPin
                        size={13}
                        className="mt-0.5 shrink-0"
                        aria-hidden="true"
                      />
                      <span className="break-words">
                        {[p.area, p.city, p.district, p.address].filter(Boolean).join(" · ") ||
                          tr("Location not specified")}
                      </span>
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4 text-sm sm:gap-7">
                  <div>
                    <span className="muted block text-xs">{tr("Units")}</span>
                    <strong className="mt-1 block break-words">
                      {p.total_units.toLocaleString(numberLocale())}
                    </strong>
                    {!archived && (() => {
                      const summary = unitSummaries.find((row) => row.property_id === p.id);
                      return summary ? <div className="mt-2 space-y-2">
                        <span className="block text-xs muted">{summary.total.toLocaleString(numberLocale())} {tr("registered units")}</span>
                        {summary.total > 0 && <div className="flex h-2 overflow-hidden rounded-full bg-[var(--wameed-border)]" aria-label={tr("Unit status distribution")}>
                          <span className="bg-[#b42318]" style={{ width: `${summary.occupied / summary.total * 100}%` }} />
                          <span className="bg-[#16803c]" style={{ width: `${summary.available / summary.total * 100}%` }} />
                          <span className="bg-[#87552b]" style={{ width: `${summary.maintenance / summary.total * 100}%` }} />
                        </div>}
                        <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
                          <span className="font-semibold text-[#b42318]">● {summary.occupied.toLocaleString(numberLocale())} {tr("Occupied")}</span>
                          <span className="font-semibold text-[#16803c]">● {summary.available.toLocaleString(numberLocale())} {tr("Vacant")}</span>
                          <span className="font-semibold text-[#87552b]">● {summary.maintenance.toLocaleString(numberLocale())} {tr("Maintenance")}</span>
                        </div>
                      </div> : null;
                    })()}
                  </div>
                  <div>
                    <span className="muted block text-xs">
                      {tr("Monthly rent")}
                    </span>
                    <strong className="mt-1 block break-words">
                      {money(p.monthly_rent || 0)}
                    </strong>
                  </div>
                </div>
                <span className="sr-only">{tr("View property & units")}</span>
              </Link>
              <div className="flex shrink-0 flex-col items-center gap-1">
                <RecordLifecycleActions
                  compact
                  resource="properties"
                  id={p.id}
                  name={p.name}
                  archived={!!p.archived_at}
                  onChanged={() => {
                    void load();
                  }}
                  onDeleted={() => {
                    void load();
                  }}
                />
              </div>
            </article>
          ))}
        </div>
      )}
      {!loading && visible.length > 0 && (
        <Pagination
          page={propertiesPage}
          pageSize={propertiesPageSize}
          total={visible.length}
          loading={loading}
          onPageChange={setPropertiesPage}
          onPageSizeChange={(size) => {
            setPropertiesPageSize(size);
            setPropertiesPage(1);
          }}
        />
      )}
      {error && !loading && (
        <button
          className="btn"
          onClick={() => {
            setLoading(true);
            void load();
          }}
        >
          {tr("Retry")}
        </button>
      )}
      {open && (
        <Modal
          title={tr("Add property")}
          onClose={() => {
            if (!busy) {
              setForm(initial);
              localStorage.removeItem("wameed-property-draft");
              setSaveError("");
              setWizardStep(1);
              setOpen(false);
            }
          }}
          className="property-create-modal"
        >
          <form onSubmit={submit} className="space-y-5">
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm font-bold">{tr("Add property")}</span>
                <span className="text-sm font-bold text-[var(--brand-primary)]">
                  {wizardStep} / 4
                </span>
              </div>

              <div className="grid grid-cols-4 gap-1.5 sm:gap-3">
                {[
                  "Property identity",
                  "Location and details",
                  "Floors and units",
                  "Review",
                ].map((label, index) => {
                  const step = index + 1;
                  const completed = wizardStep >= step;
                  const current = wizardStep === step;

                  return (
                    <div
                      key={label}
                      className="flex min-w-0 flex-col items-center gap-2"
                      aria-current={current ? "step" : undefined}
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
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-black transition-all duration-300"
                        style={{
                          backgroundColor: completed
                            ? "var(--brand-primary)"
                            : "var(--wameed-border)",
                          color: completed
                            ? "var(--property-step-number-color)"
                            : "var(--brand-muted)",
                          outline: current
                            ? "2px solid var(--brand-primary)"
                            : "none",
                          outlineOffset: "2px",
                        }}
                      >
                        {step}
                      </span>
                      <span
                        className="w-full min-w-0 whitespace-normal break-words text-center text-[9px] font-bold leading-4 sm:text-xs"
                        style={{
                          color: current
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

  <Notice message={tr(saveError)} error />

  {wizardStep === 1 && (
    <div className="space-y-4">
      <label className="block space-y-2 text-sm font-bold">
        <span>{tr("Property name")}</span>
        <input
          autoFocus
          className="field w-full"
          value={form.name}
          placeholder={tr("Property name")}
          onChange={(e) => {
            setForm({ ...form, name: e.target.value });
            setSaveError("");
          }}
        />
      </label>

      <label className="block space-y-2 text-sm font-bold">
        <span>{tr("Property type")}</span>
        <select
          className="field w-full"
          value={form.property_type}
          onChange={(e) => setForm({ ...form, property_type: e.target.value })}
        >
          {[
            ["apartment", "Apartments"],
            ["villa", "Villa"],
            ["townhouse", "Townhouse"],
            ["commercial", "Commercial"],
          ].map(([value, label]) => (
            <option key={value} value={value}>{tr(label)}</option>
          ))}
        </select>
      </label>
    </div>
  )}

  {wizardStep === 2 && (
    <div className="space-y-4">
      <SaudiLocationPicker value={form} onChange={(location) => setForm((current: typeof form) => ({ ...current, ...location }))} />
      {[
        ["address", "Address"],
      ].map(([key, label]) => (
        <label key={key} className="block space-y-2 text-sm font-bold">
          <span>{tr(label)}</span>
          <input
            className="field w-full"
            value={form[key as keyof typeof form]}
            onChange={(e) => setForm({ ...form, [key]: e.target.value })}
          />
        </label>
      ))}
      <label className="block space-y-2 text-sm font-bold">
        <span>{tr("Monthly rent")}</span>
        <input className="field w-full" type="number" min="0" step="0.01" value={form.monthly_rent} onChange={(e) => setForm({ ...form, monthly_rent: e.target.value })} />
      </label>
      <label className="block space-y-2 text-sm font-bold">
        <span>{tr("Description")}</span>
        <textarea className="field w-full" rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
      </label>
    </div>
  )}

  {wizardStep === 3 && (
    <div className="space-y-4">
      <div className="rounded-xl bg-[var(--brand-soft)] p-4">
        <h3 className="font-bold">{tr("Set up floors and units")}</h3>
        <p className="mt-1 text-sm muted">{tr("Set the floor count and the typical number of units on each floor. You can add more units later.")}</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block space-y-2 text-sm font-bold"><span>{tr("Number of floors")}</span><input className="field w-full" type="number" min="1" max="100" step="1" value={form.floors} onChange={(e) => setForm({ ...form, floors: String(Math.max(1, Math.min(100, Math.floor(Number(e.target.value) || 1)))) })} /></label>
        <label className="block space-y-2 text-sm font-bold"><span>{tr("Starting floor")}</span><input className="field w-full" type="number" min="-10" max="999" step="1" value={form.starting_floor} onChange={(e) => setForm({ ...form, starting_floor: String(Math.max(-10, Math.min(999, Math.floor(Number(e.target.value) || 0)))) })} /></label>
      </div>
      <label className="block space-y-2 text-sm font-bold"><span>{tr("Units per floor")}</span><input className="field w-full" type="number" min="1" max="100" step="1" value={form.units_per_floor} disabled={!form.setup_units} onChange={(e) => setForm({ ...form, units_per_floor: e.target.value })} /></label>
      <div className="rounded-xl border p-4 text-sm" role="status">
        {form.setup_units && Number(form.units_per_floor) > 0
          ? <><strong>{(Number(form.floors) * Number(form.units_per_floor)).toLocaleString(numberLocale())} {tr("units")}</strong><span className="muted"> {tr("will be created automatically with floor numbers.")}</span><p className="mt-2 muted">{tr("Numbering preview")}: {floorCode(Number(form.starting_floor))}-001 … {floorCode(Number(form.starting_floor)+Number(form.floors)-1)}-{String(Number(form.units_per_floor)).padStart(3,"0")}</p></>
          : <strong>{tr("Add units later from the building page.")}</strong>}
      </div>
      <label className="flex items-start gap-3 text-sm"><input type="checkbox" className="mt-1" checked={!form.setup_units} onChange={(e) => setForm({ ...form, setup_units: !e.target.checked })} /><span>{tr("I’ll add the units later")}</span></label>
    </div>
  )}

  {wizardStep === 4 && (
    <div className="space-y-3 rounded-xl border border-[var(--wameed-border)] p-4">
      <p className="text-sm font-bold">{tr("Review")}</p>
      {[
        [tr("Property name"), form.name],
        [tr("Property type"), form.property_type],
        [tr("City"), form.city],
        [tr("Region"), form.area],
        [tr("District"), form.district],
        [tr("Address"), form.address],
        [tr("Number of floors"), form.floors],
        [tr("Units per floor"), form.setup_units ? form.units_per_floor : tr("Add later")],
        [tr("Total units"), form.setup_units ? String(Number(form.floors) * Number(form.units_per_floor)) : tr("Add later")],
        [tr("Monthly rent"), form.monthly_rent],
        [tr("Description"), form.description],
      ].map(([label, value]) => (
        <div key={label} className="flex flex-col gap-1 border-b border-[var(--wameed-border)] pb-2 last:border-0">
          <span className="text-xs text-[var(--brand-muted)]">{label}</span>
          <span className="break-words text-sm font-semibold">{value || "—"}</span>
        </div>
      ))}
    </div>
  )}

  <div className="flex flex-wrap gap-2 border-t border-[var(--wameed-border)] pt-4">
    {wizardStep > 1 && (
      <button
        type="button"
        className="btn"
        disabled={busy}
        onClick={previousWizardStep}
      >
        {tr("Previous")}
      </button>
    )}

    {wizardStep < 4 ? (
      <button
        type="button"
        className="btn btn-primary flex-1"
        disabled={busy}
        onClick={nextWizardStep}
      >
        {tr("Next")}
      </button>
    ) : (
      <button
        type="submit"
        className="btn btn-primary flex-1"
        disabled={busy}
      >
        {tr(busy ? "Saving…" : "Save property")}
      </button>
    )}

    <button
      type="button"
      className="btn"
      disabled={busy}
      onClick={() => {
        setForm(initial);
        localStorage.removeItem("wameed-property-draft");
        setSaveError("");
        setWizardStep(1);
        setOpen(false);
      }}
    >
      {tr("Cancel")}
    </button>
  </div>
</form>
        </Modal>
      )}
    </div>
  );
}
