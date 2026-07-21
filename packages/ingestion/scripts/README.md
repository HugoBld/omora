# scripts/ — outils de développement (jamais déployés)

Ce dossier contient des **outils manuels destinés au poste de développement**. Ce n'est
pas du code applicatif.

## Règles

1. **Jamais importé par `src/`.** Une règle ESLint (`no-restricted-imports`) fait
   échouer le lint si un fichier de `src/` importe quoi que ce soit d'ici. Si une
   logique doit être partagée, elle appartient à `src/`, et le script l'appelle.
2. **Jamais déployé.** Le champ `exports` du `package.json` n'expose que
   `./src/index.ts` : ce dossier est hors du périmètre publié du package.
3. **Local uniquement.** Un script qui écrit en base doit vérifier au démarrage
   qu'il vise bien une base locale et refuser de s'exécuter sinon.
4. **Lancé explicitement à la main.** Aucun script d'ici ne tourne en CI ni au
   démarrage de l'application.

## Scripts disponibles

| Script           | Commande           | Rôle                                                                                                                                            |
| ---------------- | ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `ingest-demo.ts` | `pnpm ingest:demo` | Synchronise un vrai site WordPress vers le Postgres de dev, et affiche le bilan. Sert aussi à peupler la base pour travailler sur la recherche. |

## Ce qui tournera en production (pour éviter la confusion)

La synchronisation réelle sera déclenchée par le **planificateur de syncs** ou un
**endpoint de l'API**, en lisant les sources depuis la table `ingestion_sources`.
Elle appellera le même code de `src/` (`ingestSource`, `fetchWordPressPages`) —
mais jamais un fichier de ce dossier.
