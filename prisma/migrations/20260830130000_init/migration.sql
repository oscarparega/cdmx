CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS unaccent;

CREATE TYPE "ImportStatus" AS ENUM ('PENDING','ACTIVE','FAILED');
CREATE TYPE "SourceType" AS ENUM ('CATASTRO','ZONING');
CREATE TYPE "MatchStatus" AS ENUM ('MATCHED','UNMATCHED');
CREATE TYPE "LandUseCategory" AS ENUM ('RESIDENTIAL','RESIDENTIAL_COMMERCE_SERVICES','RESIDENTIAL_MIXED','RESIDENTIAL_OFFICES','EQUIPMENT_PUBLIC_SERVICES','OPEN_SPACE','OTHER','UNZONED');

CREATE TABLE import_runs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), status "ImportStatus" NOT NULL DEFAULT 'PENDING', active boolean NOT NULL DEFAULT false, "catastroYear" integer, started_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz, parcel_count integer NOT NULL DEFAULT 0, account_count integer NOT NULL DEFAULT 0, zoning_count integer NOT NULL DEFAULT 0, matched_count integer NOT NULL DEFAULT 0, unmatched_count integer NOT NULL DEFAULT 0, covered_parcels integer NOT NULL DEFAULT 0, validation_report jsonb, error_message text);
CREATE TABLE dataset_sources (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), import_run_id uuid NOT NULL REFERENCES import_runs(id) ON DELETE CASCADE, source_type "SourceType" NOT NULL, source_name text NOT NULL, source_url text, source_year integer, published_at timestamptz, files jsonb NOT NULL, checksums jsonb NOT NULL, record_count integer NOT NULL, imported_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE colonies (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), import_run_id uuid NOT NULL REFERENCES import_runs(id) ON DELETE CASCADE, canonical_name text NOT NULL, slug text NOT NULL, borough text NOT NULL, UNIQUE(import_run_id, canonical_name));
CREATE TABLE parcels (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), import_run_id uuid NOT NULL REFERENCES import_runs(id) ON DELETE CASCADE, colony_id uuid REFERENCES colonies(id) ON DELETE SET NULL, fid text NOT NULL, borough text NOT NULL, postal_code text, representative_address text, account_count integer NOT NULL, median_land_area double precision, total_land_area double precision, median_construction_area double precision, total_construction_area double precision, median_construction_year integer, median_land_unit_value numeric(16,2), geometry geometry(MultiPolygon,4326), centroid geometry(Point,4326), UNIQUE(import_run_id,fid));
CREATE TABLE property_accounts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), import_run_id uuid NOT NULL REFERENCES import_runs(id) ON DELETE CASCADE, parcel_id uuid NOT NULL REFERENCES parcels(id) ON DELETE CASCADE, fid_2 text NOT NULL, original_address text NOT NULL, postal_code text, original_colony text NOT NULL, borough text NOT NULL, land_area double precision, construction_area double precision, construction_year integer, special_installations boolean, land_unit_value numeric(16,2), land_value numeric(18,4), land_value_code text, subsidy numeric(18,4), UNIQUE(import_run_id,fid_2));
CREATE TABLE zoning_records (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), import_run_id uuid NOT NULL REFERENCES import_runs(id) ON DELETE CASCADE, parcel_id uuid REFERENCES parcels(id) ON DELETE SET NULL, colony_id uuid REFERENCES colonies(id) ON DELETE SET NULL, row_hash text NOT NULL, source_cadastral_code text, street text, external_number text, original_colony text NOT NULL, borough text NOT NULL, postal_code text, parcel_surface double precision, raw_land_use text NOT NULL, land_use_category "LandUseCategory" NOT NULL, residential_compatible boolean NOT NULL, density_rule text, permitted_floors integer, height double precision, free_area_percent double precision, minimum_dwelling_area double precision, official_url text, match_status "MatchStatus" NOT NULL DEFAULT 'UNMATCHED', point geometry(Point,4326), UNIQUE(import_run_id,row_hash));
CREATE TABLE parcel_zoning_summaries (parcel_id uuid PRIMARY KEY REFERENCES parcels(id) ON DELETE CASCADE, rule_count integer NOT NULL, residential_compatible boolean NOT NULL, minimum_floors integer, maximum_floors integer, minimum_free_area_percent double precision, maximum_free_area_percent double precision, minimum_planning_envelope double precision, maximum_planning_envelope double precision, minimum_potential_score double precision, maximum_potential_score double precision);

CREATE INDEX import_runs_active_status_idx ON import_runs(active,status);
CREATE INDEX dataset_sources_import_type_idx ON dataset_sources(import_run_id,source_type);
CREATE INDEX colonies_slug_idx ON colonies(import_run_id,slug);
CREATE INDEX parcels_import_colony_idx ON parcels(import_run_id,colony_id);
CREATE INDEX parcels_postal_idx ON parcels(postal_code);
CREATE INDEX parcels_geometry_gist ON parcels USING GIST(geometry);
CREATE INDEX parcels_centroid_gist ON parcels USING GIST(centroid);
CREATE INDEX accounts_parcel_idx ON property_accounts(parcel_id);
CREATE INDEX accounts_postal_idx ON property_accounts(postal_code);
CREATE INDEX accounts_year_idx ON property_accounts(construction_year);
CREATE INDEX zoning_match_idx ON zoning_records(import_run_id,match_status);
CREATE INDEX zoning_parcel_idx ON zoning_records(parcel_id);
CREATE INDEX zoning_land_use_idx ON zoning_records(land_use_category);
CREATE INDEX zoning_residential_idx ON zoning_records(residential_compatible);
CREATE INDEX zoning_point_gist ON zoning_records USING GIST(point);
