-- =============================================================================
-- MIGRATION 004 — Synchronisation automatique de la colonne géographique
--
-- La table a deux représentations de la position : location_lat/location_lng
-- (lecture rapide, ce que fournit l'adaptateur) et location GEOGRAPHY (pour les
-- requêtes géo PostGIS). Ce trigger dérive automatiquement `location` depuis
-- lat/lng — comme trg_price_per_sqm dérive price_per_sqm. Le repository n'écrit
-- donc que lat/lng ; il n'a jamais à manipuler d'expression PostGIS.
-- =============================================================================

CREATE OR REPLACE FUNCTION sync_location_from_latlng()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.location_lat IS NOT NULL AND NEW.location_lng IS NOT NULL THEN
    -- ST_MakePoint attend (longitude, latitude) — l'ordre est important.
    NEW.location := ST_SetSRID(ST_MakePoint(NEW.location_lng, NEW.location_lat), 4326)::geography;
  ELSE
    NEW.location := NULL;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_sync_location
  BEFORE INSERT OR UPDATE OF location_lat, location_lng ON properties
  FOR EACH ROW EXECUTE FUNCTION sync_location_from_latlng();
