"""Searchable Saudi municipal lookup data (MOMRAH unified municipal coding)."""

from __future__ import annotations
from collections import Counter

import json
import unicodedata
from functools import lru_cache
from pathlib import Path


DATA_DIR = Path(__file__).resolve().parent / "data" / "saudi_municipal"


@lru_cache(maxsize=1)
def _load() -> dict[str, list[dict[str, object]]]:
    return {
        key: json.loads((DATA_DIR / f"{key}.json").read_text(encoding="utf-8"))
        for key in ("regions", "cities", "districts")
    }


def _normalize(value: str) -> str:
    value = unicodedata.normalize("NFKC", value).casefold()
    return "".join(
        char for char in value
        if not unicodedata.combining(char) and char not in "ـ"
    ).strip()


# BEGIN WAMID CITIES ONLY CATALOG V3
@lru_cache(maxsize=1)
def _selectable_city_keys() -> frozenset[tuple[int, int]]:
    """City choices explicitly classified by REGA; original lookup IDs stay intact."""
    path = DATA_DIR / "city_catalog.json"
    message = "ملف تصنيف المدن غير صالح؛ أعد تثبيت تحديث قائمة المدن."
    try:
        catalog = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as error:
        raise ValueError(message) from error

    if not isinstance(catalog, dict) or type(catalog.get("schema_version")) is not int or catalog["schema_version"] != 1:
        raise ValueError(message)
    region_ids = catalog.get("region_ids")
    rows = catalog.get("cities")
    if not isinstance(region_ids, list) or not region_ids or not all(type(value) is int and value > 0 for value in region_ids):
        raise ValueError(message)
    if len(region_ids) != len(set(region_ids)) or not isinstance(rows, list) or not rows:
        raise ValueError(message)

    data = _load()
    local_regions = {record["region_id"] for record in data["regions"]}
    if set(region_ids) != local_regions:
        raise ValueError(message)
    local_cities = {record["city_id"]: record for record in data["cities"]}
    if len(local_cities) != len(data["cities"]):
        raise ValueError(message)

    keys: set[tuple[int, int]] = set()
    selected_ids: set[int] = set()
    for row in rows:
        if not isinstance(row, dict) or row.get("city_type") != "مدينة":
            raise ValueError(message)
        city_id, region_id = row.get("city_id"), row.get("region_id")
        if type(city_id) is not int or city_id <= 0 or type(region_id) is not int or region_id not in local_regions:
            raise ValueError(message)
        city = local_cities.get(city_id)
        if city is None or city["region_id"] != region_id or city_id in selected_ids:
            raise ValueError(message)
        selected_ids.add(city_id)
        keys.add((region_id, city_id))
    if {region_id for region_id, _ in keys} != local_regions:
        raise ValueError(message)
    return frozenset(keys)
# END WAMID CITIES ONLY CATALOG V3

def search_locations(
    kind: str,
    query: str = "",
    parent_id: int | None = None,
    limit: int = 80,
    skip: int = 0,
) -> dict[str, object]:
    """Return a compact search result list; city/district search is parent scoped."""
    if kind not in {"regions", "cities", "districts"}:
        raise ValueError("Unknown location type")

    records = _load()[kind]
    if kind == "cities":
        selectable = _selectable_city_keys()
        records = [
            record for record in records
            if record["region_id"] == parent_id
            and (record["region_id"], record["city_id"]) in selectable
        ]
    elif kind == "districts":
        records = [record for record in records if record["city_id"] == parent_id]

    needle = _normalize(query)
    if needle:
        records = [
            record for record in records
            if needle in _normalize(str(record["name_ar"]))
            or needle in _normalize(str(record["name_en"]))
        ]

    district_counts = (
        Counter(str(district["city_id"]) for district in _load()["districts"])
        if kind == "cities" and not needle else {}
    )

    records = sorted(
        records,
        key=lambda record: (
            -district_counts.get(str(record.get("city_id", "")), 0),
            _normalize(str(record["name_ar"])),
            _normalize(str(record["name_en"])),
            int(record.get("city_id", record.get("district_id", record.get("region_id", 0)))),
        ),
    )
    return {"items": records[skip:skip + limit], "total": len(records)}
