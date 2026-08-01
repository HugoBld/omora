import { describe, expect, it } from 'vitest';
import { createDbClient } from './client.js';

describe('createDbClient', () => {
  it('échoue explicitement sans URL de connexion (config incomplète = arrêt immédiat)', () => {
    // Mieux vaut planter au démarrage que 10 min plus tard sur la première requête.
    expect(() => createDbClient('')).toThrow(/DATABASE_URL/);
  });
});
