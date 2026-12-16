/* Inicio y cierre ordenado del servidor · infraestructura. © 2026 Equipo CuidaRed – INTEC. */
import 'dotenv/config';
import { createApp } from './app.js';
import { readEnv } from './config/env.js';
import { createAuditSink } from './lib/audit.js';
import { createAdminGateway } from './lib/supabase-admin.js';
import { createSupabaseGateway } from './modules/access/supabase-gateway.js';
import { iniciarAvisosVisita } from './modules/visitas/avisos-visita.js';
import { createStripeGateway } from './modules/suscripciones/stripe-gateway.js';
import { createStripeSystemRpc } from './modules/suscripciones/suscripciones-repository.js';
import { iniciarConciliacionStripeLocal } from './modules/suscripciones/stripe-conciliacion-local.js';

const env = readEnv(process.env);
const audit = createAuditSink();
const adminGateway = createAdminGateway(env);
const stripe = createStripeGateway(env);
const stripeSystemRpc = createStripeSystemRpc(env);
const app = createApp({
  env,
  gateway: createSupabaseGateway(env),
  adminGateway,
  stripe,
  stripeSystemRpc,
  audit,
});
const detenerAvisos = iniciarAvisosVisita({ env, adminGateway, audit });
let detenerConciliacion = () => {};
const server = app.listen(env.PORT, (error) => {
  if (error) {
    detenerAvisos();
    audit({
      action: 'server.start',
      result: 'error',
      code: error.code === 'EADDRINUSE' ? 'PORT_IN_USE' : 'SERVER_START_FAILED',
    });
    process.exitCode = 1;
    return;
  }
  audit({ action: 'server.started', result: 'success' });
  detenerConciliacion = iniciarConciliacionStripeLocal({ env, stripe, stripeSystemRpc, audit });
});
server.requestTimeout = 30_000;
server.headersTimeout = 15_000;

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    detenerAvisos();
    detenerConciliacion();
    server.close(() => {
      process.exitCode = 0;
    });
    server.closeIdleConnections();
    setTimeout(() => {
      server.closeAllConnections();
    }, 10_000).unref();
  });
}
