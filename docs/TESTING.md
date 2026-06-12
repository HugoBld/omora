# TESTING — Stratégie de test complète

## Les 4 niveaux

```mermaid
graph BT
    U[1 · Unitaires<br/>Vitest · logique pure · &lt; 30s<br/>À CHAQUE COMMIT] --> I[2 · Intégration<br/>Testcontainers + MSW · vrais services<br/>À CHAQUE PR]
    I --> F[3 · Fonctionnels<br/>Supertest · endpoints HTTP réels<br/>À CHAQUE PR]
    F --> E[4 · End-to-End<br/>Playwright · navigateur réel · staging<br/>AVANT CHAQUE GATE]
```

## Stack de test

| Outil                     | Rôle                                                                                                | Périmètre                 |
| ------------------------- | --------------------------------------------------------------------------------------------------- | ------------------------- |
| **Vitest**                | Framework principal (rapide, compatible monorepo)                                                   | Tous les packages         |
| **Testcontainers**        | Vrais containers Docker (Postgres, Redis, Typesense, Qdrant) pendant les tests                      | Tests d'intégration       |
| **MSW**                   | Intercepte les appels HTTP sortants (Claude, OpenAI, OSM, Météo) — zéro crédit API consommé en test | packages/ai, packages/geo |
| **Supertest**             | Requêtes HTTP réelles sur Express monté en mémoire                                                  | apps/api                  |
| **React Testing Library** | Tests composants widget sans navigateur                                                             | apps/widget               |
| **Playwright**            | Navigateur réel, flow utilisateur complet                                                           | E2E sur staging           |
| **k6**                    | Tests de charge (latences P95 sous 50 users simultanés)                                             | Gates 1, 2, 4             |
| **Faker.js**              | 200 biens fictifs réalistes (seed)                                                                  | scripts/seed.ts           |

## Organisation par package

### packages/core

- Schémas Zod : champs requis, formats, contraintes
- Sérialisation des types

### packages/ingestion

- normalize() de chaque adaptateur avec fixtures réelles anonymisées
- WordPress : 3 fixtures (Houzez, ACF custom, meta natif)
- computeHash() : idempotence stricte
- Pipeline complet : Testcontainers (vrai Postgres) + MSW (géo + LLM mockés)
- Jamais de crash sur données incomplètes : warning + ingestion partielle

### packages/search

- RRF : listes vides, un seul résultat, doublons entre listes
- Query builders : 15 cas chacun (critères → filtres générés)
- Business rules : exclusion must_have, bonus nice_to_have
- Intégration : Typesense et Qdrant réels via Testcontainers

### packages/ai

- Extraction critères : 20 messages types → JSON attendu (snapshot tests)
- Réponse agent : contient bien les ids des biens passés en contexte
- Erreurs : rate limit, timeout, réponse malformée → fallback gracieux
- Budget tokens respecté (contexte biens < 500 tokens)

### packages/geo

- Chaque client avec fixture JSON réelle
- Distances en mètres, arrondis corrects
- Timeout 5s + API down → null, jamais d'erreur fatale

### apps/api

- POST /properties : 201 + bien dans les 3 stores, 422 si invalide, upsert si doublon
- POST /search : top 5, cache hit/miss, filtres stricts inviolables
- GET /chat/stream : séquence SSE (criteria → results → tokens → done)
- Auth : 401 clé invalide, 429 quota dépassé
- **Isolation tenant : agence A ne voit JAMAIS les biens de B (tests sécurité dédiés)**

### apps/widget

- Render initial, envoi message, streaming progressif, fiches
- Responsive 320px, Shadow DOM isolé du CSS hôte

## Scripts

```json
{
  "test:unit": "vitest run --project unit",
  "test:integration": "vitest run --project integration",
  "test:functional": "vitest run --project functional",
  "test:e2e": "playwright test",
  "test:gate": "pnpm test:unit && pnpm test:integration && pnpm test:functional && pnpm test:e2e",
  "test:coverage": "vitest run --coverage"
}
```

## Déclenchements CI

| Événement     | Suites lancées                                          |
| ------------- | ------------------------------------------------------- |
| Chaque commit | unit (< 30s)                                            |
| Chaque PR     | unit + integration + functional + coverage ≥ 80%        |
| Merge main    | tout + deploy staging + e2e staging                     |
| Fin de sprint | `pnpm test:gate` + démo manuelle + validation explicite |

## Règles anti-dette

1. **Bug trouvé = test d'abord** : le test qui reproduit le bug est écrit AVANT le fix
2. **Zéro flaky** : un test instable est réparé sous 24h ou réécrit — jamais de `.skip`
3. **Ratchet coverage** : le seuil de coverage est verrouillé au niveau atteint, il ne peut que monter
4. **Zéro test ignoré dans un gate** : 100% verts ou le sprint suivant n'ouvre pas
