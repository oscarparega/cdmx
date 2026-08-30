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
    if (key !== "catastroYear" && typeof result[key] === "string" && !existsSync(result[key] as string)) throw new Error(`Missing file for ${key}: ${result[key]}`);
  }
  return result;
}

export function checksum(path: string) { return createHash("sha256").update(readFileSync(path)).digest("hex"); }
export function nullableNumber(value: unknown): number | null { const n = Number(value); return value == null || value === "" || String(value).toUpperCase() === "NULL" || !Number.isFinite(n) ? null : n; }
export function nullableInteger(value: unknown): number | null { const n = nullableNumber(value); return n == null ? null : Math.round(n); }
export function median(values: number[]): number | null { if (!values.length) return null; const sorted = [...values].sort((a,b) => a-b); const m = Math.floor(sorted.length / 2); return sorted.length % 2 ? sorted[m] : (sorted[m-1] + sorted[m]) / 2; }
export function sum(values: number[]): number | null { return values.length ? values.reduce((a,b) => a+b, 0) : null; }

export type PropertyUnitType = "APARTMENT"|"PARKING"|"OFFICE"|"COMMERCE"|"HOUSE"|"PROPERTY"|"BUILDING"|"OTHER";
export type ParsedPropertyAddress = { baseAddress:string; unitType:PropertyUnitType; unitNumber:string|null };
const UNIT_PATTERNS: Array<{unitType:PropertyUnitType;pattern:RegExp}> = [
  {unitType:"BUILDING",pattern:/\s+GLOBAL\s*$/i},
  {unitType:"APARTMENT",pattern:/\s+(?:DPTO|DEPTO|DEPARTAMENTO|DEP|DEPA|APTO|APARTAMENTO)\.?\s*[.,-]?\s*(\S.*)$/i},
  {unitType:"APARTMENT",pattern:/\s+(?:PH|PENT\s+HOUSE)\.?(?:\s*[.,-]?\s*(\S.*))?$/i},
  {unitType:"PARKING",pattern:/\s+(?:ESTACIONAMIENTO|ESTAC|EST|CAJON|CJON|PARKING)\.?\s*[.,-]?\s*(\S.*)$/i},
  {unitType:"OFFICE",pattern:/\s+(?:OFICINA|OFIC|OFI|OFNA|DESPACHO|DESP)\.?\s*[.,-]?\s*(\S.*)$/i},
  {unitType:"COMMERCE",pattern:/\s+(?:LOCAL|LOC|COMERCIAL|ACCESORIA)\.?\s*[.,-]?\s*(\S.*)$/i},
  {unitType:"HOUSE",pattern:/\s+CASA\.?\s*[.,-]?\s*(\S.*)$/i},
];

export function parsePropertyAddress(value: string): ParsedPropertyAddress {
  const clean=value.trim().replace(/\s+/g," ");
  for(const {unitType,pattern} of UNIT_PATTERNS){
    const match=clean.match(pattern);
    if(!match||match.index==null)continue;
    return {baseAddress:clean.slice(0,match.index).trim(),unitType,unitNumber:match[1]?.trim()||null};
  }
  return {baseAddress:clean,unitType:"OTHER",unitNumber:null};
}

export function classifyParcelAccounts(accounts:Array<{address:string;constructionArea:number|null}>):ParsedPropertyAddress[]{
  const parsed=accounts.map(account=>parsePropertyAddress(account.address));
  const addressKey=(value:string)=>value.replace(/\bN\.?\s+/gi," ").replace(/[^A-Z0-9]/gi,"").toUpperCase();
  const implicitApartments=accounts.map((account,index)=>{
    if(parsed[index].unitType!=="OTHER")return null;
    const clean=account.address.trim().replace(/\s+/g," ");
    const match=clean.match(/^(.*\S)\s+(PB\s*[- ]\s*\d{2,3}|\d{3})$/i);
    if(!match)return null;
    return {index,baseAddress:match[1].trim(),comparisonKey:addressKey(match[1]),unitNumber:match[2].replace(/\s+/g,"").toUpperCase()};
  }).filter((value):value is NonNullable<typeof value>=>value!=null);
  const candidateIndexes=new Set(implicitApartments.map(item=>item.index));
  const referenceBases=new Set(accounts.map((account,index)=>candidateIndexes.has(index)?null:addressKey(account.address)).filter((value):value is string=>value!=null));
  const repeatedBases=new Set(implicitApartments.map(item=>item.comparisonKey).filter(key=>referenceBases.has(key)&&implicitApartments.filter(item=>item.comparisonKey===key).length>=2));
  for(const item of implicitApartments){
    if(repeatedBases.has(item.comparisonKey))parsed[item.index]={baseAddress:item.baseAddress,unitType:"APARTMENT",unitNumber:item.unitNumber};
  }
  if(accounts.length===1&&parsed[0].unitType==="OTHER")return [{...parsed[0],unitType:"PROPERTY"}];
  const individualIndexes=parsed.map((item,index)=>({item,index})).filter(({item})=>!["OTHER","PROPERTY","BUILDING"].includes(item.unitType));
  const areas=individualIndexes.map(({index})=>accounts[index].constructionArea).filter((value):value is number=>value!=null);
  const recognizedArea=areas.reduce((total,value)=>total+value,0),maximumUnitArea=areas.length?Math.max(...areas):null;
  return parsed.map((item,index)=>{
    const area=accounts[index].constructionArea;
    if(item.unitType==="OTHER"&&individualIndexes.length>=2&&area!=null&&maximumUnitArea!=null&&area>=maximumUnitArea&&area>=.5*recognizedArea)return {...item,unitType:"BUILDING",unitNumber:null};
    return item;
  });
}

export function canonicalColony(value: string) {
  const clean = value.normalize("NFC").trim().toUpperCase().replace(/\s+/g, " ");
  const aliases: Record<string,string> = { "ALAMOS":"ÁLAMOS", "NAPOLES":"NÁPOLES", "STA MARIA NONOALCO":"SANTA MARÍA NONOALCO", "SANTA MARIA NONOALCO":"SANTA MARÍA NONOALCO", "STA CRUZ ATOYAC":"SANTA CRUZ ATOYAC", "LETRAN VALLE":"LETRÁN VALLE", "SAN JOSE INSURGENTES":"SAN JOSÉ INSURGENTES", "JOSE INSURGENTES":"SAN JOSÉ INSURGENTES" };
  return aliases[clean] ?? clean;
}
export function slugify(value: string) { return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/(^-|-$)/g,""); }

export type LandUse = "RESIDENTIAL"|"RESIDENTIAL_COMMERCE_SERVICES"|"RESIDENTIAL_MIXED"|"RESIDENTIAL_OFFICES"|"EQUIPMENT_PUBLIC_SERVICES"|"OPEN_SPACE"|"OTHER"|"UNZONED";
export function canonicalLandUse(value: string): { category: LandUse; residential: boolean } {
  const v = value.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toUpperCase().trim();
  if (!v || v.includes("SIN ZONIFICACION")) return { category:"UNZONED", residential:false };
  if (v.includes("ESPACIOS ABIERTOS")) return { category:"OPEN_SPACE", residential:false };
  if (v.includes("EQUIPAMIENTO") || v.includes("CENTRO DE BARRIO")) return { category:"EQUIPMENT_PUBLIC_SERVICES", residential:false };
  if (v.includes("HABITACIONAL") && v.includes("OFICIN")) return { category:"RESIDENTIAL_OFFICES", residential:true };
  if (v.includes("HABITACIONAL") && v.includes("MIXTO")) return { category:"RESIDENTIAL_MIXED", residential:true };
  if (v.includes("HABITACIONAL") && (v.includes("COMERC") || v.includes("SERVICIO"))) return { category:"RESIDENTIAL_COMMERCE_SERVICES", residential:true };
  if (v.includes("HABITACIONAL")) return { category:"RESIDENTIAL", residential:true };
  return { category:"OTHER", residential:false };
}

export function officialCadastralCode(url: string) { try { return new URL(url).searchParams.get("cuentaCatastral"); } catch { return null; } }
export function rowHash(row: Record<string,string>) { return createHash("sha256").update(Object.keys(row).sort().map(k => `${k}=${row[k]}`).join("\u001f")).digest("hex"); }

type Geometry = { type: string; coordinates: unknown };
export function transformGeometry(geometry: Geometry, sourceProjection: string): Geometry {
  function walk(value: unknown): unknown {
    if (Array.isArray(value) && value.length >= 2 && typeof value[0] === "number" && typeof value[1] === "number") return proj4(sourceProjection, "EPSG:4326", value as [number,number]);
    if (Array.isArray(value)) return value.map(walk);
    return value;
  }
  const transformed = { type: geometry.type, coordinates: walk(geometry.coordinates) };
  return transformed.type === "Polygon" ? { type:"MultiPolygon", coordinates:[transformed.coordinates] } : transformed;
}
