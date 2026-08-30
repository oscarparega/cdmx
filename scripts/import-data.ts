import "dotenv/config";
import { randomUUID } from "node:crypto";
import { basename } from "node:path";
import { existsSync, readFileSync } from "node:fs";
import { parse } from "csv-parse/sync";
import * as shapefile from "shapefile";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client";
import { canonicalColony, canonicalLandUse, checksum, classifyParcelAccounts, median, nullableInteger, nullableNumber, officialCadastralCode, parseDataPaths, rowHash, slugify, sum, transformGeometry } from "../lib/data-files";
import { validateImport } from "../lib/import-validation";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is required");
const prisma = new PrismaClient({ adapter:new PrismaPg({ connectionString }) });
const paths = parseDataPaths();
const SOURCE_URL = "https://sig.cdmx.gob.mx/datos/descarga";

type CsvRow = Record<string,string>;
type GeoFeature = { properties:Record<string,unknown>; geometry:{type:string;coordinates:unknown} };
const readCsv = (path:string) => parse(readFileSync(path), { columns:true, bom:true, skip_empty_lines:true, relax_quotes:true, trim:true }) as CsvRow[];
async function readShapes(shp:string, dbf:string) { const source=await shapefile.open(shp,dbf,{encoding:"windows-1252"}); const features:GeoFeature[]=[]; while(true){const item=await source.read();if(item.done)break;if(item.value)features.push(item.value as GeoFeature);}return features; }
async function batches<T>(items:T[], size:number, action:(batch:T[])=>Promise<unknown>) { for(let i=0;i<items.length;i+=size){await action(items.slice(i,i+size)); if(i && i%(size*20)===0) console.log(`  ${Math.min(i,items.length).toLocaleString()} / ${items.length.toLocaleString()}`);} }
const nums=(rows:CsvRow[],key:string,min=-Infinity,max=Infinity)=>rows.map(r=>nullableNumber(r[key])).filter((v):v is number=>v!=null&&v>=min&&v<=max);
function mode(values:string[]){const c=new Map<string,number>();for(const v of values)if(v)c.set(v,(c.get(v)??0)+1);return [...c].sort((a,b)=>b[1]-a[1])[0]?.[0]??null;}

async function main(){
  const fileKeys = Object.entries(paths).filter(([k])=>k!=="catastroYear") as [string,string][];
  for(const [key,path] of fileKeys) if(!existsSync(path)) throw new Error(`Missing ${key}: ${path}`);
  console.log("Reading source files…");
  const [accountsCsv,zoningCsv,parcelFeatures,zoningFeatures]=await Promise.all([readCsv(paths.catastroCsv),readCsv(paths.zoningCsv),readShapes(paths.catastroShp,paths.catastroDbf),readShapes(paths.zoningShp,paths.zoningDbf)]);
  if(parcelFeatures.length!==45377||zoningFeatures.length!==zoningCsv.length) throw new Error(`Shape/row mismatch: parcels=${parcelFeatures.length}, zoning shapes=${zoningFeatures.length}, zoning rows=${zoningCsv.length}`);
  const accountIds=new Set<string>(); for(const row of accountsCsv){if(!row.fid||!row.fid_2)throw new Error("Blank cadastral identifier");if(accountIds.has(row.fid_2))throw new Error(`Duplicate fid_2 ${row.fid_2}`);accountIds.add(row.fid_2);}

  const run=await prisma.importRun.create({data:{catastroYear:paths.catastroYear}});
  try{
    const groups=new Map<string,CsvRow[]>(); for(const row of accountsCsv){const g=groups.get(row.fid)??[];g.push(row);groups.set(row.fid,g);}
    const unitClassification=new Map<string,ReturnType<typeof classifyParcelAccounts>[number]>();
    for(const rows of groups.values()){const classified=classifyParcelAccounts(rows.map(row=>({address:row.calle_numero,constructionArea:nullableNumber(row.sup_construccion)})));rows.forEach((row,index)=>unitClassification.set(row.fid_2,classified[index]));}
    const colonyNames=new Set([...accountsCsv.map(r=>canonicalColony(r.colonia)),...zoningCsv.map(r=>canonicalColony(r.colonia))]);
    const colonies=[...colonyNames].sort().map(name=>({id:randomUUID(),importRunId:run.id,canonicalName:name,slug:slugify(name),borough:"BENITO JUAREZ"}));
    await prisma.colony.createMany({data:colonies}); const colonyId=new Map(colonies.map(c=>[c.canonicalName,c.id]));

    const projection=readFileSync(paths.catastroPrj,"utf8"), parcelGeom:{id:string;geom:string}[]=[], parcelId=new Map<string,string>();
    const parcels=parcelFeatures.map(feature=>{
      const fid=String(feature.properties.fid??"").trim(), rows=groups.get(fid); if(!fid||!rows)throw new Error(`Parcel ${fid||"<blank>"} has no accounts`);
      const id=randomUUID();parcelId.set(fid,id);parcelGeom.push({id,geom:JSON.stringify(transformGeometry(feature.geometry,projection))});
      const land=nums(rows,"sup_terreno",0),build=nums(rows,"sup_construccion",0),years=nums(rows,"anio_construccion",1800,paths.catastroYear),vus=nums(rows,"valor_unitario_suelo",0),buildingAreas:number[]=[],unitAreas:number[]=[];
      for(const row of rows){const area=nullableNumber(row.sup_construccion),classification=unitClassification.get(row.fid_2)!;if(area==null)continue;if(["PROPERTY","BUILDING"].includes(classification.unitType))buildingAreas.push(area);else unitAreas.push(area);}
      const buildingConstructionArea=sum(buildingAreas),unitConstructionAreaSum=sum(unitAreas);
      const masterAddresses=rows.filter(r=>["PROPERTY","BUILDING"].includes(unitClassification.get(r.fid_2)!.unitType)).map(r=>unitClassification.get(r.fid_2)!.baseAddress);
      return {id,importRunId:run.id,colonyId:colonyId.get(canonicalColony(mode(rows.map(r=>r.colonia))??"")),fid,borough:"BENITO JUAREZ",postalCode:mode(rows.map(r=>r.codigo_postal)),representativeAddress:mode(rows.map(r=>r.calle_numero)),baseAddress:mode(masterAddresses)??mode(rows.map(r=>unitClassification.get(r.fid_2)!.baseAddress)),accountCount:rows.length,medianLandArea:median(land),totalLandArea:sum(land),medianConstructionArea:median(build),totalConstructionArea:sum(build),buildingConstructionArea,unitConstructionAreaSum,constructionAreaDifference:buildingConstructionArea!=null&&unitConstructionAreaSum!=null?buildingConstructionArea-unitConstructionAreaSum:null,medianConstructionYear:median(years)==null?null:Math.round(median(years)!),medianLandUnitValue:median(vus)};
    });
    console.log("Importing parcels and geometry…"); await batches(parcels,1000,b=>prisma.parcel.createMany({data:b}));
    await batches(parcelGeom,250,b=>prisma.$executeRawUnsafe(`UPDATE parcels p SET geometry=ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(v.geom),4326)),3)), centroid=ST_PointOnSurface(ST_CollectionExtract(ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(v.geom),4326)),3)) FROM jsonb_to_recordset($1::jsonb) AS v(id uuid,geom text) WHERE p.id=v.id`,JSON.stringify(b)));

    console.log("Importing cadastral accounts…");
    const accounts=accountsCsv.map(row=>{const unit=unitClassification.get(row.fid_2)!;return{id:randomUUID(),importRunId:run.id,parcelId:parcelId.get(row.fid)!,fid2:row.fid_2,originalAddress:row.calle_numero,unitType:unit.unitType,unitNumber:unit.unitNumber,postalCode:row.codigo_postal||null,originalColony:row.colonia,borough:row.alcaldia||"BENITO JUAREZ",landArea:nullableNumber(row.sup_terreno),constructionArea:nullableNumber(row.sup_construccion),constructionYear:nullableInteger(row.anio_construccion),specialInstallations:row.instal_esp===""?null:row.instal_esp==="1",landUnitValue:nullableNumber(row.valor_unitario_suelo),landValue:nullableNumber(row.valor_suelo),landValueCode:row.cve_vus||null,subsidy:nullableNumber(row.subsidio)}});
    await batches(accounts,1000,b=>prisma.propertyAccount.createMany({data:b}));

    console.log("Importing zoning rules…"); const zoningProjection=readFileSync(paths.zoningPrj,"utf8"), zoningGeom:{id:string;geom:string}[]=[];
    const zoning=zoningCsv.map((row,index)=>{const id=randomUUID(),landUse=canonicalLandUse(row.uso_descri);zoningGeom.push({id,geom:JSON.stringify(transformGeometry(zoningFeatures[index].geometry,zoningProjection))});return{id,importRunId:run.id,parcelId:null,colonyId:colonyId.get(canonicalColony(row.colonia))??null,rowHash:rowHash(row),sourceCadastralCode:officialCadastralCode(row.liga_ciuda),street:row.calle||null,externalNumber:row.no_externo||null,originalColony:row.colonia,borough:row.alcaldia||"BENITO JUAREZ",postalCode:row.codigo_pos?row.codigo_pos.padStart(5,"0"):null,parcelSurface:nullableNumber(row.superficie),rawLandUse:row.uso_descri,landUseCategory:landUse.category,residentialCompatible:landUse.residential,densityRule:row.densidad_d&&row.densidad_d!=="NA"?row.densidad_d:null,permittedFloors:nullableInteger(row.niveles),height:nullableNumber(row.altura),freeAreaPercent:nullableNumber(row.area_libre),minimumDwellingArea:nullableNumber(row.minimo_viv),officialUrl:row.liga_ciuda||null,matchStatus:"UNMATCHED" as const};});
    await batches(zoning,1000,b=>prisma.zoningRecord.createMany({data:b}));
    await batches(zoningGeom,500,b=>prisma.$executeRawUnsafe(`UPDATE zoning_records z SET point=ST_SetSRID(ST_GeomFromGeoJSON(v.geom),4326) FROM jsonb_to_recordset($1::jsonb) AS v(id uuid,geom text) WHERE z.id=v.id`,JSON.stringify(b)));

    console.log("Reconciling zoning to parcels…");
    await prisma.$executeRawUnsafe(`UPDATE zoning_records z SET parcel_id=p.id, match_status='MATCHED' FROM parcels p WHERE z.import_run_id=$1::uuid AND p.import_run_id=$1::uuid AND ST_Covers(p.geometry,z.point)`,run.id);
    await prisma.$executeRawUnsafe(`INSERT INTO parcel_zoning_summaries (parcel_id,rule_count,residential_compatible,minimum_floors,maximum_floors,minimum_free_area_percent,maximum_free_area_percent,minimum_planning_envelope,maximum_planning_envelope,minimum_potential_score,maximum_potential_score)
      WITH rules AS (SELECT z.parcel_id,p.colony_id,count(*) OVER(PARTITION BY z.parcel_id)::int rule_count,bool_or(z.residential_compatible) OVER(PARTITION BY z.parcel_id) residential_compatible,min(z.permitted_floors) OVER(PARTITION BY z.parcel_id) min_floors,max(z.permitted_floors) OVER(PARTITION BY z.parcel_id) max_floors,min(z.free_area_percent) OVER(PARTITION BY z.parcel_id) min_free,max(z.free_area_percent) OVER(PARTITION BY z.parcel_id) max_free,z.parcel_surface*z.permitted_floors*(1-z.free_area_percent/100.0) envelope,CASE WHEN z.permitted_floors IS NULL OR z.free_area_percent IS NULL OR z.parcel_surface IS NULL THEN NULL ELSE .6*GREATEST(0,(z.parcel_surface*z.permitted_floors*(1-z.free_area_percent/100.0)-COALESCE(p.building_construction_area,p.unit_construction_area_sum,p.total_construction_area,0))/NULLIF(z.parcel_surface*z.permitted_floors*(1-z.free_area_percent/100.0),0))+.4*LEAST(z.permitted_floors*(1-z.free_area_percent/100.0)/10.0,1) END indicator FROM zoning_records z JOIN parcels p ON p.id=z.parcel_id WHERE z.import_run_id=$1::uuid), ranked AS (SELECT *,CASE WHEN indicator IS NULL THEN NULL ELSE 100*percent_rank() OVER(PARTITION BY colony_id ORDER BY indicator) END score FROM rules), agg AS (SELECT parcel_id,max(rule_count) rule_count,bool_or(residential_compatible) residential_compatible,min(min_floors) min_floors,max(max_floors) max_floors,min(min_free) min_free,max(max_free) max_free,min(envelope) min_envelope,max(envelope) max_envelope,min(score) min_score,max(score) max_score FROM ranked GROUP BY parcel_id) SELECT parcel_id,rule_count,residential_compatible,min_floors,max_floors,min_free,max_free,min_envelope,max_envelope,min_score,max_score FROM agg`,run.id);

    const counts=(await prisma.$queryRawUnsafe<{accounts:number;parcels:number;zoning:number;matched:number;unmatched:number;covered:number}[]>(`SELECT (SELECT count(*)::int FROM property_accounts WHERE import_run_id=$1::uuid) accounts,(SELECT count(*)::int FROM parcels WHERE import_run_id=$1::uuid) parcels,(SELECT count(*)::int FROM zoning_records WHERE import_run_id=$1::uuid) zoning,(SELECT count(*)::int FROM zoning_records WHERE import_run_id=$1::uuid AND match_status='MATCHED') matched,(SELECT count(*)::int FROM zoning_records WHERE import_run_id=$1::uuid AND match_status='UNMATCHED') unmatched,(SELECT count(DISTINCT parcel_id)::int FROM zoning_records WHERE import_run_id=$1::uuid AND parcel_id IS NOT NULL) covered`,run.id))[0];
    await prisma.importRun.update({where:{id:run.id},data:{accountCount:counts.accounts,parcelCount:counts.parcels,zoningCount:counts.zoning,matchedCount:counts.matched,unmatchedCount:counts.unmatched,coveredParcels:counts.covered}});
    await prisma.datasetSource.createMany({data:[{importRunId:run.id,sourceType:"CATASTRO",sourceName:"Catastro Benito Juárez",sourceUrl:SOURCE_URL,sourceYear:paths.catastroYear,files:fileKeys.filter(([k])=>k.startsWith("catastro")).map(([,v])=>basename(v)),checksums:Object.fromEntries(fileKeys.filter(([k])=>k.startsWith("catastro")).map(([k,v])=>[k,checksum(v)])),recordCount:accountsCsv.length},{importRunId:run.id,sourceType:"ZONING",sourceName:"Uso de suelo Benito Juárez",sourceUrl:SOURCE_URL,files:fileKeys.filter(([k])=>k.startsWith("zoning")).map(([,v])=>basename(v)),checksums:Object.fromEntries(fileKeys.filter(([k])=>k.startsWith("zoning")).map(([k,v])=>[k,checksum(v)])),recordCount:zoningCsv.length}]});
    const validation=await validateImport(prisma,run.id); if(!validation.ok)throw new Error(`Validation failed: ${validation.errors.join("; ")}`);
    await prisma.$transaction(async tx=>{await tx.importRun.updateMany({where:{active:true},data:{active:false}});await tx.importRun.update({where:{id:run.id},data:{active:true,status:"ACTIVE",completedAt:new Date(),validationReport:validation,errorMessage:null}});await tx.importRun.deleteMany({where:{id:{not:run.id}}});},{timeout:60000});
    console.log("Import complete",validation.actual);
  }catch(error){const message=error instanceof Error?error.message:String(error);await prisma.importRun.update({where:{id:run.id},data:{status:"FAILED",errorMessage:message,completedAt:new Date()}}).catch(()=>{});throw error;}
}

main().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>prisma.$disconnect());
