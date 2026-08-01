/**
 * Interface de log minimale, volontairement identique à la signature de Pino
 * (`logger.warn({ champs }, 'message')`).
 *
 * Un package de bibliothèque ne doit pas imposer son logger à l'application :
 * l'orchestrateur reçoit celui qu'on lui donne. `apps/api` y injectera une vraie
 * instance Pino, sans aucune adaptation puisque la signature est la même.
 */
export interface Logger {
  /** Étapes et bilans normaux du pipeline (ex. « sync terminé »). */
  info(data: Record<string, unknown>, msg: string): void;
  /** Anomalie NON bloquante — le traitement continue (ex. bien ignoré pour donnée invalide). */
  warn(data: Record<string, unknown>, msg: string): void;
  /** Échec réel nécessitant une intervention. */
  error(data: Record<string, unknown>, msg: string): void;
}

/**
 * Logger de repli, utilisé si l'appelant n'en fournit pas.
 * Émet du JSON sur la sortie standard — même forme structurée que Pino, pour que
 * les scripts et les tests restent lisibles sans dépendance supplémentaire.
 */
export const consoleLogger: Logger = {
  info: (data, msg) => console.log(JSON.stringify({ level: 'info', msg, ...data })),
  warn: (data, msg) => console.warn(JSON.stringify({ level: 'warn', msg, ...data })),
  error: (data, msg) => console.error(JSON.stringify({ level: 'error', msg, ...data })),
};

/** Logger silencieux (tests : évite de polluer la sortie). */
export const silentLogger: Logger = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};
