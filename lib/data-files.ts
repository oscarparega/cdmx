import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import proj4 from "proj4";

export type DataPaths = {
  catastroCsv: string; catastroShp: string; catastroDbf: string; catastroShx: string; catastroPrj: string;
  zoningCsv: string; zoningShp: string; zoningDbf: string; zoningShx: string; zoningPrj: string;
  catastroYear: number;
};

const defaults: DataPaths = {
  catastroCsv: "docs/catastro2021_BENITO_JUAREZ.csv", catastroShp: "docs/catastro2021_BENITO_JUAREZ.shp",
  catastroDbf: "docs/catastro2021_BENITO_JUAREZ.dbf", catastroShx: "docs/catastro2021_BENITO_JUAREZ.shx",
  catastroPrj: "docs/catastro2021_BENITO_JUAREZ.prj", zoningCsv: "docs/benito_juarez.csv",
  zoningShp: "docs/benito_juarez.shp", zoningDbf: "docs/benito_juarez.dbf", zoningShx: "docs/benito_juarez.shx",
  zoningPrj: "docs/benito_juarez.prj", catastroYear: 2021,
};

const flags: Record<string, keyof DataPaths> = {
  "--catastro-csv": "catastroCsv", "--catastro-shp": "catastroShp", "--catastro-dbf": "catastroDbf",
  "--catastro-shx": "catastroShx", "--catastro-prj": "catastroPrj", "--zoning-csv": "zoningCsv",
  "--zoning-shp": "zoningShp", "--zoning-dbf": "zoningDbf", "--zoning-shx": "zoningShx",
  "--zoning-prj": "zoningPrj", "--catastro-year": "catastroYear",
};

export function parseDataPaths(argv = process.argv.slice(2)): DataPaths {
  const result = { ...defaults };
  for (let i = 0; i < argv.length; i += 2) {
    const key = flags[argv[i]];
    if (!key || argv[i + 1] == null) throw new Error(`Unknown or incomplete argument: ${argv[i]}`);
    if (key === "catastroYear") result[key] = Number(argv[i + 1]);
    else result[key] = resolve(process.cwd(), argv[i + 1]) as never;
  }
  for (const key of Object.keys(result) as (keyof DataPaths)[]) {
    if (key !== "catastroYear" && typeof result[key] === "string" && !existsSync(result[key] as string)) {
      throw new Error(`Missing file for ${key}: ${result[key]}`);
    }
  }
  return result;
}

export function checksum(path: string) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

export function sourceText(value: unknown): string | null {
  if (value == null || value === "" || String(value).toUpperCase() === "NULL") return null;
  return String(value);
}

export function nullableNumber(value: unknown): number | null {
  const text = nullableDecimal(value);
  if (text == null) return null;
  const number = Number(text);
  return Number.isFinite(number) ? number : null;
}

export function nullableDecimal(value: unknown): string | null {
  if (value == null) return null;
  const text = String(value).trim();
  if (!text || text.toUpperCase() === "NULL") return null;
  return Number.isFinite(Number(text)) ? text : null;
}

export function nullableInteger(value: unknown): number | null {
  const number = nullableNumber(value);
  return number == null ? null : Math.trunc(number);
}

function normalized(value: string | null | undefined) {
  return (value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

const STREET_NOISE = new Set(["AV", "AVD", "AVDA", "AVENIDA", "CALLE", "CL", "EJE"]);
function streetTokens(value: string | null | undefined) {
  return normalized(value).split(" ").filter((token) => token && !STREET_NOISE.has(token));
}

export type ParentCandidate = {
  id: string;
  sourceOrder: number;
  calle: string | null;
  noExterno: string | null;
  colonia: string | null;
  codigoPos: string | null;
  superficie: number | null;
  usoDescri: string | null;
};

export type CadastralHint = {
  calleNumero: string | null;
  colonia: string | null;
  codigoPostal: string | null;
  supTerreno: number | null;
};

export function parentCandidateScore(candidate: ParentCandidate, record: CadastralHint) {
  const addressTokens = new Set(streetTokens(record.calleNumero));
  const exteriorTokens = streetTokens(candidate.noExterno);
  const exactNumber = exteriorTokens.length > 0 && exteriorTokens.every((token) => addressTokens.has(token));
  const candidateStreetTokens = streetTokens(candidate.calle);
  const coveredStreetTokens = candidateStreetTokens.filter((token) => addressTokens.has(token)).length;
  const streetCoverage = candidateStreetTokens.length ? coveredStreetTokens / candidateStreetTokens.length : 0;
  const postalMatch = normalized(candidate.codigoPos) !== "" && normalized(candidate.codigoPos) === normalized(record.codigoPostal);
  const colonyMatch = normalized(candidate.colonia) !== "" && normalized(candidate.colonia) === normalized(record.colonia);
  let surfaceScore = 0;
  if (candidate.superficie != null && record.supTerreno != null && Math.max(candidate.superficie, record.supTerreno) > 0) {
    surfaceScore = 5 * (1 - Math.min(Math.abs(candidate.superficie - record.supTerreno) / Math.max(candidate.superficie, record.supTerreno), 1));
  }
  return (exactNumber ? 60 : 0) + 30 * streetCoverage + (postalMatch ? 5 : 0) + (colonyMatch ? 5 : 0) + surfaceScore;
}

export function selectParentCandidate(candidates: ParentCandidate[], records: CadastralHint[]) {
  if (!candidates.length) throw new Error("Cannot select a parent without zoning candidates");
  return [...candidates].sort((left, right) => {
    const leftScore = records.length ? Math.max(...records.map((record) => parentCandidateScore(left, record))) : 0;
    const rightScore = records.length ? Math.max(...records.map((record) => parentCandidateScore(right, record))) : 0;
    if (Math.abs(rightScore - leftScore) > 1e-9) return rightScore - leftScore;
    const leftPlainResidential = normalized(left.usoDescri) === "HABITACIONAL";
    const rightPlainResidential = normalized(right.usoDescri) === "HABITACIONAL";
    if (leftPlainResidential !== rightPlainResidential) return rightPlainResidential ? 1 : -1;
    return left.sourceOrder - right.sourceOrder;
  })[0];
}

type Geometry = { type: string; coordinates: unknown };
export function transformGeometry(geometry: Geometry, sourceProjection: string): Geometry {
  function walk(value: unknown): unknown {
    if (Array.isArray(value) && value.length >= 2 && typeof value[0] === "number" && typeof value[1] === "number") {
      return proj4(sourceProjection, "EPSG:4326", value as [number, number]);
    }
    if (Array.isArray(value)) return value.map(walk);
    return value;
  }
  const transformed = { type: geometry.type, coordinates: walk(geometry.coordinates) };
  return transformed.type === "Polygon" ? { type: "MultiPolygon", coordinates: [transformed.coordinates] } : transformed;
}
