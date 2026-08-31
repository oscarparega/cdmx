import { apiError } from "@/lib/api-params";import { prisma } from "@/lib/prisma";
export async function GET(){try{const run=await prisma.importRun.findFirst({where:{active:true,status:"ACTIVE"},include:{sources:true},orderBy:{completedAt:"desc"}});if(!run)throw new Error("No active dataset");return Response.json(run);}catch(error){return apiError(error);}}
