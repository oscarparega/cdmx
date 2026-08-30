import "dotenv/config";
import { mkdirSync, writeFileSync } from "node:fs";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client";

const connectionString=process.env.DATABASE_URL;if(!connectionString)throw new Error("DATABASE_URL is required");
const prisma=new PrismaClient({adapter:new PrismaPg({connectionString})});
const run=await prisma.importRun.findFirst({where:{active:true,status:"ACTIVE"}});if(!run)throw new Error("No active import found.");
const [multiRules,unmatched,agreements,landRatio]=await Promise.all([
  prisma.$queryRawUnsafe<Record<string,unknown>[]>(`SELECT source_cadastral_code,count(*)::int rule_count,array_agg(DISTINCT raw_land_use ORDER BY raw_land_use) land_uses FROM zoning_records WHERE import_run_id=$1::uuid AND source_cadastral_code IS NOT NULL GROUP BY source_cadastral_code HAVING count(*)>1 ORDER BY count(*) DESC,source_cadastral_code`,run.id),
  prisma.$queryRawUnsafe<Record<string,unknown>[]>(`SELECT row_hash,source_cadastral_code,street,external_number,original_colony,postal_code,ST_X(point) longitude,ST_Y(point) latitude FROM zoning_records WHERE import_run_id=$1::uuid AND match_status='UNMATCHED' ORDER BY original_colony,street LIMIT 500`,run.id),
  prisma.$queryRawUnsafe<{total:number;colonyAgreement:number}[]>(`SELECT count(*)::int total,count(*) FILTER(WHERE c.canonical_name=upper(unaccent(z.original_colony)))::int "colonyAgreement" FROM zoning_records z JOIN parcels p ON p.id=z.parcel_id LEFT JOIN colonies c ON c.id=p.colony_id WHERE z.import_run_id=$1::uuid`,run.id),
  prisma.$queryRawUnsafe<{medianRatio:number}[]>(`SELECT percentile_cont(.5) WITHIN GROUP(ORDER BY p.total_land_area/NULLIF(z.parcel_surface,0))::float8 "medianRatio" FROM zoning_records z JOIN parcels p ON p.id=z.parcel_id WHERE z.import_run_id=$1::uuid AND z.parcel_surface>0 AND p.total_land_area>0`,run.id),
]);
const report={generatedAt:new Date().toISOString(),importRunId:run.id,counts:{accounts:run.accountCount,parcels:run.parcelCount,zoning:run.zoningCount,matched:run.matchedCount,unmatched:run.unmatchedCount,coveredParcels:run.coveredParcels},agreement:{colony:agreements[0]?.total?agreements[0].colonyAgreement/agreements[0].total:null,medianLandSurfaceRatio:landRatio[0]?.medianRatio??null},multiRuleReferences:multiRules,unmatched};
mkdirSync("outputs",{recursive:true});writeFileSync("outputs/reconciliation.json",JSON.stringify(report,null,2));
console.log(`Matched zoning rows: ${run.matchedCount.toLocaleString()} / ${run.zoningCount.toLocaleString()}`);console.log(`Covered parcels: ${run.coveredParcels.toLocaleString()} / ${run.parcelCount.toLocaleString()}`);console.log(`Unmatched zoning rows: ${run.unmatchedCount.toLocaleString()}`);console.log(`Multiple-rule references: ${multiRules.length.toLocaleString()}`);console.log("Report: outputs/reconciliation.json");await prisma.$disconnect();
