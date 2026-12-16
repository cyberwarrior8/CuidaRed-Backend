/* Aplicación Express y defensas HTTP · infraestructura. © 2026 Equipo CuidaRed – INTEC. */
/*
 * /api/v1 exige sesión válida (requireSession, una vez por petición). Las rutas de una cuenta cuelgan de
 * /api/v1/cuentas/:cuentaId y pasan por requireCuenta, que resuelve rol, permisos y acceso operativo en la base.
 */
import { randomUUID } from 'node:crypto';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { rateLimit } from 'express-rate-limit';
import { AppError } from './lib/errors.js';
import { createAccessRouter } from './modules/access/access-routes.js';
import {
  browserSessionPath,
  createBrowserSessionRouter,
} from './modules/access/browser-session.js';
import { requireSession } from './modules/access/require-session.js';
import { createAgendaRouter } from './modules/agenda/agenda-routes.js';
import { createAsistenteRouter } from './modules/asistente/asistente-routes.js';
import { createAlertasRouter } from './modules/alertas/alertas-routes.js';
import { createCatalogosRouter } from './modules/catalogos/catalogos-routes.js';
import { createTtlCache } from './modules/catalogos/catalogos-cache.js';
import { createCuentaRouter } from './modules/cuentas/cuenta-routes.js';
import { createCuentasRouter } from './modules/cuentas/cuentas-routes.js';
import { requireCuenta } from './modules/cuentas/require-cuenta.js';
import { createEnvejecientesRouter } from './modules/envejecientes/envejecientes-routes.js';
import { createMiembrosRouter } from './modules/miembros/miembros-routes.js';
import { createMisMembresiasRouter } from './modules/miembros/mis-membresias-routes.js';
import { createNecesidadesRouter } from './modules/necesidades/necesidades-routes.js';
import { createCuidadosRouter } from './modules/cuidados/cuidados-routes.js';
import { createSeguimientoRouter } from './modules/seguimiento/seguimiento-routes.js';
import { createSyncRouter } from './modules/sync/sync-routes.js';
import { createSoporteRouter } from './modules/soporte/soporte-routes.js';
import { createVisitasRouter } from './modules/visitas/visitas-routes.js';
import { createWebPushRouter } from './modules/web-push/web-push-routes.js';
import { createBackofficeRouter } from './modules/backoffice/backoffice-routes.js';
import { createLoggingMiddleware, createSystemLogger } from './lib/system-logger.js';
import { auditAccess } from './modules/backoffice/backoffice-audit.js';
import { createPublicoRouter } from './modules/publico/publico-routes.js';
import { createReportesRouter } from './modules/reportes/reportes-routes.js';
import {
  createStripeWebhookRouter,
  createSuscripcionesRouter,
} from './modules/suscripciones/suscripciones-routes.js';

export function createApp({
  env,
  gateway,
  audit,
  adminGateway = null,
  stripe = null,
  stripeSystemRpc = null,
  now = () => new Date(),
  geminiClassifier,
}) {
  const recordLog = createSystemLogger(adminGateway, audit);
  const deps = {
    env,
    gateway,
    audit,
    adminGateway,
    stripe,
    stripeSystemRpc,
    now,
    geminiClassifier,
    recordLog,
    catalogosCache: createTtlCache({ now: () => now().getTime() }),
    auditAccess: auditAccess(adminGateway, audit),
  };
  const app = express();
  app.disable('x-powered-by');
  // No confiar en X-Forwarded-For sin conocer y configurar el proxy de despliegue.
  app.set('trust proxy', env.TRUST_PROXY_HOPS || false);
  // CR-162: conservar filter[campo] como clave literal y detectar valores repetidos.
  app.set('query parser', 'simple');
  app.use((req, res, next) => {
    res.locals.requestId = randomUUID();
    res.set('X-Request-Id', res.locals.requestId);
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.use(createLoggingMiddleware(recordLog));
  app.use(helmet());
  app.use(
    cors((req, callback) =>
      callback(null, {
        origin(origin, callback) {
          if (!origin || env.origins.includes(origin)) return callback(null, true);
          callback(new AppError(403, 'ORIGIN_DENIED', 'Origen no permitido.'));
        },
        methods: ['GET', 'POST', 'PATCH', 'OPTIONS'],
        allowedHeaders: ['Authorization', 'Content-Type', 'X-Change-Reason'],
        // CSV y espera de los límites: la PWA y el Backoffice usan orígenes distintos.
        exposedHeaders: [
          'X-Request-Id',
          'Content-Disposition',
          'Retry-After',
          'RateLimit',
          'RateLimit-Policy',
          'X-RateLimit-Scope',
        ],
        credentials: req.path.startsWith(`/api/v1${browserSessionPath}/`),
      }),
    ),
  );
  app.use(
    rateLimit({
      windowMs: 60_000,
      limit: 120,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      handler: (_req, res, next) => {
        // Distinguir el límite general del de invitaciones, soporte o asistente.
        // Un límite específico no debe bloquear los demás cuidados en la PWA.
        res.set('X-RateLimit-Scope', 'api');
        next(new AppError(429, 'RATE_LIMITED', 'Espera un momento antes de intentar de nuevo.'));
      },
    }),
  );
  // Stripe firma los bytes originales. Este router consume su cuerpo antes del analizador JSON.
  app.use('/api/v1/webhooks/stripe', createStripeWebhookRouter(deps));
  // Un lote de sync con observaciones y necesidades puede superar 16 kB; solo esa ruta admite más. Si el analizador
  // de la ruta ya leyó el cuerpo, el global no vuelve a leerlo.
  app.use('/api/v1/cuentas/:cuentaId/sync', express.json({ limit: '256kb', strict: true }));
  app.post(
    '/api/v1/publico/solicitudes-visita/evidencias',
    express.json({ limit: '3mb', strict: true }),
  );
  app.use(express.json({ limit: '16kb', strict: true }));
  app.get('/health/live', (_req, res) => res.json({ status: 'ok' }));
  // Módulo Backoffice exclusivo para administración interna de plataforma (BO-01, BO-02)
  app.use(['/api/admin', '/api/v1/backoffice'], createBackofficeRouter(deps));
  const api = express.Router();
  if (env.VISITAS_PUBLICAS_HABILITADAS && adminGateway && env.CODIGO_SEGUIMIENTO_SECRETO) {
    api.use(
      '/publico',
      createPublicoRouter(deps, (name, args) => adminGateway.visitaPublicaRpc(name, args)),
    );
  } else {
    api.use('/publico', (_req, _res, next) =>
      next(new AppError(404, 'NOT_FOUND', 'Recurso no encontrado.')),
    );
  }
  api.use(browserSessionPath, createBrowserSessionRouter(deps));
  api.use(requireSession(gateway));
  api.use(createAccessRouter(deps));
  api.use(createCatalogosRouter(deps));
  api.use(createCuentasRouter(deps));
  api.use(createMisMembresiasRouter(deps));
  api.use('/notificaciones-push', createWebPushRouter(deps));
  // Rutas de una cuenta: el contexto (rol, permisos, vigencia) se resuelve una vez y lo usan todos los módulos.
  const enCuenta = express.Router({ mergeParams: true });
  enCuenta.use(requireCuenta());
  enCuenta.use(createCuentaRouter(deps));
  enCuenta.use(createMiembrosRouter(deps));
  enCuenta.use(createSoporteRouter(deps));
  enCuenta.use(createEnvejecientesRouter(deps));
  enCuenta.use(createSeguimientoRouter(deps));
  enCuenta.use(createVisitasRouter(deps));
  enCuenta.use(createAgendaRouter(deps));
  enCuenta.use(createAsistenteRouter(deps));
  enCuenta.use(createNecesidadesRouter(deps));
  enCuenta.use(createCuidadosRouter(deps));
  enCuenta.use(createAlertasRouter(deps));
  enCuenta.use(createReportesRouter(deps));
  enCuenta.use(createSuscripcionesRouter(deps));
  enCuenta.use(createSyncRouter(deps));
  api.use('/cuentas/:cuentaId', enCuenta);
  app.use('/api/v1', api);
  app.use((_req, _res, next) => next(new AppError(404, 'NOT_FOUND', 'Recurso no encontrado.')));
  app.use((err, req, res, _next) => {
    let error = err;
    if (err.type === 'entity.parse.failed')
      error = new AppError(400, 'INVALID_JSON', 'JSON inválido.');
    if (err.type === 'entity.too.large')
      error = new AppError(413, 'BODY_TOO_LARGE', 'Solicitud demasiado grande.');
    if (err.type === 'encoding.unsupported')
      error = new AppError(415, 'UNSUPPORTED_ENCODING', 'Codificación no admitida.');
    const known = error instanceof AppError;
    const status = known ? error.status : 500;
    const code = known ? error.code : 'INTERNAL_ERROR';
    res.locals.errorCode = code;
    if (status >= 500)
      res.locals.diagnosticoDependencia = {
        dependencia: error.dependency,
        estado: error.upstreamStatus,
        codigo: error.upstreamCode,
      };
    if (!known) res.locals.unexpectedError = error;
    audit({
      requestId: res.locals.requestId,
      actorId: res.locals.actorId,
      action: 'api.request',
      result: status < 500 ? 'denied' : 'error',
      code,
      dependency: error.dependency,
      upstreamStatus: error.upstreamStatus,
      upstreamCode: error.upstreamCode,
    });
    res.status(status).json({
      error: { code, message: known ? error.message : 'No se pudo completar la operación.' },
      requestId: res.locals.requestId,
    });
  });
  return app;
}
