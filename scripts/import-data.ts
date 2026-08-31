import "dotenv/config";
import { randomUUID } from "node:crypto";
import { basename } from "node:path";
import { existsSync, readFileSync } from "node:fs";
import { parse } from "csv-parse/sync";
import * as shapefile from "shapefile";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client";
import {
  checksum,
  nullableDecimal,
  nullableInteger,
  nullableNumber,
  parseDataPaths,
  selectParentCandidate,
  sourceText,
  transformGeometry,
  type CadastralHint,
  type ParentCandidate,
} from "../lib/data-files";
import { validateImport } from "../lib/import-validation";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is required");
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
const SOURCE_URL = "https://sig.cdmx.gob.mx/datos/descarga";

type CsvRow = Record<string, string>;
type GeoFeature = { properties: Record<string, unknown>; geometry: { type: string; coordinates: unknown } };

const readCsv = (path: string) => parse(readFileSync(path), {
  columns: true,
  bom: true,
  skip_empty_lines: true,
  relax_quotes: true,
  trim: false,
}) as CsvRow[];

async function readShapes(shp: string, dbf: string) {
  const source = await shapefile.open(shp, dbf, { encoding: "windows-1252" });
  const features: GeoFeature[] = [];
  while (true) {
    const item = await source.read();
    if (item.done) break;
    if (item.value) features.push(item.value as GeoFeature);
  }
  return features;
}

async function batches<T>(items: T[], size: number, action: (batch: T[]) => Promise<unknown>) {
  for (let index = 0; index < items.length; index += size) {
    await action(items.slice(index, index + size));
    if (index && index % (size * 20) === 0) console.log(`  ${Math.min(index, items.length).toLocaleString()} / ${items.length.toLocaleString()}`);
  }
}

function zoningValues(row: CsvRow) {
  return {
    alcaldia: sourceText(row.alcaldia),
    calle: sourceText(row.calle),
    noExterno: sourceText(row.no_externo),
    colonia: sourceText(row.colonia),
    codigoPos: sourceText(row.codigo_pos),
    superficie: nullableDecimal(row.superficie),
    usoDescri: sourceText(row.uso_descri),
    densidadD: sourceText(row.densidad_d),
    niveles: nullableInteger(row.niveles),
    altura: nullableDecimal(row.altura),
    areaLibre: nullableInteger(row.area_libre),
    minimoViv: nullableInteger(row.minimo_viv),
    ligaCiuda: sourceText(row.liga_ciuda),
    longitud: nullableDecimal(row.longitud),
    latitud: nullableDecimal(row.latitud),
  };
}

async function main() {
  if (process.env.IMPORT_IF_EMPTY === "true") {
    const active = await prisma.importRun.findFirst({ where: { active: true, status: "ACTIVE" }, select: { id: true } });
    if (active) {
      console.log(`Active import ${active.id} already exists; skipping dataset import.`);
      return;
    }
  }

  const paths = parseDataPaths();
  const fileKeys = Object.entries(paths).filter(([key]) => key !== "catastroYear") as [string, string][];
  for (const [key, path] of fileKeys) if (!existsSync(path)) throw new Error(`Missing ${key}: ${path}`);

  console.log("Reading original source files…");
  const [cadastralCsv, zoningCsv, polygonFeatures, zoningFeatures] = await Promise.all([
    readCsv(paths.catastroCsv),
    readCsv(paths.zoningCsv),
    readShapes(paths.catastroShp, paths.catastroDbf),
    readShapes(paths.zoningShp, paths.zoningDbf),
  ]);
  if (polygonFeatures.length !== 45_377 || zoningFeatures.length !== zoningCsv.length) {
    throw new Error(`Shape/row mismatch: polygons=${polygonFeatures.length}, zoning shapes=${zoningFeatures.length}, zoning rows=${zoningCsv.length}`);
  }

  const fid2Values = new Set<string>();
  for (const row of cadastralCsv) {
    const fid = row.fid.trim();
    const fid2 = row.fid_2.trim();
    if (!fid || !fid2) throw new Error("Blank cadastral identifier");
    if (fid2Values.has(fid2)) throw new Error(`Duplicate fid_2 ${fid2}`);
    fid2Values.add(fid2);
  }

  const run = await prisma.importRun.create({ data: { catastroYear: paths.catastroYear } });
  try {
    const zoneIdByFid = new Map<string, string>();
    const polygonProjection = readFileSync(paths.catastroPrj, "utf8");
    const zones = polygonFeatures.map((feature) => {
      const fid = String(feature.properties.fid ?? "").trim();
      if (!fid) throw new Error("Polygon has a blank fid");
      const id = randomUUID();
      zoneIdByFid.set(fid, id);
      return { id, importRunId: run.id, fid };
    });
    const geometries = polygonFeatures.map((feature, index) => ({
      id: zones[index].id,
      geometry: JSON.stringify(transformGeometry(feature.geometry, polygonProjection)),
    }));

    console.log("Importing zone polygons…");
    await batches(zones, 1_000, (batch) => prisma.zoneRecord.createMany({ data: batch }));
    await batches(geometries, 250, (batch) => prisma.$executeRawUnsafe(
      `UPDATE zone_records z SET geometry=ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(v.geometry),4326)),3)), centroid=ST_PointOnSurface(ST_CollectionExtract(ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(v.geometry),4326)),3)) FROM jsonb_to_recordset($1::jsonb) AS v(id uuid,geometry text) WHERE z.id=v.id`,
      JSON.stringify(batch),
    ));

    const hintsByZoneId = new Map<string, CadastralHint[]>();
    console.log("Importing original cadastral records…");
    for (let index = 0; index < cadastralCsv.length; index += 1_000) {
      const batch = cadastralCsv.slice(index, index + 1_000).flatMap((row) => {
        const fid = row.fid.trim();
        const zoneRecordId = zoneIdByFid.get(fid);
        if (!zoneRecordId) return [];
        const hint = {
          calleNumero: sourceText(row.calle_numero),
          codigoPostal: sourceText(row.codigo_postal),
          colonia: sourceText(row.colonia),
          supTerreno: nullableNumber(row.sup_terreno),
        };
        const hints = hintsByZoneId.get(zoneRecordId) ?? [];
        hints.push(hint);
        hintsByZoneId.set(zoneRecordId, hints);
        return [{
          id: randomUUID(), importRunId: run.id, zoneRecordId, fid: sourceText(row.fid)!, fid2: sourceText(row.fid_2)!,
          calleNumero: hint.calleNumero, codigoPostal: hint.codigoPostal, colonia: hint.colonia, alcaldia: sourceText(row.alcaldia),
          supTerreno: nullableDecimal(row.sup_terreno), supConstruccion: nullableDecimal(row.sup_construccion),
          anioConstruccion: nullableInteger(row.anio_construccion), instalEsp: nullableInteger(row.instal_esp),
          valorUnitarioSuelo: nullableDecimal(row.valor_unitario_suelo), valorSuelo: nullableDecimal(row.valor_suelo),
          cveVus: sourceText(row.cve_vus), subsidio: nullableDecimal(row.subsidio),
        }];
      });
      await prisma.cadastralRecord.createMany({ data: batch });
      if (index && index % 20_000 === 0) console.log(`  ${index.toLocaleString()} / ${cadastralCsv.length.toLocaleString()}`);
    }

    console.log("Importing original zoning records…");
    const zoningProjection = readFileSync(paths.zoningPrj, "utf8");
    const candidateById = new Map<string, ParentCandidate & { values: ReturnType<typeof zoningValues> }>();
    for (let index = 0; index < zoningCsv.length; index += 500) {
      const pointBatch: Array<{ id: string; geometry: string }> = [];
      const batch = zoningCsv.slice(index, index + 500).map((row, offset) => {
        const id = randomUUID();
        const values = zoningValues(row);
        candidateById.set(id, {
          id,
          sourceOrder: index + offset,
          calle: values.calle,
          noExterno: values.noExterno,
          colonia: values.colonia,
          codigoPos: values.codigoPos,
          superficie: nullableNumber(values.superficie),
          usoDescri: values.usoDescri,
          values,
        });
        pointBatch.push({ id, geometry: JSON.stringify(transformGeometry(zoningFeatures[index + offset].geometry, zoningProjection)) });
        return { id, importRunId: run.id, zoneRecordId: null, ...values };
      });
      await prisma.additionalZoningRecord.createMany({ data: batch });
      await prisma.$executeRawUnsafe(
        `UPDATE additional_zoning_records z SET point=ST_SetSRID(ST_GeomFromGeoJSON(v.geometry),4326) FROM jsonb_to_recordset($1::jsonb) AS v(id uuid,geometry text) WHERE z.id=v.id`,
        JSON.stringify(pointBatch),
      );
      if (index && index % 10_000 === 0) console.log(`  ${index.toLocaleString()} / ${zoningCsv.length.toLocaleString()}`);
    }

    console.log("Relating zoning points and selecting one parent per zone…");
    await prisma.$executeRawUnsafe(
      `UPDATE additional_zoning_records a SET zone_record_id=z.id FROM zone_records z WHERE a.import_run_id=$1::uuid AND z.import_run_id=$1::uuid AND ST_Covers(z.geometry,a.point)`,
      run.id,
    );
    await prisma.$executeRawUnsafe(
      `DELETE FROM zone_records z WHERE z.import_run_id=$1::uuid AND NOT EXISTS (SELECT 1 FROM additional_zoning_records a WHERE a.zone_record_id=z.id)`,
      run.id,
    );
    await prisma.additionalZoningRecord.deleteMany({ where: { importRunId: run.id, zoneRecordId: null } });

    const associations = await prisma.additionalZoningRecord.findMany({
      where: { importRunId: run.id, zoneRecordId: { not: null } },
      select: { id: true, zoneRecordId: true },
    });
    const candidatesByZoneId = new Map<string, ParentCandidate[]>();
    for (const association of associations) {
      if (!association.zoneRecordId) continue;
      const candidate = candidateById.get(association.id);
      if (!candidate) throw new Error(`Missing transient candidate ${association.id}`);
      const candidates = candidatesByZoneId.get(association.zoneRecordId) ?? [];
      candidates.push(candidate);
      candidatesByZoneId.set(association.zoneRecordId, candidates);
    }

    const parentUpdates: Array<Record<string, unknown>> = [];
    const selectedIds: string[] = [];
    for (const [zoneRecordId, candidates] of candidatesByZoneId) {
      const selected = selectParentCandidate(candidates, hintsByZoneId.get(zoneRecordId) ?? []);
      const values = candidateById.get(selected.id)!.values;
      parentUpdates.push({ id: zoneRecordId, ...values });
      selectedIds.push(selected.id);
    }
    await batches(parentUpdates, 500, (batch) => prisma.$executeRawUnsafe(
      `UPDATE zone_records z SET alcaldia=v.alcaldia,calle=v.calle,no_externo=v."noExterno",colonia=v.colonia,codigo_pos=v."codigoPos",superficie=v.superficie,uso_descri=v."usoDescri",densidad_d=v."densidadD",niveles=v.niveles,altura=v.altura,area_libre=v."areaLibre",minimo_viv=v."minimoViv",liga_ciuda=v."ligaCiuda",longitud=v.longitud,latitud=v.latitud FROM jsonb_to_recordset($1::jsonb) AS v(id uuid,alcaldia text,calle text,"noExterno" text,colonia text,"codigoPos" text,superficie numeric,"usoDescri" text,"densidadD" text,niveles int,altura numeric,"areaLibre" int,"minimoViv" int,"ligaCiuda" text,longitud numeric,latitud numeric) WHERE z.id=v.id`,
      JSON.stringify(batch),
    ));
    await batches(selectedIds, 1_000, (ids) => prisma.additionalZoningRecord.deleteMany({ where: { id: { in: ids } } }));

    await prisma.datasetSource.createMany({ data: [
      { importRunId: run.id, sourceType: "CATASTRO", sourceName: "Catastro Benito Juárez", sourceUrl: SOURCE_URL, sourceYear: paths.catastroYear, files: fileKeys.filter(([key]) => key.startsWith("catastro")).map(([, value]) => basename(value)), checksums: Object.fromEntries(fileKeys.filter(([key]) => key.startsWith("catastro")).map(([key, value]) => [key, checksum(value)])), recordCount: cadastralCsv.length },
      { importRunId: run.id, sourceType: "ZONING", sourceName: "Uso de suelo Benito Juárez", sourceUrl: SOURCE_URL, files: fileKeys.filter(([key]) => key.startsWith("zoning")).map(([, value]) => basename(value)), checksums: Object.fromEntries(fileKeys.filter(([key]) => key.startsWith("zoning")).map(([key, value]) => [key, checksum(value)])), recordCount: zoningCsv.length },
    ] });

    const validation = await validateImport(prisma, run.id);
    if (!validation.ok) throw new Error(`Validation failed: ${validation.errors.join("; ")}`);
    await prisma.$transaction(async (transaction) => {
      await transaction.importRun.updateMany({ where: { active: true }, data: { active: false } });
      await transaction.importRun.update({ where: { id: run.id }, data: { active: true, status: "ACTIVE", completedAt: new Date(), validationReport: validation, errorMessage: null } });
      await transaction.importRun.deleteMany({ where: { id: { not: run.id } } });
    }, { timeout: 60_000 });
    console.log("Import complete", validation.actual);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await prisma.importRun.update({ where: { id: run.id }, data: { status: "FAILED", errorMessage: message, completedAt: new Date() } }).catch(() => {});
    throw error;
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => prisma.$disconnect());
