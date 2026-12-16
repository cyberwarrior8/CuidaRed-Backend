/* Recuperación de eventos omitidos y reintentos locales · ID08/RF-20. © 2026 Equipo CuidaRed – INTEC. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  conciliarEventosStripe,
  iniciarConciliacionStripeLocal,
} from '../src/modules/suscripciones/stripe-conciliacion-local.js';

const evento = (id, created = 200) => ({
  id: `evt_${id}`,
  type: 'invoice.paid',
  created,
  livemode: false,
});
const pagina = (data = [], has_more = false) => ({ data, has_more });
const env = {
  NODE_ENV: 'development',
  STRIPE_SANDBOX_ENABLED: true,
  STRIPE_LOCAL_RECONCILIATION_ENABLED: true,
};
afterEach(() => vi.useRealTimers());

describe('conciliación local de Stripe', () => {
  it('espacia fallos consecutivos, conserva la ventana y registra la recuperación', async () => {
    vi.useFakeTimers();
    const error = Object.assign(new Error('dato-privado'), {
      dependency: 'stripe',
      upstreamCode: 'STRIPE_CONNECTION_ERROR',
    });
    const stripe = {
      listEvents: vi
        .fn()
        .mockRejectedValueOnce(error)
        .mockRejectedValueOnce(error)
        .mockResolvedValue(pagina()),
    };
    const audit = vi.fn();
    const stop = iniciarConciliacionStripeLocal({ env, stripe, stripeSystemRpc: vi.fn(), audit });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(stripe.listEvents).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(stripe.listEvents).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(stripe.listEvents).toHaveBeenCalledTimes(3);
    // Solo expiran los segundos que salen del límite de retención de Stripe; no se salta a la ventana reciente.
    expect(stripe.listEvents.mock.calls[2][0].desde).toBe(
      stripe.listEvents.mock.calls[0][0].desde + 90,
    );
    expect(stripe.listEvents.mock.calls[2][0].desde).toBeLessThan(
      stripe.listEvents.mock.calls[0][0].hasta - 60,
    );
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'STRIPE_RECONCILIATION_RECOVERED', result: 'success' }),
    );
    expect(JSON.stringify(audit.mock.calls)).not.toContain('dato-privado');
    stop();
  });
  it('recupera páginas completas en orden cronológico y no repite los eventos de consultas superpuestas', async () => {
    const stripe = {
      listEvents: vi
        .fn()
        .mockResolvedValueOnce(pagina([evento('Nuevo', 300)], true))
        .mockResolvedValueOnce(pagina([evento('Anterior', 200)])),
    };
    const rpc = vi.fn().mockResolvedValue({ duplicado: false });
    const orden = [];
    const procesados = new Set();
    const procesar = vi.fn(async ({ event, stripeSystemRpc }) => {
      orden.push(event.id);
      await stripeSystemRpc('api_stripe_procesar_evento', {});
    });
    await expect(
      conciliarEventosStripe({
        stripe,
        stripeSystemRpc: rpc,
        desde: 100,
        hasta: 400,
        procesar,
        procesados,
      }),
    ).resolves.toEqual({ completo: true, fallos: 0, confirmados: 2 });
    expect(orden).toEqual(['evt_Anterior', 'evt_Nuevo']);
    expect(stripe.listEvents).toHaveBeenLastCalledWith({
      desde: 100,
      hasta: 400,
      cursor: 'evt_Nuevo',
    });
    stripe.listEvents.mockResolvedValue(pagina([evento('Nuevo', 300)]));
    await conciliarEventosStripe({
      stripe,
      stripeSystemRpc: rpc,
      desde: 100,
      hasta: 400,
      procesar,
      procesados,
    });
    expect(procesar).toHaveBeenCalledTimes(2);
  });

  it('reintenta un evento fallido sin impedir los pagos posteriores', async () => {
    const stripe = {
      listEvents: vi
        .fn()
        .mockResolvedValue(pagina([evento('Nuevo', 300), evento('Anterior', 200)])),
    };
    const rpc = vi.fn().mockResolvedValue({ duplicado: false });
    const procesados = new Set();
    let falla = true;
    const procesar = vi.fn(async ({ event, stripeSystemRpc }) => {
      if (event.id === 'evt_Anterior' && falla) throw new Error('Dependencia temporal');
      await stripeSystemRpc('api_stripe_procesar_evento', {});
    });
    const params = { stripe, stripeSystemRpc: rpc, desde: 100, hasta: 400, procesados, procesar };
    await expect(conciliarEventosStripe(params)).resolves.toEqual({
      completo: false,
      fallos: 1,
      confirmados: 1,
    });
    expect(procesados.has('evt_Anterior')).toBe(false);
    falla = false;
    await expect(conciliarEventosStripe(params)).resolves.toEqual({
      completo: true,
      fallos: 0,
      confirmados: 1,
    });
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it('no procesa una ventana incompleta ni avanza si quedan páginas por consultar', async () => {
    const stripe = {
      listEvents: vi
        .fn()
        .mockImplementation(async () =>
          pagina([evento(`Pagina${stripe.listEvents.mock.calls.length}`)], true),
        ),
    };
    const procesar = vi.fn();
    await expect(
      conciliarEventosStripe({
        stripe,
        stripeSystemRpc: vi.fn(),
        desde: 100,
        hasta: 400,
        procesar,
      }),
    ).resolves.toMatchObject({ completo: false, confirmados: 0 });
    expect(stripe.listEvents).toHaveBeenCalledTimes(10);
    expect(procesar).not.toHaveBeenCalled();
  });

  it('no cuenta una factura ya registrada como pago nuevo', async () => {
    const stripe = { listEvents: vi.fn().mockResolvedValue(pagina([evento('Pagado')])) };
    const procesar = async ({ stripeSystemRpc }) => {
      await stripeSystemRpc('api_stripe_procesar_evento', {});
    };
    await expect(
      conciliarEventosStripe({
        stripe,
        stripeSystemRpc: vi.fn().mockResolvedValue({ duplicado: true }),
        desde: 100,
        hasta: 400,
        procesar,
      }),
    ).resolves.toMatchObject({ completo: true, confirmados: 0 });
  });

  it.each([
    { ...env, NODE_ENV: 'production' },
    { ...env, NODE_ENV: 'test' },
    { ...env, STRIPE_SANDBOX_ENABLED: false },
    { ...env, STRIPE_LOCAL_RECONCILIATION_ENABLED: false },
  ])('no consulta ni escribe fuera de desarrollo habilitado: %j', (config) => {
    const stripe = { listEvents: vi.fn() };
    const rpc = vi.fn();
    iniciarConciliacionStripeLocal({ env: config, stripe, stripeSystemRpc: rpc })();
    expect(stripe.listEvents).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it('no solapa consultas y al cerrar evita escrituras de una consulta pendiente', async () => {
    vi.useFakeTimers();
    let responder;
    const stripe = {
      listEvents: vi.fn().mockReturnValue(
        new Promise((resolve) => {
          responder = resolve;
        }),
      ),
    };
    const rpc = vi.fn();
    const stop = iniciarConciliacionStripeLocal({ env, stripe, stripeSystemRpc: rpc });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(stripe.listEvents).toHaveBeenCalledOnce();
    stop();
    responder(pagina([evento('Pendiente')]));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(rpc).not.toHaveBeenCalled();
    expect(stripe.listEvents).toHaveBeenCalledOnce();
  });

  it('se recupera de un fallo de conexión sin exponer mensajes del proveedor', async () => {
    vi.useFakeTimers();
    const stripe = {
      listEvents: vi
        .fn()
        .mockRejectedValueOnce(new Error('token-sensible'))
        .mockResolvedValue(pagina()),
    };
    const audit = vi.fn();
    const stop = iniciarConciliacionStripeLocal({ env, stripe, stripeSystemRpc: vi.fn(), audit });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(stripe.listEvents).toHaveBeenCalledTimes(2);
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'STRIPE_RECONCILIATION_UNAVAILABLE' }),
    );
    expect(JSON.stringify(audit.mock.calls)).not.toContain('token-sensible');
    stop();
  });
});
