/* Diagnóstico técnico sin datos de personas ni respuestas privadas. © 2026 Equipo CuidaRed – INTEC. */
import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { createLoggingMiddleware } from '../src/lib/system-logger.js';

describe('diagnóstico de dependencias en logs', () => {
  const ejecutar = (diagnosticoDependencia) => {
    const registrar = vi.fn();
    const req = {
      originalUrl:
        '/api/v1/cuentas/7/cuidados/responsables/a071ce25-7f40-4c45-b5ba-dbc6a0011234?privado=no-guardar',
      method: 'GET',
    };
    const res = Object.assign(new EventEmitter(), {
      statusCode: 503,
      locals: { errorCode: 'DEPENDENCY_UNAVAILABLE', diagnosticoDependencia },
    });
    createLoggingMiddleware(registrar)(req, res, vi.fn());
    res.emit('finish');
    return registrar.mock.calls[0][0].p_evento;
  };
  it('conserva función y código del proveedor, pero minimiza ruta e identificadores', () => {
    const evento = ejecutar({
      dependencia: 'supabase.api_cuidados_responsables',
      estado: 404,
      codigo: 'PGRST202',
      mensaje: 'mensaje-privado',
    });
    expect(evento.ruta).toBe('/api/v1/cuentas/:id/cuidados/responsables/:uuid');
    expect(evento.detalle_sanitizado).toMatchObject({
      dependencia: 'supabase.api_cuidados_responsables',
      upstream_status: 404,
      upstream_code: 'PGRST202',
    });
    expect(JSON.stringify(evento)).not.toMatch(/no-guardar|mensaje-privado|a071ce25/);
  });
  it('descarta metadatos que no tienen el formato cerrado del diagnóstico', () => {
    const evento = ejecutar({
      dependencia: 'https://usuario:secreto@example.test',
      estado: 999,
      codigo: 'código con datos privados',
    });
    expect(evento.detalle_sanitizado.dependencia).toBeUndefined();
    expect(evento.detalle_sanitizado.upstream_status).toBeUndefined();
    expect(evento.detalle_sanitizado.upstream_code).toBeUndefined();
  });
});
