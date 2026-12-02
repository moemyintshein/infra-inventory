-- Repair asset-backed records whose asset was deleted before deletion cascaded.
--
-- Before the cascade fix, deleting an asset from the asset register left its
-- StorageSystem / NetworkDevice row active. Such a row was hidden from its list
-- (because the asset was gone) but still occupied the partial unique index on
-- the name, which made re-adding the same storage system fail with a conflict.
--
-- Soft-deleting these rows completes the removal the operator already intended:
-- the records disappear from lists, dashboards and reports, and the name
-- becomes available again.

UPDATE "storage_systems" AS s
SET "deleted_at" = COALESCE(a."deleted_at", now())
FROM "assets" AS a
WHERE a."id" = s."asset_id"
  AND a."deleted_at" IS NOT NULL
  AND s."deleted_at" IS NULL;

UPDATE "network_devices" AS n
SET "deleted_at" = COALESCE(a."deleted_at", now())
FROM "assets" AS a
WHERE a."id" = n."asset_id"
  AND a."deleted_at" IS NOT NULL
  AND n."deleted_at" IS NULL;
