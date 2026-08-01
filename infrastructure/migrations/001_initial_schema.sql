-- =============================================================================
-- SCHÉMA POSTGRESQL — MOTEUR DE RECHERCHE IA IMMOBILIER
-- Version: 1.0.0
-- Description: Schéma normalisé multi-source, évolutif et scalable
-- =============================================================================

-- Extensions requises
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "postgis";        -- géolocalisation avancée
CREATE EXTENSION IF NOT EXISTS "pg_trgm";        -- full-text trigram search
CREATE EXTENSION IF NOT EXISTS "unaccent";       -- recherche sans accents

-- =============================================================================
-- 1. AGENCES (tenants)
-- =============================================================================

CREATE TABLE agencies (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name            TEXT NOT NULL,
  slug            TEXT NOT NULL UNIQUE,          -- ex: "agence-dupont-bordeaux"
  api_key         TEXT NOT NULL UNIQUE,          -- token widget embarqué
  api_key_hash    TEXT NOT NULL,                 -- version hashée pour vérif rapide
  plan            TEXT NOT NULL DEFAULT 'starter' CHECK (plan IN ('starter','pro','enterprise')),
  
  -- Config widget
  widget_config   JSONB NOT NULL DEFAULT '{}',   -- couleurs, logo, position, langue
  
  -- Limites usage
  max_properties  INTEGER NOT NULL DEFAULT 500,
  max_req_per_day INTEGER NOT NULL DEFAULT 1000,
  
  -- Contact
  contact_email   TEXT,
  contact_phone   TEXT,
  website_url     TEXT,
  
  -- Localisation agence
  city            TEXT,
  country_code    CHAR(2) NOT NULL DEFAULT 'FR',
  
  is_active       BOOLEAN NOT NULL DEFAULT true,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- =============================================================================
-- 2. SOURCES D'INGESTION
-- Description: Chaque agence peut avoir plusieurs sources de biens
-- =============================================================================

CREATE TABLE ingestion_sources (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  agency_id       UUID NOT NULL REFERENCES agencies(id) ON DELETE CASCADE,
  
  -- Identification de la source
  name            TEXT NOT NULL,                 -- ex: "Export SeLoger", "API proprio", "Scraping site"
  source_type     TEXT NOT NULL CHECK (source_type IN (
                    'wordpress_api',             -- API REST WordPress (source prioritaire V1)
                    'seloger_xml',               -- flux XML SeLoger standard
                    'logic_immo_xml',            -- flux XML Logic Immo
                    'apimo_api',                 -- API REST Apimo
                    'hektor_xml',                -- Hektor / Periimmo
                    'ubiflow_xml',               -- Ubiflow
                    'proprio_api',               -- API REST propriétaire agence
                    'proprio_json',              -- JSON custom agence
                    'proprio_csv',               -- CSV custom agence
                    'webhook',                   -- push webhook agence
                    'manual',                    -- saisie manuelle backoffice
                    'scraping'                   -- scraping web (usage interne)
                  )),
  
  -- Config de la source (credentials, endpoints, mapping custom...)
  config          JSONB NOT NULL DEFAULT '{}',
  -- Exemple config pour apimo_api:
  -- { "api_url": "...", "api_key": "...", "agency_ref": "..." }
  -- Exemple config pour seloger_xml:
  -- { "feed_url": "...", "encoding": "UTF-8" }
  -- Exemple config pour webhook:
  -- { "secret": "...", "signature_header": "X-Hub-Signature" }
  
  -- Mapping custom des champs (si la source a des noms non standard)
  field_mapping   JSONB NOT NULL DEFAULT '{}',
  -- Exemple: { "surface_habitable": "area", "nb_pieces": "rooms_count" }
  
  -- Sync
  sync_frequency  TEXT NOT NULL DEFAULT 'daily' CHECK (sync_frequency IN ('realtime','hourly','daily','weekly','manual')),
  last_sync_at    TIMESTAMPTZ,
  last_sync_status TEXT CHECK (last_sync_status IN ('success','partial','error')),
  last_sync_error TEXT,
  last_sync_count INTEGER,                       -- nb biens traités lors du dernier sync
  
  is_active       BOOLEAN NOT NULL DEFAULT true,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  
  UNIQUE(agency_id, name)
);

-- =============================================================================
-- 3. BIENS IMMOBILIERS — TABLE PRINCIPALE
-- Description: Schéma normalisé, source-agnostique
-- =============================================================================

CREATE TABLE properties (
  -- -------------------------------------------------------------------------
  -- Identifiants
  -- -------------------------------------------------------------------------
  id                    UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  agency_id             UUID NOT NULL REFERENCES agencies(id) ON DELETE CASCADE,
  source_id             UUID NOT NULL REFERENCES ingestion_sources(id),
  
  -- Référence dans la source d'origine (pour déduplication et MAJ)
  external_id           TEXT NOT NULL,           -- id du bien chez SeLoger, Apimo, etc.
  external_url          TEXT,                    -- URL du bien sur la source d'origine
  
  -- Contrôle des versions
  source_hash           TEXT NOT NULL,           -- hash MD5 du payload source brut (détection MAJ)
  raw_payload           JSONB,                   -- payload brut original (pour debug/replay)
  
  -- -------------------------------------------------------------------------
  -- Classification
  -- -------------------------------------------------------------------------
  property_type         TEXT NOT NULL CHECK (property_type IN (
                          'house',               -- maison
                          'apartment',           -- appartement
                          'land',                -- terrain
                          'commercial',          -- local commercial
                          'office',              -- bureau
                          'garage',              -- garage / parking
                          'building',            -- immeuble de rapport
                          'farm',                -- corps de ferme / propriété
                          'other'
                        )),
  transaction_type      TEXT NOT NULL CHECK (transaction_type IN (
                          'sale',                -- vente
                          'rental',              -- location
                          'rental_season',       -- location saisonnière
                          'viager'               -- viager
                        )),
  
  -- -------------------------------------------------------------------------
  -- Prix
  -- -------------------------------------------------------------------------
  price                 NUMERIC(12,2),           -- prix de vente ou loyer mensuel
  price_currency        CHAR(3) NOT NULL DEFAULT 'EUR',
  price_is_negociable   BOOLEAN DEFAULT false,
  price_includes_fees   BOOLEAN DEFAULT true,    -- honoraires inclus ?
  agency_fees_pct       NUMERIC(5,2),            -- % honoraires agence
  agency_fees_amount    NUMERIC(10,2),           -- montant honoraires si fixe
  
  -- Location spécifique
  charges_monthly       NUMERIC(8,2),            -- charges mensuelles
  deposit_amount        NUMERIC(10,2),           -- dépôt de garantie
  
  -- Viager spécifique
  viager_bouquet        NUMERIC(12,2),           -- bouquet
  viager_rente          NUMERIC(8,2),            -- rente mensuelle
  
  price_per_sqm         NUMERIC(8,2),            -- calculé automatiquement
  
  -- -------------------------------------------------------------------------
  -- Surfaces & volumes
  -- -------------------------------------------------------------------------
  area_living           NUMERIC(7,2),            -- surface habitable (m²)
  area_total            NUMERIC(7,2),            -- surface totale (terrain inclus)
  area_land             NUMERIC(9,2),            -- surface terrain (m²)
  area_garden           NUMERIC(8,2),            -- surface jardin (m²)
  area_terrace          NUMERIC(7,2),            -- surface terrasse (m²)
  area_balcony          NUMERIC(6,2),            -- surface balcon (m²)
  area_cellar           NUMERIC(6,2),            -- surface cave (m²)
  area_garage           NUMERIC(6,2),            -- surface garage (m²)
  area_carrez           NUMERIC(7,2),            -- surface loi Carrez (appartements)
  volume_habitable      NUMERIC(7,2),            -- volume habitable (m³, pour chalets)
  
  -- -------------------------------------------------------------------------
  -- Pièces & configuration
  -- -------------------------------------------------------------------------
  rooms_total           SMALLINT,                -- nombre total de pièces
  rooms_bedrooms        SMALLINT,                -- chambres
  rooms_bathrooms       SMALLINT,                -- salles de bain
  rooms_shower          SMALLINT,                -- salles d'eau
  rooms_toilets         SMALLINT,                -- WC séparés
  rooms_living          SMALLINT,                -- salons / séjours
  rooms_kitchen         SMALLINT,                -- cuisines
  rooms_office          SMALLINT,                -- bureaux
  floor_number          SMALLINT,                -- étage du bien (0 = RDC)
  floor_total           SMALLINT,                -- nb d'étages de l'immeuble
  
  -- -------------------------------------------------------------------------
  -- Localisation
  -- -------------------------------------------------------------------------
  address_raw           TEXT,                    -- adresse complète brute
  address_street        TEXT,                    -- numéro + voie
  address_city          TEXT NOT NULL,           -- requis : un bien sans ville est ingéocalisable.
                                                 -- Pipeline : géocodage (data.gouv) peut la dériver du code postal/coords ;
                                                 -- si toujours introuvable → bien ignoré + warning loggé (jamais d'INSERT vide).
  address_zipcode       TEXT,
  address_department    TEXT,                    -- ex: "33"
  address_region        TEXT,                    -- ex: "Nouvelle-Aquitaine"
  address_country_code  CHAR(2) NOT NULL DEFAULT 'FR',
  
  -- Coordonnées géographiques (PostGIS)
  location              GEOGRAPHY(POINT, 4326),  -- lat/lng pour requêtes géo
  location_lat          NUMERIC(10,7),           -- dupliqué pour lecture rapide
  location_lng          NUMERIC(10,7),
  -- Finesse du géocodage : 'exact' (parcelle), 'street', 'city', 'approximate'.
  -- Détermine la fiabilité des distances calculées à l'enrichissement.
  location_precision    TEXT CHECK (location_precision IN ('exact','street','city','approximate')),
  
  -- Quartier / zone
  neighborhood          TEXT,                    -- quartier
  district              TEXT,                    -- arrondissement / canton
  
  -- -------------------------------------------------------------------------
  -- Caractéristiques physiques
  -- -------------------------------------------------------------------------
  construction_year     SMALLINT,
  renovation_year       SMALLINT,
  condition             TEXT CHECK (condition IN (
                          'new',                 -- neuf / VEFA
                          'excellent',           -- très bon état
                          'good',                -- bon état
                          'fair',                -- à rafraîchir
                          'renovation',          -- à rénover
                          'ruin'                 -- ruine / à reconstruire
                        )),
  orientation           TEXT[],                  -- ['south','east'] orientations
  view                  TEXT[],                  -- ['sea','mountain','garden','city']
  
  -- Équipements booléens (les plus courants)
  has_garden            BOOLEAN DEFAULT false,
  has_terrace           BOOLEAN DEFAULT false,
  has_balcony           BOOLEAN DEFAULT false,
  has_pool              BOOLEAN DEFAULT false,
  has_garage            BOOLEAN DEFAULT false,
  has_parking           BOOLEAN DEFAULT false,
  has_cellar            BOOLEAN DEFAULT false,
  has_elevator          BOOLEAN DEFAULT false,
  has_intercom          BOOLEAN DEFAULT false,
  has_caretaker         BOOLEAN DEFAULT false,
  has_digicode          BOOLEAN DEFAULT false,
  has_alarm             BOOLEAN DEFAULT false,
  has_air_conditioning  BOOLEAN DEFAULT false,
  has_fireplace         BOOLEAN DEFAULT false,
  has_chimney           BOOLEAN DEFAULT false,
  has_veranda           BOOLEAN DEFAULT false,
  has_outbuilding       BOOLEAN DEFAULT false,   -- dépendance
  has_workshop          BOOLEAN DEFAULT false,   -- atelier
  has_horse_facility    BOOLEAN DEFAULT false,   -- box chevaux
  
  -- Animaux & style de vie
  pets_allowed          BOOLEAN,                 -- null = non précisé
  
  -- Cuisine
  kitchen_type          TEXT CHECK (kitchen_type IN ('open','semi_open','closed','american','separate')),
  kitchen_equipped      BOOLEAN DEFAULT false,
  
  -- Chauffage
  heating_type          TEXT CHECK (heating_type IN ('individual','collective')),
  heating_energy        TEXT CHECK (heating_energy IN ('gas','electric','oil','wood','heat_pump','geothermal','solar','pellet','other')),
  heating_mode          TEXT CHECK (heating_mode IN ('central','underfloor','radiator','reversible_ac','other')),
  
  -- Eau chaude
  hot_water_energy      TEXT,                    -- énergie de production de l'eau chaude sanitaire
  
  -- -------------------------------------------------------------------------
  -- Diagnostics énergétiques (France)
  -- -------------------------------------------------------------------------
  dpe_energy_class      CHAR(1) CHECK (dpe_energy_class IN ('A','B','C','D','E','F','G')),
  dpe_energy_value      NUMERIC(6,2),            -- kWh/m²/an
  dpe_ges_class         CHAR(1) CHECK (dpe_ges_class IN ('A','B','C','D','E','F','G')),
  dpe_ges_value         NUMERIC(6,2),            -- kgCO2/m²/an
  dpe_date              DATE,                    -- date de réalisation du diagnostic DPE (validité 10 ans)
  dpe_version           TEXT,                    -- ex: "2021" (DPE nouvelle méthode)
  
  -- Autres diagnostics
  diag_asbestos         TEXT CHECK (diag_asbestos IN ('absent','present','inaccessible','not_required')),
  diag_lead             TEXT CHECK (diag_lead IN ('absent','present','not_required')),
  diag_termites         BOOLEAN,
  diag_electricity      TEXT,
  diag_gas              TEXT,
  diag_noise_zone       TEXT,                    -- zone bruit aérien (notion légale, distincte de noise_level_db mesuré)
  -- NB: inondation et séisme NE sont PAS ici. Source unique de vérité dans la
  -- section "risques enrichis" (risk_flood, risk_seismic) — alimentés par Géorisques/BRGM
  -- depuis les coordonnées GPS, ou par l'adaptateur si la source fournit le diagnostic.
  
  -- -------------------------------------------------------------------------
  -- Données de copropriété
  -- -------------------------------------------------------------------------
  is_coproperty         BOOLEAN DEFAULT false,
  coproperty_lots_total SMALLINT,                -- nb total de lots
  coproperty_charges    NUMERIC(8,2),            -- charges annuelles copropriété
  coproperty_in_procedure BOOLEAN DEFAULT false, -- syndicat en procédure ?
  
  -- -------------------------------------------------------------------------
  -- Charges & taxes
  -- -------------------------------------------------------------------------
  property_tax_annual   NUMERIC(8,2),            -- taxe foncière annuelle
  
  -- -------------------------------------------------------------------------
  -- Données enrichies — Géo (calculées à l'ingestion via APIs tierces)
  -- -------------------------------------------------------------------------
  geo_enriched_at       TIMESTAMPTZ,
  
  -- Distances en mètres (OSM / Overpass)
  dist_school_primary_m    INTEGER,              -- école primaire la plus proche
  dist_school_nursery_m    INTEGER,              -- maternelle
  dist_school_middle_m     INTEGER,              -- collège
  dist_school_high_m       INTEGER,              -- lycée
  dist_supermarket_m       INTEGER,              -- supermarché
  dist_pharmacy_m          INTEGER,              -- pharmacie
  dist_doctor_m            INTEGER,              -- médecin
  dist_park_m              INTEGER,              -- parc / espace vert
  dist_playground_m        INTEGER,              -- aire de jeux
  dist_bakery_m            INTEGER,              -- boulangerie
  dist_restaurant_m        INTEGER,              -- restaurant
  dist_cafe_m              INTEGER,              -- café / bar
  dist_bank_m              INTEGER,              -- banque
  dist_post_office_m       INTEGER,              -- poste
  
  -- Transports
  dist_bus_m               INTEGER,              -- arrêt bus
  dist_tram_m              INTEGER,              -- arrêt tram
  dist_metro_m             INTEGER,              -- station métro
  dist_train_m             INTEGER,              -- gare SNCF
  dist_highway_m           INTEGER,              -- accès autoroute
  dist_airport_m           INTEGER,              -- aéroport
  dist_city_center_m       INTEGER,              -- centre-ville (mairie)
  dist_sea_m               INTEGER,              -- littoral / mer
  dist_mountain_m          INTEGER,              -- première station / massif
  
  -- Données environnementales
  sunshine_hours_year      NUMERIC(6,1),         -- heures d'ensoleillement/an
  walkability_score        NUMERIC(4,1),         -- score 0-100
  noise_level_db           NUMERIC(4,1),         -- niveau sonore moyen dB
  
  -- Risques (GEORISQUES / BRGM)
  risk_flood               BOOLEAN DEFAULT false,
  risk_flood_zone          TEXT,                 -- ex: "Zone A", "Zone B1"
  risk_seismic             SMALLINT,             -- 0-5
  risk_industrial          BOOLEAN DEFAULT false,
  risk_radon               SMALLINT,             -- niveau radon 1-3
  
  -- PLU / Urbanisme
  plu_zone                 TEXT,                 -- ex: "UA", "UB", "N"
  plu_buildable            BOOLEAN,              -- terrain constructible selon le Plan Local d'Urbanisme
  
  -- -------------------------------------------------------------------------
  -- Données enrichies — IA (calculées à l'ingestion via LLM)
  -- -------------------------------------------------------------------------
  ai_enriched_at           TIMESTAMPTZ,
  
  -- Tags lifestyle (pour recherche hybride)
  tags_lifestyle           TEXT[] DEFAULT '{}',
  -- Exemples: ['famille','chien','jardin','télétravail','lumineux','calme',
  --            'proche_école','coup_de_coeur','vue_dégagée','investissement']
  
  -- Profils acheteurs / locataires cibles
  buyer_profiles           TEXT[] DEFAULT '{}',
  -- Exemples: ['young_couple','family','retiree','investor','student','professional']
  
  -- Points forts (texte court pour affichage)
  highlights               TEXT[],              -- max 5 points forts concis
  
  -- Description synthétique optimisée pour embedding (generée par LLM)
  embedding_text           TEXT,               -- texte optimisé pour vectorisation
  
  -- Score de qualité du descriptif source (0-100)
  description_quality_score SMALLINT,
  
  -- Estimation caractéristiques implicites
  ai_estimated_style        TEXT,              -- 'haussmannien','contemporain','provençal',...
  ai_renovation_potential   TEXT CHECK (ai_renovation_potential IN ('low','medium','high')),
  ai_lifestyle_match        JSONB,             -- scores par profil: {"famille": 0.9, "télétravail": 0.7}
  
  -- -------------------------------------------------------------------------
  -- Textes & médias
  -- -------------------------------------------------------------------------
  title                    TEXT,              -- titre de l'annonce
  description              TEXT,              -- description complète originale
  description_lang         CHAR(2) DEFAULT 'fr', -- langue de la description (oriente l'extraction IA et l'embedding)
  
  -- Photos (tableau d'URLs ordonnées)
  photos                   JSONB DEFAULT '[]',
  -- Structure: [{"url": "...", "caption": "...", "is_main": true, "order": 1}]
  
  -- Plans / documents
  floor_plans              JSONB DEFAULT '[]',
  -- Structure: [{"url": "...", "label": "Niveau 1"}]
  
  virtual_tour_url         TEXT,
  video_url                TEXT,
  
  -- -------------------------------------------------------------------------
  -- Disponibilité & statut
  -- -------------------------------------------------------------------------
  status                   TEXT NOT NULL DEFAULT 'active' CHECK (status IN (
                              'active',          -- en ligne, disponible
                              'under_offer',     -- sous compromis / option
                              'sold',            -- vendu / loué
                              'suspended',       -- retiré temporairement
                              'archived'         -- archivé
                            )),
  available_from           DATE,              -- disponible à partir de
  mandate_type             TEXT CHECK (mandate_type IN ('exclusive','simple','co_exclusive')),
  mandate_number           TEXT,              -- numéro de mandat
  
  -- -------------------------------------------------------------------------
  -- Traçabilité
  -- -------------------------------------------------------------------------
  published_at             TIMESTAMPTZ,       -- date de mise en ligne originale
  first_seen_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(), -- première ingestion
  last_seen_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(), -- dernier sync source
  updated_at               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  
  -- -------------------------------------------------------------------------
  -- Contraintes
  -- -------------------------------------------------------------------------
  UNIQUE(source_id, external_id)             -- un bien unique par source
);

-- =============================================================================
-- 4. HISTORIQUE DES PRIX
-- =============================================================================

CREATE TABLE property_price_history (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  property_id   UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  price         NUMERIC(12,2) NOT NULL,
  price_per_sqm NUMERIC(8,2),
  changed_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  source        TEXT                             -- 'sync','manual','correction'
);

-- =============================================================================
-- 5. LOGS D'INGESTION
-- =============================================================================

CREATE TABLE ingestion_logs (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  source_id       UUID NOT NULL REFERENCES ingestion_sources(id) ON DELETE CASCADE,
  agency_id       UUID NOT NULL REFERENCES agencies(id) ON DELETE CASCADE,
  
  started_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at     TIMESTAMPTZ,
  status          TEXT CHECK (status IN ('running','success','partial','error')),
  
  -- Métriques
  total_received  INTEGER DEFAULT 0,             -- nb biens reçus de la source
  total_created   INTEGER DEFAULT 0,             -- nouveaux biens créés
  total_updated   INTEGER DEFAULT 0,             -- biens mis à jour
  total_skipped   INTEGER DEFAULT 0,             -- inchangés (même hash)
  total_archived  INTEGER DEFAULT 0,             -- disparus de la source → archivés
  total_errors    INTEGER DEFAULT 0,             -- erreurs individuelles
  
  -- Détail des erreurs
  errors          JSONB DEFAULT '[]',
  
  -- Coûts
  llm_tokens_used INTEGER DEFAULT 0,
  llm_cost_eur    NUMERIC(8,5) DEFAULT 0,
  
  notes           TEXT
);

-- =============================================================================
-- 6. CONVERSATIONS & SESSIONS (pour l'agent)
-- =============================================================================

CREATE TABLE conversations (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  agency_id       UUID NOT NULL REFERENCES agencies(id) ON DELETE CASCADE,
  session_token   TEXT NOT NULL UNIQUE,          -- token Redis session
  
  -- Contexte utilisateur (anonyme)
  user_fingerprint TEXT,                         -- hash anonymisé navigateur
  user_location   GEOGRAPHY(POINT, 4326),        -- si l'utilisateur partage sa position
  
  -- Résumé des critères extraits (MAJ à chaque tour)
  extracted_criteria JSONB DEFAULT '{}',
  
  -- Métriques
  turns_count     SMALLINT DEFAULT 0,
  properties_shown UUID[] DEFAULT '{}',          -- biens présentés durant la session
  
  -- Conversion
  clicked_property_id UUID REFERENCES properties(id),
  converted_at    TIMESTAMPTZ,                   -- clic sur CTA (appel, email, etc.)
  
  started_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_active_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at        TIMESTAMPTZ,
  
  -- RGPD: durée de vie courte
  expires_at      TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '7 days'
);

-- =============================================================================
-- INDEX — Performance critique
-- =============================================================================

-- Recherches par agence (tenant isolation)
CREATE INDEX idx_properties_agency        ON properties(agency_id);
CREATE INDEX idx_properties_source        ON properties(source_id);
CREATE INDEX idx_properties_status        ON properties(agency_id, status);

-- Filtres courants
CREATE INDEX idx_properties_type          ON properties(property_type, transaction_type);
CREATE INDEX idx_properties_price         ON properties(price);
CREATE INDEX idx_properties_area          ON properties(area_living);
CREATE INDEX idx_properties_rooms         ON properties(rooms_total, rooms_bedrooms);
CREATE INDEX idx_properties_city          ON properties(address_city);
CREATE INDEX idx_properties_zipcode       ON properties(address_zipcode);

-- Géolocalisation (PostGIS GIST)
CREATE INDEX idx_properties_location      ON properties USING GIST(location);

-- Tags lifestyle (GIN pour tableaux)
CREATE INDEX idx_properties_tags          ON properties USING GIN(tags_lifestyle);
CREATE INDEX idx_properties_buyer         ON properties USING GIN(buyer_profiles);

-- Recherche full-text (trigram)
CREATE INDEX idx_properties_description   ON properties USING GIN(to_tsvector('french', COALESCE(description,'')));
CREATE INDEX idx_properties_city_trgm     ON properties USING GIN(address_city gin_trgm_ops);

-- Équipements booléens (index partiel — only true rows)
CREATE INDEX idx_properties_garden        ON properties(agency_id) WHERE has_garden = true;
CREATE INDEX idx_properties_pool          ON properties(agency_id) WHERE has_pool = true;
CREATE INDEX idx_properties_garage        ON properties(agency_id) WHERE has_garage = true;

-- DPE
CREATE INDEX idx_properties_dpe           ON properties(dpe_energy_class);

-- Déduplication / sync
-- L'unicité (source_id, external_id) est déjà garantie par la contrainte de table
-- UNIQUE(source_id, external_id) qui crée son propre index — pas de doublon ici.
CREATE INDEX idx_properties_hash          ON properties(source_hash);

-- Dates
CREATE INDEX idx_properties_published     ON properties(agency_id, published_at DESC);
CREATE INDEX idx_properties_updated       ON properties(updated_at DESC);

-- Logs
CREATE INDEX idx_ingestion_logs_source    ON ingestion_logs(source_id, started_at DESC);
CREATE INDEX idx_ingestion_logs_agency    ON ingestion_logs(agency_id, started_at DESC);

-- Conversations
CREATE INDEX idx_conversations_agency     ON conversations(agency_id, last_active_at DESC);
CREATE INDEX idx_conversations_session    ON conversations(session_token);

-- =============================================================================
-- TRIGGERS — Automatisations
-- =============================================================================

-- Calcul automatique prix/m² à chaque INSERT ou UPDATE du prix
CREATE OR REPLACE FUNCTION compute_price_per_sqm()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.price IS NOT NULL AND NEW.area_living IS NOT NULL AND NEW.area_living > 0 THEN
    NEW.price_per_sqm := ROUND(NEW.price / NEW.area_living, 2);
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_price_per_sqm
  BEFORE INSERT OR UPDATE OF price, area_living ON properties
  FOR EACH ROW EXECUTE FUNCTION compute_price_per_sqm();

-- Historique des prix sur changement.
-- Un bien peut ne pas avoir de prix ("prix sur demande" → price NULL) : on
-- n'historise que s'il y a réellement un prix (property_price_history.price est
-- NOT NULL, et un historique sans prix n'aurait aucun sens).
CREATE OR REPLACE FUNCTION track_price_change()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.price IS NOT NULL AND ((TG_OP = 'INSERT') OR (OLD.price IS DISTINCT FROM NEW.price)) THEN
    INSERT INTO property_price_history(property_id, price, price_per_sqm, source)
    VALUES (NEW.id, NEW.price, NEW.price_per_sqm, TG_OP);
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_price_history
  AFTER INSERT OR UPDATE OF price ON properties
  FOR EACH ROW EXECUTE FUNCTION track_price_change();

-- updated_at automatique
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN NEW.updated_at = NOW(); RETURN NEW; END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_updated_properties  BEFORE UPDATE ON properties       FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_updated_agencies    BEFORE UPDATE ON agencies          FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_updated_sources     BEFORE UPDATE ON ingestion_sources FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- =============================================================================
-- VUE — Biens actifs avec scores calculés (usage fréquent)
-- =============================================================================

CREATE VIEW v_active_properties AS
SELECT
  p.*,
  -- Score ensoleillement normalisé (0-100)
  CASE
    WHEN p.sunshine_hours_year >= 2800 THEN 100
    WHEN p.sunshine_hours_year >= 2400 THEN 80
    WHEN p.sunshine_hours_year >= 2000 THEN 60
    WHEN p.sunshine_hours_year >= 1600 THEN 40
    ELSE 20
  END AS sunshine_score,
  
  -- Score famille calculé (0-100)
  (
    COALESCE(CASE WHEN p.has_garden THEN 25 ELSE 0 END, 0) +
    COALESCE(CASE WHEN p.rooms_bedrooms >= 3 THEN 25 ELSE 0 END, 0) +
    COALESCE(CASE WHEN p.dist_school_primary_m <= 500 THEN 25 ELSE 0 END, 0) +
    COALESCE(CASE WHEN p.dist_playground_m <= 500 THEN 15 ELSE 0 END, 0) +
    COALESCE(CASE WHEN p.pets_allowed THEN 10 ELSE 0 END, 0)
  ) AS family_score,
  
  -- Âge du bien
  EXTRACT(YEAR FROM NOW()) - p.construction_year AS building_age,
  
  -- Agence
  a.name AS agency_name,
  a.slug AS agency_slug

FROM properties p
JOIN agencies a ON a.id = p.agency_id
WHERE p.status = 'active'
  AND a.is_active = true;
