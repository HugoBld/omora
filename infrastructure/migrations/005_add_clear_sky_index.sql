-- =============================================================================
-- MIGRATION 005 — Indice de ciel dégagé (ensoleillement)
--
-- Pourquoi une nouvelle colonne plutôt que de remplir `sunshine_hours_year` :
-- la variable `sunshine_duration` d'Open-Meteo, mesurée sur 4 villes françaises
-- face aux normales Météo-France, surestime de 60 à 90 % ET écrase les écarts
-- régionaux (Nice n'y est que 20 % plus ensoleillée que Brest, contre 70 % dans
-- la réalité). La stocker comme des « heures de soleil » serait factuellement
-- faux et dégraderait la pertinence sur une recherche « je veux du soleil ».
--
-- On stocke donc la part de ciel dégagé (100 − couverture nuageuse moyenne), qui
-- reproduit exactement l'ordre officiel des villes et conserve des écarts
-- réalistes. Repères mesurés : Nice ≈ 56, Bordeaux ≈ 45, Lille ≈ 38, Brest ≈ 36.
--
-- `sunshine_hours_year` est conservée, vide : elle pourra accueillir de vraies
-- heures d'insolation issues des normales Météo-France (appariement à la
-- station la plus proche), sans rien casser de ce qui utilise cet indice.
-- =============================================================================

ALTER TABLE properties
  ADD COLUMN clear_sky_pct_year NUMERIC(4,1)
    CHECK (clear_sky_pct_year >= 0 AND clear_sky_pct_year <= 100);

COMMENT ON COLUMN properties.clear_sky_pct_year IS
  'Part moyenne de ciel dégagé sur l''année, en % (100 = toujours dégagé). Source : Open-Meteo (couverture nuageuse). N''est PAS un nombre d''heures d''ensoleillement.';
