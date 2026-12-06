import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Loader2, MapPin, Search, X } from "lucide-react";
import { direction, tr } from "../../i18n/runtime";
import { realEstateService, type SaudiLocationRecord } from "../../services/realEstateService";
import { isSaudiLocationInScope, locationId, selectSaudiLocation, type SaudiLocationKind, type SaudiLocationValue } from "../../utils/saudiLocations";

export type { SaudiLocationValue } from "../../utils/saudiLocations";
type Kind = SaudiLocationKind;
const fields: { kind: Kind; key: "area" | "city" | "district"; label: string }[] = [
  { kind: "regions", key: "area", label: "Region" },
  { kind: "cities", key: "city", label: "City" },
  { kind: "districts", key: "district", label: "District" },
];
type MenuPosition = { top: number; left: number; width: number; maxHeight: number };

export default function SaudiLocationPicker({ value, onChange }: { value: SaudiLocationValue; onChange: (value: SaudiLocationValue) => void }) {
  const [active, setActive] = useState<Kind | null>(null);
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<SaudiLocationRecord[]>([]);
  const [loadedKey, setLoadedKey] = useState("");
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [retryCount, setRetryCount] = useState(0);
  const [position, setPosition] = useState<MenuPosition | null>(null);
  const [focusedIndex, setFocusedIndex] = useState(0);
  const anchorRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const loadingMoreRef = useRef(false);
  const listVersionRef = useRef(0);
  const moreControllerRef = useRef<AbortController | null>(null);
  const valueRef = useRef(value);
  const onChangeRef = useRef(onChange);
  valueRef.current = value;
  onChangeRef.current = onChange;
  const regionId = locationId(value.region_id);
  const cityId = locationId(value.city_id);
  const districtId = locationId(value.district_id);
  const parentId = active === "cities" ? regionId : active === "districts" ? cityId : null;
  const requestKey = JSON.stringify([active, regionId, parentId, query.trim(), retryCount]);
  const visibleItems = loadedKey === requestKey ? items : [];
  const disabled = (kind: Kind) => kind === "cities" ? !regionId : kind === "districts" ? !regionId || !cityId : false;

  // Link older records that saved names before location IDs were introduced.
  useEffect(() => {
    let live = true;
    const controller = new AbortController();
    const snapshot = { area: value.area, city: value.city, district: value.district, regionId, cityId, districtId };
    const normalize = (text: string) => text.normalize("NFKC").trim().toLocaleLowerCase();
    const commit = (patch: SaudiLocationValue) => {
      const latest = valueRef.current;
      if (live && latest.area === snapshot.area && latest.city === snapshot.city && latest.district === snapshot.district &&
          locationId(latest.region_id) === snapshot.regionId && locationId(latest.city_id) === snapshot.cityId && locationId(latest.district_id) === snapshot.districtId) {
        onChangeRef.current(patch);
      }
    };
    const matchesName = (item: SaudiLocationRecord, name: string) =>
      [item.name_ar, item.name_en].some((candidate) => typeof candidate === "string" && normalize(candidate) === normalize(name));
    async function resolveLegacyNames() {
      if (!regionId && value.area) {
        const { items: regions } = await realEstateService.searchSaudiLocations("regions", "", undefined, 0, 80, controller.signal);
        const match = regions.find((item) => isSaudiLocationInScope("regions", item) && matchesName(item, value.area!));
        if (match) commit({ region_id: locationId(match.region_id) });
      } else if (regionId && !cityId && value.city) {
        const { items: cities } = await realEstateService.searchSaudiLocations("cities", value.city, regionId, 0, 80, controller.signal);
        const match = cities.find((item) => isSaudiLocationInScope("cities", item, regionId) && matchesName(item, value.city!));
        if (match) commit({ city_id: locationId(match.city_id) });
      } else if (regionId && cityId && !districtId && value.district) {
        const { items: districts } = await realEstateService.searchSaudiLocations("districts", value.district, cityId, 0, 80, controller.signal);
        const match = districts.find((item) => isSaudiLocationInScope("districts", item, cityId, regionId) && matchesName(item, value.district!));
        if (match) commit({ district_id: locationId(match.district_id) });
      }
    }
    void resolveLegacyNames().catch(() => undefined);
    return () => { live = false; controller.abort(); };
  }, [value.area, value.city, value.district, regionId, cityId, districtId]);

  function updatePosition() {
    const rect = anchorRef.current?.getBoundingClientRect();
    if (!rect) return;
    const margin = 12;
    const viewport = window.visualViewport;
    const viewportWidth = viewport?.width || window.innerWidth;
    const viewportHeight = viewport?.height || window.innerHeight;
    const width = Math.min(Math.max(rect.width, 280), viewportWidth - margin * 2);
    const left = Math.max(margin, Math.min(rect.left, viewportWidth - width - margin));
    const availableBelow = viewportHeight - rect.bottom - margin;
    const maxHeight = Math.max(140, Math.min(420, availableBelow));
    setPosition({ top: rect.bottom + 6, left, width, maxHeight });
  }

  useEffect(() => {
    if (!active) { setPosition(null); return; }
    updatePosition();
    const reposition = () => updatePosition();
    window.addEventListener("resize", reposition);
    window.addEventListener("scroll", reposition, true);
    window.visualViewport?.addEventListener("resize", reposition);
    window.visualViewport?.addEventListener("scroll", reposition);
    const closeOnOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!menuRef.current?.contains(target) && !anchorRef.current?.contains(target)) setActive(null);
    };
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") { event.stopPropagation(); setActive(null); anchorRef.current?.focus(); } };
    document.addEventListener("mousedown", closeOnOutside);
    document.addEventListener("keydown", closeOnEscape);
    const focusTimer = window.setTimeout(() => searchRef.current?.focus(), 0);
    return () => {
      window.removeEventListener("resize", reposition);
      window.removeEventListener("scroll", reposition, true);
      window.visualViewport?.removeEventListener("resize", reposition);
      window.visualViewport?.removeEventListener("scroll", reposition);
      document.removeEventListener("mousedown", closeOnOutside);
      document.removeEventListener("keydown", closeOnEscape);
      window.clearTimeout(focusTimer);
    };
  }, [active]);

  useEffect(() => {
    const version = ++listVersionRef.current;
    moreControllerRef.current?.abort();
    loadingMoreRef.current = false;
    setLoadingMore(false);
    setItems([]);
    setTotal(0);
    setError("");
    if (!active) { setLoading(false); return; }
    if ((active === "cities" && !regionId) || (active === "districts" && (!regionId || !cityId))) {
      setActive(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    let live = true;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setError("");
      realEstateService.searchSaudiLocations(active, query.trim(), parentId ?? undefined, 0, 80, controller.signal)
        .then((result) => {
          if (!live || listVersionRef.current !== version) return;
          if (result.items.some((item) => !isSaudiLocationInScope(active, item, parentId, regionId))) {
            throw new Error("Location results do not belong to the selected parent.");
          }
          setItems(result.items); setTotal(result.total); setFocusedIndex(0); setLoadedKey(requestKey);
        })
        .catch(() => { if (live) { setItems([]); setTotal(0); setLoadedKey(requestKey); setError(tr("Unable to load locations. Try again.")); } })
        .finally(() => { if (live) setLoading(false); });
    }, query.trim() ? 220 : 0);
    return () => {
      live = false;
      controller.abort();
      moreControllerRef.current?.abort();
      window.clearTimeout(timer);
    };
  }, [active, query, parentId, regionId, cityId, retryCount, requestKey]);

  async function loadMore() {
    if (!active || disabled(active) || loadedKey !== requestKey || loading || loadingMoreRef.current || items.length >= total || error) return;
    const version = listVersionRef.current;
    const kind = active;
    const search = query.trim();
    const parent = parentId;
    const offset = items.length;
    const controller = new AbortController();
    moreControllerRef.current = controller;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    try {
      const result = await realEstateService.searchSaudiLocations(kind, search, parent ?? undefined, offset, 80, controller.signal);
      if (listVersionRef.current === version && !controller.signal.aborted) {
        if (result.items.some((item) => !isSaudiLocationInScope(kind, item, parent, regionId))) {
          throw new Error("Location results do not belong to the selected parent.");
        }
        setItems((current) => current.length === offset ? [...current, ...result.items] : current);
        setTotal(result.total);
      }
    } catch {
      if (listVersionRef.current === version && !controller.signal.aborted) setError(tr("Unable to load locations. Try again."));
    } finally {
      if (listVersionRef.current === version && !controller.signal.aborted) {
        loadingMoreRef.current = false;
        setLoadingMore(false);
      }
    }
  }

  const selectedNames = useMemo(() => ({ area: value.area || "", city: value.city || "", district: value.district || "" }), [value]);
  function openPicker(kind: Kind, trigger: HTMLButtonElement) {
    if (disabled(kind)) return;
    anchorRef.current = trigger;
    if (window.innerWidth < 640 && window.innerHeight - trigger.getBoundingClientRect().bottom < 260) {
      trigger.scrollIntoView({ block: "center", behavior: "smooth" });
    }
    setQuery(""); setError(""); setFocusedIndex(0); setActive(kind);
  }
  function choose(item: SaudiLocationRecord) {
    if (!active || loading || loadedKey !== requestKey) return;
    const patch = selectSaudiLocation(active, valueRef.current, item);
    if (!patch) return;
    onChangeRef.current(patch);
    setActive(null); anchorRef.current?.focus();
  }
  function handleSearchKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" && visibleItems.length) { event.preventDefault(); setFocusedIndex((index) => Math.min(visibleItems.length - 1, index + 1)); }
    if (event.key === "ArrowUp" && visibleItems.length) { event.preventDefault(); setFocusedIndex((index) => Math.max(0, index - 1)); }
    if (event.key === "Enter") { event.preventDefault(); if (visibleItems[focusedIndex]) choose(visibleItems[focusedIndex]); }
  }
  const activeField = fields.find((field) => field.kind === active);

  return <div className="space-y-2 sm:col-span-2">
    <div className="grid gap-3 sm:grid-cols-3">
      {fields.map(({ kind, key, label }) => <div key={kind} className="min-w-0 space-y-1.5">
        <span className="block text-sm font-bold">{tr(label)}</span>
        <button type="button" aria-haspopup="listbox" aria-expanded={active === kind} disabled={disabled(kind)} onClick={(event) => active === kind ? setActive(null) : openPicker(kind, event.currentTarget)} className="field flex min-h-11 w-full items-center justify-between gap-2 text-start disabled:cursor-not-allowed disabled:opacity-50">
          <span className={selectedNames[key] ? "truncate" : "truncate muted"}>{selectedNames[key] || tr(`Choose ${label.toLowerCase()}`)}</span>
          <ChevronDown className={`h-4 w-4 shrink-0 opacity-60 transition-transform ${active === kind ? "rotate-180" : ""}`} aria-hidden="true" />
        </button>
      </div>)}
    </div>
    <p className="flex items-center gap-1.5 text-xs muted"><MapPin className="h-3.5 w-3.5" aria-hidden="true" />{tr("Choose a region, then city and district. Search by Arabic or English name.")}</p>

    {active && position && createPortal(<div ref={menuRef} dir={direction()} role="listbox" aria-label={tr(`Choose ${activeField?.label.toLowerCase() || "location"}`)} className="fixed overflow-hidden rounded-xl border border-[var(--wameed-border)] bg-[var(--wameed-surface,var(--surface,#fff))] shadow-[0_12px_40px_rgba(12,35,64,.2)]" style={{ top: position.top, left: position.left, width: position.width, maxHeight: position.maxHeight, zIndex: 10000 }}>
      <div className="border-b border-[var(--wameed-border)] p-3">
        <p className="mb-2 text-sm font-bold">{tr(`Choose ${activeField?.label.toLowerCase() || "location"}`)}</p>
        <label className="relative block">
          <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 muted" aria-hidden="true" />
          <input ref={searchRef} className="field w-full ps-10 pe-10" role="combobox" aria-expanded="true" aria-controls="saudi-location-options" aria-autocomplete="list" aria-activedescendant={visibleItems[focusedIndex] ? `saudi-location-option-${active}-${focusedIndex}` : undefined} value={query} onKeyDown={handleSearchKeyDown} onChange={(event) => setQuery(event.target.value)} placeholder={tr(active === "regions" ? "Search regions" : active === "cities" ? "Search cities" : "Search districts")} />
          {query && <button type="button" aria-label={tr("Clear search")} className="absolute end-2 top-1/2 -translate-y-1/2 rounded-md p-1 muted hover:bg-[var(--brand-soft)]" onClick={() => { setQuery(""); searchRef.current?.focus(); }}><X className="h-4 w-4" /></button>}
        </label>
        {active !== "regions" && <p className="mt-1.5 text-xs muted">{tr(active === "cities" ? "Cities in the selected region. Search is optional." : "Districts in the selected city. Search is optional.")}</p>}
      </div>
      <div id="saudi-location-options" className="overflow-y-auto p-1.5" style={{ maxHeight: Math.max(100, position.maxHeight - 105) }} aria-live="polite" onScroll={(event) => { const node = event.currentTarget; if (node.scrollHeight - node.scrollTop - node.clientHeight < 100) void loadMore(); }}>
        {loading || loadedKey !== requestKey ? <p className="flex items-center justify-center gap-2 p-5 text-sm muted"><Loader2 className="h-4 w-4 animate-spin" />{tr("Loading locations")}</p>
          : error ? <div role="alert" className="p-5 text-center"><p className="text-sm text-red-700">{error}</p><button type="button" className="btn mt-3 min-h-10" onClick={() => setRetryCount((count) => count + 1)}>{tr("Retry")}</button></div>
          : visibleItems.length ? <>
            {visibleItems.map((item, index) => {
              const id = active === "regions" ? item.region_id : active === "cities" ? item.city_id : item.district_id;
              const isSelected = id === (active === "regions" ? regionId : active === "cities" ? cityId : districtId);
              return <button id={`saudi-location-option-${active}-${index}`} key={id} type="button" role="option" aria-selected={isSelected} className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-start text-sm transition-colors ${index === focusedIndex ? "bg-[var(--brand-soft)]" : "hover:bg-[var(--brand-soft)]"}`} onMouseEnter={() => setFocusedIndex(index)} onClick={() => choose(item)}>
                <span className="min-w-0"><span className="block truncate font-semibold">{direction() === "rtl" ? item.name_ar : item.name_en}</span><span className="block truncate text-xs muted">{direction() === "rtl" ? item.name_en : item.name_ar}</span></span>
                {isSelected && <Check className="h-4 w-4 shrink-0 text-[var(--brand-primary)]" aria-hidden="true" />}
              </button>;
            })}
            {total > items.length && <div className="flex items-center justify-between gap-2 px-3 py-2 text-xs muted"><span>{tr("Showing first results")} {items.length.toLocaleString()} {tr("of")} {total.toLocaleString()}</span>{loadingMore && <Loader2 className="h-4 w-4 animate-spin" aria-label={tr("Loading locations")} />}</div>}
          </>
          : <p className="p-5 text-center text-sm muted">{tr("No locations found")}</p>}
      </div>
    </div>, document.body)}
  </div>;
}
