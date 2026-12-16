/* Fechas y contexto mínimo interpretados localmente; nunca se envían al proveedor. © 2026 CuidaRed – INTEC. */
import { createHash } from 'node:crypto';
import { normalizarConversacion } from './asistente-conversacion.js';

export const PERIODOS = [
  'esta_semana',
  'semana_pasada',
  'semana_antepasada',
  'hoy',
  'ayer',
  'manana',
  'este_mes',
  'mes_pasado',
  'ultimos_7_dias',
  'ultimos_30_dias',
  'personalizado',
  'todos',
];
export const ESTADOS_CONSULTA = [
  'activas',
  'pendiente',
  'en_proceso',
  'resuelta',
  'todas',
  'realizada',
  'omitida',
  'cancelada',
  'vencida',
];
export const sumarDia = (dia, cantidad) => {
  const fecha = new Date(`${dia}T12:00:00Z`);
  fecha.setUTCDate(fecha.getUTCDate() + cantidad);
  return fecha.toISOString().slice(0, 10);
};
export const diaDominicano = (fecha) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Santo_Domingo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(fecha);
const valido = (dia) =>
  /^\d{4}-\d{2}-\d{2}$/.test(dia) &&
  Number.isFinite(Date.parse(`${dia}T12:00:00Z`)) &&
  new Date(`${dia}T12:00:00Z`).toISOString().slice(0, 10) === dia;

export function alcanceConversacion(cuenta, actorId) {
  return createHash('sha256')
    .update(
      JSON.stringify([
        actorId,
        cuenta.cuentaId,
        cuenta.rol,
        cuenta.tipo,
        [...cuenta.permisos].sort(),
        cuenta.accesoOperativo,
      ]),
    )
    .digest('hex');
}

export function periodoConsulta(codigo, now, desde, hasta) {
  const hoy = diaDominicano(now);
  const lunes = sumarDia(hoy, -((new Date(`${hoy}T12:00:00Z`).getUTCDay() + 6) % 7));
  const primero = `${hoy.slice(0, 7)}-01`;
  const siguienteMes = new Date(`${primero}T12:00:00Z`);
  siguienteMes.setUTCMonth(siguienteMes.getUTCMonth() + 1);
  const siguiente = siguienteMes.toISOString().slice(0, 10);
  const anterior = new Date(`${primero}T12:00:00Z`);
  anterior.setUTCMonth(anterior.getUTCMonth() - 1);
  const rangos = {
    esta_semana: [lunes, sumarDia(lunes, 6)],
    semana_pasada: [sumarDia(lunes, -7), sumarDia(lunes, -1)],
    semana_antepasada: [sumarDia(lunes, -14), sumarDia(lunes, -8)],
    hoy: [hoy, hoy],
    ayer: [sumarDia(hoy, -1), sumarDia(hoy, -1)],
    manana: [sumarDia(hoy, 1), sumarDia(hoy, 1)],
    este_mes: [primero, sumarDia(siguiente, -1)],
    mes_pasado: [anterior.toISOString().slice(0, 10), sumarDia(primero, -1)],
    ultimos_7_dias: [sumarDia(hoy, -6), hoy],
    ultimos_30_dias: [sumarDia(hoy, -29), hoy],
    personalizado: [desde, hasta],
  };
  if (!codigo || codigo === 'todos') return null;
  const rango = rangos[codigo];
  if (!rango || !rango.every((d) => typeof d === 'string' && valido(d)) || rango[0] > rango[1])
    return { invalido: true };
  return {
    codigo,
    desde: rango[0],
    hasta: rango[1],
    inicio: Date.parse(`${rango[0]}T00:00:00-04:00`),
    fin: Date.parse(`${sumarDia(rango[1], 1)}T00:00:00-04:00`),
  };
}

function periodoTexto(t) {
  if (
    (/esta semana|this week/.test(t) && /semana pasada|last week/.test(t)) ||
    /\b(?:el|dia|on|desde|hasta)\s+(lunes|martes|miercoles|jueves|viernes|sabado|domingo|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/.test(
      t,
    )
  )
    return { invalido: true };
  const fechas = t.match(/\b\d{4}-\d{2}-\d{2}\b/g) ?? [];
  const locales = [...t.matchAll(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g)].map(
    (m) => `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`,
  );
  const dias = [...fechas, ...locales];
  if (dias.length)
    return dias.length <= 2
      ? { codigo: 'personalizado', desde: dias[0], hasta: dias[1] ?? dias[0] }
      : { invalido: true };
  if (/antepasada|hace (dos|2) semanas|week before last/.test(t))
    return { codigo: 'semana_antepasada' };
  if (/(semana (pasada|anterior)|(?:la )?pasada semana|last week|previous week)/.test(t))
    return { codigo: 'semana_pasada' };
  if (/esta semana|semana actual|this week/.test(t)) return { codigo: 'esta_semana' };
  if (/mes (pasado|anterior)|last month/.test(t)) return { codigo: 'mes_pasado' };
  if (/este mes|mes actual|this month/.test(t)) return { codigo: 'este_mes' };
  if (/ultimos (siete|7) dias|last (seven|7) days/.test(t)) return { codigo: 'ultimos_7_dias' };
  if (/ultimos (treinta|30) dias|last (thirty|30) days/.test(t))
    return { codigo: 'ultimos_30_dias' };
  if (/\b(ayer|yesterday)\b/.test(t)) return { codigo: 'ayer' };
  if (/\b(manana|tomorrow)\b/.test(t)) return { codigo: 'manana' };
  if (/\b(hoy|today)\b/.test(t)) return { codigo: 'hoy' };
  if (/sin (limite de |filtro de )?fecha|todo el historial|all time|any time/.test(t))
    return { codigo: 'todos' };
  if (
    /\b(semana|mes|week|month|desde|hasta|between|dias?|days?)\b|\b(?:en|durante|in|during)\s+(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre|january|february|march|april|may|june|july|august|september|october|november|december)\b|\d{1,2}\/\d{1,2}/.test(
      t,
    )
  )
    return { invalido: true };
  return null;
}

export function interpretarConsulta(entrada, alcance, now) {
  const t = normalizarConversacion(entrada.mensaje);
  const previo = entrada.contexto?.alcance === alcance ? entrada.contexto : undefined;
  const alertas = /\b(alertas?|alerts?)\b/.test(t);
  const cuidados =
    /\b(cuidados?|cuidador(?:a|es|as)?|care|caregivers?|carers?|dosis|administraciones?)\b/.test(t);
  if (
    !entrada.tema &&
    !alertas &&
    !cuidados &&
    /\b(tareas?|visitas?|necesidades?|indicaciones?|tasks?|visits?|needs?|instructions?)\b/.test(t)
  )
    return null;
  const temporal =
    (entrada.seleccion_adulto && entrada.adulto_id) ||
    (entrada.seleccion_cuidador && entrada.cuidador_id)
      ? null
      : periodoTexto(t);
  const continuacion =
    /^(?:[¿?\s]*)(y\b|and\b|what about\b)|\b(esa persona|ese cuidador|esa cuidadora|la misma persona|those|same caregiver)\b/.test(
      t,
    );
  const seleccion = Boolean(
    previo &&
    (entrada.pagina_adultos ||
      entrada.pagina_cuidadores ||
      ((entrada.seleccion_adulto || entrada.seleccion_cuidador) && !alertas && !cuidados)),
  );
  const heredar = Boolean(
    previo &&
    (!entrada.tema || entrada.tema === previo.tema) &&
    (!alertas || previo.tema === 'alertas') &&
    (!cuidados || previo.tema === 'cuidados') &&
    (continuacion || seleccion || (temporal && !alertas && !cuidados)),
  );
  const tema =
    entrada.tema || (alertas ? 'alertas' : cuidados ? 'cuidados' : heredar ? previo.tema : null);
  if (!['alertas', 'cuidados'].includes(tema)) return null;
  let estado;
  if (/\b(resueltas?|resolvieron|solucionadas?|cerradas?|resolved|closed)\b/.test(t))
    estado = 'resuelta';
  else if (/en (atencion|proceso)|in (progress|care)/.test(t)) estado = 'en_proceso';
  else if (/\b(vencidos?|vencidas?|atrasados?|atrasadas?|overdue)\b/.test(t)) estado = 'vencida';
  else if (/\b(complet(?:ad[oa]s?|aron|o)|realiz(?:ad[oa]s?|aron|o)|completed|done)\b/.test(t))
    estado = 'realizada';
  else if (/\b(omitidos?|omitidas?|omitted|skipped)\b/.test(t)) estado = 'omitida';
  else if (/\b(cancelados?|canceladas?|cancelled|canceled)\b/.test(t)) estado = 'cancelada';
  else if (/\b(pendientes?|abiertas?|pending|open)\b/.test(t)) estado = 'pendiente';
  else if (/\b(activas?|active)\b/.test(t)) estado = 'activas';
  else if (/\b(todas?|todos?|all)\b/.test(t)) estado = 'todas';
  const rango =
    temporal ??
    (heredar && previo.periodo
      ? { codigo: previo.periodo, desde: previo.desde, hasta: previo.hasta }
      : null);
  const adultoId =
    (heredar || entrada.seleccion_adulto || entrada.adulto_id !== previo?.adulto_id
      ? entrada.adulto_id
      : undefined) ?? (heredar ? previo.adulto_id : undefined);
  const cuidadorId =
    (heredar || entrada.seleccion_cuidador || entrada.cuidador_id !== previo?.cuidador_id
      ? entrada.cuidador_id
      : undefined) ?? (heredar ? previo.cuidador_id : undefined);
  const cuidador =
    /\b(cuidador(?:a|es|as)?|caregiver|carer)\b/.test(t) ||
    Boolean(cuidadorId) ||
    (heredar && previo.por_cuidador);
  const ampliar =
    tema === 'alertas'
      ? Boolean(rango || (estado && estado !== 'activas') || heredar)
      : Boolean(
          rango || cuidador || estado || /cuant[oa]s?|how many|seguimiento/.test(t) || heredar,
        );
  const periodo = periodoConsulta(
    rango?.codigo ?? (ampliar && tema === 'cuidados' ? 'esta_semana' : undefined),
    now,
    rango?.desde,
    rango?.hasta,
  );
  return {
    tema,
    alcance,
    ampliar,
    heredar,
    seleccion,
    cuidador,
    estado:
      estado ?? (heredar ? previo.estado : undefined) ?? (tema === 'alertas' ? 'activas' : 'todas'),
    periodo,
    invalido: Boolean(temporal?.invalido || periodo?.invalido),
    adulto_id: adultoId,
    cuidador_id: cuidadorId,
  };
}

export function contextoConsulta(consulta, adultoId, cuidadorId) {
  return {
    alcance: consulta.alcance,
    tema: consulta.tema,
    estado: consulta.estado,
    periodo: consulta.periodo?.codigo ?? 'todos',
    ...(consulta.periodo?.codigo === 'personalizado' && {
      desde: consulta.periodo.desde,
      hasta: consulta.periodo.hasta,
    }),
    por_cuidador: Boolean(consulta.cuidador),
    ...(adultoId && { adulto_id: adultoId }),
    ...(cuidadorId && { cuidador_id: cuidadorId }),
  };
}
