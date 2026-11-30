/* Programación y constancia de cuidados por adulto · RF-03/RF-16. © 2026 Equipo CuidaRed – INTEC. */
import { z } from 'zod';
import { createCollectionQuery } from '../../lib/collection-query.js';

const fecha = z.iso.date();
const hora = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const solicitudFamiliarSchema = z
  .strictObject({
    envejeciente_id: z.uuid(),
    idempotencia: z.uuid(),
    fecha_propuesta: fecha,
    hora_propuesta: hora,
    hora_fin_propuesta: hora,
    motivo: z.string().trim().min(3).max(300),
    telefono: z.string().regex(/^\d{10,15}$/),
    correo: z.email().max(254),
    cantidad_visitantes: z.int().min(1).max(50),
  })
  .refine((v) => v.hora_fin_propuesta > v.hora_propuesta, {
    path: ['hora_fin_propuesta'],
    message: 'La hora final debe ser posterior al inicio.',
  });
export const programacionCuidadoSchema = z
  .strictObject({
    fecha_inicio: fecha,
    frecuencia: z.enum(['unica', 'diaria', 'semanal', 'por_horas']),
    horas: z
      .array(hora)
      .min(1)
      .max(8)
      .refine((v) => new Set(v).size === v.length),
    intervalo_horas: z.int().min(1).max(168).optional(),
    dias_semana: z.array(z.int().min(1).max(7)).min(1).max(7).optional(),
    fin: z.enum(['nunca', 'fecha', 'ocurrencias']),
    fecha_fin: fecha.optional(),
    ocurrencias: z.int().min(1).max(10000).optional(),
  })
  .superRefine((v, ctx) => {
    const invalidar = (path) =>
      ctx.addIssue({ code: 'custom', path: [path], message: 'Revisa la programación.' });
    if (
      v.frecuencia === 'semanal' &&
      (!v.dias_semana?.length || new Set(v.dias_semana).size !== v.dias_semana.length)
    )
      invalidar('dias_semana');
    if (v.frecuencia !== 'semanal' && v.dias_semana) invalidar('dias_semana');
    if (v.frecuencia === 'por_horas' && (!v.intervalo_horas || v.horas.length !== 1))
      invalidar('intervalo_horas');
    if (v.frecuencia !== 'por_horas' && v.intervalo_horas !== undefined)
      invalidar('intervalo_horas');
    if (v.fin === 'fecha' && (!v.fecha_fin || v.fecha_fin < v.fecha_inicio)) invalidar('fecha_fin');
    if (v.fin !== 'fecha' && v.fecha_fin !== undefined) invalidar('fecha_fin');
    if (v.fin === 'ocurrencias' && !v.ocurrencias) invalidar('ocurrencias');
    if (v.fin !== 'ocurrencias' && v.ocurrencias !== undefined) invalidar('ocurrencias');
    if (
      v.frecuencia === 'unica' &&
      (v.horas.length !== 1 || v.fin !== 'ocurrencias' || v.ocurrencias !== 1)
    )
      invalidar('fin');
  });

export const medicamentoSchema = z.strictObject({
  nombre: z.string().trim().min(2).max(120),
  frecuencia_uso: z.string().trim().min(3).max(200),
});
export const planCuidadoDto = z.object({
  plan_cuidado_id: z.uuid(),
  medicamento: medicamentoSchema.nullable(),
  programacion: programacionCuidadoSchema,
});
export const registrarCuidadoSchema = z.strictObject({
  resultado: z.enum(['realizada', 'omitida']),
  observacion: z.string().trim().min(3).max(500),
  idempotencia: z.uuid(),
});
export const revisarCuidadoSchema = z.strictObject({
  resultado: z.enum(['validada', 'observada']),
  observacion: z.string().trim().min(3).max(500),
});
export const fuenteCuidadoSchema = z.enum(['necesidad', 'alerta', 'administracion']);
export const cuidadosQuery = createCollectionQuery({
  sortableFields: ['fecha_programada', 'cuidado_ocurrencia_id'],
  defaultSort: 'fecha_programada',
  tieBreaker: 'cuidado_ocurrencia_id',
  filterSchemas: {
    envejeciente_id: z.uuid(),
    desde: fecha,
    hasta: fecha,
    estado: z.enum(['pendiente', 'realizada', 'omitida', 'cancelada']),
  },
});
