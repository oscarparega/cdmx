import type { PrismaClient } from "@/generated/prisma/client";

export const EXPECTED = {
  sourceCadastral: 216_309,
  sourceZoning: 46_056,
  zoneRecords: 45_250,
  cadastralRecords: 214_837,
  additionalZoningRecords: 694,
  matchedZoningRows: 45_944,
  excludedCadastralRows: 1_472,
  excludedZoningRows: 112,
};

export async function validateImport(prisma: PrismaClient, importRunId: string) {
  const [counts] = await prisma.$queryRawUnsafe<Array<Record<keyof typeof EXPECTED, number>>>(
    `SELECT
      (SELECT record_count FROM dataset_sources WHERE import_run_id=$1::uuid AND source_type='CATASTRO')::int "sourceCadastral",
      (SELECT record_count FROM dataset_sources WHERE import_run_id=$1::uuid AND source_type='ZONING')::int "sourceZoning",
      (SELECT count(*) FROM zone_records WHERE import_run_id=$1::uuid)::int "zoneRecords",
      (SELECT count(*) FROM cadastral_records WHERE import_run_id=$1::uuid)::int "cadastralRecords",
      (SELECT count(*) FROM additional_zoning_records WHERE import_run_id=$1::uuid)::int "additionalZoningRecords",
      ((SELECT count(*) FROM zone_records WHERE import_run_id=$1::uuid)+(SELECT count(*) FROM additional_zoning_records WHERE import_run_id=$1::uuid))::int "matchedZoningRows",
      ((SELECT record_count FROM dataset_sources WHERE import_run_id=$1::uuid AND source_type='CATASTRO')-(SELECT count(*) FROM cadastral_records WHERE import_run_id=$1::uuid))::int "excludedCadastralRows",
      ((SELECT record_count FROM dataset_sources WHERE import_run_id=$1::uuid AND source_type='ZONING')-(SELECT count(*) FROM zone_records WHERE import_run_id=$1::uuid)-(SELECT count(*) FROM additional_zoning_records WHERE import_run_id=$1::uuid))::int "excludedZoningRows"`,
    importRunId,
  );
  const [structural] = await prisma.$queryRawUnsafe<Array<Record<string, number>>>(
    `SELECT
      (SELECT count(*) FROM (SELECT fid FROM zone_records WHERE import_run_id=$1::uuid GROUP BY fid HAVING count(*)>1) d)::int "duplicateZoneFids",
      (SELECT count(*) FROM (SELECT fid_2 FROM cadastral_records WHERE import_run_id=$1::uuid GROUP BY fid_2 HAVING count(*)>1) d)::int "duplicateCadastralFid2",
      (SELECT count(*) FROM zone_records WHERE import_run_id=$1::uuid AND (geometry IS NULL OR NOT ST_IsValid(geometry)))::int "invalidZoneGeometry",
      (SELECT count(*) FROM cadastral_records c LEFT JOIN zone_records z ON z.id=c.zone_record_id WHERE c.import_run_id=$1::uuid AND z.id IS NULL)::int "orphanCadastralRecords",
      (SELECT count(*) FROM additional_zoning_records a LEFT JOIN zone_records z ON z.id=a.zone_record_id WHERE a.import_run_id=$1::uuid AND z.id IS NULL)::int "orphanAdditionalRecords",
      (SELECT count(*) FROM additional_zoning_records WHERE import_run_id=$1::uuid AND (point IS NULL OR NOT ST_IsValid(point)))::int "invalidAdditionalPoints"`,
    importRunId,
  );
  const countErrors = Object.entries(EXPECTED)
    .filter(([key, value]) => counts[key as keyof typeof EXPECTED] !== value)
    .map(([key, value]) => `${key}: expected ${value}, got ${counts[key as keyof typeof EXPECTED]}`);
  const structuralErrors = Object.entries(structural)
    .filter(([, value]) => value !== 0)
    .map(([key, value]) => `${key}: ${value}`);
  return {
    ok: countErrors.length === 0 && structuralErrors.length === 0,
    expected: EXPECTED,
    actual: counts,
    structural,
    errors: [...countErrors, ...structuralErrors],
  };
}
