/* Asistente autenticado por cuenta; límites propios y consultas sin privilegios administrativos. © 2026 Equipo CuidaRed – INTEC. */
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { AppError } from '../../lib/errors.js';
import { requireAccesoOperativo } from '../cuentas/require-cuenta.js';
import { leerConsulta } from './asistente-schemas.js';
import { createGeminiClasificador } from './asistente-gemini.js';
import { createAsistenteService } from './asistente-service.js';

export function createAsistenteRouter({ env, now, audit, geminiClassifier }) {
  const router = Router({ mergeParams: true });
  const clasificar =
    geminiClassifier ??
    createGeminiClasificador({ apiKey: env.GEMINI_API_KEY, modelo: env.GEMINI_MODEL });
  const pendientes = new Set();
  const limite = rateLimit({
    windowMs: 60_000,
    limit: 15,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (_req, res) => res.locals.access.identity.id + ':' + res.locals.cuenta.cuentaId,
    handler: (_req, _res, next) =>
      next(new AppError(429, 'RATE_LIMITED', 'Espera un momento antes de hacer otra consulta.')),
  });
  router.use(
    '/asistente',
    (_req, _res, next) => {
      if (!env.ASISTENTE_ENABLED)
        throw new AppError(404, 'NOT_FOUND', 'El asistente todavía no está habilitado.');
      next();
    },
    requireAccesoOperativo(),
  );
  const servicio = (res) =>
    createAsistenteService({
      rpc: (nombre, args) => res.locals.access.repository.rpc(nombre, args),
      cuenta: res.locals.cuenta,
      actorId: res.locals.access.identity.id,
      clasificar,
      now,
    });
  router.get('/asistente', (req, res) => {
    const idioma = req.query.idioma === 'en' ? 'en' : 'es';
    res.json({
      data: {
        modo: 'privado',
        gemini_configurado: Boolean(env.GEMINI_API_KEY),
        sugerencias: servicio(res).sugerencias(idioma),
      },
    });
  });
  router.post('/asistente/consulta', limite, async (req, res) => {
    const entrada = leerConsulta(req.body);
    const clave = res.locals.access.identity.id + ':' + res.locals.cuenta.cuentaId;
    if (pendientes.has(clave))
      throw new AppError(429, 'ASSISTANT_BUSY', 'Espera la respuesta de tu consulta anterior.');
    pendientes.add(clave);
    try {
      const data = await servicio(res).consultar(entrada);
      audit({
        requestId: res.locals.requestId,
        actorId: res.locals.access.identity.id,
        action: 'asistente.consulta',
        result: 'success',
      });
      res.json({ data });
    } finally {
      pendientes.delete(clave);
    }
  });
  return router;
}
