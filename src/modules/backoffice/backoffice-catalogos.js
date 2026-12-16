/* Catálogos administrados desde Backoffice · CR-165/RF-21. © 2026 Equipo CuidaRed – INTEC. */
import { Router } from 'express';
import { z } from 'zod';
import { AppError } from '../../lib/errors.js';
import { registerBusinessErrors } from '../../lib/business-errors.js';
import { motivo, parse } from './backoffice-schemas.js';
import { requireRole } from './require-backoffice.js';

registerBusinessErrors({
  CR_BO_CATALOGO_DUPLICADO: {
    status: 409,
    publicCode: 'CATALOG_DUPLICATE',
    message: 'Ya existe una opción con esos datos en el catálogo.',
  },
  CR_BO_CATALOGO_PROTEGIDO: {
    status: 403,
    publicCode: 'CATALOG_PROTECTED',
    message: 'Esta opción está protegida porque participa en reglas de funcionamiento.',
  },
  CR_BO_CATALOGO_VERSION: {
    status: 409,
    publicCode: 'CATALOG_VERSION_CONFLICT',
    message: 'Otra persona actualizó esta opción. Vuelve a consultarla antes de guardar.',
  },
  CR_BO_CATALOGO_NO_EXISTE: {
    status: 404,
    publicCode: 'NOT_FOUND',
    message: 'La opción del catálogo no existe.',
  },
  CR_BO_CATALOGO_DEPENDENCIA: {
    status: 409,
    publicCode: 'CATALOG_DEPENDENCY',
    message: 'Revisa las opciones relacionadas antes de desactivar o cambiar este registro.',
  },
  CR_BO_CATALOGO_INVALIDO: {
    status: 422,
    publicCode: 'INVALID_INPUT',
    message: 'Revisa los campos de la opción del catálogo.',
  },
});

const vacio = z.strictObject({});
const nombre = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/);
const id = z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/);
const version = z.string().regex(/^[a-f0-9]{32}$/);
const texto = z
  .string()
  .max(4000)
  .refine((value) => !/\p{Cc}/u.test(value.replaceAll('\n', '')));
const datos = z
  .record(
    z.string().regex(/^[a-z][a-z0-9_]{0,63}$/),
    z.union([texto, z.number().finite(), z.boolean(), z.null()]),
  )
  .refine((value) => Object.keys(value).length > 0 && Object.keys(value).length <= 24);
const alta = z.strictObject({ datos, motivo });
const edicion = alta.extend({ version });
const estado = z.strictObject({ activo: z.boolean(), version, motivo });
const positivo = (max) =>
  z
    .string()
    .regex(/^[1-9][0-9]*$/)
    .transform(Number)
    .pipe(z.int().min(1).max(max));
const consulta = z.strictObject({
  search: z.string().trim().max(120).optional(),
  estado: z.enum(['todos', 'activo', 'inactivo']).default('todos'),
  page: positivo(1_000_000).default(1),
  limit: positivo(100).default(25),
  padre: id.optional(),
});

/** Montar después de requireBackoffice: la RPC vuelve a validar sesión, rol y MFA. */
export function createBackofficeCatalogosRouter({ repository, onCatalogoChanged }) {
  const router = Router();
  const context = (res) => res.locals.backoffice;
  const catalogo = (req) => parse(nombre, req.params.catalogo);
  const exigirMfa = (_req, res, next) => {
    if (context(res).aal !== 'aal2')
      throw new AppError(
        403,
        'MFA_REQUIRED',
        'Verifica tu identidad antes de cambiar el catálogo.',
      );
    next();
  };
  const guardar = async (req, res, crear = false, cambiarEstado = false) => {
    const nombreCatalogo = catalogo(req);
    const identificador = crear ? null : parse(id, req.params.id);
    const body = parse(cambiarEstado ? estado : crear ? alta : edicion, req.body);
    const row = await repository.catalogoGuardar(
      context(res),
      nombreCatalogo,
      identificador,
      cambiarEstado ? { activo: body.activo } : body.datos,
      crear ? null : body.version,
      body.motivo,
      req,
    );
    await onCatalogoChanged?.(nombreCatalogo);
    if (crear && row?.id !== undefined)
      res.location('/api/admin/catalogos/' + nombreCatalogo + '/' + encodeURIComponent(row.id));
    res.status(crear ? 201 : 200).json({ data: row });
  };

  router.get('/catalogos', async (req, res) => {
    parse(vacio, req.query);
    res.json({ data: await repository.catalogosDefiniciones(context(res)) });
  });
  router.get('/catalogos/:catalogo', async (req, res) => {
    const result = await repository.catalogoListar(
      context(res),
      catalogo(req),
      parse(consulta, req.query),
    );
    res.json(result);
  });
  router.post(
    '/catalogos/:catalogo',
    requireRole(repository, 'super_admin'),
    exigirMfa,
    (req, res) => guardar(req, res, true),
  );
  router.patch(
    '/catalogos/:catalogo/:id',
    requireRole(repository, 'super_admin'),
    exigirMfa,
    (req, res) => guardar(req, res),
  );
  router.post(
    '/catalogos/:catalogo/:id/estado',
    requireRole(repository, 'super_admin'),
    exigirMfa,
    (req, res) => guardar(req, res, false, true),
  );
  return router;
}
