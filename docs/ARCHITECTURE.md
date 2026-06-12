# ARCHITECTURE — Moteur de recherche IA Immobilier

> Document de référence. Les diagrammes sont en Mermaid (rendus dans VS Code avec l'extension Markdown Preview Mermaid, et sur GitHub).

## Vue d'ensemble des services

```mermaid
graph TB
    subgraph FRONT["🖥️ Frontend — Site agence"]
        W[Widget embarqué<br/>React Web Component<br/>Shadow DOM · &lt; 80kb]
    end

    subgraph VPS["🖧 VPS Hostinger — Docker Compose"]
        CADDY[Caddy<br/>Reverse proxy HTTPS]
        API[API Node.js<br/>Express + TypeScript]
        TS[Typesense<br/>Full-text BM25<br/>&lt; 10ms]
        QD[Qdrant<br/>Vecteurs 1536d<br/>&lt; 40ms]
        RD[Redis<br/>Cache + Sessions]
    end

    subgraph SUPA["☁️ Supabase"]
        PG[(PostgreSQL 16<br/>+ PostGIS<br/>Source de vérité)]
    end

    subgraph EXT["🌐 APIs externes"]
        CLAUDE[Claude API<br/>Haiku + Sonnet]
        OAI[OpenAI<br/>Embeddings]
        GEO[APIs Géo<br/>OSM · Météo · BRGM]
    end

    W -->|SSE / HTTPS| CADDY
    CADDY --> API
    API --> TS
    API --> QD
    API --> RD
    API -->|pooler :6543| PG
    API --> CLAUDE
    API --> OAI
    API --> GEO
```

## Workflow 1 — Pipeline d'ingestion

**Principe : tout le travail lourd se fait à l'ingestion, jamais à la recherche.**

```mermaid
flowchart TD
    SRC[Source WordPress REST API<br/>wp-json/wp/v2/property] --> ADAPT[Adaptateur wordpress_api<br/>normalize + computeHash]
    ADAPT --> HASH{source_hash<br/>changé ?}
    HASH -->|Non ~95% des cas| SKIP[Skip total<br/>0 appel API · 0 coût]
    HASH -->|Oui| GEOCODE[Géocodage si pas de lat/lng<br/>API Adresse data.gouv.fr]
    GEOCODE --> ENRICH

    subgraph ENRICH["Enrichissement géo — 3 appels PARALLÈLES ~200ms"]
        OSM[Overpass OSM<br/>écoles · commerces<br/>transports · parcs]
        METEO[Open-Meteo<br/>ensoleillement<br/>heures/an]
        BRGM[Géoportail BRGM<br/>risques · PLU<br/>zones inondables]
    end

    ENRICH --> LLM[1 appel Claude Haiku<br/>tags lifestyle · profils acheteurs<br/>points forts · embedding_text]
    LLM --> EMB[OpenAI embedding<br/>text-embedding-3-small<br/>vecteur 1536 dim]

    EMB --> DISPATCH{Dispatch PARALLÈLE}
    DISPATCH --> PG[(PostgreSQL<br/>fiche complète<br/>~120 colonnes)]
    DISPATCH --> TS[Typesense<br/>projection allégée<br/>champs filtrables]
    DISPATCH --> QD[Qdrant<br/>vecteur + payload<br/>agency_id, status]
```

### Détail de l'enrichissement par bien

| Source          | Données produites                                                                           | Stockage          |
| --------------- | ------------------------------------------------------------------------------------------- | ----------------- |
| Overpass OSM    | dist_school_primary_m, dist_supermarket_m, dist_tram_m, dist_park_m... (15+ distances)      | Colonnes INTEGER  |
| Open-Meteo      | sunshine_hours_year                                                                         | NUMERIC           |
| Géoportail/BRGM | risk_flood, risk_seismic, plu_zone, noise_level_db                                          | Colonnes typées   |
| Claude Haiku    | tags_lifestyle[], buyer_profiles[], highlights[], embedding_text, description_quality_score | TEXT[] + TEXT     |
| OpenAI          | Vecteur 1536 dimensions depuis embedding_text                                               | Qdrant uniquement |

## Workflow 2 — Flow de recherche

**Latence cible P95 < 1.2s · ressenti utilisateur < 300ms grâce au streaming.**

```mermaid
sequenceDiagram
    participant U as Utilisateur
    participant W as Widget
    participant API as API Node.js
    participant H as Claude Haiku
    participant T as Typesense
    participant Q as Qdrant
    participant R as Redis
    participant S as Claude Sonnet

    U->>W: "maison familiale, jardin, chien,<br/>45min Bordeaux, 350k max"
    W->>API: SSE ouvert
    API->>R: Cache hit ? (hash critères)
    alt Cache hit
        R-->>API: Résultats cachés (TTL 5min)
    else Cache miss
        API->>H: Extraction critères (~300ms)
        H-->>API: JSON {must_have, nice_to_have, rayon}
        par Recherche parallèle
            API->>T: Filtres stricts (~10ms)
            T-->>API: Liste rankée BM25
        and
            API->>Q: Cosine similarity (~40ms)
            Q-->>API: Liste rankée sémantique
        end
        API->>API: Fusion RRF + business rules (~5ms)<br/>→ Top 5
        API->>R: Mise en cache
    end
    API->>S: Top 5 biens (contexte compact &lt;500 tokens)<br/>+ critères + historique
    S-->>API: Stream tokens
    API-->>W: SSE: criteria_extracted
    API-->>W: SSE: search_results (fiches)
    API-->>W: SSE: agent_tokens (texte streamé)
    API-->>W: SSE: done
    W-->>U: Texte qui s'écrit + fiches biens
```

### Séquence des événements SSE

```
event: criteria_extracted   → le widget peut afficher les filtres détectés
event: search_results       → les fiches biens commencent à charger
event: agent_tokens         → le texte de l'agent s'écrit en temps réel
event: done                 → fin de la réponse
```

## Algorithme RRF (Reciprocal Rank Fusion)

Fusionne les listes Typesense et Qdrant **par rang** (les scores absolus ne sont pas comparables entre moteurs) :

```
score_RRF(bien) = 1/(k + rang_typesense) + 1/(k + rang_qdrant)
k = 60 (constante standard)
```

Puis application des business rules :

- **Exclusion** si un `must_have` manque (jardin requis absent, budget dépassé, chambres insuffisantes)
- **Bonus multiplicatif** par `nice_to_have` présent (piscine ×1.1, parking ×1.05, calme ×1.08)
- Tri final → **top 5** envoyé à Claude Sonnet

~40 lignes de TypeScript, exécution en mémoire < 5ms, aucune dépendance externe.

## Les 3 stores — rôles et synchronisation

```mermaid
graph LR
    PIPE[Pipeline ingestion] -->|écrit| PG[(PostgreSQL<br/>SOURCE DE VÉRITÉ)]
    PIPE -->|projette| TS[Typesense<br/>INDEX RECHERCHE]
    PIPE -->|vectorise| QD[Qdrant<br/>INDEX SÉMANTIQUE]

    PG -.->|réindexation<br/>si besoin| TS
    PG -.->|réindexation<br/>si besoin| QD
```

| Store      | Contenu                                                 | Usage                                                | Jamais utilisé pour                 |
| ---------- | ------------------------------------------------------- | ---------------------------------------------------- | ----------------------------------- |
| PostgreSQL | Fiche complète ~120 colonnes                            | Détail d'un bien, jointures, historique, back-office | La recherche temps réel (trop lent) |
| Typesense  | Projection : champs filtrables + tags + texte           | Filtres stricts, facettes, full-text                 | Le stockage de référence            |
| Qdrant     | Vecteur 1536d + payload minimal (id, agency_id, status) | Similarité sémantique                                | Les filtres complexes               |

**Règle de cohérence** : PostgreSQL est toujours écrit en premier. Si Typesense ou Qdrant échoue, le log d'ingestion le signale et une réindexation depuis PostgreSQL répare tout (script `scripts/reindex.ts`).

## Multi-tenant — isolation

```mermaid
graph TD
    A1[Site Agence A<br/>widget key_A] --> GW[API Gateway<br/>Auth middleware]
    A2[Site Agence B<br/>widget key_B] --> GW
    GW -->|agency_id = A| DATA_A[Biens agence A<br/>filtrés partout]
    GW -->|agency_id = B| DATA_B[Biens agence B<br/>filtrés partout]
```

- API key unique par agence, vérifiée à chaque requête (lookup Redis rapide)
- `agency_id` injecté dans TOUTES les requêtes : SQL (`WHERE agency_id =`), Typesense (`filter_by`), Qdrant (pre-filter payload)
- Rate limiting par agence (compteurs Redis)
- Tests de sécurité dédiés : une agence ne doit JAMAIS voir les biens d'une autre

## Infrastructure de déploiement

```mermaid
graph TB
    DEV[💻 Dev local<br/>docker-compose complet<br/>Postgres local inclus] -->|git push| GH[GitHub<br/>CI: lint · tests · build]
    GH -->|merge main| STAGING[Staging<br/>VPS + Supabase staging]
    GH -->|tag v*| PROD[Production<br/>VPS Hostinger + Supabase prod]

    subgraph PRODSTACK["Production"]
        CF[Cloudflare<br/>DNS + cache widget.js] --> CADDY2[Caddy HTTPS]
        CADDY2 --> STACK[API + Typesense<br/>+ Qdrant + Redis]
        STACK -->|pooler :6543| SUPA2[(Supabase<br/>PostgreSQL)]
    end
```

| Environnement | PostgreSQL                          | Autres services | Déclenchement  |
| ------------- | ----------------------------------- | --------------- | -------------- |
| Dev           | Docker local                        | Docker local    | manuel         |
| Staging       | Supabase (projet staging)           | VPS             | merge sur main |
| Production    | Supabase (projet prod, pooler 6543) | VPS Hostinger   | tag v*.*.\*    |

## Latences cibles (mesurées par k6 à chaque gate)

| Étape                       | Cible           |
| --------------------------- | --------------- |
| Typesense                   | < 10ms          |
| Qdrant                      | < 40ms          |
| Fusion RRF                  | < 5ms           |
| Extraction critères (Haiku) | < 500ms         |
| Premier token streaming     | < 1s            |
| P95 bout en bout            | < 1.2s          |
| Pipeline ingestion          | > 100 biens/min |
