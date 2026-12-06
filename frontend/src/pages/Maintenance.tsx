import {
  apiDate,
  businessDay,
  businessDateTimeInput,
  businessDateTimeIso,
} from "../utils/businessDate";
import AddButton from "../components/platform/AddButton";
import FilterChipBar from "../components/platform/FilterChipBar";
import Pagination from "../components/platform/Pagination";
import type { PageSize } from "../components/platform/Pagination";
import { Wrench as PageTitleIcon } from "lucide-react";
import LocalizedInput from "../components/platform/LocalizedInput";
import { useLanguage as useUiLanguage } from "../contexts/LanguageContext";
import { tr, direction } from "../i18n/runtime";
import { FormEvent, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useSearchParams } from "react-router-dom";
import { Wrench, Undo2, Archive, ClipboardList, Clock3, Settings2, CheckCircle2, ChevronDown, Check, Flag, ArrowUpDown } from "lucide-react";
import { platform, base } from "../services/platform";
import {
  realEstateService,
  PropertyRecord,
} from "../services/realEstateService";
import api from "../services/api";
import {
  useData,
  Loading,
  Empty,
  Notice,
  PageHead,
  Modal,
  errorText,
  day,
} from "../components/platform/UI";
import Attachments from "../components/platform/Attachments";
import { usePermissions } from "../contexts/PermissionsContext";
const states: Record<string, string> = {
    get open() {
      return tr("Awaiting processing");
    },
    get in_progress() {
      return tr("In progress");
    },
    get completed() {
      return tr("Completed");
    },
  },
  priorities: Record<string, string> = {
    get low() {
      return tr("Low");
    },
    get normal() {
      return tr("Normal");
    },
    get urgent() {
      return tr("Urgent");
    },
  };
export default function Maintenance() {
  useUiLanguage();
  const [params, setParams] = useSearchParams();
  const [archivedMode, setArchivedMode] = useState(false);
  const [listPage, setListPage] = useState(1);
  const [listPageSize, setListPageSize] = useState<PageSize>(20);
  const { data, error, loading, refresh } = useData(
    () => platform.maintenance(archivedMode),
    [archivedMode],
  );
  const [properties, setProperties] = useState<PropertyRecord[]>([]),
    [units, setUnits] = useState<any[]>([]),
    [open, setOpen] = useState(false),
    [editing, setEditing] = useState<number | null>(null),
    [confirm, setConfirm] = useState<any>(null),
    [undo, setUndo] = useState<any>(null),
    [permanentConfirm, setPermanentConfirm] = useState<any>(null),
    [busy, setBusy] = useState(false),
    [statusUpdatingId, setStatusUpdatingId] = useState<string | null>(null),
    [statusMenuId, setStatusMenuId] = useState<string | null>(null),
    [statusMenuPosition, setStatusMenuPosition] = useState<{ top: number; left: number } | null>(null),
    [message, setMessage] = useState(""),
    [failure, setFailure] = useState("");

  useEffect(() => {
    if (!statusMenuId) return;

    const handleOutsidePointer = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;

      if (target.closest(".maintenance-status-menu, .maintenance-status-trigger")) {
        return;
      }

      setStatusMenuId(null);
      setStatusMenuPosition(null);
    };

    document.addEventListener("pointerdown", handleOutsidePointer);
    return () => document.removeEventListener("pointerdown", handleOutsidePointer);
  }, [statusMenuId]);

  const [filterMenu, setFilterMenu] = useState<"priority" | "sort" | null>(null);
  const [filterMenuPosition, setFilterMenuPosition] = useState<{ top: number; left: number } | null>(null);

  useEffect(() => {
    if (!filterMenu) return;

    const closeMenu = () => {
      setFilterMenu(null);
      setFilterMenuPosition(null);
    };

    const handlePointer = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (target.closest(".maintenance-filter-popover, .maintenance-filter-trigger")) return;
      closeMenu();
    };

    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeMenu();
    };

    document.addEventListener("pointerdown", handlePointer);
    document.addEventListener("keydown", handleKey);
    document.addEventListener("scroll", closeMenu, true);
    window.addEventListener("resize", closeMenu);

    return () => {
      document.removeEventListener("pointerdown", handlePointer);
      document.removeEventListener("keydown", handleKey);
      document.removeEventListener("scroll", closeMenu, true);
      window.removeEventListener("resize", closeMenu);
    };
  }, [filterMenu]);

  const filter = params.get("status") || "";
  const property = params.get("property_id") || "";
  const [listPriority, setListPriority] = useState("");
  const [listSort, setListSort] = useState("newest");
  const { can } = usePermissions();
  const blank = {
    title: "",
    description: "",
    property_id: params.get("property_id") || "",
    unit_id: params.get("unit_id") || "",
    priority: "normal",
    status: "open",
    due_date: "",
  };
  const [form, setForm] = useState(blank);
  const [wizardStep, setWizardStep] = useState(1);

  function resetMaintenanceForm() {
    setForm(blank);
    setEditing(null);
    setWizardStep(1);
    setFailure("");
  }
  useEffect(() => {
    realEstateService
      .getProperties()
      .then(setProperties)
      .catch(() => {});
  }, []);
  useEffect(() => {
    if (form.property_id)
      platform
        .property(form.property_id)
        .then((p) => setUnits(p.units))
        .catch(() => setUnits([]));
    else setUnits([]);
  }, [form.property_id]);
  const rows = (data || []).filter(
    (m) =>
      (!filter || m.status === filter) &&
      (!property || String(m.property_id) === property),
  );

  const isOverdue = (m: any) => {
    if (!m.due_date || m.status === "completed") return false;
    const due = String(m.due_date);
    if (/^\\d{4}-\\d{2}-\\d{2}$/.test(due)) {
      return businessDay(due) < businessDay(new Date().toISOString());
    }
    return apiDate(due).getTime() < Date.now();
  };

  const priorityRank: Record<string, number> = {
    urgent: 3,
    normal: 2,
    low: 1,
  };

  const visibleRows = [...rows]
    .filter(
      (m) =>
        (!listPriority || m.priority === listPriority),
    )
    .sort((a, b) => {
      if (listSort === "oldest") {
        return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
      }
      if (listSort === "priority") {
        return (priorityRank[b.priority] || 0) - (priorityRank[a.priority] || 0);
      }
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
  useEffect(() => setListPage(1), [archivedMode, filter, property, listPriority, listSort]);
  const visiblePageRows = visibleRows.slice(
    (listPage - 1) * listPageSize,
    listPage * listPageSize,
  );

  const renderListFilter = (kind: "priority" | "sort") => {
    const config = {
      priority: {
        title: tr("Priority"),
        value: listPriority,
        icon: <Flag size={16} />,
        options: [
          { value: "", label: tr("All priorities"), tone: "all" },
          ...Object.entries(priorities).map(([value, label]) => ({
            value, label, tone: value,
          })),
        ],
        select: setListPriority,
      },
      sort: {
        title: tr("Sort by"),
        value: listSort,
        icon: <ArrowUpDown size={16} />,
        options: [
          { value: "newest", label: tr("Newest"), tone: "sort" },
          { value: "oldest", label: tr("Oldest"), tone: "sort" },
          { value: "priority", label: tr("Highest priority"), tone: "sort" },
        ],
        select: setListSort,
      },
    }[kind];

    const selected = config.options.find((option) => option.value === config.value)
      || config.options[0];
    const expanded = filterMenu === kind;

    return (
      <div className="maintenance-filter-control" key={kind}>
        <span className="maintenance-filter-label">{config.title}</span>
        <button
          type="button"
          className="maintenance-filter-trigger"
          data-filter={kind}
          data-active={config.value ? "true" : "false"}
          aria-haspopup="menu"
          aria-expanded={expanded}
          onClick={(event) => {
            if (expanded) {
              setFilterMenu(null);
              setFilterMenuPosition(null);
              return;
            }

            const rect = event.currentTarget.getBoundingClientRect();
            const menuWidth = Math.min(248, window.innerWidth - 24);
            const left = Math.max(12, Math.min(
              rect.left,
              window.innerWidth - menuWidth - 12,
            ));
            const estimatedHeight = config.options.length * 43 + 48;
            const top = rect.bottom + estimatedHeight + 4 <= window.innerHeight
              ? rect.bottom + 4
              : Math.max(8, rect.top - estimatedHeight - 4);

            setFilterMenuPosition({ top, left });
            setFilterMenu(kind);
          }}
        >
          <span className="maintenance-filter-trigger-icon">{config.icon}</span>
          <span className="maintenance-filter-trigger-value">{selected.label}</span>
          <ChevronDown
            size={15}
            className={`maintenance-filter-trigger-chevron${expanded ? " is-open" : ""}`}
          />
        </button>

        {expanded && filterMenuPosition && createPortal(
          <div
            className="maintenance-filter-popover"
            role="menu"
            aria-label={config.title}
            style={{
              position: "fixed",
              top: filterMenuPosition.top,
              left: filterMenuPosition.left,
              width: "248px",
              zIndex: 100000,
            }}
          >
            <div className="maintenance-filter-popover-heading">
              <span>{config.title}</span>
              <span>{tr("Options")}</span>
            </div>
            <div className="maintenance-filter-options">
              {config.options.map((option) => (
                <button
                  type="button"
                  role="menuitemradio"
                  aria-checked={config.value === option.value}
                  className="maintenance-filter-option"
                  data-tone={option.tone}
                  key={option.value || "all"}
                  onClick={() => {
                    config.select(option.value);
                    setFilterMenu(null);
                    setFilterMenuPosition(null);
                  }}
                >
                  <span className="maintenance-filter-option-mark" />
                  <span className="maintenance-filter-option-text">{option.label}</span>
                  {config.value === option.value && (
                    <Check size={16} className="maintenance-filter-option-check" />
                  )}
                </button>
              ))}
            </div>
          </div>,
          document.body,
        )}
      </div>
    );
  };

  const [selectedId, setSelectedId] = useState("");
  const [detailView, setDetailView] = useState(Boolean(params.get("record")));
  const lastRequestedRecord = useRef<string | null>(null);
  const selectedMaintenance =
    rows.find((m) => String(m.id) === selectedId) || rows[0] || null;
  const requestedRecord = params.get("record");
  useEffect(() => {
    if (!rows.length) {
      setSelectedId("");
      return;
    }

    if (requestedRecord !== lastRequestedRecord.current) {
      lastRequestedRecord.current = requestedRecord;
      if (
        requestedRecord &&
        rows.some((m) => String(m.id) === requestedRecord)
      ) {
        setSelectedId(requestedRecord);
        return;
      }
    }

    if (!rows.some((m) => String(m.id) === selectedId)) {
      setSelectedId(String(rows[0].id));
    }
  }, [rows, requestedRecord, selectedId]);

  function edit(m: any) {
    setEditing(m.id);
    setForm({
      ...m,
      property_id: String(m.property_id),
      unit_id: m.unit_id ? String(m.unit_id) : "",
      due_date: m.due_date ? businessDateTimeInput(m.due_date) : "",
    });
    setOpen(true);
  }
  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFailure("");
    try {
      const body = {
        ...form,
        property_id: Number(form.property_id),
        unit_id: form.unit_id ? Number(form.unit_id) : null,
        due_date: form.due_date ? businessDateTimeIso(form.due_date) : null,
      };
      if (editing) await api.put(`${base}/maintenance/${editing}`, body);
      else await api.post(`${base}/maintenance`, body);
      setMessage(
        editing
          ? tr("Maintenance request saved")
          : tr("Maintenance request created"),
      );
      resetMaintenanceForm();
      setOpen(false);
      refresh();
    } catch (e) {
      setFailure(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  async function updateStatus(m: any, status: string) {
    if (!can("maintenance", "update") || archivedMode || status === m.status) return;

    setStatusUpdatingId(String(m.id));
    setFailure("");
    try {
      await api.put(`${base}/maintenance/${m.id}`, {
        ...m,
        status,
        property_id: Number(m.property_id),
        unit_id: m.unit_id ? Number(m.unit_id) : null,
      });
      setMessage(tr("Maintenance request saved"));
      refresh();
    } catch (e) {
      setFailure(errorText(e));
    } finally {
      setStatusUpdatingId(null);
    }
  }

  async function archive() {
    if (!confirm) return;
    setBusy(true);
    try {
      await api.delete(`${base}/maintenance/${confirm.id}`);
      setUndo(confirm);
      setConfirm(null);
      setMessage(tr("Maintenance request archived. You can undo this action."));
      refresh();
    } catch (e) {
      setFailure(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  async function restore(record: any = undo) {
    if (!record) return;
    setBusy(true);
    setFailure("");
    try {
      await api.post(`${base}/maintenance/${record.id}/restore`);
      if (undo?.id === record.id) setUndo(null);
      setMessage(tr("Maintenance request restored"));
      refresh();
    } catch (e) {
      setFailure(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function permanentlyDelete() {
    if (!permanentConfirm) return;
    setBusy(true);
    setFailure("");
    try {
      await api.delete(`${base}/maintenance/${permanentConfirm.id}/permanent`);
      setPermanentConfirm(null);
      setMessage(tr("Maintenance request permanently deleted"));
      refresh();
    } catch (e) {
      setFailure(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  const maintenanceViewSwitch = (
    <div className="maintenance-view-switch" role="group" aria-label={tr("Maintenance")}>
      <button
        type="button"
        className={`btn maintenance-view-tab ${!archivedMode ? "is-active" : ""}`}
        aria-pressed={!archivedMode}
        onClick={() => { setArchivedMode(false); setDetailView(false); }}
      >
        <ClipboardList size={16} />
        {tr("Active requests")}
      </button>
      <button
        type="button"
        className={`btn maintenance-view-tab ${archivedMode ? "is-active" : ""}`}
        aria-pressed={archivedMode}
        onClick={() => { setArchivedMode(true); setDetailView(false); }}
      >
        <Archive size={16} />
        {tr("Archived requests")}
      </button>
    </div>
  );

  return (
    <div
      className="quiet-workspace maintenance-workspace mx-auto max-w-7xl"
      dir={direction()}
    >
      <PageHead
        icon={PageTitleIcon}
        title={tr("Maintenance")}
        description={tr(
          "Track maintenance requests, priorities and due dates, with private invoice attachments.",
        )}
      >
        {can("maintenance", "create") && (
          <AddButton
            onClick={() => {
              resetMaintenanceForm();
                setOpen(true);
            }}
          >
            {tr("Maintenance request")}{" "}
          </AddButton>
        )}
      </PageHead>
      <Notice message={message} />
      <Notice message={error || failure} error />

      <FilterChipBar
        label={tr("Maintenance")}
        value={filter || "all"}
        options={[
          { value: "all", label: tr("Maintenance"), count: (data || []).length, icon: Wrench },
          { value: "open", label: states.open, count: (data || []).filter((m) => m.status === "open").length, icon: Clock3, tone: "occupied" as const },
          { value: "in_progress", label: states.in_progress, count: (data || []).filter((m) => m.status === "in_progress").length, icon: Settings2, tone: "maintenance" as const },
          { value: "completed", label: states.completed, count: (data || []).filter((m) => m.status === "completed").length, icon: CheckCircle2, tone: "available" as const },
        ]}
        onChange={(value) => {
          const next = new URLSearchParams(params);
          if (value === "all" || filter === value) next.delete("status");
          else next.set("status", value);
          setParams(next, { replace: true });
        }}
      />

      {!archivedMode && undo && (
        <button className="btn" disabled={busy} onClick={() => void restore()}>
          <Undo2 size={17} />
          {tr('Undo archive: "')} {undo.title}»
        </button>
      )}
      {loading ? (
        <Loading />
      ) : rows.length === 0 ? (
        <div className="maintenance-empty-state">
          {maintenanceViewSwitch}
          <Empty>
            {tr("No matching maintenance requests. Create a request when needed.")}
          </Empty>
        </div>
      ) : (
        <section className={`maintenance-browser ${detailView ? "is-detail-view" : "is-list-view"}`}>
          {!detailView && (
          <aside className="maintenance-request-list" aria-label={tr("Maintenance")}>
            <div className="maintenance-list-heading">
              <div className="maintenance-list-heading-copy">
                <h2>{tr("Maintenance requests")}</h2>
                <span>{visibleRows.length} · {tr("Requests")}</span>
              </div>
              {maintenanceViewSwitch}
            </div>

            <div className="maintenance-list-filters">
              {renderListFilter("priority")}
              {renderListFilter("sort")}
            </div>

            <div className="maintenance-list-items">
              {visibleRows.length === 0 && (
                <div className="maintenance-list-no-results">
                  {tr("No matching maintenance requests. Create a request when needed.")}
                </div>
              )}
              {visiblePageRows.map((m) => (
                <div
                  key={m.id}
                  className="maintenance-list-item"
                  data-selected={String(m.id) === String(selectedMaintenance?.id)}
                  data-overdue={isOverdue(m) ? "true" : "false"}
                >
                  <div className="maintenance-list-item-top">
                    <button
                      type="button"
                      className="maintenance-list-title-button"
                      onClick={() => { setSelectedId(String(m.id)); setDetailView(true); }}
                    >
                      <strong>{m.title}</strong>
                    </button>
                    {!archivedMode && can("maintenance", "update") ? (
                      <div className="maintenance-status-picker">
                        <button
                          type="button"
                          className="maintenance-status-badge maintenance-status-trigger"
                          data-status={m.status}
                          aria-label={`${tr("Status")}: ${m.title}`}
                          aria-haspopup="true"
                          aria-expanded={statusMenuId === String(m.id)}
                          disabled={statusUpdatingId === String(m.id)}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (statusMenuId === String(m.id)) {
                              setStatusMenuId(null);
                              setStatusMenuPosition(null);
                              return;
                            }
                            const rect = e.currentTarget.getBoundingClientRect();
                            const menuHeight = 145;
                            const menuWidth = 172;
                            const top = rect.bottom + 8 + menuHeight <= window.innerHeight
                              ? rect.bottom + 8
                              : Math.max(8, rect.top - menuHeight - 8);
                            const left = Math.max(8, Math.min(
                              rect.right - menuWidth,
                              window.innerWidth - menuWidth - 8
                            ));
                            setStatusMenuPosition({ top, left });
                            setStatusMenuId(String(m.id));
                          }}
                        >
                          {states[m.status]}
                          <span className="maintenance-status-chevron" aria-hidden="true">⌄</span>
                        </button>
                        {statusMenuId === String(m.id) && statusMenuPosition && createPortal(
                          <div
                            className="maintenance-status-menu"
                            role="group"
                            aria-label={tr("Status")}
                            style={{
                              position: "fixed",
                              top: statusMenuPosition.top,
                              left: statusMenuPosition.left,
                              zIndex: 99999,
                            }}
                          >
                            {Object.entries(states).map(([key, label]) => (
                              <button
                                key={key}
                                type="button"
                                className="maintenance-status-option"
                                data-status={key}
                                aria-current={m.status === key ? "true" : undefined}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setStatusMenuId(null);
                                  setStatusMenuPosition(null);
                                  void updateStatus(m, key);
                                }}
                              >
                                <span className="maintenance-status-option-dot" />
                                {label}
                                {m.status === key && <span className="maintenance-status-option-check">✓</span>}
                              </button>
                            ))}
                          </div>,
                          document.body
                        )}
                      </div>
                    ) : (
                      <span className="maintenance-status-badge" data-status={m.status}>
                        {states[m.status]}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    className="maintenance-list-item-open"
                    onClick={() => { setSelectedId(String(m.id)); setDetailView(true); }}
                  >
                    <span className="maintenance-list-property">
                      {m.property_name}
                      {m.unit_id ? ` · ${m.unit_number || tr("Linked unit")}` : ""}
                    </span>
                    <span className="maintenance-list-item-bottom">
                      <span data-priority={m.priority}>
                        {priorities[m.priority]}
                      </span>
                      <span className="maintenance-list-date">
                        {m.due_date ? day(m.due_date) : tr("Not specified")}
                        {isOverdue(m) && (
                          <em className="maintenance-overdue-label">{tr("Overdue")}</em>
                        )}
                      </span>
                    </span>
                  </button>
                </div>
              ))}
            </div>
            {visibleRows.length > 0 && (
              <Pagination
                page={listPage}
                pageSize={listPageSize}
                total={visibleRows.length}
                loading={loading}
                onPageChange={setListPage}
                onPageSizeChange={(size) => {
                  setListPageSize(size);
                  setListPage(1);
                }}
              />
            )}
          </aside>
          )}

          {detailView && selectedMaintenance && (
            <article
              id={`maintenance-${selectedMaintenance.id}`}
              className="maintenance-detail-panel"
            >
              <button type="button" className="btn maintenance-back-button" onClick={() => setDetailView(false)}>
                <Undo2 size={17} />
                {tr("Maintenance requests")}
              </button>
              <header className="maintenance-detail-heading">
                <div className="maintenance-detail-title">
                  <span className="maintenance-detail-icon"><Wrench size={20} /></span>
                  <div>
                    <span className="maintenance-detail-eyebrow">{tr("Maintenance request")}</span>
                    <h2>{selectedMaintenance.title}</h2>
                    <div className="maintenance-detail-location">
                      <Link to={`/properties/${selectedMaintenance.property_id}`}>
                        {selectedMaintenance.property_name}
                      </Link>
                      {selectedMaintenance.unit_id && (
                        <Link to={`/units/${selectedMaintenance.unit_id}`}>
                          {selectedMaintenance.unit_number || tr("Linked unit")}
                        </Link>
                      )}
                    </div>
                  </div>
                </div>
                <span
                  className="maintenance-status-badge"
                  data-status={selectedMaintenance.status}
                >
                  {states[selectedMaintenance.status]}
                </span>
              </header>

              <div className="maintenance-detail-meta">
                <div>
                  <span>{tr("Priority")}</span>
                  <strong data-priority={selectedMaintenance.priority}>
                    {priorities[selectedMaintenance.priority]}
                  </strong>
                </div>
                <div>
                  <span>{tr("Follow-up date")}</span>
                  <strong>
                    {selectedMaintenance.due_date
                      ? day(selectedMaintenance.due_date)
                      : tr("Not specified")}
                  </strong>
                </div>
              </div>

              <section className="maintenance-detail-section">
                <h3>{tr("Description")}</h3>
                <p className="whitespace-pre-wrap">
                  {selectedMaintenance.description || tr("No description provided")}
                </p>
              </section>

              {!archivedMode && (
                <section className="maintenance-detail-section">
                  <h3>{tr("Attachments")}</h3>
                  <Attachments resource="maintenance" id={selectedMaintenance.id} />
                </section>
              )}

              <div className="maintenance-detail-actions">
                {!archivedMode ? (
                  <>
                    {can("maintenance", "update") && (
                      <button
                        className="btn btn-primary"
                        onClick={() => edit(selectedMaintenance)}
                      >
                        {tr("Edit / update status")}
                      </button>
                    )}
                    <Link
                      className="btn"
                      to={`/payments?property_id=${selectedMaintenance.property_id}${selectedMaintenance.unit_id ? `&unit_id=${selectedMaintenance.unit_id}` : ""}`}
                    >
                      {tr("Record actual expense")}
                    </Link>
                    {can("maintenance", "archive") && (
                      <button
                        className="btn record-archive"
                        onClick={() => setConfirm(selectedMaintenance)}
                      >
                        {tr("Archive")}
                      </button>
                    )}
                    {can("maintenance", "delete") && (
                      <button
                        type="button"
                        className="btn btn-danger"
                        disabled={busy}
                        onClick={() => setPermanentConfirm(selectedMaintenance)}
                      >
                        {tr("Delete permanently")}
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    {can("maintenance", "archive") && (
                      <button
                        type="button"
                        className="btn"
                        disabled={busy}
                        onClick={() => void restore(selectedMaintenance)}
                      >
                        {tr("Restore")}
                      </button>
                    )}
                    {can("maintenance", "delete") && (
                      <button
                        type="button"
                        className="btn btn-danger"
                        disabled={busy}
                        onClick={() => setPermanentConfirm(selectedMaintenance)}
                      >
                        {tr("Delete permanently")}
                      </button>
                    )}
                  </>
                )}
              </div>
            </article>
          )}
        </section>
      )}
      {open && (
        <Modal
          title={
            editing
              ? tr("Update maintenance request")
              : tr("New maintenance request")
          }
          onClose={() => {
            if (!busy) {
              resetMaintenanceForm();
              setOpen(false);
            }
          }}
        >
          <form
              className="maintenance-form space-y-4"
              onSubmit={(e) => {
                if (!editing && wizardStep < 3) {
                  e.preventDefault();

                  if (wizardStep === 1) {
                    const formElement = e.currentTarget;
                    if (!formElement.checkValidity()) {
                      formElement.reportValidity();
                      return;
                    }
                  }

                  setWizardStep((step) => Math.min(3, step + 1));
                  return;
                }
                void save(e);
              }}
            >
              {!editing && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm font-bold">
                      {tr("New maintenance request")}
                    </span>
                    <span className="text-sm font-bold text-[var(--brand-primary)]">
                      {wizardStep} / 3
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 sm:gap-3">
                    {["Request details", "Request settings", "Review"].map(
                      (label, index) => {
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
                                  ? "var(--brand-on-dark)"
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
                      }
                    )}
                  </div>
                </div>
              )}

              {(editing || wizardStep === 1) && (
                <>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="text-sm">
                      {tr("Property")}
                      <select
                        required
                        className="field"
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
                        {properties.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="text-sm">
                      {tr("Unit (optional)")}
                      <select
                        className="field"
                        value={form.unit_id}
                        onChange={(e) =>
                          setForm({ ...form, unit_id: e.target.value })
                        }
                      >
                        <option value="">{tr("Whole property")}</option>
                        {units.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.number}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <label className="block text-sm">
                    {tr("Request title")}
                    <input
                      required
                      minLength={2}
                      maxLength={150}
                      className="field"
                      value={form.title}
                      onChange={(e) =>
                        setForm({ ...form, title: e.target.value })
                      }
                    />
                  </label>

                  <label className="block text-sm">
                    {tr("Description")}
                    <textarea
                      className="field"
                      rows={3}
                      maxLength={5000}
                      value={form.description || ""}
                      onChange={(e) =>
                        setForm({ ...form, description: e.target.value })
                      }
                    />
                  </label>
                </>
              )}

              {(editing || wizardStep === 2) && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="text-sm">
                    {tr("Priority")}
                    <select
                      className="field"
                      value={form.priority}
                      onChange={(e) =>
                        setForm({ ...form, priority: e.target.value })
                      }
                    >
                      {Object.entries(priorities).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </label>

                  {editing && (
                    <label className="text-sm">
                      {tr("Status")}
                      <select
                        className="field"
                        value={form.status}
                        onChange={(e) =>
                          setForm({ ...form, status: e.target.value })
                        }
                      >
                        {Object.entries(states).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}

                  <label className="text-sm">
                    {tr("Follow-up date")}
                    <LocalizedInput
                      className="field"
                      type="datetime-local"
                      value={form.due_date}
                      onChange={(e) =>
                        setForm({ ...form, due_date: e.target.value })
                      }
                    />
                  </label>
                </div>
              )}

              {!editing && wizardStep === 3 && (
                <section className="maintenance-review rounded-xl border border-[var(--wameed-border)] p-4 text-sm">
                  <h3 className="mb-3 font-semibold">{tr("Review")}</h3>
                  <dl className="space-y-2">
                    <div className="flex justify-between gap-3">
                      <dt className="muted">{tr("Property")}</dt>
                      <dd className="text-end">
                        {properties.find(
                          (p) => String(p.id) === form.property_id
                        )?.name || "—"}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="muted">{tr("Unit (optional)")}</dt>
                      <dd className="text-end">
                        {units.find(
                          (u) => String(u.id) === form.unit_id
                        )?.number || tr("Whole property")}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="muted">{tr("Request title")}</dt>
                      <dd className="text-end">{form.title || "—"}</dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="muted">{tr("Priority")}</dt>
                      <dd className="text-end">
                        {priorities[form.priority] || form.priority}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="muted">{tr("Follow-up date")}</dt>
                      <dd className="text-end">{form.due_date || "—"}</dd>
                    </div>
                  </dl>
                  {form.description && (
                    <p className="mt-3 border-t border-[var(--wameed-border)] pt-3">
                      <span className="muted">{tr("Description")}: </span>
                      {form.description}
                    </p>
                  )}
                </section>
              )}

              <Notice message={failure} error />

              <p className="muted text-xs">
                {tr(
                  "Record the actual maintenance cost in Collections & expenses.",
                )}
              </p>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {!editing && wizardStep > 1 && (
                    <button
                      type="button"
                      className="btn"
                      onClick={() =>
                        setWizardStep((step) => Math.max(1, step - 1))
                      }
                    >
                      {tr("Previous")}
                    </button>
                  )}

                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                        resetMaintenanceForm();
                        setOpen(false);
                      }}
                  >
                    {tr("Cancel")}
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="btn btn-primary"
                >
                  {busy
                    ? tr("Saving…")
                    : !editing && wizardStep < 3
                      ? tr("Next")
                      : tr("Save request")}
                </button>
              </div>
            </form>
        </Modal>
      )}
      {permanentConfirm && (
        <Modal
          title={tr("Confirm permanent deletion")}
          onClose={() => !busy && setPermanentConfirm(null)}
        >
          <p className="mb-5 text-sm leading-7">
            {tr('Permanently delete request "')} {permanentConfirm.title}{" "}
            {tr('" and all its attachments? This action cannot be undone.')}
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              className="btn btn-danger"
              onClick={() => void permanentlyDelete()}
            >
              {busy ? tr("Deleting…") : tr("Delete permanently")}
            </button>
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => setPermanentConfirm(null)}
            >
              {tr("Cancel")}
            </button>
          </div>
        </Modal>
      )}
      {confirm && (
        <Modal title={tr("Confirm archive")} onClose={() => setConfirm(null)}>
          <p className="mb-5 text-sm leading-7">
            {" "}
            {tr('Archive request "')} {confirm.title}{" "}
            {tr(
              '"? It will leave the active list. You can undo this action; the record will be preserved.',
            )}{" "}
          </p>
          <button
            disabled={busy}
            className="btn record-archive"
            onClick={() => void archive()}
          >
            {" "}
            {tr("Confirm archive")}{" "}
          </button>
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => setConfirm(null)}
          >
            {tr("Cancel")}
          </button>
        </Modal>
      )}
    </div>
  );
}
