DROP INDEX IF EXISTS parcels_representative_address_idx;

ALTER TABLE parcels DROP COLUMN representative_address;
