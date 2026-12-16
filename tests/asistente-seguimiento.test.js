/* Consultas escritas, fechas locales, paginación y aislamiento con datos sintéticos. © 2026 CuidaRed – INTEC. */
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { crearApp, cuentaCon, conSesion, usuarioId } from './cuentas-support.js';
import { periodoConsulta } from '../src/modules/asistente/asistente-filtros.js';
import { createGeminiClasificador } from '../src/modules/asistente/asistente-gemini.js';
import { AppError } from '../src/lib/errors.js';

const id = (n) => `11111111-1111-4111-8111-${String(n).padStart(12, '0')}`;
const adulto = {
  envejeciente_id: id(1),
  nombres: 'Elena',
  apellidos: 'Sintética',
  estado: 'activo',
};
const cuidador = id(2);
const ahora = new Date('2026-12-09T16:00:00Z');
const alerta = (n, datos = {}) => ({
  alerta_envejeciente_id: id(n + 100),
  ...adulto,
  tipo: { nombre: 'Alerta sintética' },
  estado: 'resuelta',
  fecha_alerta: '2026-10-01T15:00:00Z',
  fecha_atencion: '2026-12-07T04:00:00Z',
  ...datos,
});
const cuidado = (n, datos = {}) => ({
  cuidado_ocurrencia_id: id(n + 1000),
  envejeciente_id: adulto.envejeciente_id,
  adulto: 'Elena Sintética',
  titulo: 'Cuidado sintético',
  estado: 'realizada',
  fecha_programada: '2026-12-07T13:00:00Z',
  usuario_responsable_id: cuidador,
  responsable: 'Pedro Sintético',
  registrado_por: cuidador,
  ...datos,
});
function preparar({
  alertas = [],
  cuidados = [],
  rol = 'coordinador',
  tipo = 'organizacion',
  extra = {},
  handlers = {},
  now = ahora,
  clasificar = vi.fn().mockResolvedValue(null),
} = {}) {
  const rpc = cuentaCon(
    rol,
    tipo,
    {
      api_ver_envejeciente: (p) => {
        if (p.p_envejeciente_id !== adulto.envejeciente_id)
          throw new AppError(404, 'NOT_FOUND', 'Recurso no encontrado.');
        return adulto;
      },
      api_listar_envejecientes: () => ({ items: [adulto], total: 1 }),
      api_alertas_listar: (p) => {
        const items = alertas.filter(
          (i) =>
            i.estado === p.p_filtros.estado &&
            (!p.p_filtros.envejeciente_id || i.envejeciente_id === p.p_filtros.envejeciente_id),
        );
        return {
          total: items.length,
          items: items.slice(p.p_desplazamiento, p.p_desplazamiento + p.p_limite),
        };
      },
      api_cuidados_agenda: (p) => {
        const f = p.p_filtros;
        const items = cuidados.filter(
          (i) =>
            (!f.envejeciente_id || i.envejeciente_id === f.envejeciente_id) &&
            (!f.desde ||
              Date.parse(i.fecha_programada) >= Date.parse(`${f.desde}T00:00:00-04:00`)) &&
            (!f.hasta ||
              Date.parse(i.fecha_programada) < Date.parse(`${f.hasta}T23:59:59.999-04:00`)) &&
            (!f.estado || i.estado === f.estado),
        );
        return {
          total: items.length,
          items: items.slice(p.p_desplazamiento, p.p_desplazamiento + p.p_limite),
        };
      },
      ...handlers,
    },
    extra,
  );
  const fixture = crearApp({ rpc });
  const app = createApp({
    env: { origins: ['http://localhost:5173'], ASISTENTE_ENABLED: true },
    gateway: fixture.gateway,
    audit: fixture.audit,
    now: () => now,
    geminiClassifier: clasificar,
  });
  const cuenta = String(extra.cuenta_id ?? 7);
  const preguntar = (mensaje, datos = {}) =>
    conSesion(request(app).post(`/api/v1/cuentas/${cuenta}/asistente/consulta`)).send({
      mensaje,
      ...datos,
    });
  return { ...fixture, app, rpc, preguntar, clasificar };
}

describe('alertas escritas y fechas reales de resolución', () => {
  it('mantiene los totales de pendientes/en atención y los enlaces sin pulsar sugerencias', async () => {
    const f = preparar({
      alertas: [
        ...Array.from({ length: 12 }, (_, n) => alerta(n, { estado: 'pendiente' })),
        alerta(30, { estado: 'en_proceso' }),
      ],
    });
    const r = await f.preguntar('¿Cómo están las alertas?').expect(200);
    expect(r.body.data.total).toBe(13);
    expect(r.body.data.tarjetas).toHaveLength(5);
    expect(r.body.data.enlaces).toContainEqual({ modulo: 'alertas' });
    expect(r.body.data.contexto).toMatchObject({ tema: 'alertas', estado: 'activas' });
  });
  it('cuenta todas las páginas y usa el cierre aunque la alerta se creara antes', async () => {
    const f = preparar({ alertas: Array.from({ length: 205 }, (_, n) => alerta(n)) });
    const r = await f.preguntar('¿Cuántas alertas se resolvieron esta semana?').expect(200);
    expect(r.body.data.total).toBe(205);
    expect(r.body.data.total_exacto).toBe(true);
    expect(r.body.data.tarjetas).toHaveLength(8);
    expect(r.body.data.respuesta).toContain('fecha registrada de resolución');
    expect(
      f.rpc.mock.calls
        .filter(([n]) => n === 'api_alertas_listar')
        .map(([, p]) => p.p_desplazamiento)
        .sort((a, b) => a - b),
    ).toEqual([0, 100, 200]);
  });
  it('continúa con la semana pasada y conserva estado sin llevar texto a Gemini', async () => {
    const f = preparar({
      alertas: [alerta(1), alerta(2, { fecha_atencion: '2026-12-06T23:00:00Z' })],
    });
    const primera = await f.preguntar('Alertas resueltas esta semana').expect(200);
    const segunda = await f
      .preguntar('¿Y la semana pasada?', { contexto: primera.body.data.contexto })
      .expect(200);
    expect(primera.body.data.total).toBe(1);
    expect(segunda.body.data.total).toBe(1);
    expect(segunda.body.data.contexto).toMatchObject({
      estado: 'resuelta',
      periodo: 'semana_pasada',
    });
    expect(segunda.body.data.respuesta).toContain('2026-11-30 al 2026-12-06');
    expect(JSON.stringify(f.clasificar.mock.calls)).not.toContain('semana');
  });
  it('respeta lunes a las 00:00 de Santo Domingo y el límite superior exclusivo', async () => {
    const f = preparar({
      alertas: [
        alerta(1, { fecha_atencion: '2026-12-07T03:59:59.999Z' }),
        alerta(2, { fecha_atencion: '2026-12-07T04:00:00Z' }),
        alerta(3, { fecha_atencion: '2026-12-14T03:59:59.999Z' }),
        alerta(4, { fecha_atencion: '2026-12-14T04:00:00Z' }),
      ],
    });
    const r = await f.preguntar('Alertas cerradas esta semana').expect(200);
    expect(r.body.data.tarjetas.map((i) => i.enlace.registro)).toEqual([id(102), id(103)]);
  });
  it.each(['pendientes', 'en atención'])(
    'filtra %s por generación y conserva la distinción con cierre',
    async (estado) => {
      const f = preparar({
        alertas: [
          alerta(1, {
            estado: estado === 'pendientes' ? 'pendiente' : 'en_proceso',
            fecha_alerta: '2026-12-08T12:00:00Z',
          }),
        ],
      });
      const r = await f.preguntar(`Alertas ${estado} esta semana`).expect(200);
      expect(r.body.data.total).toBe(1);
      expect(r.body.data.respuesta).toContain('fecha de generación');
    },
  );
  it('no inventa cierres para fechas ausentes, inválidas o sin zona horaria', async () => {
    const f = preparar({
      alertas: [
        alerta(1),
        alerta(2, { fecha_atencion: null }),
        alerta(3, { fecha_atencion: '2026-12-08T12:00:00' }),
      ],
    });
    const r = await f.preguntar('Alertas resueltas esta semana').expect(200);
    expect(r.body.data).toMatchObject({ total: 1, total_exacto: false, sin_fecha: 2 });
    expect(r.body.data.respuesta).toContain('no puedo ubicarlas');
    expect(r.body.data.respuesta).toContain('ni asegurar su total completo');
  });
  it('admite intervalos explícitos y no sustituye fechas inválidas por otro período', async () => {
    const f = preparar({ alertas: [alerta(1)] });
    expect(
      (await f.preguntar('Alertas resueltas del 07/12/2026 al 09/12/2026')).body.data.total,
    ).toBe(1);
    const antes = f.rpc.mock.calls.filter(([n]) => n === 'api_alertas_listar').length;
    const r = await f.preguntar('Alertas resueltas del 2026-02-30 al 2026-03-02').expect(200);
    expect(r.body.data.respuesta).toContain('¿Qué período');
    expect(f.rpc.mock.calls.filter(([n]) => n === 'api_alertas_listar')).toHaveLength(antes);
  });
  it('no anuncia un total exacto si cambió la colección durante la paginación', async () => {
    const f = preparar({
      handlers: {
        api_alertas_listar: (p) => ({
          total: p.p_desplazamiento ? 101 : 102,
          items: Array.from({ length: p.p_desplazamiento ? 1 : 100 }, (_, n) =>
            alerta(n + p.p_desplazamiento),
          ),
        }),
      },
    });
    await f.preguntar('Alertas resueltas esta semana').expect(503);
  });
});

describe('cuidados, responsables y aclaraciones', () => {
  const diez = () => [
    ...Array.from({ length: 8 }, (_, n) => cuidado(n)),
    cuidado(8, { estado: 'pendiente', fecha_programada: '2026-12-10T13:00:00Z' }),
    cuidado(9, { estado: 'pendiente', fecha_programada: '2026-12-08T13:00:00Z' }),
  ];
  it('resume 10 programados, 8 completados, 1 pendiente y 1 vencido sin duplicados ni calificaciones', async () => {
    const f = preparar({ cuidados: diez() });
    const r = await f.preguntar('¿Qué seguimiento ha dado mi cuidador esta semana?').expect(200);
    expect(r.body.data.resumen_cuidados).toEqual({
      programados: 10,
      completados: 8,
      pendientes: 1,
      vencidos: 1,
      omitidos: 0,
      cancelados: 0,
    });
    expect(r.body.data.respuesta).toContain('Pedro Sintético');
    expect(r.body.data.respuesta).not.toMatch(
      /calificación|excelente|mal cuidador|calidad|sin visita/,
    );
    expect(r.body.data.nota).toContain('responsable actual');
    expect(f.rpc.mock.calls.some(([n]) => n === 'api_resumen_casos_listar')).toBe(false);
  });
  it('un cambio de período vuelve a consultar sin inventar registros cuando no los hay', async () => {
    const f = preparar({ cuidados: diez() });
    const primera = await f.preguntar('Seguimiento de mi cuidador esta semana').expect(200);
    const segunda = await f
      .preguntar('¿Y la semana pasada?', { contexto: primera.body.data.contexto })
      .expect(200);
    expect(segunda.body.data.resumen_cuidados.programados).toBe(0);
    expect(segunda.body.data.contexto.cuidador_id).toBe(cuidador);
    expect(segunda.body.data.respuesta).toContain('No hay registros');
  });
  it('pregunta cuál cuidador y admite el nombre escrito sin seleccionar una sugerencia', async () => {
    const f = preparar({
      cuidados: [
        cuidado(1),
        cuidado(2, { usuario_responsable_id: id(3), responsable: 'Luisa Sintética' }),
      ],
    });
    const primera = await f
      .preguntar('¿Qué seguimiento ha dado mi cuidador esta semana?')
      .expect(200);
    expect(primera.body.data.requiere_cuidador).toBe(true);
    expect(primera.body.data.tarjetas.map((i) => i.titulo)).toEqual([
      'Luisa Sintética',
      'Pedro Sintético',
    ]);
    const segunda = await f
      .preguntar('Luisa', { contexto: primera.body.data.contexto, seleccion_cuidador: true })
      .expect(200);
    expect(segunda.body.data.contexto.cuidador_id).toBe(id(3));
    expect(segunda.body.data.resumen_cuidados.programados).toBe(1);
  });
  it('no escoge a una persona diferente si se escribió un nombre no encontrado', async () => {
    const f = preparar({ cuidados: diez() });
    const r = await f
      .preguntar('¿Qué seguimiento ha dado el cuidador Carlos esta semana?')
      .expect(200);
    expect(r.body.data.requiere_cuidador).toBe(true);
    expect(r.body.data.total).toBeUndefined();
  });
  it('cuenta todas las páginas, incluyendo omitidos y cancelados en su propia categoría', async () => {
    const f = preparar({
      cuidados: [
        ...Array.from({ length: 102 }, (_, n) => cuidado(n)),
        cuidado(103, { estado: 'omitida' }),
        cuidado(104, { estado: 'cancelada' }),
      ],
    });
    const r = await f.preguntar('¿Cuántos cuidados se completaron esta semana?').expect(200);
    expect(r.body.data.resumen_cuidados).toMatchObject({
      programados: 104,
      completados: 102,
      omitidos: 1,
      cancelados: 1,
    });
    expect(r.body.data.total).toBe(102);
    expect(r.body.data.tarjetas).toHaveLength(8);
  });
  it('las atenciones vencidas no se suman otra vez a las pendientes', async () => {
    const f = preparar({ cuidados: diez() });
    const r = await f.preguntar('¿Cuántos cuidados quedaron pendientes?').expect(200);
    expect(r.body.data.total).toBe(1);
    expect(r.body.data.resumen_cuidados.vencidos).toBe(1);
    expect(r.body.data.respuesta).toContain('se cuentan aparte');
  });
  it('no atribuye a un cuidador constancias registradas por otra persona', async () => {
    const f = preparar({ cuidados: [cuidado(1, { registrado_por: id(55) })] });
    const r = await f.preguntar('Seguimiento de mi cuidador esta semana').expect(200);
    expect(r.body.data.respuesta).toContain('no se le atribuye su realización');
  });
  it('distingue cero cuidados de un fallo de dependencia', async () => {
    const f = preparar();
    const r = await f.preguntar('¿Cuántos cuidados quedaron pendientes?').expect(200);
    expect(r.body.data.resumen_cuidados.programados).toBe(0);
    expect(r.body.data.respuesta).toContain('No hay registros');
    const roto = preparar({ handlers: { api_cuidados_agenda: () => ({ total: 1, items: [] }) } });
    await roto.preguntar('Cuidados completados esta semana').expect(503);
  });
});

describe('permisos y privacidad de los seguimientos', () => {
  it.each(['voluntario', 'familiar'])(
    'conserva la denegación para %s sin agenda:ver',
    async (rol) => {
      const f = preparar({ rol });
      await f.preguntar('Seguimiento de mi cuidador esta semana').expect(403);
      expect(f.rpc.mock.calls.map(([n]) => n)).toEqual(['api_contexto_cuenta']);
    },
  );
  it('el cuidador solo resume sus propias atenciones y no las de otro', async () => {
    const f = preparar({
      rol: 'cuidador',
      cuidados: [
        cuidado(1),
        cuidado(2, {
          usuario_responsable_id: usuarioId,
          responsable: 'Ana Sintética',
          registrado_por: usuarioId,
        }),
      ],
    });
    const r = await f.preguntar('¿Cuántos cuidados quedaron pendientes esta semana?').expect(200);
    expect(r.body.data.resumen_cuidados.programados).toBe(1);
    await f
      .preguntar('Seguimiento del cuidador esta semana', { cuidador_id: cuidador })
      .expect(403);
  });
  it('en Familia exige adulto y filtra toda la actividad del cuidador a ese adulto', async () => {
    const f = preparar({
      tipo: 'familia',
      cuidados: [cuidado(1), cuidado(2, { envejeciente_id: id(88), adulto: 'Otro expediente' })],
    });
    const r = await f.preguntar('Seguimiento de mi cuidador esta semana').expect(200);
    expect(r.body.data.resumen_cuidados.programados).toBe(1);
    expect(r.body.data.adulto_actual.id).toBe(adulto.envejeciente_id);
    expect(
      f.rpc.mock.calls
        .filter(([n]) => n === 'api_cuidados_agenda')
        .every(([, p]) => p.p_filtros.envejeciente_id === adulto.envejeciente_id),
    ).toBe(true);
    expect(JSON.stringify(r.body)).not.toContain('Otro expediente');
  });
  it('pide el adulto antes de consultar si la familia tiene varios autorizados', async () => {
    const f = preparar({
      tipo: 'familia',
      handlers: {
        api_listar_envejecientes: () => ({
          items: [adulto, { ...adulto, envejeciente_id: id(5) }],
          total: 2,
        }),
      },
    });
    const r = await f.preguntar('Seguimiento de mi cuidador esta semana').expect(200);
    expect(r.body.data.requiere_adulto).toBe(true);
    expect(f.rpc.mock.calls.some(([n]) => n === 'api_cuidados_agenda')).toBe(false);
  });
  it('vuelve a validar adulto y cuidador y rechaza identificadores ajenos', async () => {
    const f = preparar({ cuidados: [cuidado(1)] });
    await f.preguntar('Seguimiento del cuidador esta semana', { adulto_id: id(88) }).expect(404);
    await f.preguntar('Seguimiento del cuidador esta semana', { cuidador_id: id(88) }).expect(404);
  });
  it.each([{ cuenta_id: 8 }, { rol: 'cuidador' }, { permisos: ['adultos:ver'] }])(
    'descarta contexto al cambiar cuenta, rol o permisos %#',
    async (cambios) => {
      const primera = preparar({ cuidados: [cuidado(1)] });
      const r = await primera.preguntar('Seguimiento de mi cuidador esta semana').expect(200);
      const otra = preparar({ cuidados: [cuidado(1)], extra: cambios });
      const siguiente = await otra
        .preguntar('¿Y la semana pasada?', { contexto: r.body.data.contexto })
        .expect(200);
      expect(siguiente.body.data.tema).toBe('ayuda');
      expect(otra.rpc.mock.calls.map(([n]) => n)).toEqual(['api_contexto_cuenta']);
    },
  );
  it('una pregunta nueva no hereda el cuidador ni el adulto de la anterior', async () => {
    const f = preparar({ cuidados: [cuidado(1)] });
    const r = await f
      .preguntar('Seguimiento de mi cuidador esta semana', { adulto_id: adulto.envejeciente_id })
      .expect(200);
    const nueva = await f
      .preguntar('¿Cuántos cuidados quedaron pendientes?', {
        contexto: r.body.data.contexto,
        adulto_id: adulto.envejeciente_id,
        cuidador_id: cuidador,
      })
      .expect(200);
    expect(nueva.body.data.contexto.adulto_id).toBeUndefined();
    expect(nueva.body.data.contexto.cuidador_id).toBeUndefined();
  });
  it('el respaldo local funciona aunque Gemini falle o clasifique otro tema', async () => {
    const clasificar = vi.fn().mockRejectedValue(new Error('sin cuota'));
    const f = preparar({ alertas: [alerta(1)], clasificar });
    const r = await f.preguntar('¿Cuántas alertas se resolvieron esta semana?').expect(200);
    expect(r.body.data).toMatchObject({ total: 1, origen: 'directo' });
    clasificar.mockResolvedValue('sin_visita');
    expect((await f.preguntar('Cuidados pendientes esta semana')).body.data.tema).toBe('cuidados');
    expect(f.rpc.mock.calls.some(([n]) => n === 'api_resumen_casos_listar')).toBe(false);
  });
  it('no envía nombres, períodos, IDs ni resultados al clasificador', async () => {
    const f = preparar({ cuidados: [cuidado(1)] });
    await f.preguntar('Seguimiento del cuidador Pedro Sintético esta semana').expect(200);
    const enviados = JSON.stringify(f.clasificar.mock.calls);
    for (const privado of [
      'Pedro',
      'Sintético',
      'Elena',
      cuidador,
      adulto.envejeciente_id,
      'esta semana',
      'programados',
    ])
      expect(enviados).not.toContain(privado);
    expect(f.rpc.mock.calls.every(([, p]) => p.p_cuenta_id === '7')).toBe(true);
  });
  it('el transporte Gemini rechaza cualquier pista o tema no predefinido', async () => {
    const fetchImpl = vi.fn();
    const gemini = createGeminiClasificador({ apiKey: 'credencial-sintetica', fetchImpl });
    await expect(
      gemini({ pistas: ['Pedro privado'], permitidos: ['cuidados'] }),
    ).resolves.toBeNull();
    await expect(
      gemini({ pistas: ['cuidados'], permitidos: ['resultado privado'] }),
    ).resolves.toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe('límites de calendario dominicano', () => {
  it.each(['Domingo', 'Julio'])(
    'un nombre autorizado como %s no se interpreta como un período',
    async (nombreCuidador) => {
      const f = preparar({
        cuidados: [
          cuidado(1, { responsable: `${nombreCuidador} Sintético` }),
          cuidado(2, { usuario_responsable_id: id(3), responsable: 'Otra Persona' }),
        ],
      });
      const primera = await f.preguntar('Seguimiento de mi cuidador la semana pasada').expect(200);
      expect(primera.body.data.requiere_cuidador).toBe(true);
      const seleccion = await f
        .preguntar(`${nombreCuidador} Sintético`, {
          tema: 'cuidados',
          cuidador_id: cuidador,
          seleccion_cuidador: true,
          contexto: primera.body.data.contexto,
        })
        .expect(200);
      expect(seleccion.body.data.contexto.periodo).toBe('semana_pasada');
      expect(seleccion.body.data.resumen_cuidados.programados).toBe(0);
      const escrita = await f
        .preguntar(`Seguimiento del cuidador ${nombreCuidador} esta semana`)
        .expect(200);
      expect(escrita.body.data.resumen_cuidados.programados).toBe(1);
    },
  );
  it('cambiar de tema no conserva silenciosamente el cuidador ni desplaza la aclaración de adulto', async () => {
    const f = preparar({ cuidados: [cuidado(1)] });
    const anterior = await f.preguntar('Seguimiento de mi cuidador esta semana').expect(200);
    const siguiente = await f
      .preguntar('¿Y las alertas de otra persona?', {
        anterior: 'cuidados',
        contexto: anterior.body.data.contexto,
      })
      .expect(200);
    expect(siguiente.body.data.tema).toBe('alertas');
    expect(siguiente.body.data.requiere_adulto).toBe(true);
    expect(siguiente.body.data.contexto.cuidador_id).toBeUndefined();
  });
  it.each([
    'Alertas resueltas en diciembre',
    'Cuidados pendientes en los últimos 90 días',
    'Alertas resueltas esta semana o la semana pasada',
  ])('pide aclaración para un período no admitido o ambiguo: %s', async (mensaje) => {
    const f = preparar();
    const r = await f.preguntar(mensaje).expect(200);
    expect(r.body.data.respuesta).toContain('¿Qué período');
    expect(f.rpc.mock.calls.map(([n]) => n)).toEqual(['api_contexto_cuenta']);
  });
  it('mantiene el límite exacto de vencimiento sin redondear a un día', async () => {
    const f = preparar({
      cuidados: [
        cuidado(1, { estado: 'pendiente', fecha_programada: ahora.toISOString() }),
        cuidado(2, { estado: 'pendiente', fecha_programada: '2026-12-09T15:59:59.999Z' }),
      ],
    });
    const r = await f.preguntar('Cuidados pendientes esta semana').expect(200);
    expect(r.body.data.resumen_cuidados).toMatchObject({ pendientes: 1, vencidos: 1 });
  });
  it('no confunde un apellido diferente con el único cuidador de igual nombre', async () => {
    const f = preparar({ cuidados: [cuidado(1)] });
    const r = await f.preguntar('Seguimiento del cuidador Pedro Distinto esta semana').expect(200);
    expect(r.body.data.requiere_cuidador).toBe(true);
  });
  it('la paginación de cuidadores conserva la semana y solo devuelve opciones autorizadas', async () => {
    const f = preparar({
      cuidados: Array.from({ length: 6 }, (_, n) =>
        cuidado(n, { usuario_responsable_id: id(n + 20), responsable: `Responsable ${n}` }),
      ),
    });
    const r = await f.preguntar('Seguimiento de mi cuidador la semana pasada').expect(200);
    expect(r.body.data.pagina_cuidadores).toEqual({ actual: 1, total: 2 });
    const siguiente = await f
      .preguntar('Ver otros cuidadores', {
        tema: 'cuidados',
        seleccion_cuidador: true,
        pagina_cuidadores: 2,
        contexto: r.body.data.contexto,
      })
      .expect(200);
    expect(siguiente.body.data.contexto.periodo).toBe('semana_pasada');
    expect(siguiente.body.data.tarjetas.map((i) => i.cuidador_id)).toEqual([id(24), id(25)]);
  });
  it('conversa en English con períodos y estados calculados localmente', async () => {
    const f = preparar({ alertas: [alerta(1)] });
    const r = await f
      .preguntar('How many alerts were resolved this week?', { idioma: 'en' })
      .expect(200);
    expect(r.body.data.respuesta).toContain('I found 1 resolved alert');
    expect(r.body.data.respuesta).toContain('recorded resolution date');
    const anterior = await f
      .preguntar('And last week?', { idioma: 'en', contexto: r.body.data.contexto })
      .expect(200);
    expect(anterior.body.data.total).toBe(0);
  });
  it.each([
    ['2027-01-04T03:59:59Z', '2026-12-28', '2027-01-03'],
    ['2027-01-04T04:00:00Z', '2027-01-04', '2027-01-10'],
  ])('semana correcta a ambos lados del lunes local %s', (instante, desde, hasta) => {
    expect(periodoConsulta('esta_semana', new Date(instante))).toMatchObject({ desde, hasta });
  });
  it('calcula mes anterior bisiesto y no usa la zona horaria del proceso', () => {
    expect(periodoConsulta('mes_pasado', new Date('2024-03-01T05:00:00Z'))).toMatchObject({
      desde: '2024-02-01',
      hasta: '2024-02-29',
    });
    expect(periodoConsulta('hoy', new Date('2026-12-09T02:00:00Z'))).toMatchObject({
      desde: '2026-12-08',
      inicio: Date.parse('2026-12-08T04:00:00Z'),
    });
  });
});
