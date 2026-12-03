/* RF-03/RF-16: contratos, separación de roles y evidencias privadas de cuidados. © 2026 Equipo CuidaRed – INTEC. */
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { conSesion, crearApp, cuentaCon, usuarioId } from './cuentas-support.js';
import { mapRpcError } from '../src/modules/access/supabase-gateway.js';
import { programacionCuidadoSchema } from '../src/modules/cuidados/cuidados-schemas.js';

const raiz = '/api/v1/cuentas/7';
const id = 'b071ce25-7f40-4c45-b5ba-dbc6a0011234';
const adulto = 'c071ce25-7f40-4c45-b5ba-dbc6a0011234';
const fecha = '2026-11-29T12:00:00Z';
const constancia = {
  cuidado_ocurrencia_id: id,
  plan_cuidado_id: id,
  envejeciente_necesidad_id: id,
  envejeciente_id: adulto,
  adulto: 'Persona sintética',
  titulo: 'Medicación sintética',
  necesidad_nombre: 'Administración de medicamento',
  descripcion: 'Solo prueba',
  cantidad: 1,
  unidad_medida: 'unidad',
  frecuencia_uso: 'Indicación sintética',
  fecha_programada: fecha,
  ordinal: 1,
  estado: 'pendiente',
  observacion: null,
  registrado_en: null,
  registrado_por: null,
  revision: 'sin_revision',
  observacion_revision: null,
  revisado_en: null,
  responsable: 'Persona responsable',
  usuario_responsable_id: usuarioId,
  registrado_por_nombre: null,
  revisado_por_nombre: null,
  puede_registrar: true,
  puede_revisar: false,
};
const programa = {
  fecha_inicio: '2026-11-29',
  frecuencia: 'diaria',
  horas: ['08:00'],
  fin: 'nunca',
};
describe('programación de cuidados', () => {
  it.each([
    { ...programa, frecuencia: 'por_horas', intervalo_horas: 6 },
    {
      ...programa,
      frecuencia: 'semanal',
      dias_semana: [1, 3, 5],
      fin: 'fecha',
      fecha_fin: '2026-12-30',
    },
    { ...programa, horas: ['08:00', '20:00'], fin: 'ocurrencias', ocurrencias: 8 },
    { ...programa, frecuencia: 'unica', fin: 'ocurrencias', ocurrencias: 1 },
  ])('acepta una programación explícita válida %#', (datos) =>
    expect(programacionCuidadoSchema.safeParse(datos).success).toBe(true),
  );
  it.each([
    { ...programa, horas: ['08:00', '08:00'] },
    { ...programa, frecuencia: 'semanal' },
    { ...programa, frecuencia: 'por_horas', intervalo_horas: 0 },
    { ...programa, frecuencia: 'por_horas', intervalo_horas: 6, horas: ['08:00', '20:00'] },
    { ...programa, dias_semana: [1] },
    { ...programa, fin: 'fecha', fecha_fin: '2026-11-28' },
    { ...programa, fin: 'ocurrencias', ocurrencias: 0 },
    { ...programa, ocurrencias: 4 },
    { ...programa, frecuencia: 'unica' },
    { ...programa, dosis_predeterminada: 1 },
  ])('rechaza una programación contradictoria %#', (datos) =>
    expect(programacionCuidadoSchema.safeParse(datos).success).toBe(false),
  );
});

describe('agenda y constancias por dosis', () => {
  it('pagina por adulto y descarta columnas privadas de la RPC', async () => {
    const rpc = cuentaCon('cuidador', 'organizacion', {
      api_cuidados_agenda: () => ({
        items: [{ ...constancia, huella_privada: 'no exponer' }],
        total: 1,
      }),
    });
    const { app } = crearApp({ rpc });
    const r = await conSesion(
      request(app)
        .get(raiz + '/cuidados/agenda')
        .query({ 'filter[envejeciente_id]': adulto, 'filter[estado]': 'pendiente' }),
    ).expect(200);
    expect(r.body.data).toEqual([constancia]);
    expect(r.body.meta.total).toBe(1);
    expect(rpc).toHaveBeenCalledWith(
      'api_cuidados_agenda',
      expect.objectContaining({
        p_cuenta_id: '7',
        p_filtros: { envejeciente_id: adulto, estado: 'pendiente' },
      }),
    );
  });
  it('el cuidador registra una dosis con idempotencia; no cierra la necesidad', async () => {
    const rpc = cuentaCon('cuidador', 'familia', {
      api_cuidado_registrar: () => ({ ...constancia, estado: 'realizada', puede_registrar: false }),
    });
    const { app } = crearApp({ rpc });
    await conSesion(
      request(app)
        .post(`${raiz}/cuidados/ocurrencias/${id}/registrar`)
        .send({ resultado: 'realizada', observacion: 'Registro sintético', idempotencia: id }),
    ).expect(200);
    expect(rpc.mock.calls.map(([nombre]) => nombre)).toEqual([
      'api_contexto_cuenta',
      'api_cuidado_registrar',
    ]);
  });
  it('el coordinador revisa la constancia sin poder registrar como cuidador', async () => {
    const rpc = cuentaCon('coordinador', 'organizacion', {
      api_cuidado_revisar: () => ({ ...constancia, estado: 'realizada', revision: 'validada' }),
    });
    const { app } = crearApp({ rpc });
    await conSesion(
      request(app)
        .post(`${raiz}/cuidados/ocurrencias/${id}/revisar`)
        .send({ resultado: 'validada', observacion: 'Revisión sintética' }),
    ).expect(200);
    await conSesion(
      request(app)
        .post(`${raiz}/cuidados/ocurrencias/${id}/registrar`)
        .send({ resultado: 'realizada', observacion: 'Registro sintético', idempotencia: id }),
    ).expect(403);
  });
  it('el cuidador no valida su constancia ni el familiar accede a la agenda', async () => {
    for (const [rol, ruta] of [
      ['cuidador', `/cuidados/ocurrencias/${id}/revisar`],
      ['familiar', '/cuidados/agenda'],
    ]) {
      const { app } = crearApp({ rpc: cuentaCon(rol, 'organizacion') });
      if (rol === 'familiar') await conSesion(request(app).get(raiz + ruta)).expect(403);
      else
        await conSesion(
          request(app)
            .post(raiz + ruta)
            .send({ resultado: 'validada', observacion: 'Prueba' }),
        ).expect(403);
    }
  });
  it('no consulta rangos invertidos ni cuentas vencidas', async () => {
    const { app } = crearApp({ rpc: cuentaCon('cuidador', 'organizacion') });
    await conSesion(
      request(app)
        .get(raiz + '/cuidados/agenda')
        .query({ 'filter[desde]': '2026-11-30', 'filter[hasta]': '2026-11-29' }),
    ).expect(422);
    const vencida = crearApp({
      rpc: cuentaCon('cuidador', 'organizacion', {}, { acceso_operativo: false }),
    });
    await conSesion(request(vencida.app).get(raiz + '/cuidados/pendientes')).expect(403);
  });
  it('conserva los errores de alcance, horario e idempotencia de la base', async () => {
    for (const [code, status, publico] of [
      ['P0002', 404, 'NOT_FOUND'],
      ['CR_CUIDADO_AUN_NO_INICIA', 409, 'CARE_NOT_DUE'],
      ['CR_CUIDADO_NO_CORRESPONDE', 403, 'CARE_ASSIGNEE_REQUIRED'],
    ]) {
      const rpc = cuentaCon('cuidador', 'organizacion', {
        api_cuidado_registrar: () => {
          throw mapRpcError({ code: code === 'P0002' ? code : 'P0001', message: code });
        },
      });
      const { app } = crearApp({ rpc });
      const r = await conSesion(
        request(app)
          .post(`${raiz}/cuidados/ocurrencias/${id}/registrar`)
          .send({ resultado: 'realizada', observacion: 'Prueba', idempotencia: id }),
      ).expect(status);
      expect(r.body.error.code).toBe(publico);
    }
  });
});

describe('fotos privadas y solicitudes familiares', () => {
  const adjuntos = `${raiz}/cuidados/alerta/${id}/adjuntos`;
  const foto = { nombre_archivo: 'imagen.png', tipo_mime: 'image/png', tamano_bytes: 1024 };
  it('autoriza antes de firmar y no devuelve la ruta privada al listar', async () => {
    const rpc = cuentaCon('cuidador', 'organizacion', {
      api_cuidado_adjuntos: () => [
        {
          ...foto,
          adjunto_id: id,
          ruta: 'cuenta/7/cuidado/prueba.png',
          observacion: null,
          creado_en: fecha,
          privado: 'no',
        },
      ],
    });
    const { app, repository } = crearApp({ rpc });
    const firmar = vi.fn().mockResolvedValue('https://storage.example.test/firmada');
    repository.storage = vi.fn().mockReturnValue({ signedDownloadUrl: firmar });
    const r = await conSesion(request(app).get(adjuntos)).expect(200);
    expect(r.body.data[0].ruta).toBeUndefined();
    expect(r.body.data[0].privado).toBeUndefined();
    expect(firmar).toHaveBeenCalledWith('cuenta/7/cuidado/prueba.png', 300);
  });
  it.each([
    { ...foto, tipo_mime: 'image/svg+xml' },
    { ...foto, tamano_bytes: 5242881 },
    { ...foto, nombre_archivo: '../imagen.png' },
  ])('rechaza adjuntos peligrosos antes del almacenamiento %#', async (datos) => {
    const { app, repository } = crearApp({ rpc: cuentaCon('cuidador', 'organizacion') });
    repository.storage = vi.fn();
    await conSesion(
      request(app)
        .post(adjuntos + '/subida')
        .send(datos),
    ).expect(422);
    expect(repository.storage).not.toHaveBeenCalled();
  });
  it('solo familiar de organización solicita una visita futura', async () => {
    const body = {
      envejeciente_id: adulto,
      idempotencia: id,
      fecha_propuesta: '2026-12-01',
      hora_propuesta: '10:00',
      hora_fin_propuesta: '11:00',
      motivo: 'Visita familiar',
      telefono: '8095550101',
      correo: 'familiar@example.test',
      cantidad_visitantes: 1,
    };
    const rpc = cuentaCon('familiar', 'organizacion', {
      api_familiar_solicitar_visita: () => ({
        estado: 'pendiente',
        organizacion: 'Organización sintética',
      }),
    });
    const { app } = crearApp({ rpc });
    const r = await conSesion(
      request(app)
        .post(raiz + '/visitas-familiares/solicitudes')
        .send(body),
    ).expect(201);
    expect(r.body.data.codigo).toMatch(/^VIS-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    const llamada = rpc.mock.calls.find(
      ([nombre]) => nombre === 'api_familiar_solicitar_visita',
    )[1];
    expect(llamada.p_datos.codigo_hash).toMatch(/^[a-f0-9]{64}$/);
    expect(llamada.p_datos.codigo).toBeUndefined();
    for (const [rol, tipo] of [
      ['familiar', 'familia'],
      ['administrador', 'organizacion'],
      ['cuidador', 'organizacion'],
    ]) {
      const otro = crearApp({ rpc: cuentaCon(rol, tipo) });
      await conSesion(
        request(otro.app)
          .post(raiz + '/visitas-familiares/solicitudes')
          .send(body),
      ).expect(403);
    }
  });
});

describe('auditoría de la organización', () => {
  it('envía filtros y referencias sin devolver columnas internas', async () => {
    const rpc = cuentaCon('administrador', 'organizacion', {
      api_auditoria_filtrada_cuenta: () => ({
        items: [
          {
            auditoria_id: '1',
            referencia: id,
            actor: 'Persona sintética',
            accion: 'alta',
            entidad: 'cuidado_ocurrencia',
            fecha,
            resultado: 'confirmado',
            datos_clinicos: 'no exponer',
          },
        ],
        total: 1,
      }),
    });
    const { app } = crearApp({ rpc });
    const r = await conSesion(
      request(app)
        .get(raiz + '/auditoria')
        .query({
          'filter[entidad]': 'cuidado_ocurrencia',
          'filter[actor]': 'Persona',
          'filter[desde]': '2026-11-01',
          'filter[hasta]': '2026-11-30',
        }),
    ).expect(200);
    expect(r.body.data[0].referencia).toBe(id);
    expect(r.body.data[0].datos_clinicos).toBeUndefined();
    expect(rpc).toHaveBeenCalledWith(
      'api_auditoria_filtrada_cuenta',
      expect.objectContaining({
        p_cuenta_id: '7',
        p_filtros: {
          entidad: 'cuidado_ocurrencia',
          actor: 'Persona',
          desde: '2026-11-01',
          hasta: '2026-11-30',
        },
      }),
    );
  });
  it('rechaza rangos incoherentes y un cuidador sin permiso de auditoría', async () => {
    const admin = crearApp({ rpc: cuentaCon('administrador', 'organizacion') });
    await conSesion(
      request(admin.app)
        .get(raiz + '/auditoria')
        .query({ 'filter[desde]': '2026-11-30', 'filter[hasta]': '2026-11-01' }),
    ).expect(422);
    const campo = crearApp({ rpc: cuentaCon('cuidador', 'organizacion') });
    await conSesion(request(campo.app).get(raiz + '/auditoria')).expect(403);
  });
});
