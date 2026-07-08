-- =============================================================================
-- MIGRATION 002 — ROW LEVEL SECURITY (isolation multi-tenant, défense en profondeur)
--
-- Objectif : rendre IMPOSSIBLE qu'une agence voie les données d'une autre, même
-- si une requête applicative oublie le filtre `agency_id`. PostgreSQL filtre les
-- lignes lui-même, à la source. C'est un filet de sécurité EN PLUS du filtrage
-- applicatif, pas à la place.
--
-- Principe :
--   - Le widget / l'API se connectent avec le rôle `app_tenant` (non privilégié),
--     soumis au RLS.
--   - Avant chaque requête tenant, l'app fixe l'agence courante :
--       SELECT set_config('app.current_agency_id', '<uuid>', true);
--   - Les policies ne laissent passer que les lignes de cette agence.
--   - Si l'agence courante n'est pas fixée → current_agency_id() = NULL → AUCUNE
--     ligne visible (fail-closed : on préfère ne rien voir que tout voir).
--   - Le propriétaire du schéma / le superuser (migrations, outillage opérateur,
--     lookup api_key → agency) NE sont PAS soumis au RLS : ils gardent l'accès
--     complet pour l'admin.
-- =============================================================================

-- ─────────────────────────────────────────────────────────────────
-- Rôle applicatif non privilégié (le seul soumis au RLS)
-- ─────────────────────────────────────────────────────────────────
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_tenant') THEN
    CREATE ROLE app_tenant NOLOGIN;
  END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO app_tenant;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app_tenant;
-- Les tables créées par de futures migrations héritent automatiquement des droits.
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app_tenant;

-- ─────────────────────────────────────────────────────────────────
-- Agence courante de la session (NULL si non fixée → fail-closed)
-- ─────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION current_agency_id() RETURNS UUID AS $$
  SELECT NULLIF(current_setting('app.current_agency_id', true), '')::uuid;
$$ LANGUAGE sql STABLE;

-- ─────────────────────────────────────────────────────────────────
-- Policies par table tenant.
-- USING     = lignes visibles en lecture (SELECT/UPDATE/DELETE).
-- WITH CHECK = lignes autorisées en écriture (INSERT/UPDATE) → empêche
--              d'écrire dans une autre agence que la sienne.
-- ─────────────────────────────────────────────────────────────────

-- agencies : une agence ne voit que sa propre fiche (id = agence courante).
ALTER TABLE agencies ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON agencies
  USING (id = current_agency_id())
  WITH CHECK (id = current_agency_id());

-- Tables portant directement agency_id.
ALTER TABLE ingestion_sources ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON ingestion_sources
  USING (agency_id = current_agency_id())
  WITH CHECK (agency_id = current_agency_id());

ALTER TABLE properties ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON properties
  USING (agency_id = current_agency_id())
  WITH CHECK (agency_id = current_agency_id());

ALTER TABLE ingestion_logs ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON ingestion_logs
  USING (agency_id = current_agency_id())
  WITH CHECK (agency_id = current_agency_id());

ALTER TABLE conversations ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON conversations
  USING (agency_id = current_agency_id())
  WITH CHECK (agency_id = current_agency_id());

-- property_price_history n'a pas d'agency_id : on rattache l'appartenance via
-- le bien parent. L'historique d'un bien suit donc l'isolation de ce bien.
ALTER TABLE property_price_history ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON property_price_history
  USING (
    EXISTS (
      SELECT 1 FROM properties p
      WHERE p.id = property_price_history.property_id
        AND p.agency_id = current_agency_id()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM properties p
      WHERE p.id = property_price_history.property_id
        AND p.agency_id = current_agency_id()
    )
  );
