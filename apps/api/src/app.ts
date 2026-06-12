import express from 'express';

/**
 * Construit l'app Express SANS la démarrer : les tests fonctionnels (Supertest)
 * montent l'app en mémoire sans ouvrir de port.
 */
export function createApp(): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json());

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  return app;
}
