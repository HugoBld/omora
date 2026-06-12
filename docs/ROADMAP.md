# ROADMAP — 12 semaines · 6 sprints · Test Gates

> Règle absolue : un sprint ne s'ouvre que si le Test Gate du sprint précédent est 100% vert.

## Vue d'ensemble

```mermaid
gantt
    dateFormat YYYY-MM-DD
    title Roadmap V1 — 12 semaines
    section Sprint 0
    Setup + Pipeline ingestion WordPress :s0, 2026-06-15, 14d
    section Sprint 1
    Recherche hybride + RRF              :s1, after s0, 14d
    section Sprint 2
    Agent conversationnel + SSE          :s2, after s1, 14d
    section Sprint 3
    Widget + Multi-tenant                :s3, after s2, 14d
    section Sprint 4
    Production VPS + Agence pilote       :s4, after s3, 14d
    section Sprint 5
    Facturation + Onboarding + Lancement :s5, after s4, 14d
```

| Sprint | Semaines | Démo de validation                                            |
| ------ | -------- | ------------------------------------------------------------- |
| 0      | 1-2      | Bien WordPress → 3 stores enrichi                             |
| 1      | 3-4      | POST /search → top 5 pertinent < 100ms                        |
| 2      | 5-6      | Conversation streaming complète, P95 < 1.2s                   |
| 3      | 7-8      | Widget live dans une page HTML, isolation tenant testée       |
| 4      | 9-10     | Prod HTTPS sur VPS, monitoring, agence pilote réelle importée |
| 5      | 11-12    | Onboarding complet d'un client par l'opérateur < 30 min       |

## Périmètre V1 — discipline stricte

**Règle : une fonctionnalité entre en V1 seulement si elle est indispensable pour qu'une agence PAIE.**

✅ **V1** : ingestion WordPress/CSV/manuel · enrichissement géo+LLM · recherche hybride · agent streaming · widget 2 lignes · multi-tenant · facturation Stripe (invoicing, 2 plans) · CLI onboarding opérateur · back-office minimal orienté opérateur

> **Modèle commercial V1** : vente directe par contrat. L'opérateur crée et configure chaque tenant (CLI `create-agency`), puis transmet le snippet widget au client. Aucune inscription publique — le portail self-service + checkout Stripe sont V2.

⏸️ **V1.1 (+1 mois)** : adaptateurs SeLoger XML + Apimo API · dashboard analytics · carte interactive widget

⏸️ **V1.2 (+2 mois)** : alertes email nouveaux biens · suggestions proactives avancées · historique visiteur · A/B prompts

⏸️ **V2 (+4-6 mois)** : estimation IA · multilingue EN/ES · API publique · lead qualification · app mobile agents

---

## SPRINT 0 — Setup & Ingestion (S1-2)

### Semaine 1

| Jour | Tâche                                                                          | Validation        |
| ---- | ------------------------------------------------------------------------------ | ----------------- |
| J1   | Init monorepo pnpm · TypeScript strict · ESLint/Prettier · Husky               | `pnpm lint` passe |
| J2   | docker-compose dev (postgres/postgis, typesense, qdrant, redis) + healthchecks | Tous services up  |
| J3   | Supabase staging : extensions postgis/pg_trgm/unaccent · schéma appliqué       | Tables dans l'UI  |
| J4   | packages/db : postgres.js · runner migrations · CRUD properties                | Tests CRUD verts  |
| J5   | packages/core : types + Zod · CI GitHub Actions                                | CI verte          |

### Semaine 2

| Jour | Tâche                                                                          | Validation           |
| ---- | ------------------------------------------------------------------------------ | -------------------- |
| J1-2 | packages/geo : Overpass + Open-Meteo + Géoportail · parallèle · MSW            | Tests fixtures verts |
| J3   | packages/ai : Claude ingestion (tags/profils/embedding_text) · MSW             | Snapshots verts      |
| J4   | **Adaptateur wordpress_api** (priorité) + embeddings + upsert Typesense/Qdrant | Bien indexé partout  |
| J5   | Orchestrateur pipeline · POST /properties · **DÉMO SPRINT**                    | Pipeline complet OK  |

### 🚦 TEST GATE Sprint 0

| Niveau       | Testé                                                                   | Outils              | Seuil           |
| ------------ | ----------------------------------------------------------------------- | ------------------- | --------------- |
| Unitaires    | Zod · normalize() WP sur 3 fixtures (Houzez/ACF/meta) · hash idempotent | Vitest              | 100% verts      |
| Intégration  | Pipeline complet → 3 stores (Testcontainers + MSW)                      | Vitest + TC + MSW   | 100%, cov ≥ 80% |
| Fonctionnels | POST /properties : 201 + 3 stores · invalide → 422 · doublon → upsert   | Supertest           | 100% verts      |
| E2E          | Sync complet WordPress de test → 100% biens publiés enrichis en base    | Script + Playwright | 0 bien perdu    |

---

## SPRINT 1 — Recherche hybride (S3-4)

### Semaine 3

| Jour | Tâche                                                                   | Validation        |
| ---- | ----------------------------------------------------------------------- | ----------------- |
| J1   | seed.ts : 200 biens fictifs Gironde, géo pré-calculée                   | 200 biens en base |
| J2-3 | Query builder Typesense : critères → filtres + radius + tags (15 tests) | Tests verts       |
| J4-5 | Query builder Qdrant : embedding → cosine + pre-filter tenant           | Tests verts       |

### Semaine 4

| Jour | Tâche                                                           | Validation       |
| ---- | --------------------------------------------------------------- | ---------------- |
| J1-2 | RRF + business rules must_have/nice_to_have · cas limites       | Tests verts      |
| J3   | POST /search : parallèle → RRF → top 5 enrichi                  | P95 < 100ms      |
| J4   | Cache Redis : hash critères · TTL 5min · invalidation           | Hit rate mesuré  |
| J5   | Benchmark k6 · 20 requêtes validées à la main · **DÉMO SPRINT** | Pertinence ≥ 4/5 |

### 🚦 TEST GATE Sprint 1

| Niveau       | Testé                                                      | Outils          | Seuil           |
| ------------ | ---------------------------------------------------------- | --------------- | --------------- |
| Unitaires    | RRF (vides, doublons) · business rules · query builders    | Vitest          | 100% verts      |
| Intégration  | Recherche réelle 200 biens (Typesense + Qdrant réels)      | Vitest + TC     | 100%, cov ≥ 80% |
| Fonctionnels | POST /search · cache hit/miss · jamais un bien hors budget | Supertest       | 100% verts      |
| E2E          | 20 requêtes types, pertinence manuelle ≥ 4/5 · latence     | Playwright + k6 | P95 < 100ms     |

---

## SPRINT 2 — Agent conversationnel (S5-6)

### Semaine 5

| Jour | Tâche                                                                 | Validation      |
| ---- | --------------------------------------------------------------------- | --------------- |
| J1-2 | Extraction critères Haiku : prompt · JSON must/nice · 20 snapshots    | 20 messages OK  |
| J3-4 | Agent Sonnet : prompt agent immobilier · argumentation                | Qualité validée |
| J5   | Mémoire session Redis : historique · résumé auto · refs biens montrés | Multi-tours OK  |

### Semaine 6

| Jour | Tâche                                                       | Validation       |
| ---- | ----------------------------------------------------------- | ---------------- |
| J1-2 | GET /chat/stream SSE : criteria → results → tokens → done   | Séquence testée  |
| J3   | 0 résultats : élargissement rayon · compromis budget        | Scénarios testés |
| J4   | Erreurs : timeout LLM · rate limit · fallback non-streaming | Dégradation OK   |
| J5   | 20 scénarios E2E · itération prompts · **DÉMO SPRINT**      | P95 < 1.2s       |

### 🚦 TEST GATE Sprint 2

| Niveau       | Testé                                                          | Outils            | Seuil           |
| ------------ | -------------------------------------------------------------- | ----------------- | --------------- |
| Unitaires    | Parsing extraction · contexte agent · historique               | Vitest            | 100% verts      |
| Intégration  | 20 messages → JSON (snapshots) · session multi-tours           | Vitest + MSW + TC | 100%, cov ≥ 80% |
| Fonctionnels | SSE complet · timeout → fallback · 0 résultats → élargissement | Supertest         | 100% verts      |
| E2E          | 20 scénarios conversationnels sur staging                      | Playwright        | P95 < 1.2s      |

---

## SPRINT 3 — Widget & Multi-tenant (S7-8)

### Semaine 7

| Jour | Tâche                                                       | Validation      |
| ---- | ----------------------------------------------------------- | --------------- |
| J1   | Vite build Web Component · Shadow DOM · CSS variables       | Bundle < 80kb   |
| J2-3 | UI chat : streaming tokens · typing · loading/erreur        | Tests RTL verts |
| J4   | Fiches biens : photo · prix · surface · tags · lien annonce | Rendu validé    |
| J5   | Responsive 320px · ARIA · tests RTL complets                | Tests verts     |

### Semaine 8

| Jour | Tâche                                                     | Validation         |
| ---- | --------------------------------------------------------- | ------------------ |
| J1   | Script intégration : `<script>` + `<div data-agency-key>` | 2 lignes suffisent |
| J2   | Auth API key → agency_id · rate limiting Redis            | Tests 401/429      |
| J3   | POST /agencies : API key · namespaces isolés              | Isolation testée   |
| J4   | Tests sécurité : agence A ne voit JAMAIS biens de B       | Sécurité verte     |
| J5   | Page démo HTML · E2E Playwright complet · **DÉMO SPRINT** | Widget live        |

### 🚦 TEST GATE Sprint 3

| Niveau       | Testé                                                      | Outils       | Seuil         |
| ------------ | ---------------------------------------------------------- | ------------ | ------------- |
| Unitaires    | Composants React isolés · hooks streaming                  | Vitest + RTL | 100% verts    |
| Intégration  | Widget + API mockée : message → tokens → fiches            | RTL + MSW    | 100% verts    |
| Fonctionnels | Auth 401/429 · isolation tenant stricte                    | Supertest    | Sécurité OK   |
| E2E          | Page HTML : conversation · clic fiche · 320px · Shadow DOM | Playwright   | Bundle < 80kb |

---

## SPRINT 4 — Production (S9-10)

### Semaine 9

| Jour | Tâche                                                            | Validation      |
| ---- | ---------------------------------------------------------------- | --------------- |
| J1   | VPS : Docker + Caddy HTTPS · docker-compose.prod.yml             | HTTPS actif     |
| J2   | Supabase prod (séparé du staging) · migrations · pooler 6543     | Connexion OK    |
| J3   | CD : build → registry → SSH deploy → health check                | Deploy auto/tag |
| J4   | Cloudflare DNS + cache widget.js · backups Qdrant/Typesense cron | Cache actif     |
| J5   | Sentry + logs Pino + uptime monitor                              | Alerte testée   |

### Semaine 10

| Jour | Tâche                                                     | Validation         |
| ---- | --------------------------------------------------------- | ------------------ |
| J1-2 | Import catalogue agence pilote réelle · vérif qualité     | Biens réels prod   |
| J3   | Widget sur site agence pilote · theming                   | Live chez l'agence |
| J4   | k6 : 50 users simultanés 10 min                           | P95 stable         |
| J5   | Feedback agence · ajustements priorisés · **DÉMO SPRINT** | Agence validée     |

### 🚦 TEST GATE Sprint 4

| Niveau       | Testé                                              | Outils          | Seuil       |
| ------------ | -------------------------------------------------- | --------------- | ----------- |
| Unitaires    | Non-régression sprints précédents                  | Vitest          | 100% verts  |
| Intégration  | Supabase prod pooler · restore backup RÉEL testé   | Scripts         | Restore OK  |
| Fonctionnels | Health checks · deploy + rollback · alertes Sentry | CI/CD           | Rollback OK |
| E2E          | Flow complet EN PROD · charge 50 users             | Playwright + k6 | P95 stable  |

---

## SPRINT 5 — Commercialisation (S11-12)

> Modèle V1 : vente par contrat, onboarding réalisé par l'opérateur. Pas d'inscription publique.

### Semaine 11

| Jour | Tâche                                                                       | Validation         |
| ---- | --------------------------------------------------------------------------- | ------------------ |
| J1-2 | Stripe Invoicing : plans Starter/Pro · factures · webhooks paiement/relance | Facture test payée |
| J3   | Comptage requêtes/agence (Redis) · enforcement limites                      | Limite testée      |
| J4-5 | Outillage opérateur : CLI create-agency · upload CSV · clé API · logs       | Onboarding outillé |

### Semaine 12

| Jour | Tâche                                                   | Validation        |
| ---- | ------------------------------------------------------- | ----------------- |
| J1   | Doc interne : runbook onboarding · formats import · FAQ | Runbook complet   |
| J2   | Page vitrine avec démo interactive                      | Page live         |
| J3   | RGPD : mentions · TTL conversations 7j · registre       | Conformité base   |
| J4   | Onboarding agences 2 et 3 via le runbook                | Runbook validé    |
| J5   | Rétro · backlog V1.1 · **🚀 LANCEMENT**                 | V1 commercialisée |

### 🚦 TEST GATE Sprint 5 (gate de lancement)

| Niveau       | Testé                                            | Outils     | Seuil           |
| ------------ | ------------------------------------------------ | ---------- | --------------- |
| Unitaires    | Comptage requêtes · quotas par plan              | Vitest     | 100% verts      |
| Intégration  | Webhooks Stripe simulés (invoice paid/failed)    | Stripe CLI | 100% verts      |
| Fonctionnels | create-agency → clé → import → quota appliqué    | Supertest  | 100% verts      |
| E2E          | **Onboarding opérateur COMPLET (runbook suivi)** | Playwright | < 30 min chrono |

---

## Règles anti-dette de test

1. Un bug trouvé en démo = un test qui le reproduit AVANT le fix
2. Test flaky : réparé < 24h ou supprimé et réécrit — jamais de `.skip`
3. Le coverage ne baisse jamais entre deux sprints (ratchet effect)
4. `pnpm test:gate` = la commande unique qui valide un sprint

## Indicateurs post-lancement

| Catégorie  | Métriques                                                 |
| ---------- | --------------------------------------------------------- |
| Engagement | Conversations/jour · tours/conversation · taux clic fiche |
| Pertinence | % conversations avec ≥ 1 clic · feedback 👍/👎            |
| Conversion | % conversations → contact agence                          |
| Coûts      | € LLM/conversation · coût/agence · marge/plan             |
| Technique  | P95 · uptime · erreurs ingestion · fraîcheur données      |

## Critères de succès V1 (à 3 mois)

- ✅ 3+ agences payantes
- ✅ > 30 conversations/jour cumulées
- ✅ > 15% taux de clic fiche
- ✅ < 5 min installation widget
- ✅ P95 < 1.2s tenu
