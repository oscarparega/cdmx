CREATE TYPE property_unit_type_v2 AS ENUM (
  'APARTMENT', 'PARKING', 'OFFICE', 'COMMERCE', 'HOUSE',
  'PROPERTY', 'BUILDING', 'OTHER'
);

ALTER TABLE property_accounts ALTER COLUMN unit_type DROP DEFAULT;
ALTER TABLE property_accounts
  ALTER COLUMN unit_type TYPE property_unit_type_v2
  USING unit_type::text::property_unit_type_v2;
DROP TYPE property_unit_type;
ALTER TYPE property_unit_type_v2 RENAME TO property_unit_type;
ALTER TABLE property_accounts ALTER COLUMN unit_type SET DEFAULT 'OTHER';

ALTER TABLE parcels
  ADD COLUMN building_construction_area double precision,
  ADD COLUMN unit_construction_area_sum double precision,
  ADD COLUMN construction_area_difference double precision;

UPDATE property_accounts
SET unit_type = CASE
  WHEN original_address ~* '[[:space:]]+GLOBAL[[:space:]]*$' THEN 'BUILDING'::property_unit_type
  WHEN original_address ~* '[[:space:]]+(DPTO|DEPTO|DEPARTAMENTO|DEP|DEPA|APTO|APARTAMENTO)[.]?[[:space:],.-]*[^[:space:]]' OR original_address ~* '[[:space:]]+(PH|PENT[[:space:]]+HOUSE)[.]?([[:space:],.-]*[^[:space:]]+)?[[:space:]]*$' THEN 'APARTMENT'::property_unit_type
  WHEN original_address ~* '[[:space:]]+(ESTACIONAMIENTO|ESTAC|EST|CAJON|CJON|PARKING)[.]?[[:space:],.-]*[^[:space:]]' THEN 'PARKING'::property_unit_type
  WHEN original_address ~* '[[:space:]]+(OFICINA|OFIC|OFI|OFNA|DESPACHO|DESP)[.]?[[:space:],.-]*[^[:space:]]' THEN 'OFFICE'::property_unit_type
  WHEN original_address ~* '[[:space:]]+(LOCAL|LOC|COMERCIAL|ACCESORIA)[.]?[[:space:],.-]*[^[:space:]]' THEN 'COMMERCE'::property_unit_type
  WHEN original_address ~* '[[:space:]]+CASA[.]?[[:space:],.-]*[^[:space:]]' THEN 'HOUSE'::property_unit_type
  ELSE 'OTHER'::property_unit_type
END;

UPDATE property_accounts
SET unit_number = CASE
  WHEN unit_type IN ('BUILDING','PROPERTY') THEN NULL
  WHEN original_address ~* '[[:space:]]+PH[.]?[[:space:]]*$' THEN 'PH'
  WHEN unit_type <> 'OTHER' THEN nullif(btrim(regexp_replace(original_address, '^.*[[:space:]]+(DPTO|DEPTO|DEPARTAMENTO|DEP|DEPA|APTO|APARTAMENTO|PH|PENT[[:space:]]+HOUSE|ESTACIONAMIENTO|ESTAC|EST|CAJON|CJON|PARKING|OFICINA|OFIC|OFI|OFNA|DESPACHO|DESP|LOCAL|LOC|COMERCIAL|ACCESORIA|CASA)[.]?[[:space:],.-]*', '', 'i')), '')
  ELSE NULL
END;

WITH parcel_counts AS (
  SELECT parcel_id, count(*) AS account_count
  FROM property_accounts
  GROUP BY parcel_id
)
UPDATE property_accounts a
SET unit_type='PROPERTY', unit_number=NULL
FROM parcel_counts pc
WHERE pc.parcel_id=a.parcel_id AND pc.account_count=1 AND a.unit_type='OTHER';

WITH stats AS (
  SELECT parcel_id,
    count(*) FILTER (WHERE unit_type NOT IN ('OTHER','PROPERTY','BUILDING')) AS recognized_count,
    sum(construction_area) FILTER (WHERE unit_type NOT IN ('OTHER','PROPERTY','BUILDING')) AS recognized_area,
    max(construction_area) FILTER (WHERE unit_type NOT IN ('OTHER','PROPERTY','BUILDING')) AS maximum_unit_area
  FROM property_accounts
  GROUP BY parcel_id
)
UPDATE property_accounts a
SET unit_type='BUILDING', unit_number=NULL
FROM stats s
WHERE a.parcel_id=s.parcel_id
  AND a.unit_type='OTHER'
  AND s.recognized_count>=2
  AND a.construction_area IS NOT NULL
  AND a.construction_area>=s.maximum_unit_area
  AND a.construction_area>=.5*s.recognized_area;

WITH normalized AS (
  SELECT parcel_id,CASE WHEN unit_type IN ('PROPERTY','BUILDING') THEN 0 ELSE 1 END AS priority,
    CASE
      WHEN unit_type IN ('PROPERTY','BUILDING') THEN btrim(regexp_replace(original_address, '[[:space:]]+GLOBAL[[:space:]]*$', '', 'i'))
      WHEN unit_type <> 'OTHER' THEN btrim(regexp_replace(original_address, '[[:space:]]+(DPTO|DEPTO|DEPARTAMENTO|DEP|DEPA|APTO|APARTAMENTO|PH|PENT[[:space:]]+HOUSE|ESTACIONAMIENTO|ESTAC|EST|CAJON|CJON|PARKING|OFICINA|OFIC|OFI|OFNA|DESPACHO|DESP|LOCAL|LOC|COMERCIAL|ACCESORIA|CASA)[.]?[[:space:],.-]*.*$', '', 'i'))
      ELSE btrim(regexp_replace(original_address, '[[:space:]]+', ' ', 'g'))
    END AS base_address
  FROM property_accounts
), candidates AS (
  SELECT parcel_id,base_address,min(priority) AS priority,count(*) AS frequency
  FROM normalized
  WHERE base_address<>''
  GROUP BY parcel_id,base_address
), ranked AS (
  SELECT parcel_id,base_address,row_number() OVER(PARTITION BY parcel_id ORDER BY priority,frequency DESC,length(base_address),base_address) AS position
  FROM candidates
)
UPDATE parcels p SET base_address=r.base_address
FROM ranked r
WHERE r.parcel_id=p.id AND r.position=1;

WITH areas AS (
  SELECT parcel_id,
    sum(construction_area) FILTER (WHERE unit_type IN ('PROPERTY','BUILDING')) AS building_area,
    sum(construction_area) FILTER (WHERE unit_type NOT IN ('PROPERTY','BUILDING')) AS unit_area
  FROM property_accounts
  GROUP BY parcel_id
)
UPDATE parcels p
SET building_construction_area=a.building_area,
    unit_construction_area_sum=a.unit_area,
    construction_area_difference=CASE WHEN a.building_area IS NOT NULL AND a.unit_area IS NOT NULL THEN a.building_area-a.unit_area ELSE NULL END
FROM areas a
WHERE a.parcel_id=p.id;

DELETE FROM parcel_zoning_summaries;
INSERT INTO parcel_zoning_summaries (
  parcel_id,rule_count,residential_compatible,minimum_floors,maximum_floors,
  minimum_free_area_percent,maximum_free_area_percent,minimum_planning_envelope,
  maximum_planning_envelope,minimum_potential_score,maximum_potential_score
)
WITH rules AS (
  SELECT z.import_run_id,z.parcel_id,p.colony_id,
    count(*) OVER(PARTITION BY z.parcel_id)::int rule_count,
    bool_or(z.residential_compatible) OVER(PARTITION BY z.parcel_id) residential_compatible,
    min(z.permitted_floors) OVER(PARTITION BY z.parcel_id) min_floors,
    max(z.permitted_floors) OVER(PARTITION BY z.parcel_id) max_floors,
    min(z.free_area_percent) OVER(PARTITION BY z.parcel_id) min_free,
    max(z.free_area_percent) OVER(PARTITION BY z.parcel_id) max_free,
    z.parcel_surface*z.permitted_floors*(1-z.free_area_percent/100.0) envelope,
    CASE WHEN z.permitted_floors IS NULL OR z.free_area_percent IS NULL OR z.parcel_surface IS NULL THEN NULL
      ELSE .6*GREATEST(0,(z.parcel_surface*z.permitted_floors*(1-z.free_area_percent/100.0)-COALESCE(p.building_construction_area,p.unit_construction_area_sum,p.total_construction_area,0))/NULLIF(z.parcel_surface*z.permitted_floors*(1-z.free_area_percent/100.0),0))
        +.4*LEAST(z.permitted_floors*(1-z.free_area_percent/100.0)/10.0,1)
    END indicator
  FROM zoning_records z JOIN parcels p ON p.id=z.parcel_id
), ranked_rules AS (
  SELECT *,CASE WHEN indicator IS NULL THEN NULL ELSE 100*percent_rank() OVER(PARTITION BY import_run_id,colony_id ORDER BY indicator) END score
  FROM rules
), aggregated AS (
  SELECT parcel_id,max(rule_count) rule_count,bool_or(residential_compatible) residential_compatible,
    min(min_floors) min_floors,max(max_floors) max_floors,min(min_free) min_free,max(max_free) max_free,
    min(envelope) min_envelope,max(envelope) max_envelope,min(score) min_score,max(score) max_score
  FROM ranked_rules GROUP BY parcel_id
)
SELECT parcel_id,rule_count,residential_compatible,min_floors,max_floors,min_free,max_free,min_envelope,max_envelope,min_score,max_score
FROM aggregated;
