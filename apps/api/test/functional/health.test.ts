import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';

describe('GET /health', () => {
  it('répond 200 avec { status: "ok" }', async () => {
    const res = await request(createApp()).get('/health');

    const body: unknown = res.body;
    expect(res.status).toBe(200);
    expect(body).toEqual({ status: 'ok' });
  });
});
