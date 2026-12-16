/* Entradas acotadas; no se admiten roles, SQL, URLs, adjuntos ni historiales arbitrarios. © 2026 Equipo CuidaRed – INTEC. */
import { z } from 'zod';
import { AppError } from '../../lib/errors.js';
import { CLAVES_TEMAS } from './asistente-catalogo.js';
import { ESTADOS_CONSULTA, PERIODOS } from './asistente-filtros.js';

const texto = z
  .string()
  .trim()
  .min(1)
  .max(800)
  .refine((t) =>
    [...t].every((c) => c.charCodeAt(0) >= 32 || [9, 10, 13].includes(c.charCodeAt(0))),
  );
export const consultaAsistente = z.strictObject({
  mensaje: texto,
  tema: z.enum(CLAVES_TEMAS).optional(),
  anterior: z.enum(CLAVES_TEMAS).optional(),
  idioma: z.enum(['es', 'en']).default('es'),
  adulto_id: z.guid().optional(),
  seleccion_adulto: z.boolean().optional(),
  pagina_adultos: z.int().min(1).max(10000).optional(),
  cuidador_id: z.uuid().optional(),
  seleccion_cuidador: z.boolean().optional(),
  pagina_cuidadores: z.int().min(1).max(10000).optional(),
  contexto: z
    .strictObject({
      alcance: z.string().regex(/^[0-9a-f]{64}$/),
      tema: z.enum(['alertas', 'cuidados']),
      estado: z.enum(ESTADOS_CONSULTA),
      periodo: z.enum(PERIODOS),
      desde: z.iso.date().optional(),
      hasta: z.iso.date().optional(),
      por_cuidador: z.boolean(),
      adulto_id: z.uuid().optional(),
      cuidador_id: z.uuid().optional(),
    })
    .optional(),
});
export function leerConsulta(raw) {
  const result = consultaAsistente.safeParse(raw);
  if (!result.success)
    throw new AppError(
      422,
      'INVALID_INPUT',
      'Revisa la consulta. Admite hasta 800 caracteres y ningún archivo adjunto.',
    );
  return result.data;
}
