import { NextRequest } from "next/server";
import { activeImport, apiError } from "@/lib/api-params";
import { prisma } from "@/lib/prisma";

export async function GET(request:NextRequest){
  try {
    const runId=await activeImport(),q=(request.nextUrl.searchParams.get("q")??"").trim();
    if(q.length<2)return Response.json([]);
    const rows=await prisma.$queryRawUnsafe<Record<string,unknown>[]>(`SELECT p.fid,COALESCE(p.base_address,p.representative_address) address,p.postal_code,c.canonical_name colony,ST_X(p.centroid) longitude,ST_Y(p.centroid) latitude FROM parcels p LEFT JOIN colonies c ON c.id=p.colony_id WHERE p.import_run_id=$1::uuid AND (COALESCE(p.base_address,p.representative_address) ILIKE $2 OR p.representative_address ILIKE $2 OR p.postal_code ILIKE $2 OR c.canonical_name ILIKE $2) ORDER BY CASE WHEN p.postal_code=$3 THEN 0 ELSE 1 END,COALESCE(p.base_address,p.representative_address) LIMIT 12`,runId,`%${q}%`,q);
    return Response.json(rows);
  } catch(error) {
    return apiError(error);
  }
}
