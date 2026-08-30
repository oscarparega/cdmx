import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client";
import { validateImport } from "../lib/import-validation";

const connectionString=process.env.DATABASE_URL;if(!connectionString)throw new Error("DATABASE_URL is required");
const prisma=new PrismaClient({adapter:new PrismaPg({connectionString})});
const run=await prisma.importRun.findFirst({where:{active:true,status:"ACTIVE"},orderBy:{completedAt:"desc"}});
if(!run)throw new Error("No active import found. Run npm run data:import first.");
const report=await validateImport(prisma,run.id);console.log(JSON.stringify(report,null,2));await prisma.$disconnect();if(!report.ok)process.exitCode=1;
