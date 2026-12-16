/* Agenda de administraciones y adjuntos de necesidad/alerta, aislados por cuenta y adulto. © 2026 Equipo CuidaRed – INTEC. */
import { Router } from 'express';
import { z } from 'zod';
import { AppError, unavailable } from '../../lib/errors.js';
import { paginatedResponse } from '../../lib/collection-query.js';
import { requirePermiso } from '../cuentas/require-cuenta.js';
import { parseBody, uuidParam } from '../seguimiento/seguimiento-schemas.js';
import { registrarEvidenciaSchema, subidaEvidenciaSchema } from '../agenda/agenda-schemas.js';
import {
  cuidadosQuery,
  fuenteCuidadoSchema,
  registrarCuidadoSchema,
  revisarCuidadoSchema,
  solicitudFamiliarSchema,
} from './cuidados-schemas.js';
import { createCuidadosService } from './cuidados-service.js';
import './cuidados-errors.js';

const archivo = subidaEvidenciaSchema.extend({
  tipo_mime: z.enum(['image/jpeg', 'image/png', 'image/webp']),
});
const registrarArchivo = registrarEvidenciaSchema.extend({
  tipo_mime: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  adjunto_id: z.uuid(),
});

export function createCuidadosRouter({ audit, env }) {
  const router = Router({ mergeParams: true });
  const servicio = (res) =>
    createCuidadosService(
      res.locals.access.repository,
      res.locals.cuenta.cuentaId,
      env?.CODIGO_SEGUIMIENTO_SECRETO,
    );
  const ver = requirePermiso('agenda:ver', 'necesidades:ver', 'alertas:ver');
  const log = (res, action) =>
    audit({
      requestId: res.locals.requestId,
      actorId: res.locals.actorId,
      action,
      result: 'success',
    });
  router.post(
    '/visitas-familiares/solicitudes',
    requirePermiso('visitas:ver'),
    async (req, res) => {
      if (
        res.locals.contextoCuenta.rol !== 'familiar' ||
        res.locals.contextoCuenta.tipo !== 'organizacion'
      )
        throw new AppError(403, 'FORBIDDEN', 'Acción no permitida.');
      const data = await servicio(res).solicitarVisita(
        parseBody(solicitudFamiliarSchema, req.body),
      );
      log(res, 'solicitud_visita.familiar_creada');
      res.status(201).json({ data });
    },
  );
  router.get('/cuidados/pendientes', ver, async (_req, res) =>
    res.json({ data: await servicio(res).pendientes() }),
  );
  router.get('/cuidados/tipos-necesidad', requirePermiso('necesidades:ver'), async (_req, res) =>
    res.json({ data: await servicio(res).tipos() }),
  );
  router.get(
    '/cuidados/responsables/:adultoId',
    requirePermiso('necesidades:registrar', 'necesidades:actualizar'),
    async (req, res) => {
      res.json({ data: await servicio(res).responsables(uuidParam(req.params.adultoId)) });
    },
  );
  router.get('/cuidados/agenda', requirePermiso('agenda:ver'), async (req, res) => {
    const query = cuidadosQuery(req.query);
    if (query.sort[0].field !== 'fecha_programada' || query.sort[1]?.direction !== 'asc')
      throw new AppError(422, 'INVALID_INPUT', 'Orden de agenda no permitido.');
    if (query.filters.desde && query.filters.hasta && query.filters.desde > query.filters.hasta)
      throw new AppError(422, 'INVALID_INPUT', 'Revisa el rango de fechas.');
    const raw = await servicio(res).agenda(query);
    if (!Array.isArray(raw?.items) || !Number.isSafeInteger(raw.total)) throw unavailable();
    res.json(paginatedResponse(raw.items, { ...query, total: raw.total }));
  });
  router.post(
    '/cuidados/ocurrencias/:ocurrenciaId/registrar',
    requirePermiso('agenda:ejecutar'),
    async (req, res) => {
      const data = await servicio(res).registrar(
        uuidParam(req.params.ocurrenciaId),
        parseBody(registrarCuidadoSchema, req.body),
      );
      log(res, 'cuidado.registrado');
      res.json({ data });
    },
  );
  router.post(
    '/cuidados/ocurrencias/:ocurrenciaId/revisar',
    requirePermiso('evidencias:validar'),
    async (req, res) => {
      const data = await servicio(res).revisar(
        uuidParam(req.params.ocurrenciaId),
        parseBody(revisarCuidadoSchema, req.body),
      );
      log(res, 'cuidado.revisado');
      res.json({ data });
    },
  );
  const referencia = (req) => ({
    tipo: parseBody(fuenteCuidadoSchema, req.params.tipo),
    id: uuidParam(req.params.referenciaId),
  });
  router.get('/cuidados/:tipo/:referenciaId/adjuntos', ver, async (req, res) => {
    const { tipo, id } = referencia(req);
    res.json({ data: await servicio(res).adjuntos(tipo, id) });
  });
  router.post('/cuidados/:tipo/:referenciaId/adjuntos/subida', ver, async (req, res) => {
    const { tipo, id } = referencia(req);
    res.json({ data: await servicio(res).solicitarSubida(tipo, id, parseBody(archivo, req.body)) });
  });
  router.post('/cuidados/:tipo/:referenciaId/adjuntos', ver, async (req, res) => {
    const { tipo, id } = referencia(req);
    const data = await servicio(res).registrarAdjunto(
      tipo,
      id,
      parseBody(registrarArchivo, req.body),
    );
    log(res, 'cuidado.adjunto_registrado');
    res.status(201).json({ data });
  });
  return router;
}
