import { NextRequest } from "next/server";
import { activeImport, apiError, mapParams } from "@/lib/api-params";
import { prisma } from "@/lib/prisma";

export async function GET(request: NextRequest) {
  try {
    const runId = await activeImport();
    const parameters = mapParams(request);
    const [west, south, east, north] = parameters.bbox;
    const tolerance = parameters.zoom >= 17 ? 0 : parameters.zoom >= 15 ? 0.00001 : 0.00004;
    const rows = await prisma.$queryRawUnsafe<Array<{ fid: string; superficie: string | null; geometry: unknown }>>(
      `SELECT z.fid,z.superficie::text,ST_AsGeoJSON(CASE WHEN $6::float8=0 THEN z.geometry ELSE ST_SimplifyPreserveTopology(z.geometry,$6::float8) END)::json geometry
       FROM zone_records z
       WHERE z.import_run_id=$1::uuid
         AND z.geometry&&ST_MakeEnvelope($2,$3,$4,$5,4326)
         AND ($7::text IS NULL OR z.colonia=$7 OR EXISTS(SELECT 1 FROM additional_zoning_records a WHERE a.zone_record_id=z.id AND a.colonia=$7))
         AND ($8::text IS NULL OR z.uso_descri=$8 OR EXISTS(SELECT 1 FROM additional_zoning_records a WHERE a.zone_record_id=z.id AND a.uso_descri=$8))
       LIMIT 3000`,
      runId, west, south, east, north, tolerance, parameters.colonia, parameters.usoSuelo,
    );
    return Response.json({
      type: "FeatureCollection",
      features: rows.map((row) => ({
        type: "Feature", id: row.fid, geometry: row.geometry,
        properties: { fid: row.fid, superficie: row.superficie == null ? null : Number(row.superficie) },
      })),
    });
  } catch (error) { return apiError(error); }
}
