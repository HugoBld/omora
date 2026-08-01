import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      {
        // Unitaires : logique pure, co-localisés avec le code (src/**/*.test.ts), < 30s au total.
        test: {
          name: 'unit',
          include: ['{apps,packages}/*/src/**/*.test.ts'],
        },
      },
      {
        // Intégration : vrais services via Testcontainers, APIs externes mockées via MSW.
        test: {
          name: 'integration',
          include: ['{apps,packages}/*/test/integration/**/*.test.ts'],
          testTimeout: 60_000,
          hookTimeout: 120_000,
          // Un conteneur Postgres par fichier : les démarrer en parallèle sature
          // Docker et fait expirer les hooks. On exécute donc les fichiers en série.
          fileParallelism: false,
        },
      },
      {
        // Fonctionnels : endpoints HTTP réels via Supertest.
        test: {
          name: 'functional',
          include: ['apps/*/test/functional/**/*.test.ts'],
          testTimeout: 30_000,
        },
      },
    ],
    coverage: {
      provider: 'v8',
      include: ['{apps,packages}/*/src/**'],
      // Exclus : tests, points d'entrée (barrels index, server bootstrap) et
      // définitions de types — aucune logique à couvrir.
      exclude: ['**/*.test.ts', '**/index.ts', '**/*.types.ts', '**/server.ts'],
      thresholds: {
        lines: 80,
        functions: 80,
        branches: 80,
        statements: 80,
      },
    },
  },
});
