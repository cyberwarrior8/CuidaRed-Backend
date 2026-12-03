/* Orquestación de evidencias privadas de cuidados; autorización en las RPC. © 2026 Equipo CuidaRed – INTEC. */
import { unavailable } from '../../lib/errors.js';
import { generarCodigoSeguimiento, hashCodigo } from '../publico/codigo-seguimiento.js';
import {
  adjuntoDto,
  adjuntosDto,
  agendaDto,
  leerCuidado,
  ocurrenciaDto,
  pendientesDto,
  reservaDto,
  responsablesDto,
  tiposDto,
} from './cuidados-dto.js';
import { DESCARGA_SEGUNDOS, EVIDENCIAS_BUCKET, SUBIDA_SEGUNDOS } from '../agenda/agenda-service.js';

export function createCuidadosService(access, cuentaId, secreto) {
  const rpc = (name, params = {}) => access.rpc(name, { p_cuenta_id: cuentaId, ...params });
  const leer = async (schema, name, params) => leerCuidado(schema, await rpc(name, params));
  return {
    async solicitarVisita({ envejeciente_id, idempotencia, ...datos }) {
      const codigo = generarCodigoSeguimiento(idempotencia, secreto);
      const resultado = await rpc('api_familiar_solicitar_visita', {
        p_envejeciente_id: envejeciente_id,
        p_datos: {
          ...datos,
          referencia_codigo: idempotencia,
          codigo_hash: hashCodigo(codigo, secreto),
        },
      });
      if (resultado?.estado !== 'pendiente' || typeof resultado.organizacion !== 'string')
        throw unavailable();
      return { codigo, estado: 'pendiente', organizacion: resultado.organizacion };
    },
    pendientes: () => leer(pendientesDto, 'api_cuidados_pendientes'),
    tipos: () => leer(tiposDto, 'api_cuidados_tipos_necesidad'),
    responsables: (id) =>
      leer(responsablesDto, 'api_cuidados_responsables', { p_envejeciente_id: id }),
    agenda: (query) =>
      leer(agendaDto, 'api_cuidados_agenda', {
        p_filtros: query.filters,
        p_limite: query.limit,
        p_desplazamiento: query.offset,
        p_desc: query.sort[0].direction === 'desc',
      }),
    registrar: (id, datos) =>
      leer(ocurrenciaDto, 'api_cuidado_registrar', { p_ocurrencia_id: id, p_datos: datos }),
    revisar: (id, datos) =>
      leer(ocurrenciaDto, 'api_cuidado_revisar', { p_ocurrencia_id: id, p_datos: datos }),
    async solicitarSubida(tipo, id, datos) {
      const preparado = await leer(reservaDto, 'api_cuidado_adjunto_preparar', {
        p_tipo: tipo,
        p_referencia_id: id,
        p_datos: datos,
      });
      if (typeof preparado?.ruta !== 'string' || typeof preparado?.adjunto_id !== 'string')
        throw unavailable();
      const signed = await access.storage(EVIDENCIAS_BUCKET).signedUploadUrl(preparado.ruta);
      return {
        ...preparado,
        url_subida: signed.signedUrl,
        token: signed.token,
        bucket: EVIDENCIAS_BUCKET,
        expira_en_segundos: SUBIDA_SEGUNDOS,
      };
    },
    registrarAdjunto: (tipo, id, datos) =>
      leer(adjuntoDto, 'api_cuidado_adjunto_registrar', {
        p_tipo: tipo,
        p_referencia_id: id,
        p_datos: datos,
      }),
    async adjuntos(tipo, id) {
      const rows = await leer(adjuntosDto, 'api_cuidado_adjuntos', {
        p_tipo: tipo,
        p_referencia_id: id,
      });
      if (!Array.isArray(rows)) throw unavailable();
      return Promise.all(
        rows.map(async ({ ruta, ...row }) => {
          if (typeof ruta !== 'string') throw unavailable();
          const url = await access
            .storage(EVIDENCIAS_BUCKET)
            .signedDownloadUrl(ruta, DESCARGA_SEGUNDOS);
          return { ...row, url_descarga: url, expira_en_segundos: DESCARGA_SEGUNDOS };
        }),
      );
    },
  };
}
