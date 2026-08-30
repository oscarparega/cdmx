#!/usr/bin/env python3
"""Build the compact browser dataset used by PuntoCasa from the raw CDMX files."""
from __future__ import annotations

import csv
import json
import math
import statistics
import struct
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CSV_PATH = ROOT / "catastro2021_BENITO_JUAREZ.csv"
SHP_PATH = ROOT / "catastro2021_BENITO_JUAREZ.shp"
DBF_PATH = ROOT / "catastro2021_BENITO_JUAREZ.dbf"
OUT_PATH = Path(__file__).resolve().parents[1] / "public" / "data" / "parcels.json"


def number(value: str) -> float | None:
    try:
        result = float(value)
        return result if math.isfinite(result) else None
    except (TypeError, ValueError):
        return None


def clean_colony(value: str) -> str:
    value = " ".join(value.strip().upper().split())
    aliases = {
        "ALAMOS": "ÁLAMOS", "NAPOLES": "NÁPOLES", "NARVARTE ORIENTE": "NARVARTE ORIENTE",
        "NARVARTE PONIENTE": "NARVARTE PONIENTE", "STA MARIA NONOALCO": "SANTA MARÍA NONOALCO",
        "STA CRUZ ATOYAC": "SANTA CRUZ ATOYAC", "LETRAN VALLE": "LETRÁN VALLE",
        "SAN JOSE INSURGENTES": "SAN JOSÉ INSURGENTES", "ACTIPAN": "ACTIPAN",
        "JOSE INSURGENTES": "SAN JOSÉ INSURGENTES", "MIXCOAC": "MIXCOAC",
    }
    return aliases.get(value, value)


def median(values: list[float], digits: int = 0) -> float:
    return round(statistics.median(values), digits) if values else 0


def dbf_fids() -> list[str]:
    with DBF_PATH.open("rb") as handle:
        header = handle.read(32)
        count = struct.unpack("<I", header[4:8])[0]
        header_len, record_len = struct.unpack("<HH", header[8:12])
        handle.seek(header_len)
        result = []
        for _ in range(count):
            record = handle.read(record_len)
            if record and record[:1] != b"*":
                result.append(record[1:].decode("cp1252", "replace").strip())
        return result


def shape_centers() -> list[tuple[float, float]]:
    result = []
    with SHP_PATH.open("rb") as handle:
        handle.seek(100)
        while True:
            record_header = handle.read(8)
            if len(record_header) < 8:
                break
            _, words = struct.unpack(">II", record_header)
            content = handle.read(words * 2)
            shape_type = struct.unpack("<I", content[:4])[0]
            if shape_type in (5, 15, 25) and len(content) >= 36:
                xmin, ymin, xmax, ymax = struct.unpack("<4d", content[4:36])
                result.append(((xmin + xmax) / 2, (ymin + ymax) / 2))
            else:
                result.append((0.0, 0.0))
    return result


def main() -> None:
    groups: dict[str, list[dict[str, str]]] = defaultdict(list)
    with CSV_PATH.open(newline="", encoding="utf-8-sig", errors="replace") as handle:
        for row in csv.DictReader(handle):
            groups[row["fid"]].append(row)

    fids = dbf_fids()
    centers = shape_centers()
    if len(fids) != len(centers):
        raise RuntimeError(f"Geometry mismatch: {len(fids)} ids vs {len(centers)} shapes")

    raw = []
    colony_stats: dict[str, dict[str, list[float] | int]] = defaultdict(
        lambda: {"land": [], "build": [], "year": [], "vus": [], "accounts": 0, "parcels": 0}
    )
    for fid, (x, y) in zip(fids, centers):
        rows = groups.get(fid)
        if not rows or x == 0:
            continue
        colonies = [clean_colony(row["colonia"]) for row in rows if row["colonia"].strip()]
        colony = Counter(colonies).most_common(1)[0][0] if colonies else "SIN COLONIA"
        land = [v for row in rows if (v := number(row["sup_terreno"])) is not None and v > 0]
        build = [v for row in rows if (v := number(row["sup_construccion"])) is not None and v > 0]
        year = [v for row in rows if (v := number(row["anio_construccion"])) is not None and 1800 <= v <= 2021]
        vus = [v for row in rows if (v := number(row["valor_unitario_suelo"])) is not None and v > 0]
        address = Counter(" ".join(row["calle_numero"].split()) for row in rows if row["calle_numero"].strip()).most_common(1)
        postal = Counter(row["codigo_postal"].strip() for row in rows if row["codigo_postal"].strip()).most_common(1)
        raw.append({
            "fid": fid, "x": x, "y": y, "colony": colony,
            "address": address[0][0] if address else "Dirección no disponible",
            "postal": postal[0][0] if postal else "—", "accounts": len(rows),
            "land": median(land), "build": median(build), "year": median(year), "vus": median(vus, 2),
        })
        stats = colony_stats[colony]
        stats["land"].extend(land); stats["build"].extend(build); stats["year"].extend(year); stats["vus"].extend(vus)
        stats["accounts"] += len(rows); stats["parcels"] += 1

    xs = [item["x"] for item in raw]; ys = [item["y"] for item in raw]
    xmin, xmax, ymin, ymax = min(xs), max(xs), min(ys), max(ys)
    colonies = sorted(colony_stats)
    colony_index = {name: i for i, name in enumerate(colonies)}
    parcels = []
    for item in raw:
        nx = round((item["x"] - xmin) / (xmax - xmin), 5)
        ny = round(1 - (item["y"] - ymin) / (ymax - ymin), 5)
        parcels.append([nx, ny, colony_index[item["colony"]], item["land"], item["build"], item["year"], item["vus"], item["accounts"], item["address"], item["postal"], item["fid"]])

    summaries = []
    for name in colonies:
        stat = colony_stats[name]
        summaries.append([name, stat["parcels"], stat["accounts"], median(stat["land"]), median(stat["build"]), median(stat["year"]), median(stat["vus"], 2)])

    payload = {
        "meta": {"year": 2021, "parcels": len(parcels), "accounts": sum(len(v) for v in groups.values()), "colonies": len(colonies), "bounds": [xmin, ymin, xmax, ymax]},
        "columns": ["x", "y", "colony", "land", "build", "year", "vus", "accounts", "address", "postal", "fid"],
        "colonies": colonies, "summaries": summaries, "parcels": parcels,
    }
    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    with OUT_PATH.open("w", encoding="utf-8") as handle:
        json.dump(payload, handle, ensure_ascii=False, separators=(",", ":"))
    print(f"Wrote {len(parcels):,} parcels and {len(colonies)} colonies to {OUT_PATH}")


if __name__ == "__main__":
    main()
