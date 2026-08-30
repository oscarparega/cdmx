import { activeImport, apiError } from "@/lib/api-params";
import { prisma } from "@/lib/prisma";

type AccountSummaryRow = {
  apartment_count: number;
  parking_count: number;
  commerce_count: number;
  office_count: number;
  house_count: number;
  property_count: number;
  building_count: number;
  other_count: number;
  median_apartment_area: number | null;
};

export async function GET(_:Request,{params}:{params:Promise<{fid:string}>}){
  try {
    const runId=await activeImport();
    const {fid}=await params;
    const parcel=await prisma.parcel.findFirst({
      where:{importRunId:runId,fid},
      select:{
        fid:true,baseAddress:true,representativeAddress:true,postalCode:true,borough:true,accountCount:true,
        medianLandArea:true,totalLandArea:true,medianConstructionArea:true,totalConstructionArea:true,buildingConstructionArea:true,unitConstructionAreaSum:true,constructionAreaDifference:true,
        medianConstructionYear:true,medianLandUnitValue:true,colony:{select:{canonicalName:true}},zoningSummary:true,
        accounts:{take:50,orderBy:{originalAddress:"asc"},select:{fid2:true,originalAddress:true,unitType:true,unitNumber:true,landArea:true,constructionArea:true,constructionYear:true,landUnitValue:true,landValue:true,landValueCode:true,subsidy:true}},
        zoningRecords:{orderBy:{permittedFloors:"desc"},select:{rowHash:true,sourceCadastralCode:true,street:true,externalNumber:true,rawLandUse:true,landUseCategory:true,residentialCompatible:true,densityRule:true,permittedFloors:true,height:true,freeAreaPercent:true,minimumDwellingArea:true,parcelSurface:true,officialUrl:true,matchStatus:true}},
      },
    });
    if(!parcel)return Response.json({error:"Parcel not found"},{status:404});
    const [geometry,accountRows]=await Promise.all([
      prisma.$queryRawUnsafe<{geometry:unknown}[]>(`SELECT ST_AsGeoJSON(geometry)::json geometry FROM parcels WHERE import_run_id=$1::uuid AND fid=$2 LIMIT 1`,runId,fid),
      prisma.$queryRawUnsafe<AccountSummaryRow[]>(`SELECT count(*) FILTER (WHERE a.unit_type='APARTMENT')::int apartment_count,count(*) FILTER (WHERE a.unit_type='PARKING')::int parking_count,count(*) FILTER (WHERE a.unit_type='COMMERCE')::int commerce_count,count(*) FILTER (WHERE a.unit_type='OFFICE')::int office_count,count(*) FILTER (WHERE a.unit_type='HOUSE')::int house_count,count(*) FILTER (WHERE a.unit_type='PROPERTY')::int property_count,count(*) FILTER (WHERE a.unit_type='BUILDING')::int building_count,count(*) FILTER (WHERE a.unit_type='OTHER')::int other_count,percentile_cont(.5) WITHIN GROUP (ORDER BY a.construction_area) FILTER (WHERE a.unit_type='APARTMENT' AND a.construction_area IS NOT NULL)::float8 median_apartment_area FROM property_accounts a JOIN parcels p ON p.id=a.parcel_id WHERE p.import_run_id=$1::uuid AND p.fid=$2`,runId,fid),
    ]);
    const accountRow=accountRows[0];
    return Response.json({...parcel,representativeAddress:parcel.baseAddress??parcel.representativeAddress,accountSummary:{apartmentCount:accountRow?.apartment_count??0,parkingCount:accountRow?.parking_count??0,commerceCount:accountRow?.commerce_count??0,officeCount:accountRow?.office_count??0,houseCount:accountRow?.house_count??0,propertyCount:accountRow?.property_count??0,buildingCount:accountRow?.building_count??0,otherCount:accountRow?.other_count??0,medianApartmentArea:accountRow?.median_apartment_area??null},geometry:geometry[0]?.geometry??null});
  } catch(error) {
    return apiError(error);
  }
}
