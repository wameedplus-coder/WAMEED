import { useState } from "react";
import { Archive, RotateCcw, Trash2, MoreHorizontal } from "lucide-react";
import { useLanguage } from "../../contexts/LanguageContext";
import { usePermissions } from "../../contexts/PermissionsContext";
import { tr } from "../../i18n/runtime";
import api from "../../services/api";
import { Modal, Notice, errorText } from "./UI";

type Info = {
  archived: boolean;
  can_delete: boolean;
  can_delete_with_units?: boolean;
  deletable_unit_count?: number;
  parent_archived: boolean;
  links: { kind: string; count: number }[];
};

export default function RecordLifecycleActions({
  resource,
  id,
  name,
  archived,
  compact = false,
  onChanged,
  onDeleted,
}: {
  resource: "properties" | "units";
  id: number;
  name: string;
  archived?: boolean;
  compact?: boolean;
  onChanged: () => void;
  onDeleted: () => void;
}) {
  useLanguage();

  const { can } = usePermissions();
  const canArchive = can(resource, "archive");
  const canDelete = can(resource, "delete");

  const [open, setOpen] = useState(false),
    [info, setInfo] = useState<Info | null>(null);

  const [action, setAction] = useState<"delete" | "delete_with_units" | "archive" | "restore" | null>(
    null,
  );
  const [confirmationName, setConfirmationName] = useState("");

  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");

  if (!canArchive && !canDelete) return null;

  const path = `/api/real-estate/${resource}/${id}`;

  async function show() {
    setOpen(true);
    setInfo(null);
    setError("");
    setAction(null);

    try {
      setInfo(await api.get<Info>(`${path}/lifecycle`));
    } catch (e) {
      setError(errorText(e));
    }
  }

  async function confirm() {
    if (!action || busy) return;

    if ((action === "delete" || action === "delete_with_units") && !canDelete) {
      setError(tr("You do not have permission to perform this action."));
      setAction(null);
      return;
    }
    if (action === "delete_with_units" && (!info?.can_delete_with_units || confirmationName.trim() !== name.trim())) {
      setError(tr("Type the property name exactly to confirm."));
      return;
    }

    if (
      (action === "archive" || action === "restore") &&
      !canArchive
    ) {
      setError(tr("You do not have permission to perform this action."));
      setAction(null);
      return;
    }

    setBusy(true);
    setError("");

    try {
      if (action === "delete" || action === "delete_with_units") {
        const query = action === "delete_with_units"
          ? `?cascade_unlinked_units=true&confirm_name=${encodeURIComponent(confirmationName.trim())}`
          : "";
        await api.delete(`${path}${query}`);
      } else {
        await api.post(`${path}/${action}`);
      }

      setOpen(false);

      if (action === "delete" || action === "delete_with_units") {
        onDeleted();
      } else {
        onChanged();
      }
    } catch (e) {
      setError(errorText(e));
      setAction(null);

      try {
        setInfo(await api.get<Info>(`${path}/lifecycle`));
      } catch {}
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className={
          compact ? "property-more" : "btn inline-flex items-center gap-2"
        }
        aria-label={compact ? tr("Property actions") + " — " + name : undefined}
        title={compact ? tr("Property actions") : undefined}
        onClick={show}
      >
        {compact ? (
          <MoreHorizontal size={20} aria-hidden="true" />
        ) : (
          <>
            {archived ? <RotateCcw size={16} /> : <Archive size={16} />}
            {tr(archived ? "Manage archived record" : "Manage record")}
          </>
        )}
      </button>

      {open && (
        <Modal
          title={tr("Manage record")}
          onClose={() => {
            if (!busy) setOpen(false);
          }}
        >
          <div className="space-y-4">
            <p className="break-words font-bold">{name}</p>

            <Notice message={error} error />

            {!info && !error && <p>{tr("Loading…")}</p>}

            {info && (
              <>
                <p className="text-sm leading-7">
                  {info.can_delete_with_units && resource === "properties"
                    ? tr("This property has {count} units with no linked history. You can delete them together or archive the property.").replace("{count}", String(info.deletable_unit_count || 0))
                    : tr(
                        info.can_delete
                          ? "This record has no linked records. You can permanently delete it or archive it for later."
                          : "This record has linked records. Archive it to preserve contracts, payments and reports.",
                      )}
                </p>

                {!!info.links.length && (
                  <ul className="space-y-2 rounded-xl border p-3 text-sm">
                    {info.links.map((l) => (
                      <li key={l.kind} className="flex justify-between gap-4">
                        <span>{tr(l.kind)}</span>
                        <b>{l.count}</b>
                      </li>
                    ))}
                  </ul>
                )}

                {info.parent_archived && (
                  <p role="status" className="text-sm">
                    {tr("Restore the property before restoring this unit.")}
                  </p>
                )}

                {!action ? (
                  <div className="flex flex-wrap gap-3">
                    {canArchive &&
                      (info.archived ? (
                        <button
                          className="btn"
                          disabled={info.parent_archived}
                          onClick={() => setAction("restore")}
                        >
                          <RotateCcw size={16} />
                          {tr("Restore record")}
                        </button>
                      ) : (
                        <button
                          className="btn record-archive"
                          onClick={() => setAction("archive")}
                        >
                          <Archive size={16} />
                          {tr("Archive record")}
                        </button>
                      ))}

                    {canDelete && (info.can_delete || !info.can_delete_with_units) && (
                      <button
                        className="btn record-delete"
                        disabled={!info.can_delete}
                        title={
                          !info.can_delete
                            ? tr("This record has linked records. Archive it to preserve contracts, payments and reports.")
                            : undefined
                        }
                        onClick={() => setAction("delete")}
                      >
                        <Trash2 size={16} />
                        {tr("Permanently delete")}
                      </button>
                    )}
                    {canDelete && resource === "properties" && info.can_delete_with_units && (
                      <button className="btn record-delete" onClick={() => { setAction("delete_with_units"); setConfirmationName(""); }}>
                        <Trash2 size={16} />
                        {tr("Permanently delete property and units")}
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3 rounded-xl border p-4">
                    <p className="text-sm leading-7">
                      {action === "delete_with_units"
                        ? tr("This permanently deletes the property and all {count} unlinked units. This cannot be undone.").replace("{count}", String(info.deletable_unit_count || 0))
                        : tr(
                        action === "delete"
                          ? "Permanently delete this record? This cannot be undone."
                          : action === "archive"
                            ? "Archive this record? Its history stays available and you can restore it later."
                            : "Restore this record to the active list?",
                      )}
                    </p>
                    {action === "delete_with_units" && (
                      <label className="block space-y-2 text-sm font-bold">
                        <span>{tr("Type the property name to confirm")}: <bdi>{name}</bdi></span>
                        <input className="field" value={confirmationName} onChange={(event) => setConfirmationName(event.target.value)} autoComplete="off" />
                      </label>
                    )}

                    <div className="flex flex-wrap gap-3">
                      <button
                        className={`btn ${action === "archive" ? "record-archive" : action === "delete" || action === "delete_with_units" ? "record-delete" : ""}`}
                        disabled={busy || (action === "delete_with_units" && confirmationName.trim() !== name.trim())}
                        onClick={confirm}
                      >
                        {tr(
                          busy
                            ? "Saving…"
                            : action === "delete_with_units"
                              ? "Confirm permanent deletion"
                              : action === "delete"
                              ? "Confirm deletion"
                              : action === "archive"
                                ? "Confirm archive"
                                : "Confirm restore",
                        )}
                      </button>

                      <button
                        className="btn"
                        disabled={busy}
                        onClick={() => setAction(null)}
                      >
                        {tr("Cancel")}
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
            <div className="flex justify-end border-t pt-4">
              <button
                type="button"
                className="btn"
                disabled={busy}
                onClick={() => {
                  setOpen(false);
                  setAction(null);
                }}
              >
                {tr("Cancel")}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
