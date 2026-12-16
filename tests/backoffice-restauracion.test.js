/* BO-01/RF-09: restauración neutral sin renovar sesiones ni silenciar denegaciones. © 2026 Equipo CuidaRed – INTEC. */
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { AppError, unavailable } from '../src/lib/errors.js';

const actor = 'a5027ba5-9a17-47fa-8872-1221f994a6be';
const sesion = '73b4218e-be00-4325-a873-cd7e43df0edd';
const jwt =
  'header.' +
  Buffer.from(JSON.stringify({ sub: actor, session_id: sesion, aal: 'aal2' })).toString(
    'base64url',
  ) +
  '.firma';
const perfil = {
  estado: 'ok',
  usuario_id: actor,
  rol: 'super_admin',
  nombre: 'Persona sintética',
  correo: 'operador@example.test',
};
const ruta = '/api/admin/sesion/restaurar';
function fixture(resultado = perfil) {
  const backofficeRpc = vi.fn(async (name) => (name === 'sesion' ? resultado : undefined));
  const gateway = { authenticate: vi.fn(async () => ({ id: actor })) };
  const audit = vi.fn();
  const app = createApp({ env: { origins: [] }, gateway, adminGateway: { backofficeRpc }, audit });
  return { app, backofficeRpc, gateway, audit };
}
const restaurar = (app) => request(app).get(ruta).auth(jwt, { type: 'bearer' });

describe('BO-01: inicio con una sesión guardada', () => {
  it.each([undefined, 'Basic invalido', 'Bearer sin-claims'])(
    'una sesión ausente/incompleta (%s) vuelve al ingreso sin error',
    async (header) => {
      const f = fixture();
      const req = request(f.app).get(ruta);
      if (header) req.set('Authorization', header);
      const res = await req.expect(204);
      expect(res.text).toBe('');
      expect(f.backofficeRpc).not.toHaveBeenCalled();
      expect(f.audit).not.toHaveBeenCalled();
    },
  );
  it('un token Auth vencido no se restaura ni se presenta como un fallo de arranque', async () => {
    const f = fixture();
    f.gateway.authenticate.mockRejectedValue(
      new AppError(401, 'INVALID_SESSION', 'Sesión vencida.'),
    );
    await restaurar(f.app).expect(204);
    expect(f.backofficeRpc).not.toHaveBeenCalled();
    expect(f.audit).not.toHaveBeenCalled();
  });
  it('el vencimiento por inactividad no renueva la sesión y no genera api.request denied', async () => {
    const f = fixture({ estado: 'expirada' });
    await restaurar(f.app).expect(204);
    expect(f.backofficeRpc).toHaveBeenCalledExactlyOnceWith(
      'sesion',
      expect.objectContaining({ p_actor: actor, p_sesion: sesion, p_accion: 'validar' }),
    );
    expect(f.audit).not.toHaveBeenCalled();
  });
  it('solo entrega el perfil si la sesión sigue admitida y vigente', async () => {
    const f = fixture();
    const res = await restaurar(f.app).expect(200);
    expect(res.body).toEqual({ data: { estado: 'ok', perfil } });
    expect(res.headers['cache-control']).toBe('no-store');
    expect(f.backofficeRpc).toHaveBeenCalledExactlyOnceWith(
      'sesion',
      expect.objectContaining({ p_accion: 'validar' }),
    );
  });
  it('MFA pendiente devuelve solo la necesidad de verificar, sin perfil ni acceso operativo', async () => {
    const f = fixture({ estado: 'mfa', nombre: 'No debe salir' });
    const res = await restaurar(f.app).expect(200);
    expect(res.body).toEqual({ data: { estado: 'mfa' } });
    await request(f.app).get('/api/admin/me').auth(jwt, { type: 'bearer' }).expect(403);
  });
  it('una identidad sin autorización sigue rechazada y registrada', async () => {
    const f = fixture({ estado: 'denegado' });
    const res = await restaurar(f.app).expect(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
    expect(f.audit).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'api.request', result: 'denied', code: 'FORBIDDEN' }),
    );
    expect(f.backofficeRpc).toHaveBeenCalledWith(
      'log',
      expect.objectContaining({ p_evento: expect.objectContaining({ http_status: 403 }) }),
    );
  });
  it('una caída de la dependencia sigue siendo visible y no se confunde con vencimiento', async () => {
    const f = fixture();
    f.gateway.authenticate.mockRejectedValue(unavailable());
    const res = await restaurar(f.app).expect(503);
    expect(res.body.error.code).toBe('DEPENDENCY_UNAVAILABLE');
    expect(f.audit).toHaveBeenCalledWith(
      expect.objectContaining({ result: 'error', code: 'DEPENDENCY_UNAVAILABLE' }),
    );
  });
  it('las rutas protegidas conservan su 401 y registro ante la misma sesión vencida', async () => {
    const f = fixture({ estado: 'expirada' });
    await request(f.app).get('/api/admin/me').auth(jwt, { type: 'bearer' }).expect(401);
    expect(f.audit).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'api.request', result: 'denied', code: 'INVALID_SESSION' }),
    );
  });
});
