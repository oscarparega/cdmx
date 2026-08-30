import type { PrismaClient } from "@/generated/prisma/client";

export const EXPECTED = { accounts: 216309, parcels: 45377, zoning: 46056, matched: 45944, unmatched: 112, coveredParcels: 45250 };

export async function validateImport(prisma: PrismaClient, importRunId: string) {
  const [run, duplicateAccounts, orphanAccounts, invalidParcels, invalidPoints, outOfBounds, duplicateZoning] = await Promise.all([
    prisma.importRun.findUniqueOrThrow({ where: { id: importRunId } }),
    prisma.$queryRawUnsafe<{count:number}[]>(`SELECT count(*)::int count FROM (SELECT fid_2 FROM property_accounts WHERE import_run_id=$1::uuid GROUP BY fid_2 HAVING count(*)>1) d`, importRunId),
    prisma.$queryRawUnsafe<{count:number}[]>(`SELECT count(*)::int count FROM property_accounts a LEFT JOIN parcels p ON p.id=a.parcel_id WHERE a.import_run_id=$1::uuid AND p.id IS NULL`, importRunId),
    prisma.$queryRawUnsafe<{count:number}[]>(`SELECT count(*)::int count FROM parcels WHERE import_run_id=$1::uuid AND (geometry IS NULL OR NOT ST_IsValid(geometry))`, importRunId),
    prisma.$queryRawUnsafe<{count:number}[]>(`SELECT count(*)::int count FROM zoning_records WHERE import_run_id=$1::uuid AND (point IS NULL OR NOT ST_IsValid(point))`, importRunId),
    prisma.$queryRawUnsafe<{count:number}[]>(`SELECT count(*)::int count FROM zoning_records WHERE import_run_id=$1::uuid AND point IS NOT NULL AND NOT ST_Within(point,ST_MakeEnvelope(-99.4,19.1,-98.9,19.7,4326))`, importRunId),
    prisma.$queryRawUnsafe<{count:number}[]>(`SELECT count(*)::int count FROM (SELECT row_hash FROM zoning_records WHERE import_run_id=$1::uuid GROUP BY row_hash HAVING count(*)>1) d`, importRunId),
  ]);
  const actual = { accounts:run.accountCount, parcels:run.parcelCount, zoning:run.zoningCount, matched:run.matchedCount, unmatched:run.unmatchedCount, coveredParcels:run.coveredParcels };
  const structural = { duplicateAccounts:duplicateAccounts[0].count, orphanAccounts:orphanAccounts[0].count, invalidParcels:invalidParcels[0].count, invalidPoints:invalidPoints[0].count, outOfBounds:outOfBounds[0].count, duplicateZoning:duplicateZoning[0].count };
  const countErrors = Object.entries(EXPECTED).filter(([key,value]) => actual[key as keyof typeof actual] !== value).map(([key,value]) => `${key}: expected ${value}, got ${actual[key as keyof typeof actual]}`);
  const structuralErrors = Object.entries(structural).filter(([,value]) => value !== 0).map(([key,value]) => `${key}: ${value}`);
  return { ok: countErrors.length === 0 && structuralErrors.length === 0, expected:EXPECTED, actual, structural, errors:[...countErrors,...structuralErrors] };
}
