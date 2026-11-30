/* Recuperación local de eventos auténticos de Sandbox · ID08/RF-20. © 2026 Equipo CuidaRed – INTEC. */
import { procesarEventoStripe } from './suscripciones-service.js';

const treintaDias = 30 * 24 * 60 * 60;
const maxPaginas = 10;
const maxRecordados = 1000;

export async function conciliarEventosStripe({
  stripe,
  stripeSystemRpc,
  desde,
  hasta,
  procesados = new Set(),
  procesar = procesarEventoStripe,
  activo = () => true,
}) {
  const eventos = [];
  let cursor;
  let completo = false;
  for (let pagina = 0; pagina < maxPaginas && activo(); pagina++) {
    const page = await stripe.listEvents({ desde, hasta, cursor });
    eventos.push(...page.data);
    if (!page.has_more) {
      completo = true;
      break;
    }
    const next = page.data.at(-1)?.id;
    if (!next || next === cursor) throw new Error('STRIPE_EVENT_PAGE_INVALID');
    cursor = next;
  }
  // No avanza la ventana si no pudo leer todos los eventos; conserva los pendientes para reintentar.
  if (!completo || !activo()) return { completo: false, fallos: 0, confirmados: 0 };
  let fallos = 0;
  let confirmados = 0;
  for (const event of eventos.sort((a, b) => a.created - b.created)) {
    if (!activo()) return { completo: false, fallos, confirmados };
    if (procesados.has(event.id)) continue;
    try {
      await procesar({
        stripe,
        event,
        stripeSystemRpc: async (name, params) => {
          if (!activo()) throw new Error('STRIPE_RECONCILIATION_STOPPED');
          const result = await stripeSystemRpc(name, params);
          if (name === 'api_stripe_procesar_evento' && result?.duplicado !== true) confirmados++;
          return result;
        },
      });
      procesados.add(event.id);
      while (procesados.size > maxRecordados) procesados.delete(procesados.values().next().value);
    } catch {
      // Un evento fallido no impide confirmar los demás. Se vuelve a consultar en el siguiente ciclo.
      fallos++;
    }
  }
  return { completo: fallos === 0, fallos, confirmados };
}

export function iniciarConciliacionStripeLocal({
  env,
  stripe,
  stripeSystemRpc,
  audit = () => {},
  now = () => new Date(),
  intervaloMs = 30_000,
}) {
  // En producción se conserva el webhook firmado. El respaldo local solo usa la API autenticada de Sandbox.
  if (
    env.NODE_ENV !== 'development' ||
    !env.STRIPE_SANDBOX_ENABLED ||
    env.STRIPE_LOCAL_RECONCILIATION_ENABLED !== true ||
    !stripe ||
    !stripeSystemRpc
  )
    return () => {};
  let detenida = false;
  let enCurso = false;
  let fallosSeguidos = 0;
  let proximaRevision = 0;
  let desde = Math.floor(now().getTime() / 1000) - treintaDias + 60;
  const procesados = new Set();
  const revisar = async () => {
    if (enCurso || detenida || now().getTime() < proximaRevision) return;
    enCurso = true;
    try {
      const hasta = Math.floor(now().getTime() / 1000);
      const result = await conciliarEventosStripe({
        stripe,
        stripeSystemRpc,
        desde: Math.max(desde, hasta - treintaDias + 60),
        hasta,
        procesados,
        activo: () => !detenida,
      });
      if (result.completo) {
        desde = Math.max(desde, hasta - 60);
        if (fallosSeguidos && !detenida)
          audit({
            action: 'stripe.local_reconciliation',
            result: 'success',
            code: 'STRIPE_RECONCILIATION_RECOVERED',
          });
        fallosSeguidos = 0;
        proximaRevision = 0;
      } else {
        fallosSeguidos = Math.min(5, fallosSeguidos + 1);
        proximaRevision =
          now().getTime() + Math.min(300_000, intervaloMs * 2 ** (fallosSeguidos - 1));
      }
      if (result.confirmados)
        audit({
          action: 'stripe.local_reconciliation',
          result: 'success',
          code: 'STRIPE_EVENTS_CONFIRMED',
        });
      if (!result.completo && !detenida)
        audit({
          action: 'stripe.local_reconciliation',
          result: 'error',
          code: 'STRIPE_RECONCILIATION_PENDING',
        });
    } catch (error) {
      fallosSeguidos = Math.min(5, fallosSeguidos + 1);
      proximaRevision =
        now().getTime() + Math.min(300_000, intervaloMs * 2 ** (fallosSeguidos - 1));
      if (!detenida)
        audit({
          action: 'stripe.local_reconciliation',
          result: 'error',
          code: 'STRIPE_RECONCILIATION_UNAVAILABLE',
          dependency: error?.dependency ?? 'stripe.events',
          upstreamStatus: error?.upstreamStatus,
          upstreamCode: error?.upstreamCode,
        });
    } finally {
      enCurso = false;
    }
  };
  void revisar();
  const timer = setInterval(() => void revisar(), intervaloMs);
  timer.unref?.();
  return () => {
    detenida = true;
    clearInterval(timer);
  };
}
