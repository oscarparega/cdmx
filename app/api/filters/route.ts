import { activeImport, apiError } from "@/lib/api-params";
import { prisma } from "@/lib/prisma";

export async function GET() {
  try {
    const runId = await activeImport();
    const [colonias, usosSuelo] = await Promise.all([
      prisma.$queryRawUnsafe<Array<{ value: string }>>(
        `SELECT DISTINCT value FROM (SELECT colonia value FROM zone_records WHERE import_run_id=$1::uuid UNION SELECT colonia value FROM additional_zoning_records WHERE import_run_id=$1::uuid) values WHERE value IS NOT NULL ORDER BY value`,
        runId,
      ),
      prisma.$queryRawUnsafe<Array<{ value: string }>>(
        `SELECT DISTINCT value FROM (SELECT uso_descri value FROM zone_records WHERE import_run_id=$1::uuid UNION SELECT uso_descri value FROM additional_zoning_records WHERE import_run_id=$1::uuid) values WHERE value IS NOT NULL ORDER BY value`,
        runId,
      ),
    ]);
    return Response.json({ colonias: colonias.map(({ value }) => value), usos_suelo: usosSuelo.map(({ value }) => value) });
  } catch (error) { return apiError(error); }
}
