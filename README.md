# Moteur de recherche IA Immobilier

Moteur de recherche conversationnel embarquable sur les sites d'agences immobilières (SaaS multi-tenant). L'utilisateur décrit son projet en langage naturel, l'agent IA extrait les critères, effectue une recherche hybride (full-text + sémantique) et argumente ses recommandations comme un vrai agent immobilier.

**Exigences non négociables : rapidité (ressenti < 1 s) et pertinence.**

## Documentation

| Document                                     | Contenu                                                        |
| -------------------------------------------- | -------------------------------------------------------------- |
| [CLAUDE.md](CLAUDE.md)                       | Contexte complet du projet (architecture, stack, conventions)  |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Diagrammes services, pipeline, flow de recherche               |
| [docs/DATA_MODEL.md](docs/DATA_MODEL.md)     | Modèle de données, pattern adaptateur, spec WordPress          |
| [docs/ROADMAP.md](docs/ROADMAP.md)           | 6 sprints détaillés avec Test Gates                            |
| [docs/TESTING.md](docs/TESTING.md)           | Stratégie de test 4 niveaux                                    |
| [docs/A_REVOIR.md](docs/A_REVOIR.md)         | **Décisions différées & dette assumée** (à traiter avant prod) |

## Démarrage rapide

Prérequis : Node ≥ 22 (Corepack activé), Docker Desktop.

```bash
corepack enable               # installe pnpm à la version épinglée
pnpm install
cp .env.example .env          # puis remplir les clés API
pnpm docker:up                # Postgres+PostGIS, Typesense, Qdrant, Redis (healthchecks)
pnpm dev                      # API en watch mode
```

## Scripts

```bash
pnpm lint              # ESLint (type-checked)
pnpm typecheck         # tsc --noEmit sur tous les packages
pnpm test:unit         # Vitest — logique pure, < 30s
pnpm test:integration  # Vitest + Testcontainers + MSW
pnpm test:functional   # Supertest — endpoints HTTP réels
pnpm test:gate         # tout (obligatoire en fin de sprint)
pnpm docker:up|down    # environnement de dev local
```

Les tests d'intégration démarrent leurs propres conteneurs (Testcontainers) — Docker Desktop doit tourner.

> **macOS / Docker Desktop** : si `pnpm test:integration` échoue avec « Could not find a working container runtime strategy », c'est que le socket Docker n'est pas au chemin standard. Créez `~/.testcontainers.properties` (fichier machine-local, hors du repo) :
>
> ```
> docker.host=unix:///Users/<vous>/.docker/run/docker.sock
> ```
>
> En CI (Linux) le socket est au chemin standard : aucune configuration nécessaire.

## Structure du monorepo

```
apps/
  api/          Backend Express + TypeScript (SSE streaming)
packages/
  core/         Types partagés, schémas Zod, utilitaires purs
  db/           Client postgres.js + migrations SQL + CRUD properties
  search/       Clients Typesense + Qdrant + fusion RRF
  ingestion/    Pipeline + adaptateurs sources (WordPress en priorité)
  ai/           Wrappers Claude API + OpenAI embeddings
  geo/          Clients Overpass OSM, Open-Meteo, Géoportail
infrastructure/
  docker/       docker-compose dev
  migrations/   SQL versionnés
```

Convention : tout le travail lourd se fait à l'**ingestion**, jamais à la recherche.
