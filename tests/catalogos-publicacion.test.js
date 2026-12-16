/* Publicación administrativa y lectura PWA sin esperar al TTL · CR-165/RF-21. © 2026 Equipo CuidaRed – INTEC. */
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { AppError } from '../src/lib/errors.js';

const actor = 'a5027ba5-9a17-47fa-8872-1221f994a6be';
const sesion = '73b4218e-be00-4325-a873-cd7e43df0edd';
const usuario = 'b5027ba5-9a17-47fa-8872-1221f994a6be';
const jwt =
  'header.' +
  Buffer.from(JSON.stringify({ sub: actor, session_id: sesion, aal: 'aal2' })).toString(
    'base64url',
  ) +
  '.firma';
function setup() {
  let nombre = 'Cuidado inicial';
  let aviso;
  const rpc = vi.fn(async () => ({ items: [{ tipo_cuidado_id: 1, nombre }], total: 1 }));
  const gateway = {
    authenticate: vi.fn(async (token) => ({ id: token === jwt ? actor : usuario })),
    forToken: () => ({
      session: async () => ({ vigente: true }),
      getProfile: async () => ({ usuario_id: usuario, estado: 'activo' }),
      rpc,
    }),
  };
  const backofficeRpc = vi.fn(async (name, args) => {
    if (name === 'sesion') return { estado: 'ok', rol: 'super_admin', usuario_id: actor };
    if (name === 'catalogo_guardar') {
      if (args.p_datos.nombre === 'Duplicado')
        throw new AppError(409, 'CATALOG_DUPLICATE', 'Duplicado.');
      nombre = args.p_datos.nombre;
      return { id: '1', version: 'a'.repeat(32), datos: { nombre, activo: true } };
    }
  });
  const watchBackoffice = vi.fn((callback) => {
    aviso = callback;
    return () => {};
  });
  const app = createApp({
    env: { origins: [] },
    gateway,
    adminGateway: { backofficeRpc, watchBackoffice },
    audit: vi.fn(),
  });
  const leer = () =>
    request(app).get('/api/v1/catalogos/tipos-cuidado').auth('pwa', { type: 'bearer' });
  const guardar = (nombre) =>
    request(app)
      .post('/api/admin/catalogos/tipos-cuidado')
      .auth(jwt, { type: 'bearer' })
      .send({ datos: { nombre }, motivo: 'Cambio solicitado de catálogo' });
  return {
    leer,
    guardar,
    rpc,
    backofficeRpc,
    watchBackoffice,
    cambiarFuera: (valor) => {
      nombre = valor;
    },
    aviso: (tema) => aviso(tema),
  };
}

describe('Catálogos publicados entre Backoffice y PWA', () => {
  it('una escritura confirmada invalida la lectura de PWA en la misma instancia', async () => {
    const f = setup();
    await f.leer().expect(200);
    await f.leer().expect(200);
    expect(f.rpc).toHaveBeenCalledTimes(1);
    await f.guardar('Cuidado publicado').expect(201);
    const siguiente = await f.leer().expect(200);
    expect(siguiente.body.data[0].nombre).toBe('Cuidado publicado');
    expect(siguiente.headers['cache-control']).toBe('no-store');
    expect(f.rpc).toHaveBeenCalledTimes(2);
    expect(f.backofficeRpc).toHaveBeenCalledWith(
      'catalogo_guardar',
      expect.objectContaining({
        p_actor: actor,
        p_sesion: sesion,
        p_aal: 'aal2',
        p_catalogo: 'tipos-cuidado',
        p_id: null,
      }),
    );
  });
  it('la señal de otra instancia y la recuperación invalidan la caché sin desactivar su protección de cargas', async () => {
    const f = setup();
    await f.leer().expect(200);
    f.cambiarFuera('Cambio externo');
    f.aviso('logs');
    expect((await f.leer()).body.data[0].nombre).toBe('Cuidado inicial');
    f.aviso('catalogos');
    expect((await f.leer()).body.data[0].nombre).toBe('Cambio externo');
    f.cambiarFuera('Cambio durante interrupción');
    f.aviso('recuperado');
    expect((await f.leer()).body.data[0].nombre).toBe('Cambio durante interrupción');
    expect(f.watchBackoffice).toHaveBeenCalledTimes(1);
    expect(f.rpc).toHaveBeenCalledTimes(3);
  });
  it('una escritura rechazada no invalida ni publica un falso éxito', async () => {
    const f = setup();
    await f.leer().expect(200);
    await f.guardar('Duplicado').expect(409);
    expect((await f.leer()).body.data[0].nombre).toBe('Cuidado inicial');
    expect(f.rpc).toHaveBeenCalledTimes(1);
  });
});
