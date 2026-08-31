DROP TABLE IF EXISTS parcel_zoning_summaries CASCADE;
DROP TABLE IF EXISTS zoning_records CASCADE;
DROP TABLE IF EXISTS property_accounts CASCADE;
DROP TABLE IF EXISTS parcels CASCADE;
DROP TABLE IF EXISTS colonies CASCADE;
DROP TYPE IF EXISTS "LandUseCategory";
DROP TYPE IF EXISTS "MatchStatus";
DROP TYPE IF EXISTS property_unit_type;

ALTER TABLE import_runs
  DROP COLUMN IF EXISTS parcel_count,
  DROP COLUMN IF EXISTS account_count,
  DROP COLUMN IF EXISTS zoning_count,
  DROP COLUMN IF EXISTS matched_count,
  DROP COLUMN IF EXISTS unmatched_count,
  DROP COLUMN IF EXISTS covered_parcels;

CREATE TABLE zone_records (
  id uuid PRIMARY KEY,
  import_run_id uuid NOT NULL REFERENCES import_runs(id) ON DELETE CASCADE,
  fid text NOT NULL,
  alcaldia text,
  calle text,
  no_externo text,
  colonia text,
  codigo_pos text,
  superficie numeric(12,2),
  uso_descri text,
  densidad_d text,
  niveles integer,
  altura numeric(12,2),
  area_libre integer,
  minimo_viv integer,
  liga_ciuda text,
  longitud numeric(18,15),
  latitud numeric(18,15),
  geometry geometry(MultiPolygon,4326),
  centroid geometry(Point,4326),
  CONSTRAINT zone_records_import_run_id_fid_key UNIQUE(import_run_id,fid)
);

CREATE INDEX zone_records_import_run_id_colonia_idx ON zone_records(import_run_id,colonia);
CREATE INDEX zone_records_import_run_id_uso_descri_idx ON zone_records(import_run_id,uso_descri);
CREATE INDEX zone_records_import_run_id_superficie_idx ON zone_records(import_run_id,superficie);
CREATE INDEX zone_records_geometry_gist_idx ON zone_records USING gist(geometry);
CREATE INDEX zone_records_centroid_gist_idx ON zone_records USING gist(centroid);

CREATE TABLE cadastral_records (
  id uuid PRIMARY KEY,
  import_run_id uuid NOT NULL REFERENCES import_runs(id) ON DELETE CASCADE,
  zone_record_id uuid NOT NULL REFERENCES zone_records(id) ON DELETE CASCADE,
  fid text NOT NULL,
  fid_2 text NOT NULL,
  calle_numero text,
  codigo_postal text,
  colonia text,
  alcaldia text,
  sup_terreno numeric(16,10),
  sup_construccion numeric(12,2),
  anio_construccion integer,
  instal_esp integer,
  valor_unitario_suelo numeric(12,2),
  valor_suelo numeric(24,12),
  cve_vus text,
  subsidio numeric(48,36),
  CONSTRAINT cadastral_records_import_run_id_fid_2_key UNIQUE(import_run_id,fid_2)
);

CREATE INDEX cadastral_records_zone_record_id_idx ON cadastral_records(zone_record_id);
CREATE INDEX cadastral_records_import_run_id_fid_idx ON cadastral_records(import_run_id,fid);

CREATE TABLE additional_zoning_records (
  id uuid PRIMARY KEY,
  import_run_id uuid NOT NULL REFERENCES import_runs(id) ON DELETE CASCADE,
  zone_record_id uuid REFERENCES zone_records(id) ON DELETE CASCADE,
  alcaldia text,
  calle text,
  no_externo text,
  colonia text,
  codigo_pos text,
  superficie numeric(12,2),
  uso_descri text,
  densidad_d text,
  niveles integer,
  altura numeric(12,2),
  area_libre integer,
  minimo_viv integer,
  liga_ciuda text,
  longitud numeric(18,15),
  latitud numeric(18,15),
  point geometry(Point,4326)
);

CREATE INDEX additional_zoning_records_zone_record_id_idx ON additional_zoning_records(zone_record_id);
CREATE INDEX additional_zoning_records_import_run_id_colonia_idx ON additional_zoning_records(import_run_id,colonia);
CREATE INDEX additional_zoning_records_import_run_id_uso_descri_idx ON additional_zoning_records(import_run_id,uso_descri);
CREATE INDEX additional_zoning_records_point_gist_idx ON additional_zoning_records USING gist(point);
