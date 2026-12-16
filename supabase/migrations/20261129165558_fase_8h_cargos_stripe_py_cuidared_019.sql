-- CUIDARED-019 · Cargos verificados de Stripe con prefijo ch_ o py_ · ID08/RF-20.
-- © 2026 Equipo CuidaRed – INTEC. No cambia RLS, permisos, tarifas ni vigencias.
begin;

alter table cuidared.pago
  drop constraint pago_stripe_cargo_id_check,
  add constraint pago_stripe_cargo_id_check
    check (stripe_cargo_id ~ '^(ch|py)_[A-Za-z0-9_]{1,240}$');

alter table cuidared.stripe_reembolso
  drop constraint stripe_reembolso_cargo_id_check,
  add constraint stripe_reembolso_cargo_id_check
    check (cargo_id ~ '^(ch|py)_[A-Za-z0-9_]{1,240}$');

-- Conserva íntegra la función instalada, incluidas las correcciones posteriores a fase 8.
-- Falla si cambió la validación esperada, antes de sustituir una definición desconocida.
do $migration$
declare
  definition text := pg_get_functiondef(
    'cuidared_api.api_stripe_procesar_evento(text,text,timestamptz,jsonb)'::regprocedure);
  previous_pattern constant text := '^ch_[A-Za-z0-9_]{1,240}$';
  updated_pattern constant text := '^(ch|py)_[A-Za-z0-9_]{1,240}$';
begin
  if (length(definition) - length(replace(definition, previous_pattern, '')))
    / length(previous_pattern) <> 1 then
    raise exception 'CUIDARED-019: la función de Stripe no contiene la validación esperada';
  end if;
  execute replace(definition, previous_pattern, updated_pattern);
end
$migration$;

commit;
