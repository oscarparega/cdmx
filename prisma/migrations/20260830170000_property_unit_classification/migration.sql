CREATE TYPE property_unit_type AS ENUM ('APARTMENT', 'PARKING', 'OTHER');

ALTER TABLE parcels ADD COLUMN base_address text;
ALTER TABLE property_accounts
  ADD COLUMN unit_type property_unit_type NOT NULL DEFAULT 'OTHER',
  ADD COLUMN unit_number text;

UPDATE property_accounts
SET
  unit_type = CASE
    WHEN original_address ~* '\s+(DEPTO|DEPARTAMENTO|DPTO)\s+\S.+$' THEN 'APARTMENT'::property_unit_type
    WHEN original_address ~* '\s+(ESTAC|ESTACIONAMIENTO|CAJON)\s+\S.+$' THEN 'PARKING'::property_unit_type
    ELSE 'OTHER'::property_unit_type
  END,
  unit_number = CASE
    WHEN original_address ~* '\s+(DEPTO|DEPARTAMENTO|DPTO|ESTAC|ESTACIONAMIENTO|CAJON|LOCAL|BODEGA|CASA|INT|INTERIOR|PH|OFICINA|ACCESORIA)\s+\S.+$'
      THEN btrim(regexp_replace(original_address, '^.*\s+(DEPTO|DEPARTAMENTO|DPTO|ESTAC|ESTACIONAMIENTO|CAJON|LOCAL|BODEGA|CASA|INT|INTERIOR|PH|OFICINA|ACCESORIA)\s+', '', 'i'))
    ELSE NULL
  END;

WITH normalized AS (
  SELECT
    parcel_id,
    CASE
      WHEN original_address ~* '\s+(DEPTO|DEPARTAMENTO|DPTO|ESTAC|ESTACIONAMIENTO|CAJON|LOCAL|BODEGA|CASA|INT|INTERIOR|PH|OFICINA|ACCESORIA)\s+\S.+$'
        THEN btrim(regexp_replace(original_address, '\s+(DEPTO|DEPARTAMENTO|DPTO|ESTAC|ESTACIONAMIENTO|CAJON|LOCAL|BODEGA|CASA|INT|INTERIOR|PH|OFICINA|ACCESORIA)\s+\S.+$', '', 'i'))
      ELSE btrim(regexp_replace(original_address, '\s+', ' ', 'g'))
    END AS base_address
  FROM property_accounts
), candidates AS (
  SELECT parcel_id, base_address, count(*) AS frequency
  FROM normalized
  WHERE base_address <> ''
  GROUP BY parcel_id, base_address
), ranked AS (
  SELECT parcel_id, base_address,
    row_number() OVER (PARTITION BY parcel_id ORDER BY frequency DESC, length(base_address), base_address) AS position
  FROM candidates
)
UPDATE parcels p
SET base_address = r.base_address
FROM ranked r
WHERE r.parcel_id = p.id AND r.position = 1;

CREATE INDEX property_accounts_unit_type_idx ON property_accounts(parcel_id, unit_type);
CREATE INDEX parcels_base_address_idx ON parcels(base_address);
