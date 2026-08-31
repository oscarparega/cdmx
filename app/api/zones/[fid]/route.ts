import { activeImport, apiError } from "@/lib/api-params";
import { prisma } from "@/lib/prisma";

export async function GET(_request: Request, context: RouteContext<"/api/zones/[fid]">) {
  try {
    const runId = await activeImport();
    const { fid } = await context.params;
    const [zone] = await prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT fid,alcaldia,calle,no_externo,colonia,codigo_pos,superficie::float8,uso_descri,densidad_d,niveles,altura::float8,area_libre,minimo_viv,liga_ciuda,longitud::float8,latitud::float8,ST_AsGeoJSON(geometry)::json geometry FROM zone_records WHERE import_run_id=$1::uuid AND fid=$2 LIMIT 1`,
      runId,
      fid,
    );
    if (!zone) return Response.json({ error: "Zone record not found" }, { status: 404 });
    return Response.json(zone);
  } catch (error) { return apiError(error); }
}
