/* Gestión de catálogos y defensas HTTP · CR-165/RF-21. RPC/Auth simuladas. © 2026 Equipo CuidaRed – INTEC. */
import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createBackofficeCatalogosRouter } from '../src/modules/backoffice/backoffice-catalogos.js';
import { requireBackoffice } from '../src/modules/backoffice/require-backoffice.js';
import { AppError, unavailable } from '../src/lib/errors.js';
import { businessError } from '../src/lib/business-errors.js';

const actorId = 'a5027ba5-9a17-47fa-8872-1221f994a6be';
const sessionId = '73b4218e-be00-4325-a873-cd7e43df0edd';
const revision = 'a'.repeat(32);
const row = {
  id: '9007199254740993',
  version: revision,
  datos: { nombre: 'Alimentación', activo: true },
};
const auth = (aal = 'aal2') =>
  'Bearer header.' +
  Buffer.from(JSON.stringify({ sub: actorId, session_id: sessionId, aal })).toString('base64url') +
  '.verificado';
const alta = {
  datos: { nombre: 'Alimentación', activo: true },
  motivo: 'Nueva categoría de prueba',
};

function fixture({ rol = 'super_admin', handlers = {} } = {}) {
  const repository = {
    session: vi.fn(async () => ({ estado: 'ok', rol })),
    audit: vi.fn(),
    catalogosDefiniciones: vi.fn(async () => ({
      catalogos: [
        { codigo: 'tipos-necesidad', nombre: 'Categorías de necesidad', modo: 'editable' },
      ],
    })),
    catalogoListar: vi.fn(async () => ({
      data: [row],
      meta: { page: 1, limit: 25, total: 1, totalPages: 1 },
    })),
    catalogoGuardar: vi.fn(async () => row),
    ...handlers,
  };
  const onCatalogoChanged = vi.fn();
  const app = express();
  app.set('query parser', 'simple');
  app.use(express.json());
  app.use(
    '/api/admin',
    requireBackoffice({ authenticate: vi.fn(async () => ({ id: actorId })) }, repository),
    createBackofficeCatalogosRouter({ repository, onCatalogoChanged }),
  );
  app.use((_req, res) => res.status(404).end());
  app.use((error, _req, res, _next) => {
    res.status(error instanceof AppError ? error.status : 500).json({
      error: { code: error.code ?? 'INTERNAL_ERROR' },
    });
  });
  return { app, repository, onCatalogoChanged };
}
const base = '/api/admin/catalogos';
const write = (app, method = 'post', suffix = '/tipos-necesidad', body = alta, aal = 'aal2') => {
  const client = request(app);
  return client[method](base + suffix)
    .set('Authorization', auth(aal))
    .send(body);
};

describe('CR-165 / RF-21: gestión central de catálogos', () => {
  it.each(['super_admin', 'soporte', 'auditor'])(
    'permite consultar definiciones y opciones desde %s',
    async (rol) => {
      const { app, repository } = fixture({ rol });
      const definitions = await request(app).get(base).set('Authorization', auth()).expect(200);
      expect(definitions.body.data.catalogos[0].codigo).toBe('tipos-necesidad');
      await request(app)
        .get(base + '/necesidades?search=alimento&estado=inactivo&page=2&limit=50&padre=3')
        .set('Authorization', auth())
        .expect(200);
      expect(repository.catalogoListar).toHaveBeenCalledWith(
        expect.objectContaining({ actorId, sessionId, aal: 'aal2', rol }),
        'necesidades',
        { search: 'alimento', estado: 'inactivo', page: 2, limit: 50, padre: '3' },
      );
    },
  );

  it('exige sesión antes de leer o modificar opciones', async () => {
    const { app, repository } = fixture();
    await request(app).get(base).expect(401);
    await request(app)
      .post(base + '/tipos-necesidad')
      .send(alta)
      .expect(401);
    expect(repository.catalogosDefiniciones).not.toHaveBeenCalled();
    expect(repository.catalogoGuardar).not.toHaveBeenCalled();
  });

  it('usa paginación y estado predeterminados cuando no se envían filtros', async () => {
    const { app, repository } = fixture();
    await request(app)
      .get(base + '/tipos-necesidad')
      .set('Authorization', auth())
      .expect(200);
    expect(repository.catalogoListar).toHaveBeenCalledWith(
      expect.objectContaining({ actorId, sessionId }),
      'tipos-necesidad',
      { estado: 'todos', page: 1, limit: 25 },
    );
  });

  it.each(['soporte', 'auditor'])('impide a %s crear, editar o cambiar el estado', async (rol) => {
    const { app, repository, onCatalogoChanged } = fixture({ rol });
    await write(app).expect(403);
    await write(app, 'patch', '/tipos-necesidad/7', { ...alta, version: revision }).expect(403);
    await write(app, 'post', '/tipos-necesidad/7/estado', {
      activo: false,
      version: revision,
      motivo: alta.motivo,
    }).expect(403);
    expect(repository.catalogoGuardar).not.toHaveBeenCalled();
    expect(repository.audit).toHaveBeenCalledTimes(3);
    expect(onCatalogoChanged).not.toHaveBeenCalled();
  });

  it('exige MFA AAL2 para las mutaciones aunque la sesión administrativa esté admitida', async () => {
    const { app, repository } = fixture();
    const res = await write(app, 'post', '/tipos-necesidad', alta, 'aal1').expect(403);
    expect(res.body.error.code).toBe('MFA_REQUIRED');
    expect(repository.catalogoGuardar).not.toHaveBeenCalled();
  });

  it('crea con motivo y contexto real del actor, conservando identificadores bigint', async () => {
    const { app, repository, onCatalogoChanged } = fixture();
    const res = await write(app).expect(201);
    expect(res.body.data).toEqual(row);
    expect(res.headers.location).toBe(base + '/tipos-necesidad/' + row.id);
    expect(repository.catalogoGuardar).toHaveBeenCalledWith(
      expect.objectContaining({ actorId, sessionId, aal: 'aal2', rol: 'super_admin' }),
      'tipos-necesidad',
      null,
      alta.datos,
      null,
      alta.motivo,
      expect.objectContaining({ method: 'POST' }),
    );
    expect(onCatalogoChanged).toHaveBeenCalledExactlyOnceWith('tipos-necesidad');
  });

  it('envía cambios parciales con la versión consultada, sin cambiar el identificador', async () => {
    const { app, repository } = fixture();
    await write(app, 'patch', '/necesidades/' + row.id, {
      datos: { nombre: 'Comida preparada' },
      version: revision,
      motivo: alta.motivo,
    }).expect(200);
    expect(repository.catalogoGuardar.mock.calls[0].slice(1, 6)).toEqual([
      'necesidades',
      row.id,
      { nombre: 'Comida preparada' },
      revision,
      alta.motivo,
    ]);
  });

  it('desactiva sin borrar, mediante el endpoint de estado o un PATCH parcial', async () => {
    const { app, repository } = fixture();
    await write(app, 'post', '/necesidades/8/estado', {
      activo: false,
      version: revision,
      motivo: alta.motivo,
    }).expect(200);
    await write(app, 'patch', '/necesidades/8', {
      datos: { activo: true },
      version: revision,
      motivo: alta.motivo,
    }).expect(200);
    expect(repository.catalogoGuardar.mock.calls.map((args) => args[3])).toEqual([
      { activo: false },
      { activo: true },
    ]);
    await request(app)
      .delete(base + '/necesidades/8')
      .set('Authorization', auth())
      .expect(404);
    expect(repository.catalogoGuardar).toHaveBeenCalledTimes(2);
  });

  it.each([
    { ...alta, motivo: '' },
    { ...alta, motivo: 'abcd' },
    { ...alta, motivo: 'Motivo\u0000privado' },
    { ...alta, actorId },
    { ...alta, datos: {} },
    { ...alta, datos: { 'campo;drop': 'x' } },
    { ...alta, datos: { nombre: ['No se aceptan arrays'] } },
    { ...alta, datos: { nombre: { objeto: 'No se acepta' } } },
    { ...alta, datos: { nombre: 'x'.repeat(4001) } },
    { ...alta, datos: { nombre: 'Con\u0000control' } },
    { ...alta, version: revision },
  ])('rechaza una carga de creación inválida: %j', async (body) => {
    const { app, repository } = fixture();
    await write(app, 'post', '/necesidades', body).expect(422);
    expect(repository.catalogoGuardar).not.toHaveBeenCalled();
  });

  it.each([undefined, '', 'revision-vieja', 'a'.repeat(31)])(
    'exige una versión válida al editar (%s)',
    async (version) => {
      const { app, repository } = fixture();
      await write(app, 'patch', '/necesidades/1', { ...alta, version }).expect(422);
      expect(repository.catalogoGuardar).not.toHaveBeenCalled();
    },
  );

  it.each([
    'page=0',
    'limit=101',
    'page=1&page=2',
    'estado=eliminado',
    'otro=x',
    'padre=a%27or1%3D1',
  ])('rechaza filtros no admitidos: %s', async (query) => {
    const { app, repository } = fixture();
    await request(app)
      .get(base + '/necesidades?' + query)
      .set('Authorization', auth())
      .expect(422);
    expect(repository.catalogoListar).not.toHaveBeenCalled();
  });

  it('no reemplaza un conflicto ni invalida cachés cuando la escritura es rechazada', async () => {
    const { app, repository, onCatalogoChanged } = fixture({
      handlers: {
        catalogoGuardar: vi.fn(async () => {
          throw businessError('CR_BO_CATALOGO_VERSION');
        }),
      },
    });
    const res = await write(app, 'patch', '/necesidades/8', { ...alta, version: revision }).expect(
      409,
    );
    expect(res.body.error.code).toBe('CATALOG_VERSION_CONFLICT');
    expect(repository.catalogoGuardar).toHaveBeenCalledTimes(1);
    expect(onCatalogoChanged).not.toHaveBeenCalled();
  });

  it.each([
    ['CR_BO_CATALOGO_DUPLICADO', 409, 'CATALOG_DUPLICATE'],
    ['CR_BO_CATALOGO_PROTEGIDO', 403, 'CATALOG_PROTECTED'],
    ['CR_BO_CATALOGO_DEPENDENCIA', 409, 'CATALOG_DEPENDENCY'],
    ['CR_BO_CATALOGO_NO_EXISTE', 404, 'NOT_FOUND'],
    ['CR_BO_CATALOGO_INVALIDO', 422, 'INVALID_INPUT'],
  ])('traduce %s sin publicar mensajes del proveedor', async (code, status, publicCode) => {
    const { app, onCatalogoChanged } = fixture({
      handlers: {
        catalogoGuardar: vi.fn(async () => {
          throw businessError(code);
        }),
      },
    });
    const res = await write(app).expect(status);
    expect(res.body.error.code).toBe(publicCode);
    expect(onCatalogoChanged).not.toHaveBeenCalled();
  });

  it('propaga un fallo de dependencia sin informar una modificación exitosa', async () => {
    const { app, onCatalogoChanged } = fixture({
      handlers: {
        catalogoGuardar: vi.fn(async () => {
          throw unavailable();
        }),
      },
    });
    await write(app).expect(503);
    expect(onCatalogoChanged).not.toHaveBeenCalled();
  });
});
