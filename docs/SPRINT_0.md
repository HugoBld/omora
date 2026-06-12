# SPRINT 0 — Instructions de démarrage

> Fichier à lire par Claude Code au démarrage du projet. Le contexte complet est dans CLAUDE.md à la racine.

## État actuel du projet

- ✅ Architecture définie (voir CLAUDE.md)
- ✅ Schéma SQL complet : `infrastructure/migrations/001_initial_schema.sql`
- ✅ Types TypeScript : `packages/core/src/property.types.ts` (contient aussi l'exemple d'adaptateur SeLoger comme référence du pattern)
- ❌ Tout le reste est à construire

## Objectif du Sprint 0 (2 semaines)

**Démo de validation : un bien récupéré depuis le WordPress de test arrive dans les 3 stores (PostgreSQL, Typesense, Qdrant) avec toutes ses données enrichies.**

## Tâches dans l'ordre

### Semaine 1 — Setup

1. Init monorepo pnpm workspaces : `apps/api`, `packages/{core,db,search,ingestion,ai,geo}` (apps/widget et apps/admin viendront aux sprints 3 et 5)
2. tsconfig strict partagé, ESLint + Prettier, Husky pre-commit (lint + typecheck)
3. `infrastructure/docker/docker-compose.yml` : postgres (postgis/postgis:16-3.4), typesense:27.0, qdrant:latest, redis:7-alpine — avec healthchecks et volumes
4. `packages/db` : client postgres.js, runner de migrations (lit infrastructure/migrations/\*.sql dans l'ordre), CRUD properties (upsert par source_id+external_id avec détection source_hash)
5. `packages/core` : reprendre property.types.ts, ajouter schémas Zod de validation
6. CI GitHub Actions : lint + typecheck + test:unit sur chaque push

### Semaine 2 — Pipeline

7. `packages/geo` : 3 clients (Overpass OSM, Open-Meteo, Géoportail) avec appels parallèles, timeout 5s, fallback null. Mocks MSW avec fixtures réelles.
8. `packages/ai` : wrapper Claude (enrichissement ingestion : tags, profils, highlights, embedding_text) + wrapper OpenAI embeddings. Mocks MSW.
9. `packages/ingestion` : adaptateur `wordpress_api` (PRIORITÉ — voir spec dans CLAUDE.md section Multi-source) + orchestrateur pipeline complet
10. `packages/search` : clients Typesense (createCollection, upsert, delete) + Qdrant (idem)
11. `apps/api` : Express minimal avec POST /properties (validation Zod → pipeline → 201)

## Test Gate Sprint 0 (obligatoire avant Sprint 1)

- Unitaires : schémas Zod, normalize() WordPress sur 3 fixtures (Houzez, ACF, meta natif), computeHash idempotent
- Intégration : pipeline complet avec Testcontainers (vrai Postgres) + MSW (géo + LLM mockés) → bien présent dans les 3 stores
- Fonctionnels : POST /properties → 201 + vérif 3 stores, payload invalide → 422, doublon → upsert
- E2E : sync complet du WordPress de test → 100% des biens publiés en base enrichis
- Coverage ≥ 80% sur packages/core, db, ingestion

## Premier prompt suggéré pour Claude Code

"Lis CLAUDE.md et docs/SPRINT_0.md. Commence par initialiser le monorepo pnpm workspaces avec la structure décrite, le tsconfig strict partagé et le docker-compose de dev. Vérifie que docker compose up démarre tous les services avec healthchecks verts avant de passer à la suite."

## Variables d'environnement à préparer (.env)

```
DATABASE_URL=postgresql://immo:localonly@localhost:5432/immo_dev
TYPESENSE_URL=http://localhost:8108
TYPESENSE_API_KEY=dev_key
QDRANT_URL=http://localhost:6333
REDIS_URL=redis://localhost:6379
ANTHROPIC_API_KEY=sk-ant-...        # à remplir
OPENAI_API_KEY=sk-...               # à remplir
WP_TEST_BASE_URL=https://...        # ton site WordPress de test
WP_TEST_POST_TYPE=property          # à vérifier selon ton plugin
```

## Points de vigilance

- Le pipeline ne doit JAMAIS crasher sur un bien aux données incomplètes : log warning + ingérer ce qui est valide
- Vérifier l'endpoint exact du WordPress de test : `curl https://site/wp-json/wp/v2/types` liste les post types disponibles
- Les meta fields du bien peuvent nécessiter `?_embed` ou l'endpoint ACF selon le plugin
- postgres.js : utiliser les tagged templates (protection injection SQL native)
