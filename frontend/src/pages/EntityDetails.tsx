import QuietSection from "../components/platform/QuietSection";
import Pagination from "../components/platform/Pagination";
import type { PageSize } from "../components/platform/Pagination";
import RecordLifecycleActions from "../components/platform/RecordLifecycleActions";
import AddButton from "../components/platform/AddButton";
import {
  Building2 as PropertyTitleIcon,
  DoorOpen as UnitTitleIcon,
  UserRound as TenantTitleIcon,
  FileText as ContractTitleIcon,
} from "lucide-react";
import LocalizedInput from "../components/platform/LocalizedInput";
import { useLanguage as useUiLanguage } from "../contexts/LanguageContext";
import { tr, direction } from "../i18n/runtime";
import { FormEvent, useEffect, useState } from "react";
import { Link, useParams, useNavigate, useLocation } from "react-router-dom";
import { ArrowLeft, Building2, Save } from "lucide-react";
import { platform, base } from "../services/platform";
import { realEstateService } from "../services/realEstateService";
import api from "../services/api";
import {
  useData,
  Loading,
  Notice,
  PageHead,
  Empty,
  errorText,
  money,
  day,
  Modal,
} from "../components/platform/UI";
import Attachments from "../components/platform/Attachments";
import PropertyModel from "../components/platform/PropertyModel";
import SaudiLocationPicker from "../components/platform/SaudiLocationPicker";
import { usePermissions } from "../contexts/PermissionsContext";
const link = "text-sm font-bold text-[var(--brand-link)] underline underline-offset-4";
const statuses: Record<string, string> = {
  get active() {
    return tr("Active");
  },
  get upcoming() {
    return tr("Upcoming");
  },
  get expired() {
    return tr("Expired");
  },
  get inactive() {
    return tr("Inactive");
  },
  get cancelled() {
    return tr("Cancelled");
  },
  get available() {
    return tr("Vacant");
  },
  get occupied() {
    return tr("Occupied");
  },
  get maintenance() {
    return tr("Under maintenance");
  },
};
const unitCardColors: Record<string, { color: string; border: string; background: string }> = {
  available: { color: "#16803c", border: "rgba(22,128,60,.30)", background: "rgba(22,128,60,.075)" },
  occupied: { color: "#b42318", border: "rgba(180,35,24,.30)", background: "rgba(180,35,24,.075)" },
  maintenance: { color: "#87552b", border: "rgba(135,85,43,.34)", background: "rgba(135,85,43,.09)" },
};
function ContractList({ rows }: { rows: any[] }) {
  useUiLanguage();
  return rows.length ? (
    <div className="overflow-x-auto">
      <table className="w-full text-start text-sm">
        <thead>
          <tr>
            {[
              tr("Contract"),
              tr("Tenant"),
              tr("Period"),
              tr("Monthly rent"),
              tr("Status"),
              tr("Unit"),
            ].map((t) => (
              <th className="p-3" key={t}>
                {t}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((c) => (
            <tr className="border-t" key={c.id}>
              <td className="p-3">
                <Link className={link} to={`/contracts/${c.id}`}>
                  #{c.id}
                </Link>
              </td>
              <td className="p-3">
                <Link className={link} to={`/tenants/${c.tenant_id}`}>
                  {c.tenant_name}
                </Link>
              </td>
              <td className="p-3">
                {day(c.start_date)} — {day(c.end_date)}
              </td>
              <td className="p-3">{money(c.monthly_rent)}</td>
              <td className="p-3">{statuses[c.status] || c.status}</td>
              <td className="p-3">
                {c.unit_id ? (
                  <Link to={`/units/${c.unit_id}`} state={{ from: location.pathname + location.search }} className={link}>
                    {" "}
                    {tr("View unit")}{" "}
                  </Link>
                ) : (
                  tr("No unit linked")
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ) : (
    <Empty>{tr("No linked contracts registered.")}</Empty>
  );
}
export default function EntityDetails({
  kind,
}: {
  kind: "property" | "unit" | "tenant" | "contract";
}) {
  useUiLanguage();
  const { id = "" } = useParams();
  const {
    data: d,
    error,
    loading,
    refresh,
  } = useData(() => platform[kind](id), [kind, id]);
  const navigate = useNavigate();
  const location = useLocation();
  const [showArchivedUnits, setShowArchivedUnits] = useState(false);
  const [propertyUnits, setPropertyUnits] = useState<any[]>([]);
  const [propertyUnitsTotal, setPropertyUnitsTotal] = useState(0);
  const [propertyUnitCounts, setPropertyUnitCounts] = useState({ total: 0, occupied: 0, available: 0, maintenance: 0 });
  const [propertyUnitStatus, setPropertyUnitStatus] = useState<"all" | "occupied" | "available" | "maintenance">("all");
  const [propertyUnitsPage, setPropertyUnitsPage] = useState(1);
  const [propertyUnitsPageSize, setPropertyUnitsPageSize] = useState<PageSize>(50);
  const [propertyUnitsLoading, setPropertyUnitsLoading] = useState(false);
  const [propertyUnitsError, setPropertyUnitsError] = useState("");
  const [propertyUnitsRefresh, setPropertyUnitsRefresh] = useState(0);
  const [bulkUnitsOpen, setBulkUnitsOpen] = useState(false);
  const [bulkUnitsBusy, setBulkUnitsBusy] = useState(false);
  const [bulkUnitsError, setBulkUnitsError] = useState("");
  const [bulkFloors, setBulkFloors] = useState(9);
  const [unitsPerFloor, setUnitsPerFloor] = useState(8);
  const [startingFloor, setStartingFloor] = useState(1);


  const [activePropertySection, setActivePropertySection] =
    useState("property-overview");
  const [activeContractTab, setActiveContractTab] = useState("installments");
  const { can } = usePermissions();
  const [message, setMessage] = useState(""),
    [failure, setFailure] = useState(""),
    [busy, setBusy] = useState(false),
    [open, setOpen] = useState(false),
    [unitStep, setUnitStep] = useState(1),
    [unit, setUnit] = useState({
      number: "",
      floor: "",
      description: "",
      status: "available",
    }),
    [units, setUnits] = useState<any[]>([]),
    [unitId, setUnitId] = useState(""),
    [renewal, setRenewal] = useState({
      start_date: "",
      end_date: "",
      monthly_rent: "",
    }),
    [editing, setEditing] = useState(false),
    [propertyForm, setPropertyForm] = useState<any>({});
  useEffect(() => {
    if (kind !== "property" || activePropertySection !== "property-units") {
      return;
    }

    let active = true;
    setPropertyUnitsLoading(true);
    setPropertyUnitsError("");

    realEstateService
      .getUnitsPage({
        skip: (propertyUnitsPage - 1) * propertyUnitsPageSize,
        limit: propertyUnitsPageSize,
        property_id: Number(id),
        archived_only: showArchivedUnits,
        status: showArchivedUnits || propertyUnitStatus === "all" ? undefined : propertyUnitStatus,
      })
      .then((result) => {
        if (!active) return;
        setPropertyUnits(result.items);
        setPropertyUnitsTotal(result.total);
        setPropertyUnitCounts(result.counts);
      })
      .catch((e) => {
        if (!active) return;
        setPropertyUnits([]);
        setPropertyUnitsTotal(0);
        setPropertyUnitsError(
          e?.response?.data?.detail || tr("Unable to load units."),
        );
      })
      .finally(() => {
        if (active) setPropertyUnitsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [
    kind,
    id,
    activePropertySection,
    propertyUnitsPage,
    propertyUnitsPageSize,
    showArchivedUnits,
    propertyUnitsRefresh,
    propertyUnitStatus,
  ]);


  useEffect(() => {
    const section = new URLSearchParams(location.search).get("section");
    setActivePropertySection(kind === "property" && section === "units" ? "property-units" : kind === "property" && section === "model" ? "property-model" : "property-overview");
    setActiveContractTab("installments");
    setMessage("");
    setFailure("");
    setOpen(false);
    setEditing(false);
  }, [kind, id, location.search]);

  async function createUnitsByFloor() {
    const total = bulkFloors * unitsPerFloor;
    if (total < 1 || total > 2000) {
      setBulkUnitsError(tr("Choose a total of 1 to 2,000 units."));
      return;
    }
    setBulkUnitsBusy(true);
    setBulkUnitsError("");
    try {
      const units = Array.from({ length: bulkFloors * unitsPerFloor }, (_, index) => {
        const floor = startingFloor + Math.floor(index / unitsPerFloor);
        const numberOnFloor = (index % unitsPerFloor) + 1;
        return { number: `${String(floor).padStart(2, "0")}-${String(numberOnFloor).padStart(3, "0")}`, floor: String(floor), status: "available" as const };
      });
      await realEstateService.createUnitsBulk(Number(id), units);
      setBulkUnitsOpen(false);
      setPropertyUnitsPage(1);
      setPropertyUnitsRefresh((value) => value + 1);
      refresh();
      setMessage(tr("Units added successfully."));
    } catch (e) {
      setBulkUnitsError(errorText(e));
    } finally {
      setBulkUnitsBusy(false);
    }
  }
  useEffect(() => {
    if (!d) return;
    if (kind === "contract") {
      setUnitId(d.unit_id ? String(d.unit_id) : "");
      platform
        .property(String(d.property_id))
        .then((p) => setUnits(p.units.filter((u: any) => !u.archived_at)))
        .catch(() => setUnits([]));
      setRenewal({
        start_date: "",
        end_date: "",
        monthly_rent: String(d.monthly_rent),
      });
    }
    if (kind === "unit")
      setUnit({
        number: d.number,
        floor: d.floor || "",
        description: d.description || "",
        status: d.status === "occupied" ? "available" : d.status,
      });
    if (kind === "property")
      setPropertyForm({
        name: d.name,
        description: d.description || "",
        address: d.address || "",
        city: d.city || "",
        area: d.area || "",
        district: d.district || "",
        region_id: d.region_id || null,
        city_id: d.city_id || null,
        district_id: d.district_id || null,
        total_units: d.total_units,
      });
  }, [d, kind]);



  function resetUnitForm() {



    setUnitStep(1);



    setFailure("");



    if (kind === "property") {



      setUnit({



        number: "",



        floor: "",



        description: "",



        status: "available",



      });



    } else if (kind === "unit" && d) {



      setUnit({



        number: d.number,



        floor: d.floor || "",



        description: d.description || "",



        status: d.status === "occupied" ? "available" : d.status,



      });



    }



  }







  function resetRenewalForm() {



    setRenewal({



      start_date: "",



      end_date: "",



      monthly_rent: String(d?.monthly_rent ?? ""),



    });



    setFailure("");



  }







  async function action(



    fn: () => Promise<unknown>,



    success: string,



    onSuccess?: () => void,



  ) {
    setBusy(true);
    setFailure("");
    setMessage("");
    try {
      await fn();
      onSuccess?.();
      if (kind === "property") {
        setPropertyUnitsRefresh((value) => value + 1);
      }
      setMessage(success);
      setOpen(false);
      setEditing(false);
      refresh();
    } catch (e) {
      setFailure(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  if (loading && !d) return <Loading />;
  if (error || !d)
    return (
      <div className="space-y-4">
        <Notice message={error || tr("Record not found")} error />
        <button className="btn" onClick={refresh}>
          {" "}
          {tr("Retry")}{" "}
        </button>
      </div>
    );

  const contractStart = kind === "contract" ? new Date(`${String(d.start_date).slice(0, 10)}T00:00:00`) : null;
  const contractEnd = kind === "contract" ? new Date(`${String(d.end_date).slice(0, 10)}T00:00:00`) : null;
  const contractToday = new Date();
  contractToday.setHours(0, 0, 0, 0);
  const contractTotalDays = contractStart && contractEnd
    ? Math.max(1, Math.ceil((contractEnd.getTime() - contractStart.getTime()) / 86400000))
    : 1;
  const contractElapsedDays = contractStart
    ? Math.max(0, Math.min(contractTotalDays, Math.floor((contractToday.getTime() - contractStart.getTime()) / 86400000)))
    : 0;
  const contractProgress = Math.round((contractElapsedDays / contractTotalDays) * 100);
  const contractRemaining = contractEnd
    ? Math.max(0, Math.ceil((contractEnd.getTime() - contractToday.getTime()) / 86400000))
    : 0;
  const showContractProgress = kind === "contract" &&
    d.status === "active" &&
    contractStart && contractEnd &&
    !Number.isNaN(contractStart.getTime()) &&
    !Number.isNaN(contractEnd.getTime()) &&
    contractEnd >= contractStart;

  return (
    <div className="quiet-record-detail mx-auto max-w-7xl space-y-6" dir={direction()}>
      <Link
        className="btn"
        to={
         kind === "unit"
           ? (
               typeof location.state?.from === "string" &&
               location.state.from.startsWith("/") &&
               !location.state.from.startsWith("//")
                 ? location.state.from
                 : "/units"
             )
           : kind === "property"
             ? "/properties"
             : kind === "tenant"
               ? "/tenants"
               : "/contracts"
       }
      >
        <ArrowLeft size={17} />
        {tr("Back")}{" "}
      </Link>
      {kind !== "contract" && (
      <PageHead
        icon={
          kind === "property"
            ? PropertyTitleIcon
            : kind === "unit"
              ? UnitTitleIcon
              : kind === "tenant"
                ? TenantTitleIcon
                : ContractTitleIcon
        }
        title={
          kind === "property"
            ? d.name
            : kind === "unit"
              ? "" + tr("Unit ") + d.number
              : kind === "tenant"
                ? d.name
                : "" + tr("Contract #") + d.id
        }
        description={
          kind === "property"
            ? [d.area, d.city, d.district, d.address].filter(Boolean).join(" · ") ||
              tr("Location not specified")
            : kind === "unit"
              ? d.property_name
              : tr("Tenant profile and linked contracts")
        }
      >
        {kind === "property" &&
          !d.archived_at &&
          can("contracts", "create") && (
            <Link
              className="btn btn-primary"
              to={`/contracts?action=create&property_id=${id}`}
            >
              {tr("Lease a unit")}
            </Link>
          )}
        {(kind === "property" || kind === "unit") && (
          <RecordLifecycleActions
            compact={kind === "property"}
            resource={kind === "property" ? "properties" : "units"}
            id={Number(id)}
            name={kind === "property" ? d.name : tr("Unit") + " " + d.number}
            archived={!!d.archived_at}
            onChanged={() => {
              refresh();
              if (kind === "property") {
                setPropertyUnitsRefresh((value) => value + 1);
              }
            }}
            onDeleted={() =>
              navigate(
                kind === "property"
                  ? "/properties"
                  : `/properties/${d.property_id}`,
              )
            }
          />
        )}
      </PageHead>
      )}
      {d.archived_at && (
        <p role="status" className="panel p-4 text-sm">
          {tr("Archived record. Its linked history is preserved.")}
        </p>
      )}
      <Notice message={message} />
      <Notice message={failure} error />
      {kind === "property" && (
        <>
          <nav
            aria-label={tr("Property sections")}
            className="property-section-nav panel flex flex-wrap gap-2 p-3"
          >
            <button type="button" className={`btn ${activePropertySection === "property-overview" ? "btn-primary" : ""}`} aria-pressed={activePropertySection === "property-overview"} onClick={() => setActivePropertySection("property-overview")}>
              {tr("Property details")}
            </button>
            <button type="button" className={`btn ${activePropertySection === "property-units" ? "btn-primary" : ""}`} aria-pressed={activePropertySection === "property-units"} onClick={() => setActivePropertySection("property-units")}>
              {tr("Units")}
            </button>
            <button type="button" className={`btn ${activePropertySection === "property-model" ? "btn-primary" : ""}`} aria-pressed={activePropertySection === "property-model"} onClick={() => setActivePropertySection("property-model")}>
              {tr("Visual model")}
            </button>
            {can("tenants") && (
              <button type="button" className={`btn ${activePropertySection === "property-tenants" ? "btn-primary" : ""}`} aria-pressed={activePropertySection === "property-tenants"} onClick={() => setActivePropertySection("property-tenants")}>
                {tr("Tenants")}
              </button>
            )}
            {can("contracts") && (
              <button type="button" className={`btn ${activePropertySection === "property-contracts" ? "btn-primary" : ""}`} aria-pressed={activePropertySection === "property-contracts"} onClick={() => setActivePropertySection("property-contracts")}>
                {tr("Linked contracts")}
              </button>
            )}
            {d.finance && (
              <button type="button" className={`btn ${activePropertySection === "property-finance" ? "btn-primary" : ""}`} aria-pressed={activePropertySection === "property-finance"} onClick={() => setActivePropertySection("property-finance")}>
                {tr("Financial performance through today")}
              </button>
            )}
            {can("meters") && (
              <button type="button" className={`btn ${activePropertySection === "property-meters" ? "btn-primary" : ""}`} aria-pressed={activePropertySection === "property-meters"} onClick={() => setActivePropertySection("property-meters")}>
                {tr("Property meters")}
              </button>
            )}
          </nav>

          {activePropertySection === "property-overview" && (
          <section id="property-overview" className="panel space-y-4 p-5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-black">{tr("Property details")}</h2>
              {can("properties", "update") && (
                <button className="btn" onClick={() => setEditing(!editing)}>
                  {" "}
                  {tr("Edit details")}{" "}
                </button>
              )}
            </div>
            {d.description && (
              <p className="muted whitespace-pre-wrap text-sm leading-7">
                {d.description}
              </p>
            )}
            {editing && (
              <form
                className="grid gap-3 sm:grid-cols-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  void action(
                    () => api.put(`${base}/properties/${id}`, propertyForm),
                    tr("Property details saved"),
                  );
                }}
              >
                {[
                  ["name", tr("Property name")],
                  ["address", tr("Address")],
                  ["description", tr("Description")],
                  ["total_units", tr("Total number of units")],
                ].map(([key, label]) => (
                  <label className="text-sm" key={key}>
                    {label}
                    <input
                      required={key === "name"}
                      className="field"
                      type={key === "total_units" ? "number" : "text"}
                      min={key === "total_units" ? (d.active_units_count ?? 0) : undefined}
                      value={propertyForm[key] ?? ""}
                      onChange={(e) =>
                        setPropertyForm({
                          ...propertyForm,
                          [key]:
                            key === "total_units"
                              ? Number(e.target.value)
                              : e.target.value,
                        })
                      }
                    />
                  </label>
                ))}
                <SaudiLocationPicker value={propertyForm} onChange={(location) => setPropertyForm((current: typeof propertyForm) => ({ ...current, ...location }))} />
                <button className="btn btn-primary self-end" disabled={busy}>
                  <Save size={16} />
                  {tr("Save")}{" "}
                </button>
              </form>
            )}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {[
                [tr("Total units"), d.total_units],
                [
                  tr("Detailed units"),
                  (d.unit_counts?.total ?? d.active_units_count ?? 0),
                ],
                [
                  tr("Occupied by a linked contract"),
                  (d.unit_counts?.occupied ?? 0),
                ],
                [
                  tr("Confirmed vacant"),
                  (d.unit_counts?.available ?? 0),
                ],
              ].map(([label, value]) => (
                <div
                  className="rounded-xl bg-[var(--brand-soft)] p-4"
                  key={label as string}
                >
                  <p className="muted text-xs">{label}</p>
                  <strong className="mt-2 block text-2xl">{value}</strong>
                </div>
              ))}
            </div>
            {d.unassigned_active_contracts > 0 && (
              <Notice
                message={
                  "" +
                  tr("There are ") +
                  d.unassigned_active_contracts +
                  tr(
                    " active contracts without a unit. Link them to their actual units for accurate occupancy. Unregistered units are not assumed vacant.",
                  )
                }
              />
            )}
            <details className="property-secondary rounded-xl border border-[var(--wameed-border)] p-3">
              <summary className="cursor-pointer text-sm font-bold">
                {tr("Photos and attachments")}
              </summary>
              <div className="mt-4">
                <Attachments resource="properties" id={d.id} photos />
              </div>
            </details>
          </section>
          )}
          {activePropertySection === "property-units" && (
          <section id="property-units" className="panel p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-black">{tr("Units")}</h2>
              {!d.archived_at && can("properties", "create") && (
                <div className="flex flex-wrap gap-2">
                <button type="button" className="btn" onClick={() => { setBulkUnitsError(""); setBulkUnitsOpen(true); }}>{tr("Add units by floor")}</button>
                <AddButton
                  onClick={() => {
                    setUnit({
                      number: "",
                      floor: "",
                      description: "",
                      status: "available",
                                       });
                                       setUnitStep(1);
                    setOpen(true);
                  }}
                >
                  {tr("Add unit")}{" "}
                </AddButton>
                </div>
              )}
            </div>
            {location.search.includes("setup=units") && !showArchivedUnits && (
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[var(--brand-soft)] p-4">
                <div><strong>{tr("Step 1: register this building’s units")}</strong><p className="mt-1 text-sm muted">{tr("Add units by floor, then create the first lease.")}</p></div>
                {propertyUnitsTotal > 0 && <Link className="btn btn-primary" to={`/contracts?action=create&property_id=${id}`}>{tr("Next: create a lease")}</Link>}
              </div>
            )}
            {!showArchivedUnits && (
              <div className="mb-3 space-y-2">
                <p className="text-xs muted">{tr("Filter units by status")}</p>
                <div className="flex flex-wrap gap-2" role="group" aria-label={tr("Filter units by status")}>
                  {([
                    ["all", "All", propertyUnitCounts.total, "#64748b"],
                    ["occupied", "Occupied units", propertyUnitCounts.occupied, unitCardColors.occupied.color],
                    ["available", "Vacant units", propertyUnitCounts.available, unitCardColors.available.color],
                    ["maintenance", "Maintenance", propertyUnitCounts.maintenance, unitCardColors.maintenance.color],
                  ] as const).map(([value, label, count, color]) => (
                    <button key={value} type="button" className="min-h-10 rounded-xl border px-3 py-2 text-sm font-bold transition" aria-pressed={propertyUnitStatus === value} onClick={() => { setPropertyUnitStatus(value); setPropertyUnitsPage(1); }} style={{ color, borderColor: `${color}55`, backgroundColor: propertyUnitStatus === value ? `${color}18` : "transparent" }}>
                      {tr(label)} <span className="ms-1 tabular-nums">{count.toLocaleString()}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
            <button
              className="mb-2 inline-flex min-h-11 items-center text-xs font-bold muted"
              aria-pressed={showArchivedUnits}
              onClick={() => {
                setShowArchivedUnits(!showArchivedUnits);
                setPropertyUnitStatus("all");
                setPropertyUnitsPage(1);
              }}
            >
              {tr(
                showArchivedUnits ? "Show active units" : "Show archived units",
              )}
            </button>

            {propertyUnitsLoading ? (
              <div className="py-10 text-center text-sm muted">
                {tr("Loading...")}
              </div>
            ) : propertyUnitsError ? (
              <div className="space-y-3 py-4">
                <Notice message={propertyUnitsError} error />
                <button
                  type="button"
                  className="btn"
                  onClick={() => setPropertyUnitsRefresh((value) => value + 1)}
                >
                  {tr("Retry")}
                </button>
              </div>
            ) : propertyUnits.length > 0 ? (
              <>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {propertyUnits.map((u: any) => (
                    <Link
                      className="panel space-y-2 border p-4 transition hover:border-[var(--brand-primary)]"
                      key={u.id}
                      to={`/units/${u.id}`}
                      state={{ from: location.pathname + location.search }}
                      style={!showArchivedUnits ? { color: unitCardColors[u.status]?.color, borderColor: unitCardColors[u.status]?.border, backgroundColor: unitCardColors[u.status]?.background } : undefined}
                    >
                      <Building2 size={21} />
                      <h3 className="font-bold">
                        {tr("Unit")} {u.number}
                      </h3>
                      <p className="text-xs muted">
                        {statuses[u.status]}
                        {u.floor ? "" + tr(" · Floor ") + u.floor : ""}
                      </p>
                      {u.tenant && <p className="text-xs">{u.tenant}</p>}
                    </Link>
                  ))}
                </div>

                <Pagination
                  page={propertyUnitsPage}
                  pageSize={propertyUnitsPageSize}
                  total={propertyUnitsTotal}
                  loading={propertyUnitsLoading}
                  onPageChange={setPropertyUnitsPage}
                  onPageSizeChange={(size) => {
                    setPropertyUnitsPageSize(size);
                    setPropertyUnitsPage(1);
                  }}
                />
              </>
            ) : (
              <Empty>
                {tr(
                  showArchivedUnits
                    ? "No archived units."
                    : "No detailed units yet. Enter the actual unit numbers, then link their contracts.",
                )}
              </Empty>
            )}
          </section>
          )}
          {activePropertySection === "property-model" && (
            <PropertyModel propertyId={Number(id)} propertyType={d.property_type || "apartment"} />
          )}
          {d.finance && activePropertySection === "property-finance" && (
            <details open id="property-finance" className="panel property-secondary p-5">
              <summary className="cursor-pointer font-black">
                {tr("Financial performance through today")}
              </summary>
              <div className="mt-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  {[
                    ["month", tr("This month")],
                    ["year", tr("This year")],
                  ].map(([key, label]) => (
                    <div key={key} className="rounded-xl border p-4">
                      <h3 className="mb-3 text-sm font-bold">{label}</h3>
                      {[
                        ["revenue", tr("Contractual revenue")],
                        ["collections", tr("Collections")],
                        ["expenses", tr("Expenses")],
                        ["net_income", tr("Net income")],
                        ["cash_net", tr("Net cash")],
                      ].map(([field, name]) => (
                        <p
                          key={field}
                          className="flex justify-between gap-3 py-2 text-sm"
                        >
                          <span className="muted">{name}</span>
                          <strong>{money(d.finance[key][field])}</strong>
                        </p>
                      ))}
                    </div>
                  ))}
                </div>
                <Link
                  className={`${link} mt-4 inline-block`}
                  to={`/reports?property_id=${id}`}
                >
                  {" "}
                  {tr("Property financial reports")}{" "}
                </Link>
              </div>
            </details>
          )}
          {can("tenants") && activePropertySection === "property-tenants" && (
            <details open id="property-tenants" className="panel property-secondary p-5">
              <summary className="cursor-pointer font-black">
                {tr("Tenants")}{" "}
                <span className="muted text-sm font-normal">
                  ({d.tenants.length})
                </span>
              </summary>
              <div className="mt-4">
                {d.tenants.length ? (
                  <div className="flex flex-wrap gap-3">
                    {d.tenants.map((t: any) => (
                      <Link className="btn" key={t.id} to={`/tenants/${t.id}`}>
                        {t.name}
                      </Link>
                    ))}
                  </div>
                ) : (
                  <p className="muted text-sm">
                    {" "}
                    {tr("No tenant records are available.")}{" "}
                  </p>
                )}
              </div>
            </details>
          )}
          {can("contracts") && activePropertySection === "property-contracts" && (
            <details open className="panel property-secondary p-5">
              <summary className="cursor-pointer font-black">
                {tr("Linked contracts")}{" "}
                <span className="muted text-sm font-normal">
                  ({d.contracts.length})
                </span>
              </summary>
              <div className="mt-4">
                <ContractList rows={d.contracts} />
              </div>
            </details>
          )}
          {can("meters") && activePropertySection === "property-meters" && (
            <details open id="property-meters" className="panel property-secondary p-5">
              <summary className="cursor-pointer font-black">
                {tr("Property meters")}{" "}
                <span className="muted text-sm font-normal">
                  ({d.meters.length})
                </span>
              </summary>
              <div className="mt-4">
                {d.meters.map((m: any) => (
                  <Link
                    className="btn m-1"
                    key={m.id}
                    to={`/calculation?meter=${m.id}`}
                  >
                    {m.meter_number} {tr("\u00B7 Reading")} {m.current_reading}
                  </Link>
                ))}
                {!d.meters.length && (
                  <p className="muted text-sm">
                    {tr("No meters are available.")}
                  </p>
                )}
              </div>
            </details>
          )}
          <div className="flex flex-wrap gap-3">
            <Link
              className={`${link} inline-flex min-h-11 items-center`}
              to={`/payments?property_id=${id}`}
            >
              {" "}
              {tr("Expenses, collections & invoices")}{" "}
            </Link>
            <Link
              className={`${link} inline-flex min-h-11 items-center`}
              to={`/maintenance?property_id=${id}`}
            >
              {" "}
              {tr("Property maintenance")}{" "}
            </Link>
          </div>
        </>
      )}
      {kind === "unit" && (
        <>
          <section className="panel space-y-4 p-5">
            <Link className={link} to={`/properties/${d.property_id}`}>
              {d.property_name}
            </Link>
            <p>
              {" "}
              {tr("Status:")}
              <strong>{statuses[d.status]}</strong>
            </p>
            {d.description && <p className="muted text-sm">{d.description}</p>}
            {d.tenant_id && (
              <Link className="btn" to={`/tenants/${d.tenant_id}`}>
                {" "}
                {tr("Tenant profile:")} {d.tenant}
              </Link>
            )}
            {d.contract_id && (
              <Link className="btn ms-2" to={`/contracts/${d.contract_id}`}>
                {" "}
                {tr("Current contract")}{" "}
              </Link>
            )}
            {!d.archived_at && can("contracts", "create") && (
              <Link
                className="btn btn-primary"
                to={`/contracts?action=create&property_id=${d.property_id}&unit_id=${id}`}
              >
                {tr("Rent unit")}
              </Link>
            )}
            {can("properties", "update") && (
              <button className="btn" onClick={() => setOpen(true)}>
                {" "}
                {tr("Edit unit")}{" "}
              </button>
            )}
          </section>
          <section className="panel p-5">
            <h2 className="mb-4 font-black">{tr("Unit contracts")}</h2>
            <ContractList rows={d.contracts} />
          </section>
          <QuietSection title={tr("Unit expenses")}>
            {d.expenses.map((e: any) => (
              <p key={e.id} className="border-b py-3 text-sm">
                {tr(e.category)} · {day(e.spent_at)} · {money(e.amount)}
              </p>
            ))}
            {!d.expenses.length && (
              <p className="muted text-sm">
                {" "}
                {tr("No expenses linked to this unit.")}{" "}
              </p>
            )}
            <Link
              className={`${link} mt-4 inline-block`}
              to={`/payments?property_id=${d.property_id}&unit_id=${id}`}
            >
              {" "}
              {tr("Record expense")}{" "}
            </Link>
          </QuietSection>
          <section className="panel p-5">
            <h2 className="mb-4 font-black">{tr("Maintenance")}</h2>
            {d.maintenance.map((m: any) => (
              <Link
                key={m.id}
                className="btn m-1"
                to={`/maintenance?record=${m.id}`}
              >
                {m.title}
              </Link>
            ))}
            <Link
              className="btn"
              to={`/maintenance?property_id=${d.property_id}&unit_id=${id}`}
            >
              {" "}
              {tr("Track maintenance")}{" "}
            </Link>
          </section>
        </>
      )}
      {kind === "tenant" && (
        <>
          <section className="panel space-y-3 p-5">
            <p>
              {" "}
              {tr("Phone:")}
              <span dir="ltr">{d.phone || tr("Not registered")}</span>
            </p>
            <p>
              {tr("Email:")} {d.email || tr("Not registered")}
            </p>
            {(() => {
              const linked = (d.contracts || []).reduce(
                (items: any[], contract: any) => {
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
                        contract.property_name || tr("View property"),
                    });
                  }
                  return items;
                },
                [],
              );

              if (
                d.property_id &&
                !linked.some(
                  (item: any) => String(item.id) === String(d.property_id)
                )
              ) {
                linked.push({
                  id: d.property_id,
                  name: tr("View property"),
                });
              }

              return linked.length ? (
                <div className="flex flex-wrap gap-3">
                  {linked.map((item: any) => (
                    <Link
                      key={item.id}
                      className={link}
                      to={`/properties/${item.id}`}
                    >
                      {item.name}
                    </Link>
                  ))}
                </div>
              ) : (
                <p className="muted text-sm">
                  {tr("Without linked property")}
                </p>
              );
            })()}
            {can("contracts", "create") && (
              <Link
                className="btn btn-primary w-fit"
                to={`/contracts?action=create&tenant_id=${id}`}
              >
                {tr("Create contract")}
              </Link>
            )}
          </section>
          <section className="panel p-5">
            <h2 className="mb-4 font-black">{tr("Contracts")}</h2>
            <ContractList rows={d.contracts} />
          </section>
        </>
      )}
      {kind === "contract" && (
        <div className="contract-detail-workspace space-y-5">
<section id="contract-overview" className="panel contract-detail-overview space-y-4 p-5">
            <div className="contract-summary-heading">
              <div className="contract-summary-title">
                <span>{tr("Contract")} #{d.id}</span>
                <h2>{tr("Contract overview")}</h2>
              </div>
              <span className="contract-summary-status">
                <span className="contract-summary-status-dot" />
                {statuses[d.status] || d.status}
              </span>
            </div>

            <div className="contract-detail-parties">
              <Link className="contract-detail-entity" to={`/tenants/${d.tenant_id}`}>
                <span>{tr("Tenant")}</span>
                <strong>{d.tenant_name}</strong>
              </Link>
              <Link className="contract-detail-entity" to={`/properties/${d.property_id}`}>
                <span>{tr("Property")}</span>
                <strong>{d.property_name}</strong>
              </Link>
              {d.unit_id && (
                <Link className="contract-detail-entity" to={`/units/${d.unit_id}`} state={{ from: location.pathname + location.search }}>
                  <span>{tr("Unit")}</span>
                  <strong>{tr("View unit")}</strong>
                </Link>
              )}
            </div>
            <div className="contract-detail-rent">
              <span>{tr("Monthly rent")}</span>
              <strong>{money(d.monthly_rent)}</strong>
              <small>{tr("per month")}</small>
            </div>
            <div className="contract-detail-timeline">
              <div className="contract-detail-timeline-dates">
                <div>
                  <span>{tr("Start date")}</span>
                  <strong>{day(d.start_date)}</strong>
                </div>
                <div>
                  <span>{tr("End date")}</span>
                  <strong>{day(d.end_date)}</strong>
                </div>
              </div>
              {showContractProgress && (
                <>
                  <div className="contract-detail-progress-heading">
                    <span>{tr("Contract progress")}</span>
                    <strong>{contractProgress}%</strong>
                  </div>
                  <div
                    className="contract-detail-progress-track"
                    role="progressbar"
                    aria-valuenow={contractProgress}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label={tr("Contract progress")}
                  >
                    <span style={{ width: `${contractProgress}%` }} />
                  </div>
                  <p>{contractRemaining === 0
                    ? tr("Ends today")
                    : tr("Days remaining: {days}").replace("{days}", String(contractRemaining))}
                  </p>
                </>
              )}            </div>
            {d.notes && <p className="muted text-sm">{d.notes}</p>}
            {can("contracts", "update") && (
              <QuietSection title={tr("Link unit")} initialOpen={!d.unit_id}>
                <form
                  className="flex flex-wrap items-end gap-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void action(
                      () =>
                        api.put(`${base}/contracts/${id}/unit`, {
                          unit_id: unitId ? Number(unitId) : null,
                        }),
                      tr("Unit link updated"),
                    );
                  }}
                >
                  <label className="min-w-48 flex-1 text-sm">
                    {" "}
                    {tr("Link contract to a unit")}{" "}
                    <select
                      className="field"
                      value={unitId}
                      onChange={(e) => setUnitId(e.target.value)}
                    >
                      <option value="">{tr("No unit linked")}</option>
                      {units.map((u) => (
                        <option key={u.id} value={u.id}>
                          {" "}
                          {tr("Unit")} {u.number} · {statuses[u.status]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button disabled={busy} className="btn btn-primary">
                    {" "}
                    {tr("Save link")}{" "}
                  </button>
                </form>
              </QuietSection>
            )}
          </section>
          <div className="contract-detail-tabs" role="tablist" aria-label={tr("Contract sections")}>
            <button
              type="button"
              role="tab"
              aria-selected={activeContractTab === "installments"}
              className={activeContractTab === "installments" ? "active" : ""}
              onClick={() => setActiveContractTab("installments")}
            >
              {tr("Outstanding contractual installments")}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeContractTab === "collections"}
              className={activeContractTab === "collections" ? "active" : ""}
              onClick={() => setActiveContractTab("collections")}
            >
              {tr("Recorded collections")}
            </button>
            {can("contracts", "create") && (
              <button
                type="button"
                role="tab"
                aria-selected={activeContractTab === "renewal"}
                className={activeContractTab === "renewal" ? "active" : ""}
                onClick={() => setActiveContractTab("renewal")}
              >
                {tr("Renew contract")}
              </button>
            )}
          </div>
          {activeContractTab === "installments" && (
          <section id="contract-payments" className="contract-detail-section">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-black">
                {" "}
                {tr("Outstanding contractual installments")}{" "}
              </h2>
              <Link className="btn" to={`/payments?contract_id=${id}`}>
                {" "}
                {tr("Record payment")}{" "}
              </Link>
            </div>
            <p className="muted mb-4 text-xs leading-7">
              {" "}
              {tr(
                "Installments are calculated monthly from the contract start, allocating payments oldest first and prorating the final period. This is contractual tracking, not a bank reconciliation.",
              )}{" "}
            </p>
            {d.dues.length ? (
              <div className="contract-installments-table overflow-x-auto">
                <table className="w-full text-start text-sm">
                  <thead>
                    <tr>
                      {[
                        tr("Due date"),
                        tr("Amount"),
                        tr("Outstanding"),
                        tr("Status"),
                      ].map((x) => (
                        <th key={x}>{x}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {d.dues.map((v: any) => (
                      <tr key={v.due_date}>
                        <td className="contract-due-date">{day(v.due_date)}</td>
                        <td>{money(v.amount)}</td>
                        <td className="contract-outstanding">{money(v.outstanding)}</td>
                        <td>
                          <span className={`contract-due-status ${v.overdue ? "is-overdue" : "is-upcoming"}`}>
                            <span className="contract-status-dot" />
                            {v.overdue
                              ? tr("Overdue")
                              : tr("Upcoming / due today")}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <Empty>{tr("No outstanding installments are available.")}</Empty>
            )}
          </section>
          )}
          {activeContractTab === "collections" && (
          <section id="contract-collections" className="contract-detail-section">
            <h2 className="mb-2 font-black">{tr("Recorded collections")}</h2>
            <div className="contract-collections-list">
              {d.payments.map((p: any) => (
                <div className="contract-collection-row" key={p.id}>
                  <div className="contract-collection-date">
                    <span className="contract-collection-icon">↗</span>
                    <span>{day(p.paid_at)}</span>
                  </div>
                  <strong className="contract-collection-amount">
                    {money(p.amount)}
                  </strong>
                </div>
              ))}
              {!d.payments.length && (
                <div className="contract-empty-state">
                  <span className="contract-empty-icon">↗</span>
                  <p>{tr("No collections are available.")}</p>
                </div>
              )}
            </div>
          </section>
          )}
          {activeContractTab === "renewal" && can("contracts", "create") && (
            <section id="contract-renewal" className="contract-detail-section">
              <h2 className="font-black">{tr("Renew contract")}</h2>
              <p className="muted my-3 text-xs leading-7">
                {" "}
                {tr(
                  "Renewal creates a new contract and preserves the old contract and its payments. Overlapping contract periods are blocked.",
                )}{" "}
              </p>
              <form
                className="grid gap-3 sm:grid-cols-3"
                onSubmit={(e: FormEvent) => {
                  e.preventDefault();
                  setOpen(true);
                }}
              >
                {[
                  ["start_date", tr("Renewal start"), "date"],
                  ["end_date", tr("Renewal end"), "date"],
                  ["monthly_rent", tr("Monthly rent"), "number"],
                ].map(([key, label, type]) => (
                  <label className="text-sm" key={key}>
                    {label}
                    <LocalizedInput
                      required
                      type={type}
                      lang={["number", "tel"].includes(type) ? "en" : undefined}
                      className="field"
                      min={type === "number" ? "0.01" : undefined}
                      step={type === "number" ? "0.01" : undefined}
                      value={(renewal as any)[key]}
                      onChange={(e) =>
                        setRenewal({ ...renewal, [key]: e.target.value })
                      }
                    />
                  </label>
                ))}
                <button className="btn btn-primary" disabled={busy}>
                  {" "}
                  {tr("Review renewal")}{" "}
                </button>
              </form>
            </section>
          )}
        </div>
      )}
      {bulkUnitsOpen && (
        <Modal title={tr("Add units by floor")} onClose={() => !bulkUnitsBusy && setBulkUnitsOpen(false)}>
          <div className="space-y-4">
            <p className="text-sm leading-6 muted">{tr("Choose floors and units per floor. Wameed previews numbers like 01-001, 01-002 before saving.")}</p>
            <div className="grid gap-3 sm:grid-cols-3">
              {[["floors", tr("Number of floors"), bulkFloors, setBulkFloors], ["per_floor", tr("Units per floor"), unitsPerFloor, setUnitsPerFloor], ["start_floor", tr("Starting floor"), startingFloor, setStartingFloor]].map(([key, label, value, setter]: any) => (
                <label className="text-sm" key={key}>{label}<input className="field" type="number" min={1} max={2000} step={1} value={value} onChange={(e) => setter(Math.max(1, Math.floor(Number(e.target.value) || 1)))} /></label>
              ))}
            </div>
            <div className="rounded-xl border p-3 text-sm"><strong>{(bulkFloors * unitsPerFloor).toLocaleString()}</strong> {tr("units will be created")}<p className="mt-1 muted">{String(startingFloor).padStart(2, "0")}-001 … {String(startingFloor + bulkFloors - 1).padStart(2, "0")}-{String(unitsPerFloor).padStart(3, "0")}</p>{bulkFloors * unitsPerFloor > 2000 && <p className="mt-1 text-red-700">{tr("Choose a total of 1 to 2,000 units.")}</p>}</div>
            <Notice message={bulkUnitsError} error />
            <div className="flex justify-end gap-2"><button className="btn" type="button" disabled={bulkUnitsBusy} onClick={() => setBulkUnitsOpen(false)}>{tr("Cancel")}</button><button className="btn btn-primary" type="button" disabled={bulkUnitsBusy || bulkFloors * unitsPerFloor > 2000} onClick={() => void createUnitsByFloor()}>{bulkUnitsBusy ? tr("Saving…") : tr("Create units")}</button></div>
          </div>
        </Modal>
      )}
      {open && (
        <Modal
          title={
            kind === "contract"
              ? tr("Confirm contract renewal")
              : kind === "property"
                ? tr("Add unit")
                : tr("Edit unit")
          }
          onClose={() => {
            if (!busy) {
              if (kind === "contract") resetRenewalForm();
              else resetUnitForm();
              setOpen(false);
            }
          }}
        >
          {kind === "contract" ? (
            <div className="space-y-4">
              <p className="text-sm leading-7">
                {" "}
                {tr("Create a new contract for")} {renewal.start_date} —{" "}
                {renewal.end_date} {tr("at a monthly rent of")}{" "}
                {money(Number(renewal.monthly_rent))} {tr("?")}{" "}
              </p>
              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  className="btn"
                  disabled={busy}
                  onClick={() => {
                    if (kind === "contract") resetRenewalForm();
                    else resetUnitForm();
                    setOpen(false);
                  }}
                >
                  {tr("Cancel")}
                </button>
                <button
                  className="btn btn-primary"
                  disabled={busy}
                  onClick={() =>
                    void action(
                      () =>
                        api.post(`${base}/contracts/${id}/renew`, {
                          ...renewal,
                          monthly_rent: Number(renewal.monthly_rent),
                        }),
                      tr("Renewal saved as a new contract"),
                    resetRenewalForm,
                    )
                  }
                >
                  {" "}
                  {tr("Confirm renewal")}{" "}
                </button>
              </div>
            </div>
          ) : (
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();

                if (kind === "property" && unitStep === 1) {
                  const form = e.currentTarget;
                  if (!form.checkValidity()) {
                    form.reportValidity();
                    return;
                  }
                  setUnitStep(2);
                  return;
                }

                void action(
                  () =>
                    kind === "property"
                      ? api.post(`${base}/properties/${id}/units`, unit)
                      : api.put(`${base}/units/${id}`, unit),
                  kind === "property" ? tr("Unit added") : tr("Unit saved"),
                resetUnitForm,
                  );
              }}
            >
              {kind === "property" && (
                <div className="space-y-2">
                  <div className="flex justify-between text-xs font-semibold">
                    <span>{tr("Step")} {unitStep} / 2</span>
                    <span>{unitStep === 1 ? "50%" : "100%"}</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-gray-200">
                    <div
                      className="h-full rounded-full bg-[var(--wameed-primary)] transition-all"
                      style={{ width: unitStep === 1 ? "50%" : "100%" }}
                    />
                  </div>
                </div>
              )}

              {(kind !== "property" || unitStep === 1) && (
                <>
                  <h3 className="font-bold">{tr("Unit information")}</h3>
                  {[
                    ["number", tr("Unit number")],
                    ["floor", tr("Floor")],
                    ["description", tr("Description")],
                  ].map(([key, label]) => (
                    <label key={key} className="block text-sm">
                      {label}
                      <input
                        required={key === "number"}
                        className="field"
                        value={(unit as any)[key]}
                        onChange={(e) =>
                          setUnit({ ...unit, [key]: e.target.value })
                        }
                      />
                    </label>
                  ))}
                </>
              )}

              {kind === "property" && unitStep === 2 && (
                <>
                  <h3 className="font-bold">{tr("Review")}</h3>
                  <div className="space-y-3 rounded-xl border p-4 text-sm">
                    <p>{tr("Unit number")}: <strong>{unit.number}</strong></p>
                    <p>{tr("Floor")}: <strong>{unit.floor || "—"}</strong></p>
                    <p>{tr("Description")}: <strong>{unit.description || "—"}</strong></p>
                  </div>
                </>
              )}

              {(kind !== "property" || unitStep === 2) && (
                <label className="block text-sm">
                  {tr("Status without an active contract")}
                  <select
                    className="field"
                    value={unit.status}
                    onChange={(e) =>
                      setUnit({ ...unit, status: e.target.value })
                    }
                  >
                    <option value="available">{tr("Available to rent")}</option>
                    <option value="maintenance">{tr("Under maintenance")}</option>
                  </select>
                </label>
              )}

              <Notice message={failure} error />

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="btn" disabled={busy} onClick={() => {
                    resetUnitForm();
                    setOpen(false);
                  }}>
                    {tr("Cancel")}
                  </button>
                  {kind === "property" && unitStep === 2 && (
                    <button type="button" className="btn" disabled={busy} onClick={() => setUnitStep(1)}>
                      {tr("Previous")}
                    </button>
                  )}
                </div>
                <button className="btn btn-primary" disabled={busy}>
                  {kind === "property" && unitStep === 1
                    ? tr("Next")
                    : busy
                      ? tr("Saving…")
                      : tr("Save unit")}
                </button>
              </div>
            </form>
          )}
        </Modal>
      )}
    </div>
  );
}
