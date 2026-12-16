/* Recuperación verificable de una factura de Sandbox · ID08/RF-20. © 2026 Equipo CuidaRed – INTEC. */
import 'dotenv/config';
import { readEnv } from '../src/config/env.js';
import { createStripeGateway } from '../src/modules/suscripciones/stripe-gateway.js';
import { createStripeSystemRpc } from '../src/modules/suscripciones/suscripciones-repository.js';
import { procesarEventoStripe } from '../src/modules/suscripciones/suscripciones-service.js';

const args = process.argv.slice(2);
const aplicar = args.includes('--aplicar');
const eventos = args.filter((arg) => arg !== '--aplicar');
if (!eventos.length || eventos.some((arg) => !/^evt_[A-Za-z0-9]+$/.test(arg))) {
  console.error('Uso: npm run stripe:recuperar -- evt_ID [evt_OTRO_ID] [--aplicar]');
  process.exitCode = 1;
} else {
  try {
    const env = readEnv(process.env);
    if (!env.STRIPE_SANDBOX_ENABLED || env.NODE_ENV === 'production')
      throw new Error('Solo se permite recuperar facturas de Sandbox en desarrollo.');
    const stripe = createStripeGateway(env);
    const guardar = aplicar ? createStripeSystemRpc(env) : null;
    for (const eventoId of eventos) {
      const event = await stripe.retrieveEvent(eventoId);
      if (event.id !== eventoId || event.type !== 'invoice.paid' || event.livemode !== false)
        throw new Error('El identificador no corresponde a una factura pagada de Sandbox.');
      let validado = false;
      let duplicado = false;
      await procesarEventoStripe({
        stripe,
        event,
        stripeSystemRpc: async (name, params) => {
          validado = true;
          if (aplicar) {
            const result = await guardar(name, params);
            duplicado ||= result?.duplicado === true;
            return result;
          }
          return false;
        },
      });
      console.log(
        JSON.stringify({
          evento: eventoId,
          resultado: !validado
            ? 'sin_factura_verificable'
            : !aplicar
              ? 'validado_sin_escritura'
              : duplicado
                ? 'ya_registrado'
                : 'registrado',
        }),
      );
      if (!validado) process.exitCode = 1;
    }
  } catch (error) {
    // Los errores de los proveedores pueden contener datos del cliente o credenciales.
    console.error(
      JSON.stringify({ resultado: 'error', codigo: error.code ?? 'STRIPE_RECOVERY_FAILED' }),
    );
    process.exitCode = 1;
  }
}
