/* Salidas cerradas: evita exponer columnas internas de cuidados. © 2026 Equipo CuidaRed – INTEC. */
import { z } from 'zod';
import { unavailable } from '../../lib/errors.js';
const id = z.uuid();
const fecha = z.iso.datetime({ offset: true });
const texto = z.string();
const cantidad = z.int().nonnegative();
export const pendientesDto = z.object({
  alertas_activas: cantidad,
  alertas_sin_leer: cantidad,
  necesidades_pendientes: cantidad,
  tareas_pendientes: cantidad,
  administraciones_pendientes: cantidad,
  total: cantidad,
});
export const tiposDto = z.array(
  z.object({
    tipo_necesidad_id: z.int().positive(),
    nombre: texto,
    codigo: texto,
    medicamento: z.boolean(),
  }),
);
export const responsablesDto = z.array(z.object({ usuario_id: id, nombre: texto }));
export const ocurrenciaDto = z.object({
  cuidado_ocurrencia_id: id,
  plan_cuidado_id: id,
  envejeciente_necesidad_id: id,
  envejeciente_id: id,
  adulto: texto,
  titulo: texto,
  necesidad_nombre: texto,
  descripcion: texto.nullable(),
  cantidad: z.number().nullable(),
  unidad_medida: texto.nullable(),
  frecuencia_uso: texto.nullable(),
  fecha_programada: fecha,
  ordinal: z.int().positive(),
  estado: z.enum(['pendiente', 'realizada', 'omitida', 'cancelada']),
  observacion: texto.nullable(),
  registrado_en: fecha.nullable(),
  registrado_por: id.nullable(),
  registrado_por_nombre: texto.nullable(),
  revisado_por_nombre: texto.nullable(),
  revision: z.enum(['sin_revision', 'validada', 'observada']),
  observacion_revision: texto.nullable(),
  revisado_en: fecha.nullable(),
  responsable: texto,
  usuario_responsable_id: id.nullable(),
  puede_registrar: z.boolean(),
  puede_revisar: z.boolean(),
});
export const agendaDto = z.object({ items: z.array(ocurrenciaDto), total: cantidad });
export const reservaDto = z.object({ adjunto_id: id, ruta: texto.min(1).max(300) });
export const adjuntoDto = z.object({
  adjunto_id: id,
  nombre_archivo: texto,
  tipo_mime: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  tamano_bytes: z.int().positive().max(5242880),
});
export const adjuntosDto = z.array(
  adjuntoDto.extend({ ruta: texto, observacion: texto.nullable(), creado_en: fecha }),
);
export function leerCuidado(schema, raw) {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw unavailable();
  return parsed.data;
}
