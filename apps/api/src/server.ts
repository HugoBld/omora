import { createApp } from './app.js';

const port = Number(process.env.PORT ?? 3000);

createApp().listen(port, () => {
  // Pino structuré arrive avec les vrais endpoints (Sprint 0, tâche 11).
  console.log(`[api] listening on http://localhost:${port}`);
});
