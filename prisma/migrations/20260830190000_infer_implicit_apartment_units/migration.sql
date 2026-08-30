WITH raw_candidates AS (
  SELECT id,parcel_id,
    btrim(regexp_replace(original_address, '[[:space:]]+(PB[[:space:]]*[- ][[:space:]]*[0-9]{2,3}|[0-9]{3})[[:space:]]*$', '', 'i')) AS base_address,
    upper(regexp_replace(substring(original_address FROM '(PB[[:space:]]*[- ][[:space:]]*[0-9]{2,3}|[0-9]{3})[[:space:]]*$'), '[[:space:]]', '', 'g')) AS inferred_unit
  FROM property_accounts
  WHERE unit_type='OTHER'
    AND original_address ~* '[[:space:]]+(PB[[:space:]]*[- ][[:space:]]*[0-9]{2,3}|[0-9]{3})[[:space:]]*$'
), candidates AS (
  SELECT *,upper(regexp_replace(regexp_replace(base_address, '(^|[[:space:]])N[.]?[[:space:]]+', '\1', 'gi'), '[^A-Z0-9]', '', 'g')) AS base_key
  FROM raw_candidates
), repeated AS (
  SELECT c.parcel_id,c.base_key
  FROM candidates c
  WHERE EXISTS (
    SELECT 1 FROM property_accounts reference
    WHERE reference.parcel_id=c.parcel_id AND reference.id<>c.id
      AND upper(regexp_replace(regexp_replace(reference.original_address, '(^|[[:space:]])N[.]?[[:space:]]+', '\1', 'gi'), '[^A-Z0-9]', '', 'g'))=c.base_key
  )
  GROUP BY c.parcel_id,c.base_key
  HAVING count(*)>=2
)
UPDATE property_accounts a
SET unit_type='APARTMENT',unit_number=c.inferred_unit
FROM candidates c JOIN repeated r ON r.parcel_id=c.parcel_id AND r.base_key=c.base_key
WHERE a.id=c.id;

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
