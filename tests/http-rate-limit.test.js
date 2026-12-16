/* Límites HTTP y ausencia de ciclos de logs/preflight · RF-21/BO-19. © 2026 Equipo CuidaRed – INTEC. */
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';

const origin = 'http://localhost:5174';
function setup() {
  const backofficeRpc = vi.fn().mockResolvedValue(undefined);
  const gateway = { authenticate: vi.fn() };
  const audit = vi.fn();
  const app = createApp({
    env: { origins: [origin] },
    gateway,
    adminGateway: { backofficeRpc },
    audit,
  });
  return { app, gateway, audit, backofficeRpc };
}

describe('RF-21 / BO-19: límite y actualización del panel sin realimentación', () => {
  it('las lecturas CORS del panel no generan logs por sus preflights', async () => {
    const { app, backofficeRpc } = setup();
    for (const path of ['/api/admin/logs', '/api/admin/resumen', '/api/admin/supervision']) {
      const res = await request(app)
        .options(path)
        .set('Origin', origin)
        .set('Access-Control-Request-Method', 'GET')
        .set('Access-Control-Request-Headers', 'authorization,content-type')
        .expect(204);
      expect(res.headers['access-control-allow-origin']).toBe(origin);
    }
    // Cada log persistido emite la señal que antes volvía a cargar el panel.
    expect(backofficeRpc).not.toHaveBeenCalled();
  });

  it('conserva el registro de un origen denegado y de una sesión inválida', async () => {
    const { app, backofficeRpc } = setup();
    await request(app)
      .options('/api/admin/logs')
      .set('Origin', 'https://ajeno.example.test')
      .set('Access-Control-Request-Method', 'GET')
      .expect(403);
    await request(app).get('/api/v1/me').set('Origin', origin).expect(401);
    expect(backofficeRpc).toHaveBeenCalledWith('log', {
      p_evento: expect.objectContaining({
        metodo: 'OPTIONS',
        http_status: 403,
        detalle_sanitizado: expect.objectContaining({ code: 'ORIGIN_DENIED' }),
      }),
    });
    expect(backofficeRpc).toHaveBeenCalledWith('log', {
      p_evento: expect.objectContaining({
        metodo: 'GET',
        http_status: 401,
        detalle_sanitizado: expect.objectContaining({ code: 'INVALID_SESSION' }),
      }),
    });
  });

  it('mantiene 120 solicitudes/minuto y permite leer Retry-After desde la PWA', async () => {
    const { app, gateway, backofficeRpc } = setup();
    for (let i = 0; i < 120; i++) await request(app).get('/health/live').expect(200);
    const res = await request(app)
      .get('/api/v1/me')
      .set('Origin', origin)
      .auth('no-usar-antes-del-limite', { type: 'bearer' })
      .expect(429);
    expect(res.body.error.code).toBe('RATE_LIMITED');
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
    expect(Number(res.headers['retry-after'])).toBeLessThanOrEqual(60);
    expect(res.headers['ratelimit']).toBeTruthy();
    expect(res.headers['x-ratelimit-scope']).toBe('api');
    const exposed = res.headers['access-control-expose-headers'].toLowerCase();
    expect(exposed).toContain('retry-after');
    expect(exposed).toContain('ratelimit');
    expect(exposed).toContain('x-ratelimit-scope');
    expect(exposed).toContain('x-request-id');
    expect(gateway.authenticate).not.toHaveBeenCalled();
    expect(backofficeRpc).toHaveBeenCalledWith('log', {
      p_evento: expect.objectContaining({
        http_status: 429,
        detalle_sanitizado: expect.objectContaining({ code: 'RATE_LIMITED' }),
      }),
    });
  });
});
