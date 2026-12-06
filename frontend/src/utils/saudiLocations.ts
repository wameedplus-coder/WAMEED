import type { SaudiLocationRecord } from "../services/realEstateService";

export type SaudiLocationKind = "regions" | "cities" | "districts";

export type SaudiLocationValue = {
  area?: string;
  city?: string;
  district?: string;
  region_id?: number | null;
  city_id?: number | null;
  district_id?: number | null;
};

export function locationId(value: unknown): number | null {
  const id = typeof value === "string" && value.trim() ? Number(value) : value;
  return typeof id === "number" && Number.isSafeInteger(id) && id > 0 ? id : null;
}

export function isSaudiLocationInScope(
  kind: SaudiLocationKind,
  item: SaudiLocationRecord,
  parentId?: number | null,
  regionId?: number | null,
): boolean {
  const region = locationId(item.region_id);
  if (!region) return false;
  const city = locationId(item.city_id);
  const district = locationId(item.district_id);
  if (kind === "regions") return !city && !district;

  const parent = locationId(parentId);
  if (!city || !parent) return false;
  if (kind === "cities") return !district && region === parent;

  return Boolean(district) && city === parent &&
    (regionId == null || region === locationId(regionId));
}

// Return only changed location fields, never a captured copy of the whole form.
export function selectSaudiLocation(
  kind: SaudiLocationKind,
  value: SaudiLocationValue,
  item: SaudiLocationRecord,
): SaudiLocationValue | null {
  if (kind === "regions") {
    if (!isSaudiLocationInScope(kind, item)) return null;
    const region = locationId(item.region_id)!;
    return locationId(value.region_id) === region
      ? { area: item.name_ar, region_id: region }
      : { area: item.name_ar, region_id: region, city: "", city_id: null, district: "", district_id: null };
  }

  if (kind === "cities") {
    if (!isSaudiLocationInScope(kind, item, value.region_id)) return null;
    const city = locationId(item.city_id)!;
    return locationId(value.city_id) === city
      ? { city: item.name_ar, city_id: city }
      : { city: item.name_ar, city_id: city, district: "", district_id: null };
  }

  if (!locationId(value.region_id) ||
      !isSaudiLocationInScope(kind, item, value.city_id, value.region_id)) return null;
  return { district: item.name_ar, district_id: locationId(item.district_id)! };
}
