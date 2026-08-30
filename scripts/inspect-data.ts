import { readFileSync, statSync } from "node:fs";
import { parse } from "csv-parse/sync";
import { parseDataPaths, checksum } from "../lib/data-files";

function inspectCsv(path: string) {
  const rows = parse(readFileSync(path), { columns:true, bom:true, skip_empty_lines:true, relax_quotes:true }) as Record<string,string>[];
  const columns = Object.keys(rows[0] ?? {}), nulls: Record<string,number> = {}, uniques: Record<string,number> = {};
  for (const column of columns) { nulls[column] = rows.filter(r => !r[column] || r[column].toUpperCase() === "NULL").length; }
  for (const column of columns.filter(c => ["fid","fid_2","colonia","uso_descri","liga_ciuda"].includes(c))) uniques[column] = new Set(rows.map(r => r[column])).size;
  return { path, bytes:statSync(path).size, checksum:checksum(path), rows:rows.length, columns, nulls, uniques };
}

const p = parseDataPaths();
const report = { catastro:inspectCsv(p.catastroCsv), zoning:inspectCsv(p.zoningCsv), projections:{ catastro:readFileSync(p.catastroPrj,"utf8"), zoning:readFileSync(p.zoningPrj,"utf8") } };
console.log(JSON.stringify(report,null,2));
