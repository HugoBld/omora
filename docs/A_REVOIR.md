# À REVOIR — décisions différées & dette assumée

> Registre unique des sujets volontairement **reportés**, à traiter avant la mise
> en production ou au sprint indiqué. Rien ici n'est un oubli : ce sont des choix
> de séquencement, tracés pour ne pas les perdre.

## 🔴 Enrichissement simulé (le plus important)

**État V1 (Sprint 0) : l'enrichissement géo/météo/risques est SIMULÉ.**

- Les **biens** (récupérés des sites clients via API) sont **réels et exacts** — ça, ce n'est PAS simulé.
- L'**enrichissement** (distances aux POI, ensoleillement, risques naturels) est
  rempli par un `SimulatedEnricher` avec des valeurs plausibles mais **non exactes**.
- **Toutes les colonnes cibles existent déjà en base** (vérifié : 28 colonnes —
  distances, `clear_sky_pct_year`, risques, tags/profils IA, `embedding_text`,
  `geo_enriched_at`/`ai_enriched_at`). Peupler pour de vrai plus tard = brancher
  un `RealEnricher` derrière la même interface, **sans changer le schéma ni le pipeline**.

**À faire avant la prod :** choisir et brancher la vraie source d'enrichissement.
Ce ne sera peut-être pas Open-Meteo — l'architecture est volontairement agnostique
(interface `Enricher`, endpoints configurables). Les clients réels Overpass /
Open-Meteo / Géorisques sont **déjà écrits et testés** dans `packages/geo`, prêts à
servir de première implémentation du `RealEnricher`.

## 🟠 Sujets liés à l'enrichissement (à trancher au branchement réel)

| Sujet                          | Détail                                                                                                                                      | Quand                         |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| **Source d'enrichissement**    | Open-Meteo, une alternative, ou de l'auto-hébergé — à décider                                                                               | avant prod                    |
| **Services géo auto-hébergés** | `overpass-api.de` nous rate-limite (429). Overpass à auto-héberger sur le VPS                                                               | Sprint 4                      |
| **Temps de trajet réel**       | Haversine n'est qu'un **pré-filtre** (trompeur en montagne/rivière). Ajouter un moteur de routage (OSRM/Valhalla) + colonnes `time_*_min`   | Sprint 4                      |
| **Stratégie de hash**          | `modified` est bumpé par les imports auto WordPress → risque de retraiter pour rien. Piste : hash par domaine (géo vs contenu)              | au branchement enrichissement |
| **Licence Open-Meteo**         | API gratuite = usage non commercial. Vérifier les conditions commerciales si on garde Open-Meteo                                            | avant prod                    |
| **Embeddings réel vs simulé**  | Le vecteur d'embedding alimente la recherche sémantique (Qdrant). Simulé = recherche factice. Décider réel (OpenAI, ~0,10 €/1000) vs simulé | au Lot J (recherche)          |

## 🟡 Autres pistes notées

| Sujet                   | Détail                                                                                                                                                 | Quand       |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------- |
| **Plugin WordPress**    | Un plugin côté client normaliserait et pousserait les biens (nouveau `source_type`), réglant à la source les champs manquants ET l'instabilité du hash | idée future |
| **Ingestion découplée** | Passer d'un enrichissement « en ligne » à une file/worker à débit contrôlé (résilience, politesse envers les API)                                      | Sprint 4    |

---

_Ce fichier est la source de vérité des reports. Toute décision différée y est ajoutée._
