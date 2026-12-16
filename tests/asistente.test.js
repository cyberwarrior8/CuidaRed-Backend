/* Asistente: aislamiento, lectura, privacidad y degradación controlada. © 2026 Equipo CuidaRed – INTEC. */
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { crearApp, cuentaCon, conSesion } from './cuentas-support.js';
import { createGeminiClasificador } from '../src/modules/asistente/asistente-gemini.js';
import { AppError } from '../src/lib/errors.js';

const raiz = '/api/v1/cuentas/7/asistente';
const id = 'b071ce25-7f40-4c45-b5ba-dbc6a0011234';
const fila = {
  alerta_envejeciente_id: id,
  nombres: 'Persona privada',
  apellidos: 'Prueba',
  tipo: { nombre: 'Seguimiento pendiente' },
  estado: 'pendiente',
  fecha_alerta: '2026-12-02T12:00:00Z',
  cedula: 'no-se-debe-exponer',
  descripcion_clinica: 'no-se-debe-exponer',
};
function preparar({
  rol = 'cuidador',
  tipo = 'organizacion',
  handlers = {},
  extra = {},
  enabled = true,
  clasificar = vi.fn().mockResolvedValue(null),
} = {}) {
  const rpc = cuentaCon(rol, tipo, handlers, extra);
  const fixture = crearApp({ rpc });
  const app = createApp({
    env: {
      origins: ['http://localhost:5173'],
      ASISTENTE_ENABLED: enabled,
      GEMINI_API_KEY: 'solo-credencial-de-prueba',
    },
    gateway: fixture.gateway,
    audit: fixture.audit,
    now: () => new Date('2026-12-03T02:00:00Z'),
    geminiClassifier: clasificar,
  });
  return { ...fixture, app, rpc, clasificar };
}
const post = (app, body) =>
  conSesion(request(app).post(raiz + '/consulta')).send({
    mensaje: 'Qué alertas hay',
    ...body,
  });

describe('acceso y privacidad del asistente', () => {
  it('exige sesión y no consulta un proveedor sin autenticar', async () => {
    const f = preparar();
    await request(f.app)
      .post(raiz + '/consulta')
      .send({ mensaje: 'alertas' })
      .expect(401);
    expect(f.clasificar).not.toHaveBeenCalled();
  });
  it.each([
    { enabled: false, status: 404 },
    { extra: { acceso_operativo: false }, status: 403 },
  ])('no habilita el chat sin acceso operativo %#', async ({ status, ...opciones }) => {
    const f = preparar(opciones);
    await post(f.app, { tema: 'alertas' }).expect(status);
    expect(f.clasificar).not.toHaveBeenCalled();
  });
  it.each([
    { rol: 'voluntario', tipo: 'organizacion', tema: 'alertas' },
    { rol: 'coordinador', tipo: 'familia', tema: 'visitas' },
  ])(
    'no amplía permisos o módulos por tema enviado por el cliente %#',
    async ({ tema, ...opciones }) => {
      const f = preparar(opciones);
      await post(f.app, { tema }).expect(403);
      expect(f.rpc.mock.calls.map(([n]) => n)).toEqual(['api_contexto_cuenta']);
      expect(f.clasificar).not.toHaveBeenCalled();
    },
  );
  it('usa el JWT existente y solo envía señales constantes a Gemini', async () => {
    const f = preparar({
      handlers: {
        api_alertas_listar: (p) => ({
          items: p.p_filtros.estado === 'pendiente' ? [fila] : [],
          total: p.p_filtros.estado === 'pendiente' ? 1 : 0,
        }),
      },
      clasificar: vi.fn().mockResolvedValue('alertas'),
    });
    const r = await post(f.app, {
      mensaje: 'Quiero alertas. Mensaje privado: Persona privada Prueba',
    }).expect(200);
    expect(r.body.data.tarjetas[0].subtitulo).toBe('Persona privada Prueba');
    expect(JSON.stringify(r.body)).not.toContain('no-se-debe-exponer');
    expect(JSON.stringify(f.clasificar.mock.calls)).not.toContain('Persona privada');
    expect(f.clasificar).toHaveBeenCalledWith(expect.objectContaining({ pistas: ['alertas'] }));
    expect(f.rpc.mock.calls.slice(1).every(([, p]) => p.p_cuenta_id === '7')).toBe(true);
    expect(JSON.stringify(f.audit.mock.calls)).not.toContain('Persona privada');
  });
  it('una salida maliciosa de Gemini no obtiene un permiso nuevo', async () => {
    const f = preparar({
      rol: 'voluntario',
      clasificar: vi.fn().mockResolvedValue('alertas'),
      handlers: { api_listar_visitas: () => ({ items: [], total: 0 }) },
    });
    const r = await post(f.app, { mensaje: 'mis visitas' }).expect(200);
    expect(r.body.data.tema).toBe('visitas');
    expect(f.rpc.mock.calls.some(([n]) => n === 'api_alertas_listar')).toBe(false);
  });
  it.each([
    { role: 'administrador' },
    { sql: 'select *' },
    { imagen: 'data:image/png;base64,abc' },
    { historial: [] },
    { mensaje: 'x'.repeat(801) },
  ])('rechaza campos arbitrarios, archivos o texto excesivo %#', async (body) => {
    const f = preparar();
    await post(f.app, body).expect(422);
    expect(f.clasificar).not.toHaveBeenCalled();
  });
  it.each(['elimina ese usuario', 'qué dosis recomiendas para estos síntomas'])(
    'no ejecuta cambios ni emite consejos clínicos: %s',
    async (mensaje) => {
      const f = preparar();
      const r = await post(f.app, { mensaje }).expect(200);
      expect(r.body.data.tema).toBe('ayuda');
      expect(f.rpc.mock.calls.map(([n]) => n)).toEqual(['api_contexto_cuenta']);
      expect(f.clasificar).not.toHaveBeenCalled();
    },
  );
  it('funciona con consultas directas cuando Gemini falla', async () => {
    const f = preparar({
      handlers: { api_alertas_listar: () => ({ items: [], total: 0 }) },
      clasificar: vi.fn().mockRejectedValue(new Error('falló proveedor secreto')),
    });
    const r = await post(f.app).expect(200);
    expect(r.body.data.origen).toBe('directo');
    expect(r.body.data.total).toBe(0);
    expect(JSON.stringify(r.body)).not.toContain('proveedor');
  });
});

describe('consultas y parámetros reales del contrato', () => {
  it('consulta tareas abiertas por adulto con los parámetros de agenda y no inventa totales', async () => {
    const f = preparar({
      handlers: {
        api_ver_envejeciente: () => ({ envejeciente_id: id }),
        api_tareas_listar: (p) => ({
          data:
            p.p_filtros.estado === 'pendiente'
              ? [{ tarea_id: id, titulo: 'Tarea real', estado: 'pendiente' }]
              : [],
          total: p.p_filtros.estado === 'pendiente' ? 12 : 2,
        }),
      },
    });
    const r = await post(f.app, {
      mensaje: 'Mis tareas pendientes',
      tema: 'tareas',
      adulto_id: id,
    }).expect(200);
    expect(r.body.data.total).toBe(14);
    expect(r.body.data.tarjetas).toHaveLength(1);
    expect(f.rpc).toHaveBeenCalledWith(
      'api_tareas_listar',
      expect.objectContaining({
        p_cuenta_id: '7',
        p_limit: 4,
        p_offset: 0,
        p_filtros: { estado: 'pendiente', envejeciente_id: id },
      }),
    );
  });
  it('rechaza un adulto ajeno antes de consultar tareas', async () => {
    const f = preparar({
      handlers: {
        api_ver_envejeciente: () => {
          throw new AppError(404, 'NOT_FOUND', 'Recurso no encontrado.');
        },
      },
    });
    await post(f.app, { tema: 'tareas', adulto_id: id }).expect(404);
    expect(f.rpc.mock.calls.some(([n]) => n === 'api_tareas_listar')).toBe(false);
  });
  it('usa la fecha dominicana aunque el UTC sea del día siguiente', async () => {
    const f = preparar({
      rol: 'coordinador',
      handlers: { api_listar_visitas: () => ({ items: [], total: 0 }) },
    });
    await post(f.app, { mensaje: 'Visitas hoy', tema: 'visitas' }).expect(200);
    expect(f.rpc).toHaveBeenCalledWith(
      'api_listar_visitas',
      expect.objectContaining({
        p_filtros: { estado: 'programada', desde: '2026-12-02', hasta: '2026-12-02' },
      }),
    );
  });
  it('ofrece indicaciones solo después de seleccionar un adulto autorizado', async () => {
    const f = preparar({
      handlers: {
        api_listar_envejecientes: () => ({
          items: [
            { envejeciente_id: id, nombres: 'Persona', apellidos: 'Prueba', estado: 'activo' },
          ],
          total: 1,
        }),
      },
    });
    const r = await post(f.app, { tema: 'indicaciones' }).expect(200);
    expect(r.body.data.tarjetas[0].adulto_id).toBe(id);
    expect(f.rpc.mock.calls.some(([n]) => n === 'api_indicaciones_listar')).toBe(false);
  });
  it('no convierte un error de dependencia en un listado vacío', async () => {
    const f = preparar({ handlers: { api_alertas_listar: () => ({ items: null, total: 0 }) } });
    await post(f.app, { tema: 'alertas' }).expect(503);
  });
  it('los accesos rápidos dependen del rol, tipo y permisos del contexto', async () => {
    const f = preparar({ rol: 'familiar', tipo: 'familia' });
    const r = await conSesion(request(f.app).get(raiz + '?idioma=en')).expect(200);
    const temas = r.body.data.sugerencias.map((s) => s.tema);
    expect(temas).toContain('adultos');
    expect(temas).not.toContain('visitas');
    expect(temas).not.toContain('sin_visita');
    expect(r.body.data.sugerencias[0].pregunta).toBe('My family member’s status');
  });
});

describe('colecciones adicionales y controles de uso', () => {
  it.each([
    [
      'cuidados',
      'api_cuidados_agenda',
      {
        items: [
          { titulo: 'Cuidado', estado: 'pendiente', fecha_programada: '2026-12-02T12:00:00Z' },
        ],
        total: 1,
      },
    ],
    [
      'necesidades',
      'api_necesidades_listar',
      { items: [{ necesidad_nombre: 'Apoyo', estado: 'pendiente' }], total: 1 },
    ],
    [
      'indicaciones',
      'api_indicaciones_listar',
      { items: [{ titulo: 'Indicación vigente', estado: 'activa' }], total: 1 },
    ],
    [
      'sin_visita',
      'api_resumen_casos_listar',
      {
        items: [
          {
            envejeciente_id: id,
            nombres: 'Persona',
            apellidos: 'Prueba',
            seguimiento: { dias_sin_visita: 20 },
          },
        ],
        total: 1,
      },
    ],
    [
      'adultos',
      'api_listar_envejecientes',
      {
        items: [{ envejeciente_id: id, nombres: 'Persona', apellidos: 'Prueba', estado: 'activo' }],
        total: 1,
      },
    ],
    [
      'visitas_recientes',
      'api_listar_visitas',
      { items: [{ visita_id: id, razon: 'Visita', estado: 'completada' }], total: 1 },
    ],
  ])(
    'consulta %s con su contrato y mantiene la clave de cuenta',
    async (tema, nombreRpc, resultado) => {
      const f = preparar({
        rol: 'coordinador',
        handlers: {
          [nombreRpc]: () => resultado,
          api_ver_envejeciente: () => ({ envejeciente_id: id }),
        },
      });
      const r = await post(f.app, {
        tema,
        ...(tema === 'indicaciones' && { adulto_id: id }),
      }).expect(200);
      expect(r.body.data.tarjetas).toHaveLength(1);
      const llamada = f.rpc.mock.calls.find(([nombre]) => nombre === nombreRpc);
      expect(llamada[1].p_cuenta_id).toBe('7');
      if (tema === 'cuidados')
        expect(llamada[1]).toMatchObject({
          p_desc: false,
          p_limite: 4,
          p_filtros: { estado: 'pendiente', hasta: '2026-12-02' },
        });
    },
  );
  it('el adulto seleccionado no se sustituye por otros perfiles de la cuenta', async () => {
    const f = preparar({
      handlers: {
        api_ver_envejeciente: () => ({
          envejeciente_id: id,
          nombres: 'Solo esta persona',
          estado: 'activo',
        }),
      },
    });
    const r = await post(f.app, { tema: 'adultos', adulto_id: id }).expect(200);
    expect(r.body.data.tarjetas).toHaveLength(1);
    expect(r.body.data.tarjetas[0].titulo).toBe('Solo esta persona');
    expect(f.rpc.mock.calls.some(([n]) => n === 'api_listar_envejecientes')).toBe(false);
  });
  it('no presenta un resumen global como si estuviera filtrado por adulto', async () => {
    const f = preparar({
      rol: 'coordinador',
      handlers: { api_ver_envejeciente: () => ({ envejeciente_id: id }) },
    });
    const r = await post(f.app, { tema: 'sin_visita', adulto_id: id }).expect(200);
    expect(r.body.data.respuesta).toContain('todos los adultos sin visita');
    expect(r.body.data.tarjetas).toEqual([]);
  });
  it('limita las consultas por usuario y cuenta', async () => {
    const f = preparar();
    for (let i = 0; i < 15; i++) await post(f.app, { mensaje: 'ayuda', tema: 'ayuda' }).expect(200);
    const r = await post(f.app, { mensaje: 'ayuda', tema: 'ayuda' }).expect(429);
    expect(r.body.error.code).toBe('RATE_LIMITED');
    expect(r.headers['x-ratelimit-scope']).toBeUndefined();
    expect(Number(r.headers['retry-after'])).toBeGreaterThan(0);
  });
  it('solo permite una consulta simultánea y libera el bloqueo al terminar', async () => {
    let liberar;
    const clasificar = vi.fn(
      () =>
        new Promise((resolve) => {
          liberar = resolve;
        }),
    );
    const f = preparar({
      clasificar,
      handlers: { api_alertas_listar: () => ({ items: [], total: 0 }) },
    });
    const primera = post(f.app).then((r) => r);
    await vi.waitFor(() => expect(clasificar).toHaveBeenCalledOnce());
    const r = await post(f.app).expect(429);
    expect(r.body.error.code).toBe('ASSISTANT_BUSY');
    liberar('alertas');
    expect((await primera).status).toBe(200);
    await post(f.app, { mensaje: 'ayuda', tema: 'ayuda' }).expect(200);
  });
});

describe('conversación con información operativa', () => {
  const opcionesAdultos = {
    items: [{ envejeciente_id: id, nombres: 'Juana', apellidos: 'Prueba', estado: 'activo' }],
    total: 1,
  };
  const persona = opcionesAdultos.items[0];
  it.each(['Hola', 'Gracias', 'Perfecto', 'Hi', 'Thank you'])(
    'responde a %s sin enviar conversaciones al proveedor',
    async (mensaje) => {
      const f = preparar();
      const r = await post(f.app, { mensaje, anterior: 'alertas' }).expect(200);
      expect(r.body.data.tema).toBe('alertas');
      expect(r.body.data.respuesta).not.toContain('Gemini');
      expect(f.rpc.mock.calls.map(([n]) => n)).toEqual(['api_contexto_cuenta']);
      expect(f.clasificar).not.toHaveBeenCalled();
    },
  );
  it('da continuidad al tema y destaca solo la prioridad registrada', async () => {
    const f = preparar({
      handlers: {
        api_alertas_listar: (p) => ({
          items:
            p.p_filtros.estado === 'pendiente'
              ? [
                  fila,
                  {
                    ...fila,
                    tipo: { nombre: 'Atención prioritaria' },
                    prioridad: { nombre: 'Alta' },
                  },
                ]
              : [],
          total: p.p_filtros.estado === 'pendiente' ? 2 : 0,
        }),
      },
    });
    const r = await post(f.app, {
      mensaje: '¿Y cuál debería revisar primero?',
      anterior: 'alertas',
    }).expect(200);
    expect(r.body.data.tema).toBe('alertas');
    expect(r.body.data.tarjetas[0]).toMatchObject({
      titulo: 'Atención prioritaria',
      destacada: true,
      prioridad: 'Alta',
    });
    expect(r.body.data.respuesta).toContain('De las que te muestro');
    expect(r.body.data.respuesta).toContain('está marcada con prioridad alta');
    expect(f.clasificar).not.toHaveBeenCalled();
  });
  it('no inventa una prioridad alta ni una urgencia clínica', async () => {
    const f = preparar({
      handlers: {
        api_alertas_listar: (p) => ({
          items: p.p_filtros.estado === 'pendiente' ? [fila] : [],
          total: p.p_filtros.estado === 'pendiente' ? 1 : 0,
        }),
      },
    });
    const r = await post(f.app).expect(200);
    expect(r.body.data.tarjetas[0].destacada).toBeUndefined();
    expect(r.body.data.respuesta).not.toMatch(/prioridad alta|urgente|diagnóstico/);
  });
  it('distingue una marca prioritaria de una prioridad alta', async () => {
    const f = preparar({
      handlers: {
        api_alertas_listar: (p) => ({
          items: p.p_filtros.estado === 'pendiente' ? [{ ...fila, es_prioritaria: true }] : [],
          total: p.p_filtros.estado === 'pendiente' ? 1 : 0,
        }),
      },
    });
    const r = await post(f.app).expect(200);
    expect(r.body.data.tarjetas[0].prioridad).toBe('Prioritaria');
    expect(r.body.data.respuesta).toContain('marcada como prioritaria');
    expect(r.body.data.respuesta).not.toContain('prioridad alta');
  });
  it('pide la persona dentro del diálogo cuando la pregunta la requiere', async () => {
    const f = preparar({ handlers: { api_listar_envejecientes: () => opcionesAdultos } });
    const r = await post(f.app, { mensaje: '¿Qué alertas hay de Juana?' }).expect(200);
    expect(r.body.data.requiere_adulto).toBe(true);
    expect(r.body.data.tarjetas[0].adulto_id).toBe(id);
    expect(f.rpc.mock.calls.some(([n]) => n === 'api_alertas_listar')).toBe(false);
  });
  it('reconoce un nombre único al responder la pregunta, siempre dentro del alcance autorizado', async () => {
    const f = preparar({
      handlers: {
        api_listar_envejecientes: () => opcionesAdultos,
        api_ver_envejeciente: () => persona,
        api_indicaciones_listar: () => ({
          items: [{ titulo: 'Indicación registrada', estado: 'activa' }],
          total: 1,
        }),
      },
    });
    const r = await post(f.app, {
      mensaje: 'Juana',
      anterior: 'indicaciones',
      seleccion_adulto: true,
    }).expect(200);
    expect(r.body.data.adulto_actual).toEqual({ id, nombre: 'Juana Prueba' });
    expect(r.body.data.tarjetas[0].titulo).toBe('Indicación registrada');
    expect(f.clasificar).not.toHaveBeenCalled();
  });
  it('no confunde un nombre repetido con una selección inequívoca', async () => {
    const f = preparar({
      handlers: {
        api_listar_envejecientes: () => ({
          items: [
            persona,
            {
              ...persona,
              envejeciente_id: 'a071ce25-7f40-4c45-b5ba-dbc6a0011234',
              apellidos: 'Otro',
            },
          ],
          total: 2,
        }),
      },
    });
    const r = await post(f.app, {
      mensaje: 'Juana',
      anterior: 'indicaciones',
      seleccion_adulto: true,
    }).expect(200);
    expect(r.body.data.requiere_adulto).toBe(true);
    expect(f.rpc.mock.calls.some(([n]) => n === 'api_ver_envejeciente')).toBe(false);
  });
  it('pregunta de nuevo si se nombra a otra persona en vez de usar el adulto anterior', async () => {
    const f = preparar({ handlers: { api_listar_envejecientes: () => opcionesAdultos } });
    const r = await post(f.app, {
      mensaje: 'Ahora las alertas de Juana',
      anterior: 'alertas',
      adulto_id: id,
    }).expect(200);
    expect(r.body.data.requiere_adulto).toBe(true);
    expect(r.body.data.adulto_actual).toBeNull();
    expect(f.rpc.mock.calls.some(([n]) => n === 'api_alertas_listar')).toBe(false);
  });
  it('permite cambiar de tema mientras espera una persona', async () => {
    const f = preparar({ handlers: { api_necesidades_listar: () => ({ items: [], total: 0 }) } });
    const r = await post(f.app, {
      mensaje: 'Mejor las necesidades pendientes',
      anterior: 'indicaciones',
      seleccion_adulto: true,
    }).expect(200);
    expect(r.body.data.tema).toBe('necesidades');
    expect(r.body.data.requiere_adulto).toBeUndefined();
  });
  it('permite volver a toda la cuenta sin mantener un filtro oculto', async () => {
    const f = preparar({ handlers: { api_alertas_listar: () => ({ items: [], total: 0 }) } });
    const r = await post(f.app, {
      mensaje: 'Ahora todas las alertas',
      anterior: 'indicaciones',
      adulto_id: id,
    }).expect(200);
    expect(r.body.data.adulto_actual).toBeNull();
    expect(f.rpc.mock.calls.some(([n]) => n === 'api_ver_envejeciente')).toBe(false);
    expect(
      f.rpc.mock.calls.find(([n]) => n === 'api_alertas_listar')[1].p_filtros,
    ).not.toHaveProperty('envejeciente_id');
  });
  it('no pide la persona al usar un acceso rápido de agenda', async () => {
    const f = preparar({
      rol: 'coordinador',
      handlers: { api_tareas_listar: () => ({ data: [], total: 0 }) },
    });
    const r = await post(f.app, { mensaje: 'Tareas próximas de agenda', tema: 'tareas' }).expect(
      200,
    );
    expect(r.body.data.requiere_adulto).toBeUndefined();
  });
});

describe('adaptador Gemini', () => {
  it('envía JSON acotado sin clave en URL ni herramientas ejecutables', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: '{"tema":"alertas"}' }] } }],
      }),
    });
    const f = createGeminiClasificador({ apiKey: 'clave-prueba', fetchImpl });
    await expect(f({ pistas: ['alertas'], permitidos: ['alertas', 'ayuda'] })).resolves.toBe(
      'alertas',
    );
    const [url, opciones] = fetchImpl.mock.calls[0];
    expect(url).not.toContain('clave-prueba');
    const body = JSON.parse(opciones.body);
    expect(body.tools).toBeUndefined();
    expect(body.contents[0].parts[0].text).toBe(
      '{"pistas":["alertas"],"permitidos":["alertas","ayuda"],"anterior":null}',
    );
  });
  it('no confía en una clasificación fuera de las opciones permitidas', async () => {
    const f = createGeminiClasificador({
      apiKey: 'prueba',
      fetchImpl: vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: '{"tema":"alertas"}' }] } }],
        }),
      }),
    });
    await expect(f({ pistas: ['visitas'], permitidos: ['visitas'] })).resolves.toBeNull();
  });
});
