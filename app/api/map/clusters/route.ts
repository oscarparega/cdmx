import { NextRequest } from "next/server";
import { activeImport, apiError, mapParams } from "@/lib/api-params";
import { prisma } from "@/lib/prisma";

export async function GET(request: NextRequest) {
  try {
    const runId = await activeImport();
    const parameters = mapParams(request);
    const [west, south, east, north] = parameters.bbox;
    const grid = parameters.zoom <= 11 ? 0.012 : parameters.zoom <= 12 ? 0.006 : parameters.zoom <= 13 ? 0.003 : 0.0015;
    const rows = await prisma.$queryRawUnsafe<Array<{ longitude: number; latitude: number; count: number }>>(
      `SELECT ST_X(ST_Centroid(ST_Collect(z.centroid))) longitude,ST_Y(ST_Centroid(ST_Collect(z.centroid))) latitude,count(*)::int count
       FROM zone_records z
       WHERE z.import_run_id=$1::uuid
         AND z.centroid&&ST_MakeEnvelope($2,$3,$4,$5,4326)
         AND ($7::text IS NULL OR z.colonia=$7 OR EXISTS(SELECT 1 FROM additional_zoning_records a WHERE a.zone_record_id=z.id AND a.colonia=$7))
         AND ($8::text IS NULL OR z.uso_descri=$8 OR EXISTS(SELECT 1 FROM additional_zoning_records a WHERE a.zone_record_id=z.id AND a.uso_descri=$8))
       GROUP BY ST_SnapToGrid(z.centroid,$6)
       LIMIT 5000`,
      runId, west, south, east, north, grid, parameters.colonia, parameters.usoSuelo,
    );
    return Response.json({
      type: "FeatureCollection",
      features: rows.map((row) => ({ type: "Feature", geometry: { type: "Point", coordinates: [Number(row.longitude), Number(row.latitude)] }, properties: { count: row.count } })),
    });
  } catch (error) { return apiError(error); }
}
