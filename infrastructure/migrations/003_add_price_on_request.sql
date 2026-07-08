-- =============================================================================
-- MIGRATION 003 — « Prix sur demande »
--
-- Distingue un prix DÉLIBÉRÉMENT masqué (choix de l'agence, fréquent sur le
-- prestige/luxe) d'un prix simplement absent des données. Les deux gardent
-- price = NULL, mais price_on_request = true marque l'intention :
--   - affichage : le widget/agent annonce « Prix sur demande » (voulu),
--     au lieu d'omettre le prix (qui ressemble à une donnée manquante) ;
--   - recherche : un bien « sur demande » ne doit pas être traité comme
--     un bien à petit budget dans une requête « X € max ».
-- =============================================================================

ALTER TABLE properties
  ADD COLUMN price_on_request BOOLEAN NOT NULL DEFAULT false;
