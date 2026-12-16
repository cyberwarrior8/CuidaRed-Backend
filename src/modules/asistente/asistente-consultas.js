/* Totales sobre todas las páginas del alcance JWT; respuestas redactadas dentro de CuidaRed. © 2026 CuidaRed – INTEC. */
import { AppError, unavailable } from '../../lib/errors.js';
import { contextoConsulta } from './asistente-filtros.js';
import { normalizarConversacion, prioridadRegistrada } from './asistente-conversacion.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const nombre = (i) => [i.nombres, i.apellidos].filter(Boolean).join(' ');
const texto = (s) => (typeof s === 'string' ? s.slice(0, 180) : '');
const instanteValido = (s) =>
  typeof s === 'string' && /T.*(?:Z|[+-]\d{2}:\d{2})$/.test(s) && Number.isFinite(Date.parse(s));
const enRango = (valor, periodo) => {
  const fecha = Date.parse(valor);
  return instanteValido(valor) && (!periodo || (fecha >= periodo.inicio && fecha < periodo.fin));
};

export async function todasLasPaginas(leer, rpc, filtros, id) {
  const argumentos = (offset) => ({
    p_filtros: filtros,
    p_limite: 100,
    p_desplazamiento: offset,
    ...(rpc === 'api_cuidados_agenda'
      ? { p_desc: false }
      : { p_orden: ['-fecha_alerta', 'alerta_envejeciente_id'] }),
  });
  const validar = (p) => {
    if (!p || !Array.isArray(p.items) || !Number.isSafeInteger(p.total) || p.total < 0)
      throw unavailable();
    return p;
  };
  const primero = validar(await leer(rpc, argumentos(0)));
  const items = [...primero.items];
  for (let offset = 100; offset < primero.total; offset += 300) {
    const offsets = [offset, offset + 100, offset + 200].filter((n) => n < primero.total);
    const paginas = await Promise.all(offsets.map((n) => leer(rpc, argumentos(n))));
    for (const pagina of paginas) {
      validar(pagina);
      if (pagina.total !== primero.total) throw unavailable();
      items.push(...pagina.items);
    }
  }
  // Ante datos cambiantes o un contrato roto no se presenta un total parcial como exacto.
  if (
    items.length !== primero.total ||
    items.some((i) => !i || !UUID.test(i[id] ?? '')) ||
    new Set(items.map((i) => i[id])).size !== items.length
  )
    throw unavailable();
  return items;
}

export async function consultarConFiltros({
  consulta: q,
  entrada,
  resultado,
  leer,
  cuenta,
  actorId,
  adulto,
  now,
}) {
  const en = entrada.idioma === 'en';
  const decir = (es, ingles) => (en ? ingles : es);
  const contexto = (adultoId = adulto?.envejeciente_id, cuidadorId) =>
    contextoConsulta(q, adultoId, cuidadorId);
  const periodo = q.periodo;
  const cuando = periodo
    ? decir(
        `del ${periodo.desde} al ${periodo.hasta}`,
        `from ${periodo.desde} through ${periodo.hasta}`,
      )
    : decir('en todo el historial autorizado', 'across the authorized history');
  const base = {
    ...resultado,
    contexto: contexto(),
    adulto_actual: adulto ? { id: adulto.envejeciente_id, nombre: nombre(adulto) } : null,
  };
  if (q.invalido)
    return {
      ...base,
      tarjetas: [],
      respuesta: decir(
        '¿Qué período quieres revisar? Puedes escribir «esta semana», «la semana pasada» o «del 2026-12-01 al 2026-12-07».',
        'Which period would you like to check? You can type “this week”, “last week” or “from 2026-12-01 to 2026-12-07”.',
      ),
    };
  if (q.tema === 'alertas') {
    const estados = {
      activas: ['pendiente', 'en_proceso'],
      pendiente: ['pendiente'],
      en_proceso: ['en_proceso'],
      resuelta: ['resuelta'],
      todas: ['pendiente', 'en_proceso', 'resuelta'],
    }[q.estado];
    if (!estados)
      return {
        ...base,
        respuesta: decir(
          'Las alertas pueden estar pendientes, en atención o resueltas. ¿Cuál estado quieres revisar?',
          'Alerts can be pending, in care or resolved. Which status would you like to check?',
        ),
      };
    const paginas = await Promise.all(
      estados.map((estado) =>
        todasLasPaginas(
          leer,
          'api_alertas_listar',
          {
            estado,
            ...(adulto && { envejeciente_id: adulto.envejeciente_id }),
          },
          'alerta_envejeciente_id',
        ),
      ),
    );
    const filas = paginas.flat();
    if (
      filas.some(
        (i) =>
          !estados.includes(i.estado) || (adulto && i.envejeciente_id !== adulto.envejeciente_id),
      )
    )
      throw unavailable();
    const campo = (i) => (i.estado === 'resuelta' ? 'fecha_atencion' : 'fecha_alerta');
    const sinFecha = periodo ? filas.filter((i) => !instanteValido(i[campo(i)])).length : 0;
    const coincidencias = filas.filter((i) => !periodo || enRango(i[campo(i)], periodo));
    const tarjetas = coincidencias
      .slice()
      .sort((a, b) => Number(prioridadRegistrada(b)) - Number(prioridadRegistrada(a)))
      .slice(0, 8)
      .map((i) => ({
        titulo: texto(i.tipo?.nombre),
        subtitulo: nombre(i),
        estado: i.estado,
        fecha: i[campo(i)],
        enlace: { modulo: 'alertas', registro: i.alerta_envejeciente_id },
        ...(i.estado !== 'resuelta' &&
          prioridadRegistrada(i) && {
            destacada: true,
            prioridad: decir('Prioritaria', 'Priority'),
          }),
      }));
    const estadosTexto = {
      activas: decir(
        coincidencias.length === 1 ? 'pendiente o en atención' : 'pendientes o en atención',
        'pending or in care',
      ),
      pendiente: decir(coincidencias.length === 1 ? 'pendiente' : 'pendientes', 'pending'),
      en_proceso: decir('en atención', 'in care'),
      resuelta: decir(coincidencias.length === 1 ? 'resuelta' : 'resueltas', 'resolved'),
      todas: decir('en los estados consultados', 'in the selected statuses'),
    };
    let respuesta = decir(
      `${sinFecha ? 'Puedo confirmar' : 'Encontré'} ${coincidencias.length} ${coincidencias.length === 1 ? 'alerta' : 'alertas'} ${estadosTexto[q.estado]} ${cuando}`,
      `${sinFecha ? 'I can confirm' : 'I found'} ${coincidencias.length} ${estadosTexto[q.estado]} ${coincidencias.length === 1 ? 'alert' : 'alerts'} ${cuando}`,
    );
    if (adulto) respuesta += decir(` de ${nombre(adulto)}`, ` for ${nombre(adulto)}`);
    respuesta += '.';
    if (periodo)
      respuesta +=
        q.estado === 'resuelta'
          ? decir(
              ' El período corresponde a la fecha registrada de resolución, no a la creación.',
              ' The period uses the recorded resolution date, not the creation date.',
            )
          : decir(
              ' En las resueltas se usa la fecha de cierre; en las abiertas, la fecha de generación.',
              ' Resolved alerts use their closure date; open alerts use their creation date.',
            );
    if (sinFecha)
      respuesta += decir(
        ` Hay ${sinFecha} alertas del alcance consultado sin la fecha necesaria: no puedo ubicarlas en este período ni asegurar su total completo.`,
        ` ${sinFecha} authorized alerts are missing the required date: I cannot place them in this period or guarantee its complete total.`,
      );
    if (!coincidencias.length && !sinFecha)
      respuesta += decir(
        ' No hay registros que coincidan con estos filtros.',
        ' No records match these filters.',
      );
    return {
      ...base,
      respuesta,
      tarjetas,
      total: coincidencias.length,
      total_exacto: sinFecha === 0,
      sin_fecha: sinFecha,
      nota: decir(
        `Mostrando ${tarjetas.length} de ${coincidencias.length} coincidencias autorizadas. Abre Alertas para ver el detalle.`,
        `Showing ${tarjetas.length} of ${coincidencias.length} authorized matches. Open Alerts for details.`,
      ),
    };
  }

  const familiar = cuenta.tipo === 'familia' || cuenta.rol === 'familiar';
  if (familiar && !adulto) {
    if (!cuenta.permisos.has('adultos:ver'))
      throw new AppError(403, 'FORBIDDEN', 'No tienes acceso a ese expediente.');
    const pagina = entrada.pagina_adultos ?? 1;
    const opciones = await leer('api_listar_envejecientes', {
      p_estado: 'activo',
      p_municipio_cod: null,
      p_orden: ['nombres', 'envejeciente_id'],
      p_limite: 4,
      p_desplazamiento: (pagina - 1) * 4,
    });
    if (!opciones || !Array.isArray(opciones.items) || !Number.isSafeInteger(opciones.total))
      throw unavailable();
    if (
      opciones.total === 1 &&
      opciones.items.length === 1 &&
      UUID.test(opciones.items[0].envejeciente_id)
    ) {
      const autorizado = await leer('api_ver_envejeciente', {
        p_envejeciente_id: opciones.items[0].envejeciente_id,
      });
      if (autorizado?.envejeciente_id !== opciones.items[0].envejeciente_id) throw unavailable();
      return consultarConFiltros({
        consulta: q,
        entrada,
        resultado,
        leer,
        cuenta,
        actorId,
        adulto: autorizado,
        now,
      });
    }
    return {
      ...base,
      requiere_adulto: true,
      adulto_actual: null,
      contexto: contexto(undefined),
      respuesta: opciones.total
        ? decir(
            '¿De qué adulto autorizado quieres revisar los cuidados?',
            'Which authorized older adult’s care would you like to check?',
          )
        : decir(
            'No encuentro adultos activos a los que tengas acceso.',
            'I could not find any active older adults you can access.',
          ),
      tarjetas: opciones.items.map((i) => ({
        titulo: nombre(i),
        adulto_id: i.envejeciente_id,
        enlace: { modulo: 'envejecientes', registro: i.envejeciente_id },
      })),
      pagina_adultos: { actual: pagina, total: Math.ceil(opciones.total / 4) },
    };
  }
  if (cuenta.rol === 'cuidador' && q.cuidador_id && q.cuidador_id !== actorId)
    throw new AppError(
      403,
      'FORBIDDEN',
      'Tu rol no permite consultar el seguimiento de otro cuidador.',
    );
  const filtroAdulto = adulto ? { envejeciente_id: adulto.envejeciente_id } : {};
  const filas = await todasLasPaginas(
    leer,
    'api_cuidados_agenda',
    { ...filtroAdulto, ...(periodo && { desde: periodo.desde, hasta: periodo.hasta }) },
    'cuidado_ocurrencia_id',
  );
  if (
    filas.some(
      (i) =>
        !['pendiente', 'realizada', 'omitida', 'cancelada'].includes(i.estado) ||
        !instanteValido(i.fecha_programada) ||
        (adulto && i.envejeciente_id !== adulto.envejeciente_id),
    )
  )
    throw unavailable();
  let cuidadorId = q.cuidador_id;
  if (cuenta.rol === 'cuidador') cuidadorId = actorId;
  let cuidadorNombre;
  if (q.cuidador || cuidadorId) {
    // Solo nombres presentes en registros que la RPC permite ver. Nunca el directorio global.
    const historico = periodo
      ? await todasLasPaginas(leer, 'api_cuidados_agenda', filtroAdulto, 'cuidado_ocurrencia_id')
      : filas;
    if (adulto && historico.some((i) => i.envejeciente_id !== adulto.envejeciente_id))
      throw unavailable();
    const opciones = [
      ...new Map(
        historico
          .filter((i) => UUID.test(i.usuario_responsable_id ?? '') && texto(i.responsable))
          .filter((i) => cuenta.rol !== 'cuidador' || i.usuario_responsable_id === actorId)
          .map((i) => [
            i.usuario_responsable_id,
            { id: i.usuario_responsable_id, nombre: texto(i.responsable) },
          ]),
      ).values(),
    ].sort((a, b) => a.nombre.localeCompare(b.nombre));
    const normalizarNombre = (s) =>
      normalizarConversacion(s)
        .replace(/[^\p{L}\p{N} ]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    const t = normalizarNombre(entrada.mensaje);
    const fragmento = t.match(/\b(?:cuidador(?:a)?|caregiver|carer)\s+(.+)$/u)?.[1] ?? '';
    const solicitado = entrada.seleccion_cuidador
      ? t
      : fragmento
          .split(/\b(?:esta|este|semana|hoy|ayer|this|last|desde|durante|from|during)\b/)[0]
          .trim();
    const coinciden = opciones.filter((i) => {
      const completo = normalizarNombre(i.nombre);
      return solicitado === completo || solicitado === completo.split(' ')[0];
    });
    const nombreExplicito =
      /\b(cuidador(?:a)?|caregiver|carer)\s+(?!(esta|este|ha|dio|de|en|asignado|asignada|this|last|has|gave|assigned)\b)\p{L}+/u.test(
        t,
      ) || entrada.seleccion_cuidador;
    const elegido = cuidadorId
      ? opciones.find((i) => i.id === cuidadorId)
      : coinciden.length === 1
        ? coinciden[0]
        : opciones.length === 1 && !nombreExplicito
          ? opciones[0]
          : null;
    if (cuidadorId && !elegido && cuenta.rol !== 'cuidador')
      throw new AppError(404, 'NOT_FOUND', 'Recurso no encontrado.');
    if (!elegido && opciones.length) {
      const pagina = entrada.pagina_cuidadores ?? 1;
      return {
        ...base,
        requiere_cuidador: true,
        contexto: contexto(adulto?.envejeciente_id),
        respuesta: decir(
          '¿Qué cuidador quieres revisar? Solo te muestro opciones de tu alcance autorizado.',
          'Which caregiver would you like to check? These options are within your authorized scope.',
        ),
        tarjetas: opciones
          .slice((pagina - 1) * 4, pagina * 4)
          .map((i) => ({ titulo: i.nombre, cuidador_id: i.id, enlace: { modulo: 'agenda' } })),
        pagina_cuidadores: { actual: pagina, total: Math.ceil(opciones.length / 4) },
      };
    }
    if (!elegido && opciones.length === 0 && cuenta.rol !== 'cuidador')
      return {
        ...base,
        total: 0,
        tarjetas: [],
        respuesta: decir(
          `No hay registros de cuidados que permitan identificar un cuidador en este alcance. No puedo atribuirle actividad ${cuando}.`,
          `There are no care records identifying a caregiver in this scope. I cannot attribute activity ${cuando}.`,
        ),
      };
    cuidadorId = elegido?.id ?? cuidadorId;
    cuidadorNombre = elegido?.nombre;
  }
  const seleccionadas = filas.filter(
    (i) =>
      (!cuidadorId || i.usuario_responsable_id === cuidadorId) &&
      enRango(i.fecha_programada, periodo),
  );
  const resumen = {
    programados: seleccionadas.length,
    completados: 0,
    pendientes: 0,
    vencidos: 0,
    omitidos: 0,
    cancelados: 0,
  };
  const clasificar = (i) =>
    i.estado === 'pendiente'
      ? Date.parse(i.fecha_programada) < now.getTime()
        ? 'vencida'
        : 'pendiente'
      : i.estado;
  const claves = {
    realizada: 'completados',
    pendiente: 'pendientes',
    vencida: 'vencidos',
    omitida: 'omitidos',
    cancelada: 'cancelados',
  };
  for (const item of seleccionadas) resumen[claves[clasificar(item)]]++;
  const estado = q.estado === 'activas' ? 'pendiente' : q.estado;
  if (estado !== 'todas' && !Object.hasOwn(claves, estado))
    return {
      ...base,
      respuesta: decir(
        '¿Quieres revisar cuidados completados, pendientes, vencidos, omitidos o cancelados?',
        'Would you like completed, pending, overdue, omitted or cancelled care?',
      ),
    };
  const visibles = seleccionadas.filter((i) => estado === 'todas' || clasificar(i) === estado);
  const tarjetas = visibles.slice(0, 8).map((i) => ({
    titulo: texto(i.titulo),
    subtitulo: texto(i.adulto),
    estado: clasificar(i),
    fecha: i.fecha_programada,
    enlace: { modulo: 'agenda' },
  }));
  const cantidad = (n, singular, plural) => `${n} ${n === 1 ? singular : plural}`;
  let respuesta = decir(
    `${cuidadorNombre ? `Para ${cuidadorNombre}, ` : ''}${adulto ? `en los cuidados de ${nombre(adulto)}, ` : 'en tu alcance autorizado, '}hay ${cantidad(resumen.programados, 'cuidado programado', 'cuidados programados')} ${cuando}: ${cantidad(resumen.completados, 'completado', 'completados')}, ${cantidad(resumen.pendientes, 'pendiente', 'pendientes')} y ${cantidad(resumen.vencidos, 'vencido', 'vencidos')}`,
    `${cuidadorNombre ? `For ${cuidadorNombre}, ` : ''}${adulto ? `in ${nombre(adulto)}’s care, ` : 'within your authorized scope, '}there ${resumen.programados === 1 ? 'is' : 'are'} ${cantidad(resumen.programados, 'scheduled care occurrence', 'scheduled care occurrences')} ${cuando}: ${resumen.completados} completed, ${resumen.pendientes} pending and ${resumen.vencidos} overdue`,
  );
  if (resumen.omitidos || resumen.cancelados)
    respuesta += decir(
      `; ${cantidad(resumen.omitidos, 'omitido', 'omitidos')} y ${cantidad(resumen.cancelados, 'cancelado', 'cancelados')}`,
      `; ${resumen.omitidos} omitted and ${resumen.cancelados} cancelled`,
    );
  respuesta += decir(
    '. Los vencidos se cuentan aparte de los pendientes.',
    '. Overdue occurrences are counted separately from pending ones.',
  );
  if (!resumen.programados)
    respuesta += decir(
      ' No hay registros que coincidan con este período y responsable.',
      ' No records match this period and responsible person.',
    );
  const registradosPorOtraPersona = cuidadorId
    ? seleccionadas.filter((i) => i.estado === 'realizada' && i.registrado_por !== cuidadorId)
        .length
    : 0;
  if (registradosPorOtraPersona)
    respuesta += decir(
      ` ${registradosPorOtraPersona} completados no constan registrados por este cuidador; no se le atribuye su realización.`,
      ` ${registradosPorOtraPersona} completed occurrences are not recorded by this caregiver; their completion is not attributed to them.`,
    );
  return {
    ...base,
    respuesta,
    tarjetas,
    resumen_cuidados: resumen,
    total: visibles.length,
    total_exacto: true,
    contexto: contexto(adulto?.envejeciente_id, cuidadorId),
    nota: decir(
      'Agrupados por fecha programada y responsable actual; los estados se consultan a la fecha de hoy. No se reconstruyen asignaciones históricas. Abre Agenda para revisar las constancias.',
      'Grouped by scheduled date and current responsible person; statuses reflect the current consultation. Historical assignments are not reconstructed. Open Agenda to review the records.',
    ),
  };
}
