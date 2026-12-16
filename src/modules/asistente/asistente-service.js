/* Lecturas autorizadas con el JWT existente; ninguna escritura o dato de BD sale a Gemini. © 2026 Equipo CuidaRed – INTEC. */
import { AppError, unavailable } from '../../lib/errors.js';
import { alcanceConversacion, contextoConsulta, interpretarConsulta } from './asistente-filtros.js';
import { consultarConFiltros } from './asistente-consultas.js';
import {
  introduccionConversacional,
  normalizarConversacion,
  prioridadRegistrada,
  respuestaSocial,
} from './asistente-conversacion.js';
import {
  TEMAS,
  pistasPublicas,
  sugerencias,
  temaLocal,
  temasPermitidos,
} from './asistente-catalogo.js';

const texto = (s, max = 180) => (typeof s === 'string' ? s.slice(0, max) : '');
const fecha = (s) => (typeof s === 'string' && /^\d{4}-\d{2}-\d{2}(?:T|$)/.test(s) ? s : undefined);
const uuid = (s) =>
  typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)
    ? s
    : undefined;
const nombre = (i) =>
  texto(i.envejeciente_nombre || i.adulto || [i.nombres, i.apellidos].filter(Boolean).join(' '));
const diaLocal = (now) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Santo_Domingo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
const sumar = (dia, n) => {
  const d = new Date(dia + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const enlace = (modulo, registro) => ({ modulo, ...(uuid(registro) && { registro }) });
function pagina(raw, campo = 'items') {
  if (
    !raw ||
    !Array.isArray(raw[campo]) ||
    !Number.isSafeInteger(raw.total) ||
    raw.total < 0 ||
    raw[campo].some((i) => !i || typeof i !== 'object')
  )
    throw unavailable();
  return { items: raw[campo], total: raw.total };
}
export function createAsistenteService({
  rpc,
  cuenta,
  actorId,
  clasificar,
  now = () => new Date(),
}) {
  const permitidos = temasPermitidos(cuenta);
  const leer = (name, args = {}) => rpc(name, { p_cuenta_id: cuenta.cuentaId, ...args });
  const coleccion = async (name, filtros = {}, orden = ['-fecha'], campo = 'items') =>
    pagina(
      await leer(name, {
        p_filtros: filtros,
        ...(name === 'api_tareas_listar'
          ? { p_orden: orden, p_limit: 4, p_offset: 0 }
          : name === 'api_cuidados_agenda'
            ? { p_desc: false, p_limite: 4, p_desplazamiento: 0 }
            : { p_orden: orden, p_limite: 4, p_desplazamiento: 0 }),
      }),
      campo,
    );
  return {
    sugerencias: (idioma) => sugerencias(cuenta, idioma),
    async consultar(entrada) {
      const instante = now();
      const alcance = alcanceConversacion(cuenta, actorId);
      if (entrada.contexto && entrada.contexto.alcance !== alcance)
        entrada = {
          ...entrada,
          contexto: undefined,
          anterior: undefined,
          adulto_id: undefined,
          cuidador_id: undefined,
          seleccion_adulto: false,
          seleccion_cuidador: false,
        };
      const consulta = interpretarConsulta(entrada, alcance, instante);
      if (consulta) entrada = { ...entrada, adulto_id: consulta.adulto_id };
      const en = entrada.idioma === 'en',
        decir = (es, ingles) => (en ? ingles : es);
      const pistas = pistasPublicas(entrada.mensaje);
      const continua =
        consulta?.heredar ||
        /^[¿?\s]*(y\b|and\b|what about\b)/.test(normalizarConversacion(entrada.mensaje));
      let tema =
          consulta?.tema ||
          entrada.tema ||
          temaLocal(pistas, continua ? entrada.anterior : undefined),
        origen = 'directo';
      const base = {
        generado_en: instante.toISOString(),
        modo: 'privado',
        tarjetas: [],
        enlaces: [],
        sugerencias: sugerencias(cuenta, entrada.idioma),
      };
      const social = respuestaSocial(entrada.mensaje, en);
      if (social && !entrada.tema)
        return {
          ...base,
          tema:
            entrada.anterior && permitidos.includes(entrada.anterior) ? entrada.anterior : 'ayuda',
          origen,
          respuesta: social,
          ...(entrada.contexto && { contexto: entrada.contexto }),
        };
      const mensajeNormalizado = normalizarConversacion(entrada.mensaje);
      const mencionaPersona =
        !entrada.tema &&
        /\b(?:de|para|for|of)\s+(?!(?:hoy|manana|mis|mi|la|las|los|el|esta|este|estas|estos|esa|ese|esas|esos|tu|sus|prioridad|agenda|cuenta|alimentacion|medicamentos|visitas|cuidado|cuidados|today|tomorrow|my|the|this|that|all|account|care|medication)\b)[\p{L}]/u.test(
          mensajeNormalizado,
        );
      const otraPersona =
        /otra persona|otro adulto|otro familiar|someone else|another (person|adult)/.test(
          mensajeNormalizado,
        );
      const nuevaIntencion = pistas.some(
        (p) => Object.hasOwn(TEMAS, p) && p !== 'adultos' && p !== entrada.anterior,
      );
      const continuandoSeleccion = entrada.seleccion_adulto && !nuevaIntencion;
      if (!consulta && (otraPersona || continuandoSeleccion) && !entrada.tema && entrada.anterior)
        tema = entrada.anterior;
      if (
        /\b(todos|todas|general|all)\b|toda la cuenta|whole account/.test(mensajeNormalizado) ||
        otraPersona ||
        mencionaPersona
      )
        entrada = { ...entrada, adulto_id: undefined };
      if (pistas.includes('accion') || pistas.includes('clinica'))
        return {
          ...base,
          tema: 'ayuda',
          origen,
          respuesta: pistas.includes('clinica')
            ? decir(
                'Puedo consultar indicaciones ya registradas y ayudarte a usar CuidaRed. No interpreto síntomas, diagnostico ni recomiendo medicamentos o dosis. Consulta al profesional de salud responsable.',
                'I can show recorded instructions and help you use CuidaRed. I do not interpret symptoms, diagnose, or recommend medicines or doses. Ask the responsible health professional.',
              )
            : decir(
                'Solo puedo consultar información. Para crear, editar, completar o eliminar un registro, abre su módulo y utiliza las acciones disponibles para tu rol.',
                'I can only read information. To create, edit, complete or delete a record, open its module and use the actions available to your role.',
              ),
          enlaces: [enlace('aprende')],
        };
      // Se comprueba antes y después de clasificar; la IA no decide ni amplía permisos.
      if (!permitidos.includes(tema))
        throw new AppError(
          403,
          'FORBIDDEN',
          'Tu rol no permite consultar ese módulo en esta cuenta.',
        );
      if (!entrada.tema && !continuandoSeleccion && !otraPersona && pistas.length && clasificar) {
        try {
          const elegido = await clasificar({
            pistas,
            permitidos,
            anterior: permitidos.includes(entrada.anterior) ? entrada.anterior : undefined,
          });
          if (elegido && permitidos.includes(elegido) && (!consulta || elegido === consulta.tema)) {
            tema = elegido;
            origen = 'gemini';
          }
        } catch {
          /* La lectura directa sigue disponible si Gemini tiene error, cuota o demora. */
        }
      }
      if (!permitidos.includes(tema))
        throw new AppError(
          403,
          'FORBIDDEN',
          'Tu rol no permite consultar ese módulo en esta cuenta.',
        );
      const filtrosAdulto = entrada.adulto_id ? { envejeciente_id: entrada.adulto_id } : {};
      let adultoSeleccionado;
      if (entrada.adulto_id) {
        if (!cuenta.permisos.has('adultos:ver'))
          throw new AppError(403, 'FORBIDDEN', 'No tienes acceso a ese expediente.');
        const adulto = await leer('api_ver_envejeciente', { p_envejeciente_id: entrada.adulto_id });
        if (!adulto || adulto.envejeciente_id !== entrada.adulto_id)
          throw new AppError(404, 'NOT_FOUND', 'Recurso no encontrado.');
        adultoSeleccionado = adulto;
      }
      const resultado = {
        ...base,
        tema,
        origen,
        enlaces: [enlace(TEMAS[tema].modulo)],
        ...(consulta && {
          contexto: contextoConsulta(consulta, adultoSeleccionado?.envejeciente_id),
        }),
      };
      const pidePersona =
        !entrada.adulto_id &&
        (tema === 'indicaciones' ||
          continuandoSeleccion ||
          otraPersona ||
          (mencionaPersona && !consulta?.cuidador));
      if (pidePersona && cuenta.permisos.has('adultos:ver')) {
        const paginaAdultos = entrada.pagina_adultos ?? 1;
        const opciones = pagina(
          await leer('api_listar_envejecientes', {
            p_estado: 'activo',
            p_municipio_cod: null,
            p_orden: ['nombres', 'envejeciente_id'],
            p_limite: 4,
            p_desplazamiento: (paginaAdultos - 1) * 4,
          }),
        );
        if (entrada.seleccion_adulto && opciones.total <= opciones.items.length) {
          const t = normalizarConversacion(entrada.mensaje)
            .replace(/[¿?!.,]/g, '')
            .trim();
          const coincide = opciones.items.filter(
            (i) =>
              t === normalizarConversacion(nombre(i)) ||
              t === normalizarConversacion(i.nombres ?? ''),
          );
          if (coincide.length === 1 && uuid(coincide[0].envejeciente_id))
            return this.consultar({
              ...entrada,
              tema,
              adulto_id: coincide[0].envejeciente_id,
              seleccion_adulto: false,
            });
        }
        return {
          ...resultado,
          requiere_adulto: true,
          adulto_actual: null,
          respuesta: opciones.total
            ? decir(
                'Claro. ¿De qué persona quieres que lo revisemos?',
                'Of course. Which person would you like me to check?',
              )
            : decir(
                'No encuentro adultos activos a los que tengas acceso. Podemos revisar otro de tus pendientes.',
                'I couldn’t find any active older adults you can access. We can check your other pending items.',
              ),
          tarjetas: opciones.items.map((i) => ({
            titulo: nombre(i),
            adulto_id: uuid(i.envejeciente_id),
            enlace: enlace('envejecientes', i.envejeciente_id),
          })),
          pagina_adultos: { actual: paginaAdultos, total: Math.ceil(opciones.total / 4) },
          nota: !opciones.total
            ? decir(
                'No encuentro adultos activos a los que tengas acceso.',
                'I couldn’t find any active older adults you can access.',
              )
            : undefined,
        };
      }
      if (consulta?.ampliar)
        return consultarConFiltros({
          consulta,
          entrada,
          resultado,
          leer,
          cuenta,
          actorId,
          adulto: adultoSeleccionado,
          now: instante,
        });
      if (tema === 'ayuda' || tema === 'offline')
        return {
          ...resultado,
          respuesta:
            tema === 'offline'
              ? decir(
                  'Abre con conexión la visita autorizada que tienes asignada. Si pierdes Internet, inicia y registra la visita desde su detalle. La captura queda en este dispositivo y se sincroniza al recuperar red. No borres los datos de la PWA mientras haya pendientes. Los adjuntos y las confirmaciones administrativas necesitan conexión.',
                  'While online, open your assigned authorized visit. If Internet is lost, start and record the visit from its details. The capture stays on this device and syncs when the network returns. Do not clear PWA data while captures are pending. Attachments and administrative confirmations require a connection.',
                )
              : decir(
                  'Puedo ayudarte a revisar tus pendientes y encontrar el registro que necesitas. Por ejemplo, pregúntame qué alertas tienes, qué tareas te faltan o cuáles son tus próximas visitas. ¿Por dónde empezamos?',
                  'I can help you review pending items and find the record you need. For example, ask about your alerts, unfinished tasks or scheduled visits. Where would you like to start?',
                ),
        };
      if (tema === 'sin_visita' && adultoSeleccionado)
        return {
          ...resultado,
          respuesta: decir(
            'Este resumen abarca toda la organización. Escribe «todos los adultos sin visita» para consultarlo, o abre Resumen para revisar el seguimiento.',
            'This summary covers the whole organization. Type “all older adults without a recent visit” to check it, or open Summary to review follow-up.',
          ),
        };
      let datos, tarjetas;
      if (tema === 'adultos' || (tema === 'indicaciones' && !entrada.adulto_id)) {
        datos = adultoSeleccionado
          ? { items: [adultoSeleccionado], total: 1 }
          : pagina(
              await leer('api_listar_envejecientes', {
                p_estado: 'activo',
                p_municipio_cod: null,
                p_orden: ['nombres', 'envejeciente_id'],
                p_limite: 4,
                p_desplazamiento: 0,
              }),
            );
        tarjetas = datos.items.map((i) => ({
          titulo: nombre(i),
          estado: texto(i.estado),
          enlace: enlace('envejecientes', i.envejeciente_id),
          adulto_id: uuid(i.envejeciente_id),
        }));
        resultado.respuesta =
          tema === 'indicaciones'
            ? decir(
                'Selecciona un adulto de la lista para consultar sus indicaciones vigentes.',
                'Select an older adult from the list to check their current instructions.',
              )
            : decir(
                'Estos son los adultos activos a los que tienes acceso en esta cuenta.',
                'These are the active older adults you can access in this account.',
              );
      } else if (tema === 'indicaciones') {
        datos = pagina(
          await leer('api_indicaciones_listar', {
            p_envejeciente_id: entrada.adulto_id,
            p_estado: 'activa',
            p_orden: 'fecha_inicio',
            p_desc: true,
            p_limite: 4,
            p_desplazamiento: 0,
          }),
        );
        tarjetas = datos.items.map((i) => ({
          titulo: texto(i.titulo),
          estado: texto(i.estado),
          fecha: fecha(i.fecha_inicio),
          enlace: enlace('envejecientes', entrada.adulto_id),
        }));
        resultado.respuesta = decir(
          'Indicaciones registradas como activas. Abre el expediente para consultar el documento y confirmar cualquier duda con el profesional responsable.',
          'Instructions recorded as active. Open the profile to read the document and confirm any questions with the responsible professional.',
        );
      } else if (tema === 'alertas' || tema === 'tareas') {
        const tarea = tema === 'tareas',
          estados = tarea ? ['pendiente', 'en_progreso'] : ['pendiente', 'en_proceso'];
        const horario =
          tarea && (pistas.includes('proximas') || pistas.includes('hoy'))
            ? {
                desde: diaLocal(now()),
                hasta: pistas.includes('hoy') ? diaLocal(now()) : sumar(diaLocal(now()), 7),
              }
            : {};
        const paginas = await Promise.all(
          estados.map((estado) =>
            coleccion(
              tarea ? 'api_tareas_listar' : 'api_alertas_listar',
              { ...filtrosAdulto, ...horario, estado },
              tarea
                ? [
                    { campo: 'fecha_programada', direccion: 'asc' },
                    { campo: 'tarea_id', direccion: 'asc' },
                  ]
                : ['-fecha_alerta', 'alerta_envejeciente_id'],
              tarea ? 'data' : 'items',
            ),
          ),
        );
        datos = {
          items: paginas.flatMap((p) => p.items),
          total: paginas.reduce((s, p) => s + p.total, 0),
        };
        tarjetas = [...datos.items]
          .sort((a, b) => Number(prioridadRegistrada(b)) - Number(prioridadRegistrada(a)))
          .map((i) => ({
            titulo: texto(tarea ? i.titulo : i.tipo?.nombre),
            subtitulo: nombre(i),
            estado: texto(i.estado),
            fecha: fecha(tarea ? i.fecha_programada : i.fecha_alerta),
            enlace: enlace(
              tarea ? 'agenda' : 'alertas',
              tarea ? i.tarea_id : i.alerta_envejeciente_id,
            ),
            ...(prioridadRegistrada(i) && {
              destacada: true,
              prioridad: /^(alta|high|urgente|urgent)$/i.test(
                typeof i.prioridad === 'string' ? i.prioridad : (i.prioridad?.nombre ?? ''),
              )
                ? decir('Alta', 'High')
                : decir('Prioritaria', 'Priority'),
            }),
          }));
        resultado.respuesta = tarea
          ? decir(
              'Tareas pendientes y en progreso de tu alcance autorizado. Abre una tarea para consultar su horario, registrar avances o evidencias.',
              'Pending and in-progress tasks within your authorized scope. Open a task to check its schedule or record progress and evidence.',
            )
          : decir(
              'Alertas pendientes y en atención de tu alcance autorizado. Abre la alerta para consultar su contexto y atenderla.',
              'Pending and in-care alerts within your authorized scope. Open an alert to check its context and attend to it.',
            );
      } else if (tema === 'necesidades') {
        datos = await coleccion('api_necesidades_listar', { ...filtrosAdulto, activas: true }, [
          '-fecha_necesidad',
          'envejeciente_necesidad_id',
        ]);
        tarjetas = datos.items.map((i) => ({
          titulo: texto(i.necesidad_nombre),
          subtitulo: nombre(i),
          estado: texto(i.estado),
          enlace: enlace('necesidades'),
        }));
        resultado.respuesta = decir(
          'Necesidades pendientes o en proceso. El detalle del módulo conserva indicaciones, responsable, imágenes y seguimiento.',
          'Pending or in-progress needs. Module details include instructions, the responsible person, images and tracking.',
        );
      } else if (tema === 'cuidados') {
        datos = await coleccion(
          'api_cuidados_agenda',
          { ...filtrosAdulto, estado: 'pendiente', hasta: diaLocal(now()) },
          undefined,
        );
        tarjetas = datos.items.map((i) => ({
          titulo: texto(i.titulo),
          subtitulo: nombre(i),
          estado: texto(i.estado),
          fecha: fecha(i.fecha_programada),
          enlace: enlace('agenda'),
        }));
        resultado.respuesta = decir(
          'Cuidados pendientes hasta hoy. Registra cada atención desde Agenda cuando llegue su hora; una constancia no cierra las demás.',
          'Pending care through today. Record each occurrence from Agenda when its time arrives; one record does not close the others.',
        );
      } else if (tema === 'sin_visita') {
        datos = await coleccion(
          'api_resumen_casos_listar',
          { estado_atencion: 'seguimiento_vencido' },
          ['ultima_visita'],
        );
        tarjetas = datos.items.map((i) => ({
          titulo: nombre(i),
          subtitulo: decir(
            `${i.seguimiento?.dias_sin_visita ?? '—'} días sin visita`,
            `${i.seguimiento?.dias_sin_visita ?? '—'} days without a visit`,
          ),
          enlace: enlace('envejecientes', i.envejeciente_id),
        }));
        resultado.respuesta = decir(
          'Casos clasificados con seguimiento de visitas vencido según el umbral de la organización.',
          'Cases classified as overdue for visit follow-up under the organization’s threshold.',
        );
      } else {
        const recientes = tema === 'visitas_recientes';
        datos = await coleccion(
          'api_listar_visitas',
          {
            ...filtrosAdulto,
            estado: recientes ? 'completada' : 'programada',
            ...(recientes ? {} : { desde: diaLocal(now()), hasta: diaLocal(now()) }),
          },
          recientes
            ? ['-fecha', '-hora_programada', 'visita_id']
            : ['fecha', 'hora_programada', 'visita_id'],
        );
        tarjetas = datos.items.map((i) => ({
          titulo: texto(i.entidad_visitante || i.razon) || decir('Visita', 'Visit'),
          estado: texto(i.estado),
          fecha: fecha(i.fecha),
          hora: texto(i.hora_programada, 5),
          enlace:
            cuenta.rol === 'familiar'
              ? enlace('envejecientes', i.adultos?.[0]?.envejeciente_id)
              : enlace('visitas', i.visita_id),
        }));
        resultado.respuesta = recientes
          ? decir(
              'Últimas visitas completadas que tu rol permite consultar.',
              'Recent completed visits your role can access.',
            )
          : decir(
              'Visitas programadas para hoy, en horario de República Dominicana.',
              'Visits scheduled today, in Dominican Republic time.',
            );
      }
      const tarjetasValidas = tarjetas.filter((t) => t.titulo).slice(0, 8);
      const conversacional = introduccionConversacional(
        tema,
        datos.total,
        tarjetasValidas,
        en,
        adultoSeleccionado ? nombre(adultoSeleccionado) : '',
      );
      return {
        ...resultado,
        ...(conversacional && { respuesta: conversacional }),
        adulto_actual: adultoSeleccionado
          ? { id: adultoSeleccionado.envejeciente_id, nombre: nombre(adultoSeleccionado) }
          : null,
        tarjetas: tarjetasValidas,
        total: datos.total,
        nota:
          datos.total === 0
            ? decir(
                'No hay registros que coincidan con esta consulta.',
                'No records match this query.',
              )
            : decir(
                `Mostrando ${tarjetasValidas.length} de ${datos.total}. Abre el módulo para ver el listado completo.`,
                `Showing ${tarjetasValidas.length} of ${datos.total}. Open the module for the full list.`,
              ),
      };
    },
  };
}
