import apiClient from "./api";
import { isSaudiLocationInScope, locationId, type SaudiLocationKind } from "../utils/saudiLocations";
export interface SaudiLocationRecord {
  region_id: number;
  city_id?: number;
  district_id?: number;
  name_ar: string;
  name_en: string;
}
export interface PropertyRecord {
  id: number;
  archived_at?: string | null;
  name: string;
  description?: string | null;
  property_type: string;
  address?: string | null;
  city?: string | null;
  area?: string | null;
  district?: string | null;
  region_id?: number | null;
  city_id?: number | null;
  district_id?: number | null;
  floor?: number | null;
  total_units: number;
  occupied_units: number;
  monthly_rent: number;
  status: string;
}
export interface TenantRecord {
  id: number;
  archived_at?: string | null;
  name: string;
  phone?: string | null;
  email?: string | null;
  national_id?: string | null;
  property_id?: number | null;
  property?: PropertyRecord | null;
  contract_start_date?: string | null;
  contract_end_date?: string | null;
  monthly_rent?: number | null;
  deposit_amount?: number | null;
  status: string;
}
export interface ContractRecord {
  id: number;
  property_id: number;
  property_name: string;
  tenant_id: number;
  tenant_name: string;
  start_date: string;
  end_date: string;
  status: string;
  monthly_rent: number;
  deposit_amount: number;
  notes?: string | null;
}
export interface MeterRecord {
  id: number;
  property_id: number;
  property?: PropertyRecord;
  meter_type: string;
  meter_number: string;
  current_reading: number;
  previous_reading: number;
  is_locked: boolean;
  lock_until?: string | null;
}
export interface ReadingRecord {
  id: number;
  meter_id: number;
  reading_date: string;
  current_reading: number;
  previous_reading: number;
  units_consumed: number;
  cost_before_tax: number;
  tax_amount: number;
  total_cost: number;
  notes?: string | null;
}
export interface MeterCreateRecord {
  property_id: number;
  meter_type: "electricity" | "water" | "gas";
  meter_number: string;
}
export interface RentPaymentRecord {
  id: number;
  contract_id: number;
  tenant_name: string;
  property_name: string;
  amount: number;
  paid_at: string;
  method?: string | null;
  transaction_code?: string | null;
  notes?: string | null;
}
export interface PropertyExpenseRecord {
  id: number;
  property_id: number;
  property_name: string;
  amount: number;
  category: string;
  spent_at: string;
  description?: string | null;
  invoice_reference?: string | null;
}
export interface UnitRecord {
  id: number;
  property_id: number;
  property_name: string;
  number: string;
  floor?: string | null;
  description?: string | null;
  tenant?: string | null;
  tenant_id?: number | null;
  contract_id?: number | null;
  status: "available" | "occupied" | "maintenance";
}
export interface PropertyUnitSummary {
  property_id: number;
  total: number;
  occupied: number;
  available: number;
  maintenance: number;
}
export interface PropertyFloorSummary extends Omit<PropertyUnitSummary, "property_id"> {
  floor: string;
}
export interface PropertyFloorsResponse {
  property_id: number;
  property_name: string;
  property_type: string;
  floors: PropertyFloorSummary[];
}

export interface UnitPageResponse {
  items: UnitRecord[];
  total: number;
  skip: number;
  limit: number;
  counts: {
    total: number;
    occupied: number;
    available: number;
    maintenance: number;
  };
}

export interface RecentActivityRecord {
  id: number;
  action: string;
  resource: string;
  target_id: string | null;
  target_name: string;
  actor_name?: string;
  created_at: string;
}

export interface ActivityLogResponse {
  items: RecentActivityRecord[];
  total: number;
  skip: number;
  limit: number;
}

export interface DashboardSummary {
  properties: number;
  apartment_properties: number;
  tenants: number;
  contracts: number;
  active_contracts: number;
  monthly_rent_due: number;
  units: number;
  occupied_units: number;
  vacant_units: number;
  maintenance_units: number;
  meters: number;
  upcoming_contracts: {
    id: number;
    tenant: string;
    property: string;
    end_date: string;
  }[];
  collections_recorded: boolean;
  expenses_recorded: boolean;
  collected_this_month: number;
  expenses_this_month: number;
}const base = "/api/real-estate";
async function allPages<T>(path: string): Promise<T[]> {
  const result: T[] = [];
  for (let skip = 0; ; skip += 100) {
    const rows = await apiClient.get<T[]>(
      `${base}/${path}${path.includes("?") ? "&" : "?"}skip=${skip}&limit=100`,
    );
    result.push(...rows);
    if (rows.length < 100) return result;
  }
}
export const realEstateService = {
  searchSaudiLocations: async (
    kind: SaudiLocationKind,
    query = "",
    parentId?: number,
    skip = 0,
    limit = 80,
    signal?: AbortSignal,
  ): Promise<{ items: SaudiLocationRecord[]; total: number }> => {
    const parent = locationId(parentId);
    if (kind !== "regions" && parent === null) return { items: [], total: 0 };

    const params = new URLSearchParams({ q: query });
    if (kind === "cities") params.set("region_id", String(parent));
    if (kind === "districts") params.set("city_id", String(parent));
    params.set("skip", String(skip));
    params.set("limit", String(limit));
    const result = await apiClient.get<{ items: unknown[]; total: number }>(
      `${base}/properties/locations/${kind}?${params}`,
      { signal },
    );
    if (!result || !Array.isArray(result.items) ||
        !Number.isSafeInteger(result.total) || result.total < 0) {
      throw new Error("Invalid Saudi location response.");
    }
    if (limit > 0 && result.items.length === 0 && result.total > skip) {
      throw new Error("Incomplete Saudi location page.");
    }

    const items = result.items.map((record): SaudiLocationRecord => {
      if (!record || typeof record !== "object") {
        throw new Error("Invalid Saudi location record.");
      }
      const raw = record as Record<string, unknown>;
      const region = locationId(raw.region_id);
      const city = locationId(raw.city_id);
      const district = locationId(raw.district_id);
      const arabicName = typeof raw.name_ar === "string" && raw.name_ar.trim() ? raw.name_ar : "";
      const englishName = typeof raw.name_en === "string" && raw.name_en.trim() ? raw.name_en : "";
      if (region === null || (!arabicName && !englishName)) {
        throw new Error("Invalid Saudi location record.");
      }
      const item: SaudiLocationRecord = {
        region_id: region,
        name_ar: arabicName || englishName,
        name_en: englishName || arabicName,
        ...(city === null ? {} : { city_id: city }),
        ...(district === null ? {} : { district_id: district }),
      };
      if (!isSaudiLocationInScope(kind, item, parent)) {
        throw new Error("Saudi location does not belong to the selected parent.");
      }
      return item;
    });
    return { items, total: result.total };
  },
  getProperties: (skip?: number, limit?: number) =>
    skip === undefined
      ? allPages<PropertyRecord>("properties")
      : apiClient.get<PropertyRecord[]>(
          `${base}/properties?skip=${skip}&limit=${limit || 100}`,
        ),
  getArchivedProperties: () => allPages<PropertyRecord>("properties?archived_only=true"),
  getHistoricalProperties: () => allPages<PropertyRecord>("properties?include_archived=true"),
  createProperty: (data: unknown) =>
    apiClient.post<PropertyRecord>(`${base}/properties`, data),
  createPropertySetup: (data: unknown) =>
    apiClient.post<{ id: number; name: string; units_created: number }>(`${base}/property-setup`, data),
  getTenants: () => allPages<TenantRecord>("tenants"),
  createTenant: (data: unknown) =>
    apiClient.post<TenantRecord>(`${base}/tenants`, data),
  getContracts: () => apiClient.get<ContractRecord[]>(`${base}/contracts`),
  createContract: (data: unknown) =>
    apiClient.post<ContractRecord>(`${base}/contracts`, data),
  renewContract: (id: number, data: {
    start_date: string;
    end_date: string;
    monthly_rent: number;
  }) => apiClient.post<ContractRecord>(`${base}/contracts/${id}/renew`, data),
  getPayments: () => apiClient.get<RentPaymentRecord[]>(`${base}/payments`),
  createPayment: (data: unknown) =>
    apiClient.post<RentPaymentRecord>(`${base}/payments`, data),
  updatePayment: (id: number, data: unknown) =>
    apiClient.put<RentPaymentRecord>(`${base}/payments/${id}`, data),
  getExpenses: () => apiClient.get<PropertyExpenseRecord[]>(`${base}/expenses`),
  createExpense: (data: unknown) =>
    apiClient.post<PropertyExpenseRecord>(`${base}/expenses`, data),
  updateExpense: (id: number, data: unknown) =>
    apiClient.put<PropertyExpenseRecord>(`${base}/expenses/${id}`, data),
  getMeters: () => allPages<MeterRecord>("meters"),
  createMeter: (data: MeterCreateRecord) =>
    apiClient.post<MeterRecord>(`${base}/meters`, data),
  getMeterReadings: (id: number) =>
    apiClient.get<ReadingRecord[]>(`${base}/meters/${id}/readings`),
  calculateMeter: (id: number, currentReading: number, notes = "") =>
    apiClient.post<ReadingRecord>(
      `${base}/meters/${id}/calculate?current_reading=${encodeURIComponent(currentReading)}&notes=${encodeURIComponent(notes)}`,
    ),
  getUnits: (status?: string) =>
    apiClient.get<UnitRecord[]>(
      `${base}/units${status ? `?status=${encodeURIComponent(status)}` : ""}`,
    ),
  getPropertyUnitSummaries: () =>
    apiClient.get<PropertyUnitSummary[]>(`${base}/property-unit-summaries`),
  getPropertyUnitFloors: (propertyId: number) =>
    apiClient.get<PropertyFloorsResponse>(`${base}/properties/${propertyId}/unit-floors`),
  createUnitsBulk: (propertyId: number, units: Array<{ number: string; floor: string; status: "available" | "maintenance" }>) =>
    apiClient.post<{ created: number; property_id: number; total_units: number }>(`${base}/properties/${propertyId}/units/bulk`, { units }),
  getUnitsPage: (params: {
    skip: number;
    limit: number;
    status?: string;
    property_id?: number;
    floor?: string;
    archived_only?: boolean;
    q?: string;
  }) => {
    const query = new URLSearchParams({
      skip: String(params.skip),
      limit: String(params.limit),
    });
    if (params.status) query.set("status", params.status);
    if (params.property_id !== undefined)
      query.set("property_id", String(params.property_id));
    if (params.floor !== undefined) query.set("floor", params.floor);
    if (params.archived_only) query.set("archived_only", "true");
    if (params.q?.trim()) query.set("q", params.q.trim());
    return apiClient.get<UnitPageResponse>(`${base}/units/page?${query}`);
  },
  getDashboardSummary: () =>
    apiClient.get<DashboardSummary>(`${base}/dashboard/summary`),
  getRecentActivity: () =>
    apiClient.get<RecentActivityRecord[]>(`${base}/dashboard/recent-activity`),
  getActivityLog: (params: {
    skip: number;
    limit: 20 | 50 | 100;
    q?: string;
    resource?: string;
    action?: string;
    date_from?: string;
    date_to?: string;
  }) => {
    const query = new URLSearchParams({
      skip: String(params.skip),
      limit: String(params.limit),
    });
    if (params.q?.trim()) query.set("q", params.q.trim());
    if (params.resource) query.set("resource", params.resource);
    if (params.action) query.set("action", params.action);
    if (params.date_from) query.set("date_from", params.date_from);
    if (params.date_to) query.set("date_to", params.date_to);
    return apiClient.get<ActivityLogResponse>(`${base}/activity-log?${query}`);
  },
};
