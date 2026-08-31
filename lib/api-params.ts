import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";

export function mapParams(request:NextRequest){
  const q=request.nextUrl.searchParams,bbox=(q.get("bbox")??"-99.22,19.34,-99.12,19.43").split(",").map(Number),zoom=Number(q.get("zoom")??12);
  if(bbox.length!==4||bbox.some(v=>!Number.isFinite(v))||bbox[0]>=bbox[2]||bbox[1]>=bbox[3])throw new Error("Invalid bbox");
  if(!Number.isFinite(zoom)||zoom<8||zoom>22)throw new Error("Invalid zoom");
  return {bbox:bbox as [number,number,number,number],zoom,colonia:q.get("colonia"),usoSuelo:q.get("usoSuelo")};
}
export async function activeImport(){if(!process.env.DATABASE_URL)throw new Error("DATABASE_URL is not configured");const run=await prisma.importRun.findFirst({where:{active:true,status:"ACTIVE"},select:{id:true}});if(!run)throw new Error("No active dataset");return run.id;}
export function apiError(error:unknown){const message=error instanceof Error?error.message:"Unexpected error";return Response.json({error:message},{status:message==="No active dataset"||message==="DATABASE_URL is not configured"?503:400});}
