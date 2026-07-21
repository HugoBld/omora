# DATA MODEL — Schéma de données & enrichissement

> Le schéma SQL exécutable est dans `infrastructure/migrations/001_initial_schema.sql`. Ce document explique les décisions.

## Les 3 sources d'information d'un bien

```mermaid
graph TD
    subgraph S1["① Données agence (source brute)"]
        D1[Prix · surface · pièces<br/>Adresse · photos<br/>Description libre · DPE]
    end
    subgraph S2["② Enrichissement géo (APIs auto)"]
        D2[Écoles · transports · commerces<br/>Ensoleillement · risques<br/>Walkability · bruit · PLU]
    end
    subgraph S3["③ Inférence IA (1 appel LLM)"]
        D3[Tags lifestyle · profils cibles<br/>Points forts · texte embedding<br/>Score qualité descriptif]
    end

    S1 --> FICHE[Fiche bien enrichie<br/>JSON unifié]
    S2 --> FICHE
    S3 --> FICHE
    FICHE --> PG[(PostgreSQL)]
    FICHE --> TS[Typesense]
    FICHE --> QD[Qdrant]
```

**Réponse à "comment l'IA sait qu'il y a une école primaire ?"** : elle ne le devine pas — c'est calculé à l'ingestion par un appel Overpass API (OpenStreetMap) depuis les coordonnées GPS du bien. Résultat stocké en dur : `dist_school_primary_m: 320`. Au moment de la recherche, la donnée est déjà là.

## Relations entre tables

```mermaid
erDiagram
    AGENCIES ||--o{ INGESTION_SOURCES : "possède"
    AGENCIES ||--o{ PROPERTIES : "possède"
    AGENCIES ||--o{ CONVERSATIONS : "reçoit"
    INGESTION_SOURCES ||--o{ PROPERTIES : "fournit"
    INGESTION_SOURCES ||--o{ INGESTION_LOGS : "trace"
    PROPERTIES ||--o{ PROPERTY_PRICE_HISTORY : "historise"

    AGENCIES {
        uuid id PK
        text api_key UK "token widget"
        text plan "starter|pro|enterprise"
        jsonb widget_config
        int max_req_per_day
    }
    INGESTION_SOURCES {
        uuid id PK
        uuid agency_id FK
        text source_type "wordpress_api|csv|manual|..."
        jsonb config "credentials, field_mapping"
        text sync_frequency
    }
    PROPERTIES {
        uuid id PK
        uuid agency_id FK
        uuid source_id FK
        text external_id UK "avec source_id"
        text source_hash "déduplication MD5"
        jsonb raw_payload "debug/replay"
        text property_type
        numeric price
        geography location "PostGIS"
        text_array tags_lifestyle "index GIN"
        text embedding_text "pour vectorisation"
    }
    CONVERSATIONS {
        uuid id PK
        uuid agency_id FK
        jsonb extracted_criteria
        uuid_array properties_shown
        timestamptz expires_at "RGPD 7j"
    }
```

## Les 5 règles de design du schéma

### 1. Colonnes scalaires + index pour tout ce qui est filtré

```sql
-- ✅ Comme ça
has_garden    BOOLEAN,
price         NUMERIC(12,2),
rooms_bedrooms SMALLINT
-- avec index dédiés → filtres en quelques ms

-- ❌ Jamais ça pour des champs de recherche
characteristics JSONB  -- {"has_garden": true, "price": 350000}
```

### 2. JSONB uniquement pour le non-filtré

`photos`, `widget_config`, `raw_payload` (replay du pipeline en cas de bug), `ai_lifestyle_match`.

### 3. Tableaux natifs + index GIN pour les tags

```sql
tags_lifestyle  TEXT[]  -- ['famille','jardin','chien']
-- WHERE 'famille' = ANY(tags_lifestyle) → instantané avec GIN
```

### 4. Distances géo en colonnes INTEGER séparées

`dist_school_primary_m`, `dist_tram_m`, `dist_supermarket_m`... → permet les index partiels (`WHERE dist_school_primary_m < 500`) impossibles avec du JSONB.

### 5. Déduplication par source

`UNIQUE(source_id, external_id)` + `source_hash` MD5 du payload brut. Hash inchangé au sync = aucun retraitement (95% d'économie sur les syncs quotidiens).

> **⚠️ Question ouverte — à trancher au branchement de l'enrichissement.**
> Le hash couvre aujourd'hui `{modified, title, content, meta, acf}`. Deux effets opposés,
> non encore mesurés, peuvent le fausser :
>
> - les **imports automatiques** côté client (WP All Import & co) bumpent `modified` sans
>   changer le contenu → on retraiterait pour rien (appels LLM et géo perdus) ;
> - à l'inverse, une source qui **régénère ses descriptions** à chaque import rendrait un
>   hash de contenu tout aussi instable.
>
> **Contrainte : la solution doit rester générique**, jamais taillée pour un site précis.
> Piste privilégiée — des **hash par domaine** (entrées géo : adresse/coordonnées ;
> entrées contenu : texte/caractéristiques), pour que chaque enrichissement ne se relance
> que si SES propres entrées ont changé. Les colonnes `geo_enriched_at` et `ai_enriched_at`
> existent déjà pour tracer ces cycles séparément. Un adaptateur spécifique à une source
> reste acceptable au cas par cas — ce travail relève des coûts de setup du client.

## Adaptateur source — le pattern

```mermaid
classDiagram
    class SourceAdapter {
        <<interface>>
        +sourceType: SourceType
        +normalize(raw) Property
        +computeHash(raw) string
        +extractExternalIds(batch) string[]
    }
    class WordPressApiAdapter {
        +presets: Houzez, WPResidence, Estatik
        +field_mapping configurable
        +pagination X-WP-Total
        +sync modified_after
    }
    class CsvAdapter {
        +mapping colonnes configurable
        +gestion encodages
    }
    class ManualAdapter {
        +saisie back-office
    }
    class SourceAdapterRegistry {
        +register(adapter)
        +get(sourceType) SourceAdapter
    }
    SourceAdapter <|.. WordPressApiAdapter
    SourceAdapter <|.. CsvAdapter
    SourceAdapter <|.. ManualAdapter
    SourceAdapterRegistry o-- SourceAdapter
```

Ajouter une source = nouvelle classe + `registry.register()`. **Le schéma SQL ne change jamais.**

## Adaptateur WordPress — spécification V1

| Aspect           | Détail                                                                                                                                    |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Endpoint         | `GET {base_url}/wp-json/wp/v2/{post_type}` — post_type selon plugin : `property` (Houzez), `estate_property` (WP Residence), `listing`... |
| Découverte       | `curl {base_url}/wp-json/wp/v2/types` liste les post types disponibles                                                                    |
| Pagination       | `?per_page=100&page=N` · headers `X-WP-Total` / `X-WP-TotalPages`                                                                         |
| Sync incrémental | `?modified_after=2026-06-01T00:00:00` après le premier import complet                                                                     |
| Meta fields      | Selon plugin : dans `meta`, via `?_embed`, ou endpoint ACF `/wp-json/acf/v3/`                                                             |
| field_mapping    | Configurable par source dans `ingestion_sources.config` + presets plugins courants                                                        |
| Photos           | `featured_media` (id) résolu via `/wp-json/wp/v2/media/{id}` + galeries meta                                                              |
| Auth             | API publique : aucune. Sinon Application Passwords (Basic Auth, natif WP 5.6+)                                                            |
| Hash             | Basé sur le champ `modified` WordPress + hash contenu                                                                                     |
| Biens disparus   | Présent en base mais absent de l'API ou status ≠ publish → archivage auto                                                                 |

### Config type dans ingestion_sources.config

```json
{
  "base_url": "https://site-agence.fr",
  "post_type": "property",
  "meta_source": "acf",
  "auth": { "type": "none" },
  "field_mapping": {
    "price": "property_price",
    "area_living": "property_size",
    "rooms_bedrooms": "property_bedrooms",
    "address_city": "property_city"
  }
}
```

## Vue v_active_properties — scores précalculés

La vue expose des scores dérivés calculés à la lecture (modifiable sans toucher aux données) :

- `sunshine_score` (0-100) depuis sunshine_hours_year
- `family_score` (0-100) : jardin +25, 3+ chambres +25, école < 500m +25, aire de jeux +15, animaux OK +10
- `building_age` depuis construction_year

## Triggers automatiques

| Trigger             | Action                                                         |
| ------------------- | -------------------------------------------------------------- |
| `trg_price_per_sqm` | Recalcule price_per_sqm à chaque changement de prix ou surface |
| `trg_price_history` | Insère dans property_price_history à chaque changement de prix |
| `trg_updated_*`     | Met à jour updated_at automatiquement                          |

## Faire évoluer les champs — mode opératoire

Le modèle de données vit à trois endroits : le **type TypeScript** `Property` (`packages/core/src/types/property.types.ts`), le **schéma Zod** `normalizedPropertySchema` (`packages/core/src/schemas/property.schema.ts`) et le **schéma SQL** (`infrastructure/migrations/`).

**Point de départ unique** : on commence TOUJOURS par le type `Property`. Un garde-fou de compilation (assertions en bas de `property.schema.ts`) force le schéma Zod à rester strictement aligné sur le type — si on en modifie un sans l'autre, `pnpm typecheck` échoue. Impossible de livrer un changement à moitié fait.

### Les 4 cas

| Action                                | Migration SQL ?                  | Effort                | Typecheck protège |
| ------------------------------------- | -------------------------------- | --------------------- | ----------------- |
| Activer un champ déjà présent en SQL  | Non                              | 2 lignes (type + Zod) | ✅                |
| Ajouter un champ neuf (absent du SQL) | Oui (`ADD COLUMN`, sûre)         | migration + 2 lignes  | ✅                |
| Retirer un champ du contrat           | Non (colonne gardée)             | −2 lignes             | ✅                |
| Supprimer la colonne en base          | Oui (`DROP COLUMN`, destructive) | migration             | ✅                |
| Changer une contrainte (ex. prix ≥ 0) | Non                              | 1 ligne (Zod)         | —                 |

Rappel stratégie « schéma riche » : le SQL est volontairement un sur-ensemble. La majorité des ajouts relèvent du **cas 1** (la colonne existe déjà → aucune migration). Garder une colonne inutilisée ne coûte rien ; on ne la `DROP` que si on est certain (perte de données irréversible).

### Exemple — activer `has_alarm` (déjà en SQL)

```ts
// 1. property.types.ts, section "Équipements booléens"
hasAlarm: boolean;

// 2. property.schema.ts, même section
hasAlarm: z.boolean(),
```

Oublier l'étape 2 → `pnpm typecheck` casse sur l'assertion d'alignement.

### Deux limites à connaître

1. **Le garde-fou signale la divergence mais ne nomme pas le champ** : l'erreur typecheck pointe la ligne d'assertion (`false` non assignable à `true`), pas le champ fautif — on compare alors type et schéma pour le repérer. Si le double-édit devient pénible, on pourra dériver le type du schéma (`z.infer`) pour n'avoir qu'un seul endroit à modifier.
2. **Renommer ou changer le sens d'un champ** (≠ ajouter/retirer) touche aussi les adaptateurs et, si des données existent, demande une migration de données — préférer « ajouter puis déprécier ». Un champ recherchable devra en plus être ajouté aux index Typesense/Qdrant (réindexation).

### Checklist d'un changement de champ

1. Modifier le type `Property` (`property.types.ts`).
2. Modifier le schéma Zod (`property.schema.ts`) — le typecheck confirme l'alignement.
3. Si la colonne n'existe pas en SQL → écrire une migration `infrastructure/migrations/00X_*.sql`.
4. Mettre à jour les adaptateurs concernés (`packages/ingestion`) si le champ doit être alimenté.
5. `pnpm typecheck && pnpm test:unit` verts.
