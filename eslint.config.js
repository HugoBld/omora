// @ts-check
import eslint from '@eslint/js';
import tseslint from 'typescript-eslint';
import eslintConfigPrettier from 'eslint-config-prettier';

export default tseslint.config(
  {
    ignores: ['**/dist/**', '**/coverage/**', '**/node_modules/**', 'docs/**', 'infrastructure/**'],
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  ...tseslint.configs.stylisticTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      // Une promesse oubliée dans un pipeline d'ingestion = bug silencieux.
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      // `any` doit toujours être un choix explicite et justifié (CLAUDE.md).
      '@typescript-eslint/no-explicit-any': 'error',
    },
  },
  {
    // Le code applicatif (src/) ne doit JAMAIS dépendre d'un script de dev :
    // les scripts sont des outils locaux (démos, maintenance), hors périmètre
    // déployé. Cette règle rend la confusion impossible, pas seulement déconseillée.
    files: ['**/src/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/scripts/*', '**/scripts/**'],
              message:
                'Interdit : `scripts/` contient des outils de développement, jamais déployés. ' +
                'Déplacez la logique réutilisable dans `src/`.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['**/*.js'],
    ...tseslint.configs.disableTypeChecked,
  },
  eslintConfigPrettier,
);
