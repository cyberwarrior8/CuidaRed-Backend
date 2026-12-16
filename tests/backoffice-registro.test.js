/* BO-09 / CUIDARED-021: alta asistida, reglas de prueba y aislamiento. Supabase/Auth interceptados. */
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { AppError, unavailable } from '../src/lib/errors.js';

const actor = 'a5027ba5-9a17-47fa-8872-1221f994a6be';
const sesion = '73b4218e-be00-4325-a873-cd7e43df0edd';
const titular = 'b5027ba5-9a17-47fa-8872-1221f994a6be';
const auth =
  'Bearer header.' +
  Buffer.from(JSON.stringify({ sub: actor, session_id: sesion, aal: 'aal2' })).toString(
    'base64url',
  ) +
  '.prueba';
const datos = {
  nombre: 'Fundación sintética',
  categoria_cuenta_id: 4,
  municipio_cod: '0101',
  idempotencia: 'c5027ba5-9a17-47fa-8872-1221f994a6be',
  motivo: 'Alta asistida de prueba',
  titular: {
    correo: 'titular@example.test',
    cedula: '00112345678',
    nombres: 'Persona',
    apellidos: 'De prueba',
  },
};
function fixture(handlers = {}, rol = 'super_admin') {
  const rpc = vi.fn(async (name, args) => {
    if (handlers[name]) return handlers[name](args);
    if (name === 'sesion') return { estado: 'ok', rol };
    if (name === 'registro_preparar')
      return { usuario_existe: true, usuario_id: titular, confirmado: true, invitado: false };
    if (name === 'registro_crear') return { cuenta_id: '9007199254740993', repetida: false };
    if (name === 'prueba_reglas')
      return {
        duracion_dias: 9,
        max_extensiones: 2,
        max_dias_extension: 14,
        dias_permitidos: [7, 14],
      };
    return {};
  });
  const adminGateway = {
    backofficeRpc: rpc,
    inviteUser: vi.fn(async () => ({ id: titular })),
    resendInvitation: vi.fn(async () => 'enviada'),
  };
  const gateway = { authenticate: vi.fn(async () => ({ id: actor })) };
  const app = createApp({
    env: { origins: ['http://localhost:5174'], SUPABASE_URL: 'https://test.supabase.co' },
    gateway,
    adminGateway,
    audit: vi.fn(),
  });
  return { app, rpc, adminGateway };
}
const alta = (app, body = datos) =>
  request(app).post('/api/admin/cuentas').set('Authorization', auth).send(body);

describe('BO-09: alta asistida de organizaciones', () => {
  it('reutiliza una identidad existente y crea la cuenta con contexto del operador y motivo', async () => {
    const { app, rpc, adminGateway } = fixture();
    const r = await alta(app).expect(201);
    expect(r.headers.location).toBe('/api/admin/cuentas/9007199254740993');
    expect(r.body.data).toMatchObject({
      cuenta_id: '9007199254740993',
      titular_existente: true,
      invitacion: 'en_app',
    });
    expect(adminGateway.inviteUser).not.toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledWith(
      'registro_crear',
      expect.objectContaining({
        p_actor: actor,
        p_sesion: sesion,
        p_aal: 'aal2',
        p_motivo: datos.motivo,
        p_datos: expect.objectContaining({
          titular: datos.titular,
          idempotencia: datos.idempotencia,
        }),
      }),
    );
  });
  it('invita a una persona nueva solo después de validar permiso y datos de negocio', async () => {
    const { app, rpc, adminGateway } = fixture({
      registro_preparar: () => ({ usuario_existe: false }),
    });
    await alta(app).expect(201);
    expect(adminGateway.inviteUser).toHaveBeenCalledExactlyOnceWith({
      email: datos.titular.correo,
      cedula: datos.titular.cedula,
      nombres: datos.titular.nombres,
      apellidos: datos.titular.apellidos,
    });
    expect(rpc.mock.calls.map(([n]) => n).indexOf('registro_preparar')).toBeLessThan(
      rpc.mock.calls.map(([n]) => n).indexOf('registro_crear'),
    );
  });
  it('continúa una invitación Auth previa sin crear otra identidad', async () => {
    const { app, adminGateway } = fixture({
      registro_preparar: () => ({
        usuario_existe: true,
        usuario_id: titular,
        confirmado: false,
        invitado: true,
      }),
    });
    await alta(app).expect(201);
    expect(adminGateway.resendInvitation).toHaveBeenCalledExactlyOnceWith({
      id: titular,
      email: datos.titular.correo,
    });
    expect(adminGateway.inviteUser).not.toHaveBeenCalled();
  });
  it('un correo de autorregistro sin confirmar conserva su recorrido de activación', async () => {
    const { app, rpc, adminGateway } = fixture({
      registro_preparar: () => ({ usuario_existe: true, confirmado: false, invitado: false }),
    });
    const r = await alta(app).expect(409);
    expect(r.body.error.code).toBe('OWNER_EMAIL_UNVERIFIED');
    expect(adminGateway.inviteUser).not.toHaveBeenCalled();
    expect(rpc.mock.calls.some(([n]) => n === 'registro_crear')).toBe(false);
  });
  it('un reintento ya confirmado devuelve la misma cuenta sin reenviar correo', async () => {
    const { app, rpc, adminGateway } = fixture({
      registro_preparar: () => ({ cuenta_id: '12', repetida: true }),
    });
    const r = await alta(app).expect(201);
    expect(r.body.data).toMatchObject({
      cuenta_id: '12',
      repetida: true,
      invitacion: 'ya_registrada',
    });
    expect(adminGateway.inviteUser).not.toHaveBeenCalled();
    expect(rpc.mock.calls.some(([n]) => n === 'registro_crear')).toBe(false);
  });
  it.each(['soporte', 'auditor'])(
    'rechaza alta desde %s antes de preparar la invitación',
    async (rol) => {
      const { app, rpc, adminGateway } = fixture({}, rol);
      await alta(app).expect(403);
      expect(rpc.mock.calls.some(([n]) => n.startsWith('registro_'))).toBe(false);
      expect(adminGateway.inviteUser).not.toHaveBeenCalled();
    },
  );
  it('exige sesión y MFA', async () => {
    const { app } = fixture({ sesion: () => ({ estado: 'mfa' }) });
    await request(app).post('/api/admin/cuentas').send(datos).expect(401);
    const r = await alta(app).expect(403);
    expect(r.body.error.code).toBe('MFA_REQUIRED');
  });
  it('un conflicto de identidad no invoca Auth ni crea una cuenta', async () => {
    const { app, rpc, adminGateway } = fixture({
      registro_preparar: () => {
        throw new AppError(409, 'OWNER_IDENTITY_CONFLICT', 'Datos incompatibles.');
      },
    });
    await alta(app).expect(409);
    expect(adminGateway.inviteUser).not.toHaveBeenCalled();
    expect(rpc.mock.calls.some(([n]) => n === 'registro_crear')).toBe(false);
  });
  it('no informa una cuenta creada si falla el envío de la invitación nueva', async () => {
    const { app, rpc, adminGateway } = fixture({
      registro_preparar: () => ({ usuario_existe: false }),
    });
    adminGateway.inviteUser.mockRejectedValue(unavailable());
    await alta(app).expect(503);
    expect(rpc.mock.calls.some(([n]) => n === 'registro_crear')).toBe(false);
  });
  it.each([
    { plan_id: 1 },
    { titular: { ...datos.titular, rol: 'super_admin' } },
    { motivo: '' },
    { idempotencia: 'no-es-uuid' },
  ])('rechaza campos manipulados o incompletos: %j', async (cambio) => {
    const { app, rpc } = fixture();
    await alta(app, { ...datos, ...cambio }).expect(422);
    expect(rpc.mock.calls.some(([n]) => n.startsWith('registro_'))).toBe(false);
  });
  it('normaliza el correo y mantiene como texto los bigint del resultado', async () => {
    const { app, rpc } = fixture();
    await alta(app, {
      ...datos,
      titular: { ...datos.titular, correo: ' TITULAR@EXAMPLE.TEST ' },
    }).expect(201);
    expect(rpc).toHaveBeenCalledWith(
      'registro_preparar',
      expect.objectContaining({
        p_datos: expect.objectContaining({
          titular: expect.objectContaining({ correo: 'titular@example.test' }),
        }),
      }),
    );
  });
});

describe('Reglas de pruebas gratuitas', () => {
  it.each(['super_admin', 'soporte', 'auditor'])(
    'lee límites vigentes como %s sin ampliar acceso a configuración',
    async (rol) => {
      const { app, rpc } = fixture({}, rol);
      const r = await request(app)
        .get('/api/admin/pruebas/reglas?cuenta=12')
        .set('Authorization', auth)
        .expect(200);
      expect(r.body.data.dias_permitidos).toEqual([7, 14]);
      expect(rpc).toHaveBeenCalledWith(
        'prueba_reglas',
        expect.objectContaining({ p_cuenta: '12' }),
      );
    },
  );
  it('rechaza filtros desconocidos', async () => {
    const { app } = fixture();
    await request(app)
      .get('/api/admin/pruebas/reglas?rol=super_admin')
      .set('Authorization', auth)
      .expect(422);
  });
});
