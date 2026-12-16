-- CUIDARED-020 · Necesidades, administraciones y evidencias privadas.
-- © 2026 Equipo CuidaRed – INTEC. Propuesta: requiere aprobación antes de aplicar al proyecto.
-- Decisión 29/11/2026: cuidador registra la dosis; coordinación puede revisarla después.
begin;

alter table cuidared.envejeciente_necesidad add column idempotencia uuid, add column huella_idempotencia bytea;
create unique index necesidad_idempotencia on cuidared.envejeciente_necesidad(envejeciente_id,registrado_por,idempotencia) where idempotencia is not null;

create table cuidared.plan_cuidado (
  plan_cuidado_id uuid primary key default gen_random_uuid(),
  cuenta_id bigint not null references cuidared.cuenta,
  envejeciente_id uuid not null references cuidared.envejeciente,
  envejeciente_necesidad_id uuid not null unique references cuidared.envejeciente_necesidad on delete cascade,
  medicamento_nombre varchar(120),
  frecuencia_uso varchar(200),
  programacion jsonb not null,
  creado_por uuid references cuidared.usuario on delete set null,
  creado_en timestamptz not null default clock_timestamp(),
  check ((medicamento_nombre is null) = (frecuencia_uso is null))
);
create index plan_cuidado_cuenta on cuidared.plan_cuidado(cuenta_id,envejeciente_id);
create table cuidared.cuidado_ocurrencia (
  cuidado_ocurrencia_id uuid primary key default gen_random_uuid(),
  plan_cuidado_id uuid not null references cuidared.plan_cuidado on delete cascade,
  ordinal integer not null check (ordinal>0),
  fecha_programada timestamptz not null,
  estado text not null default 'pendiente' check (estado in ('pendiente','realizada','omitida','cancelada')),
  observacion varchar(500),
  registrado_por uuid references cuidared.usuario on delete set null,
  registrado_en timestamptz,
  idempotencia uuid,
  revision text not null default 'sin_revision' check (revision in ('sin_revision','validada','observada')),
  observacion_revision varchar(500),
  revisado_por uuid references cuidared.usuario on delete set null,
  revisado_en timestamptz,
  unique(plan_cuidado_id,ordinal),
  unique(plan_cuidado_id,fecha_programada),
  check ((estado in ('realizada','omitida')) = (registrado_en is not null))
);
create index cuidado_ocurrencia_pendientes on cuidared.cuidado_ocurrencia(fecha_programada,plan_cuidado_id) where estado='pendiente';
create table cuidared.adjunto_cuidado (
  adjunto_id uuid primary key default gen_random_uuid(),
  cuenta_id bigint not null references cuidared.cuenta,
  envejeciente_id uuid not null references cuidared.envejeciente,
  tipo text not null check (tipo in ('necesidad','alerta','administracion')),
  referencia_id uuid not null,
  ruta text not null unique,
  nombre_archivo varchar(150) not null,
  tipo_mime text not null check (tipo_mime in ('image/jpeg','image/png','image/webp')),
  tamano_bytes integer not null check (tamano_bytes between 1 and 5242880),
  observacion varchar(300),
  registrado_por uuid references cuidared.usuario on delete set null,
  creado_en timestamptz not null default clock_timestamp(),
  confirmado_en timestamptz
);
create index adjunto_cuidado_fuente on cuidared.adjunto_cuidado(cuenta_id,tipo,referencia_id);
alter table cuidared.plan_cuidado enable row level security;
alter table cuidared.cuidado_ocurrencia enable row level security;
alter table cuidared.adjunto_cuidado enable row level security;
revoke all on cuidared.plan_cuidado,cuidared.cuidado_ocurrencia,cuidared.adjunto_cuidado from public,anon,authenticated;

-- No se escriben dosis ni frecuencias sugeridas: se registra la indicación proporcionada por el equipo.
create function cuidared_interno.cuidados_programacion_validar(p jsonb) returns void
language plpgsql set search_path='' as $$
declare f text:=p->>'frecuencia'; fin text:=p->>'fin'; inicio date; h text; n int;
begin
  if jsonb_typeof(p) is distinct from 'object'
     or p-array['fecha_inicio','frecuencia','horas','intervalo_horas','dias_semana','fin','fecha_fin','ocurrencias']<>'{}'::jsonb
     or f is null or f not in ('unica','diaria','semanal','por_horas')
     or fin is null or fin not in ('nunca','fecha','ocurrencias')
     or jsonb_typeof(p->'horas') is distinct from 'array'
     or jsonb_array_length(p->'horas') not between 1 and 8 then
    raise exception 'CR_CUIDADO_PROGRAMACION_INVALIDA' using errcode='P0001';
  end if;
  inicio:=cuidared_interno.seg_fecha_campo(p->'fecha_inicio');
  if inicio is null or inicio<(clock_timestamp() at time zone 'America/Santo_Domingo')::date-30 then
    raise exception 'CR_CUIDADO_PROGRAMACION_INVALIDA' using errcode='P0001';
  end if;
  for h in select jsonb_array_elements_text(p->'horas') loop
    if h !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then raise invalid_parameter_value; end if;
  end loop;
  if (select count(distinct v) from jsonb_array_elements_text(p->'horas') v)<>jsonb_array_length(p->'horas') then raise invalid_parameter_value; end if;
  if f='por_horas' then
    n:=cuidared_interno.seg_entero_campo(p->'intervalo_horas',1,168);
    if n is null or jsonb_array_length(p->'horas')<>1 then raise invalid_parameter_value; end if;
  elsif p?'intervalo_horas' then raise invalid_parameter_value; end if;
  if f='semanal' then
    if jsonb_typeof(p->'dias_semana') is distinct from 'array' or jsonb_array_length(p->'dias_semana') not between 1 and 7 then raise invalid_parameter_value; end if;
    for h in select jsonb_array_elements_text(p->'dias_semana') loop
      if h !~ '^[1-7]$' then raise invalid_parameter_value; end if;
    end loop;
    if (select count(distinct v) from jsonb_array_elements_text(p->'dias_semana') v)<>jsonb_array_length(p->'dias_semana') then raise invalid_parameter_value; end if;
  elsif p?'dias_semana' then raise invalid_parameter_value; end if;
  if fin='fecha' then
    if cuidared_interno.seg_fecha_campo(p->'fecha_fin')<inicio or p->>'fecha_fin' is null then raise invalid_parameter_value; end if;
  elsif p?'fecha_fin' then raise invalid_parameter_value; end if;
  if fin='ocurrencias' then
    n:=cuidared_interno.seg_entero_campo(p->'ocurrencias',1,10000);
    if n is null then raise invalid_parameter_value; end if;
  elsif p?'ocurrencias' then raise invalid_parameter_value; end if;
  if f='unica' and (jsonb_array_length(p->'horas')<>1 or fin<>'ocurrencias' or p->>'ocurrencias'<>'1') then raise invalid_parameter_value; end if;
end;
$$;

create function cuidared_interno.cuidados_cuidador_asignado(cuenta bigint,adulto uuid,usuario uuid) returns boolean
language sql stable set search_path='' as $$
  select exists(select from cuidared.vinculo v join cuidared.tipo_vinculo tv using(tipo_vinculo_id)
    join cuidared.cuidador c on c.usuario_id=v.usuario_id and c.fecha_fin is null
    join cuidared_interno.membresia_activa(cuenta,usuario) m on m.rol='cuidador'
    where v.envejeciente_id=adulto and v.usuario_id=usuario and v.fecha_revocacion is null
      and v.fecha_autorizacion is not null and tv.codigo='cuidador_asignado'
      and cuidared_interno.alcanza_envejeciente(cuenta,adulto,usuario));
$$;

create function cuidared_interno.cuidados_generar(plan_id uuid) returns integer
language plpgsql set search_path='' as $$
declare p cuidared.plan_cuidado; prog jsonb; inicio timestamptz; ultimo timestamptz;
  limite timestamptz; limite_dia date; desde_dia date; cantidad int; total int;
begin
  select * into p from cuidared.plan_cuidado where plan_cuidado_id=plan_id for update;
  if not found or not exists(select from cuidared.envejeciente_necesidad n join cuidared.envejeciente e using(envejeciente_id)
    where n.envejeciente_necesidad_id=p.envejeciente_necesidad_id and n.estado in ('pendiente','en_proceso')
      and e.estado='activo' and e.consentimiento_retirado_en is null) then return 0; end if;
  prog:=p.programacion;
  inicio:=((prog->>'fecha_inicio')||' '||(prog->'horas'->>0))::timestamp at time zone 'America/Santo_Domingo';
  select max(fecha_programada),coalesce(max(ordinal),0) into ultimo,cantidad
    from cuidared.cuidado_ocurrencia where plan_cuidado_id=plan_id;
  limite:=greatest(clock_timestamp(),inicio)+interval '30 days';
  limite_dia:=(limite at time zone 'America/Santo_Domingo')::date;
  if prog->>'fin'='fecha' then limite_dia:=least(limite_dia,(prog->>'fecha_fin')::date); end if;
  if prog->>'frecuencia'='por_horas' then
    with candidatos as (
      select t as fecha from generate_series(coalesce(ultimo+make_interval(hours=>(prog->>'intervalo_horas')::int),inicio),
        least(limite,(limite_dia+1)::timestamp at time zone 'America/Santo_Domingo'),
        make_interval(hours=>(prog->>'intervalo_horas')::int)) t
    ), numerados as (select fecha,cantidad+row_number() over(order by fecha) n from candidatos
      where fecha<(limite_dia+1)::timestamp at time zone 'America/Santo_Domingo')
    insert into cuidared.cuidado_ocurrencia(plan_cuidado_id,ordinal,fecha_programada)
      select plan_id,n::int,fecha from numerados where prog->>'fin'<>'ocurrencias' or n<=(prog->>'ocurrencias')::int
      on conflict do nothing;
  else
    desde_dia:=coalesce((ultimo at time zone 'America/Santo_Domingo')::date,(prog->>'fecha_inicio')::date);
    with candidatos as (
      select (d::date+h::time)::timestamp at time zone 'America/Santo_Domingo' fecha
      from generate_series(desde_dia::timestamp,limite_dia::timestamp,interval '1 day') d
      cross join jsonb_array_elements_text(prog->'horas') h
      where (prog->>'frecuencia'<>'unica' or d::date=(prog->>'fecha_inicio')::date)
        and (prog->>'frecuencia'<>'semanal' or (extract(isodow from d)::int)::text in
          (select jsonb_array_elements_text(prog->'dias_semana')))
    ), numerados as (select fecha,cantidad+row_number() over(order by fecha) n from candidatos
      where ultimo is null or fecha>ultimo)
    insert into cuidared.cuidado_ocurrencia(plan_cuidado_id,ordinal,fecha_programada)
      select plan_id,n::int,fecha from numerados where prog->>'fin'<>'ocurrencias' or n<=(prog->>'ocurrencias')::int
      on conflict do nothing;
  end if;
  get diagnostics total=row_count;
  return total;
end;
$$;


-- Conserva el contrato previo y amplía sus metadatos sin reemplazar registros históricos.
CREATE OR REPLACE FUNCTION cuidared_interno.necesidad_json_base_019(p_necesidad_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'envejeciente_necesidad_id', en.envejeciente_necesidad_id,
    'envejeciente_id', en.envejeciente_id,
    'envejeciente_nombre', concat_ws(' ', e.nombres, e.apellidos),
    'envejeciente_estado', e.estado,
    'necesidad_id', en.necesidad_id,
    'necesidad_nombre', n.nombre,
    'tipo_necesidad_id', t.tipo_necesidad_id,
    'tipo_necesidad_nombre', t.nombre,
    'prioridad_id', en.prioridad_id,
    'prioridad', p.nombre,
    'estado', en.estado,
    'descripcion', en.descripcion,
    'cantidad', en.cantidad,
    'unidad_medida', en.unidad_medida,
    'fecha_necesidad', en.fecha_necesidad,
    'fecha_actualizacion', en.fecha_actualizacion,
    'usuario_responsable_id', u.usuario_id,
    'responsable', case when u.usuario_id is not null then concat_ws(' ',u.nombres,u.apellidos) end,
    'indicacion_medica_id', i.indicacion_medica_id,
    'fecha_resolucion', en.fecha_resolucion,
    'motivo_resolucion', en.motivo_resolucion,
    'registrado_por', autor.usuario_id,
    'resuelto_por', cierre.usuario_id,
    'es_recurrente', en.es_recurrente
  )
  from cuidared.envejeciente_necesidad en
  join cuidared.envejeciente e using (envejeciente_id)
  join cuidared.necesidad n using (necesidad_id)
  join cuidared.tipo_necesidad t using (tipo_necesidad_id)
  join cuidared.prioridad p using (prioridad_id)
  left join cuidared.indicacion_medica i on i.indicacion_medica_id = en.indicacion_medica_id
    and i.envejeciente_id = en.envejeciente_id
    and cuidared_interno.tiene_permiso(e.cuenta_id, auth.uid(), 'indicaciones:ver')
  left join cuidared.usuario u on u.usuario_id = en.usuario_responsable_id and exists (
    select from cuidared.membresia m where m.usuario_id = u.usuario_id and m.cuenta_id = e.cuenta_id
  )
  left join cuidared.usuario autor on autor.usuario_id = en.registrado_por and exists (
    select from cuidared.membresia m where m.usuario_id = autor.usuario_id and m.cuenta_id = e.cuenta_id
  )
  left join cuidared.usuario cierre on cierre.usuario_id = en.resuelto_por and exists (
    select from cuidared.membresia m where m.usuario_id = cierre.usuario_id and m.cuenta_id = e.cuenta_id
  )
  where en.envejeciente_necesidad_id = p_necesidad_id
$function$
;
create or replace function cuidared_interno.necesidad_json(p_necesidad_id uuid) returns jsonb
language sql stable set search_path='' as $$
  select cuidared_interno.necesidad_json_base_019(p_necesidad_id) ||
    jsonb_build_object('plan_cuidado',(select jsonb_build_object('plan_cuidado_id',p.plan_cuidado_id,
      'medicamento',case when p.medicamento_nombre is not null then jsonb_build_object('nombre',p.medicamento_nombre,'frecuencia_uso',p.frecuencia_uso) end,
      'programacion',p.programacion) from cuidared.plan_cuidado p where p.envejeciente_necesidad_id=p_necesidad_id));
$$;
CREATE OR REPLACE FUNCTION cuidared_interno.necesidad_crear_base_019(p_cuenta_id bigint, p_envejeciente_id uuid, p_necesidad_id uuid, p_datos jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := (cuidared_interno.exigir(p_cuenta_id,'necesidades:registrar')->>'usuario_id')::uuid;
  v_catalogo smallint;
  v_prioridad smallint;
  v_descripcion text;
  v_cantidad numeric;
  v_unidad text;
  v_indicacion uuid;
  v_responsable uuid;
  v_recurrente boolean := false;
  v_fecha timestamptz;
begin
  if p_necesidad_id is null or jsonb_typeof(p_datos) is distinct from 'object'
     or p_datos - array['necesidad_id','prioridad_id','descripcion','cantidad','unidad_medida','indicacion_medica_id','usuario_responsable_id','es_recurrente'] <> '{}'::jsonb then
    raise invalid_parameter_value;
  end if;
  v_catalogo := cuidared_interno.seg_entero_campo(p_datos->'necesidad_id',1,32767);
  v_prioridad := cuidared_interno.seg_entero_campo(p_datos->'prioridad_id',1,32767);
  v_descripcion := cuidared_interno.v_texto(p_datos->'descripcion',5,500);
  v_unidad := cuidared_interno.v_texto(p_datos->'unidad_medida',1,64,false);
  v_indicacion := cuidared_interno.v_uuid(p_datos->'indicacion_medica_id',false);
  v_responsable := cuidared_interno.v_uuid(p_datos->'usuario_responsable_id',false);
  if p_datos ? 'cantidad' and jsonb_typeof(p_datos->'cantidad') <> 'null' then
    if jsonb_typeof(p_datos->'cantidad') <> 'number' then raise invalid_parameter_value; end if;
    v_cantidad := (p_datos->>'cantidad')::numeric;
    if v_cantidad <= 0 or v_cantidad > 10000 then raise invalid_parameter_value; end if;
  end if;
  if (p_datos ? 'es_recurrente') then
    if jsonb_typeof(p_datos->'es_recurrente') <> 'boolean' then raise invalid_parameter_value; end if;
    v_recurrente := (p_datos->>'es_recurrente')::boolean;
  end if;
  if (v_cantidad is null) <> (v_unidad is null) or v_catalogo is null or v_prioridad is null then
    raise invalid_parameter_value;
  end if;

  perform cuidared_interno.bloquear_miembros(p_cuenta_id);
  v_uid := (cuidared_interno.exigir(p_cuenta_id,'necesidades:registrar')->>'usuario_id')::uuid;
  perform cuidared_interno.necesidad_adulto_activo(p_cuenta_id,p_envejeciente_id,v_uid);
  if not exists (select from cuidared.necesidad n where n.necesidad_id = v_catalogo and n.activo)
     or not exists (select from cuidared.prioridad p where p.prioridad_id = v_prioridad)
     or (v_indicacion is not null and (
       not cuidared_interno.tiene_permiso(p_cuenta_id,v_uid,'indicaciones:ver')
       or not exists (select from cuidared.indicacion_medica i
                      where i.indicacion_medica_id = v_indicacion and i.envejeciente_id = p_envejeciente_id))) then
    raise invalid_parameter_value;
  end if;
  if v_responsable is not null and not cuidared_interno.necesidad_responsable_valido(p_cuenta_id,p_envejeciente_id,v_responsable) then
    raise exception 'CR_RESPONSABLE_NECESIDAD_INVALIDO' using errcode = 'P0001';
  end if;

  v_fecha := clock_timestamp();
  insert into cuidared.envejeciente_necesidad(
    envejeciente_necesidad_id,envejeciente_id,necesidad_id,prioridad_id,descripcion,cantidad,unidad_medida,
    indicacion_medica_id,usuario_responsable_id,es_recurrente,registrado_por,fecha_necesidad,fecha_actualizacion
  ) values (
    p_necesidad_id,p_envejeciente_id,v_catalogo,v_prioridad,v_descripcion,v_cantidad,v_unidad,
    v_indicacion,v_responsable,v_recurrente,v_uid,v_fecha,v_fecha
  );
  return cuidared_interno.necesidad_json(p_necesidad_id);
end;
$function$
;
create or replace function cuidared_interno.necesidad_crear(p_cuenta_id bigint,p_envejeciente_id uuid,p_necesidad_id uuid,p_datos jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare es_medicamento boolean; responsable uuid; codigo text; uid uuid; plan_id uuid; base jsonb; idem uuid; previa cuidared.envejeciente_necesidad;
begin
  uid:=(cuidared_interno.exigir(p_cuenta_id,'necesidades:registrar')->>'usuario_id')::uuid;
  if jsonb_typeof(p_datos) is distinct from 'object' or p_datos-array[
    'necesidad_id','prioridad_id','descripcion','cantidad','unidad_medida','indicacion_medica_id',
    'usuario_responsable_id','es_recurrente','medicamento','programacion','idempotencia']<>'{}'::jsonb then raise invalid_parameter_value; end if;
  idem:=cuidared_interno.v_uuid(p_datos->'idempotencia',false);
  if idem is not null then
    perform pg_advisory_xact_lock(hashtextextended(uid::text||':'||idem,0));
    select * into previa from cuidared.envejeciente_necesidad where envejeciente_id=p_envejeciente_id and registrado_por=uid and idempotencia=idem;
    if found then
      if previa.huella_idempotencia is distinct from sha256(convert_to(p_datos::text,'UTF8')) then raise invalid_parameter_value; end if;
      perform cuidared_interno.necesidad_exigir(p_cuenta_id,previa.envejeciente_necesidad_id,'necesidades:ver');
      return cuidared_interno.necesidad_json(previa.envejeciente_necesidad_id);
    end if;
  end if;
  select t.codigo into codigo from cuidared.necesidad n join cuidared.tipo_necesidad t using(tipo_necesidad_id)
    where n.necesidad_id=cuidared_interno.seg_entero_campo(p_datos->'necesidad_id',1,32767) and n.activo;
  es_medicamento:=codigo='medicamentos';
  if es_medicamento then
    if jsonb_typeof(p_datos->'medicamento') is distinct from 'object' or p_datos->'cantidad' is null
      or p_datos->'cantidad'='null'::jsonb or p_datos->>'unidad_medida' is null
      or p_datos->'programacion' is null then
      raise exception 'CR_CUIDADO_MEDICAMENTO_INCOMPLETO' using errcode='P0001';
    end if;
    if (p_datos->'medicamento')-array['nombre','frecuencia_uso']<>'{}'::jsonb
       or cuidared_interno.v_texto(p_datos->'medicamento'->'nombre',2,120) is null
       or cuidared_interno.v_texto(p_datos->'medicamento'->'frecuencia_uso',3,200) is null then raise invalid_parameter_value; end if;
  elsif p_datos?'medicamento' then raise invalid_parameter_value; end if;
  if coalesce((p_datos->>'es_recurrente')::boolean,false) and not p_datos?'programacion' then
    raise exception 'CR_CUIDADO_PROGRAMACION_INVALIDA' using errcode='P0001';
  end if;
  if p_datos?'programacion' then
    perform cuidared_interno.cuidados_programacion_validar(p_datos->'programacion');
    responsable:=cuidared_interno.v_uuid(p_datos->'usuario_responsable_id',true);
    if not cuidared_interno.cuidados_cuidador_asignado(p_cuenta_id,p_envejeciente_id,responsable) then
      raise exception 'CR_CUIDADO_SIN_ASIGNACION' using errcode='P0001';
    end if;
  end if;
  base:=p_datos-array['medicamento','programacion','idempotencia'];
  if p_datos?'programacion' then base:=base||jsonb_build_object('es_recurrente',p_datos->'programacion'->>'frecuencia'<>'unica'); end if;
  perform cuidared_interno.necesidad_crear_base_019(p_cuenta_id,p_envejeciente_id,p_necesidad_id,base);
  if idem is not null then update cuidared.envejeciente_necesidad set idempotencia=idem,huella_idempotencia=sha256(convert_to(p_datos::text,'UTF8')) where envejeciente_necesidad_id=p_necesidad_id; end if;
  if p_datos?'programacion' then
    insert into cuidared.plan_cuidado(cuenta_id,envejeciente_id,envejeciente_necesidad_id,medicamento_nombre,frecuencia_uso,programacion,creado_por)
      values(p_cuenta_id,p_envejeciente_id,p_necesidad_id,p_datos->'medicamento'->>'nombre',p_datos->'medicamento'->>'frecuencia_uso',p_datos->'programacion',uid)
      returning plan_cuidado_id into plan_id;
    perform cuidared_interno.cuidados_generar(plan_id);
  end if;
  return cuidared_interno.necesidad_json(p_necesidad_id);
end;
$$;
create or replace function cuidared_api.api_necesidad_crear(p_cuenta_id bigint,p_envejeciente_id uuid,p_datos jsonb) returns jsonb
language sql security definer set search_path='' as $$
 select cuidared_interno.necesidad_crear(p_cuenta_id,p_envejeciente_id,gen_random_uuid(),p_datos);
$$;

create function cuidared_interno.cuidados_acceso(cuenta bigint,tipo text,referencia uuid,escritura boolean default false) returns uuid
language plpgsql set search_path='' as $$
declare uid uuid; adulto uuid; responsable uuid; creador uuid; accion text; abierto boolean;
begin
  accion:=case tipo when 'necesidad' then 'necesidades:ver' when 'alerta' then 'alertas:ver' when 'administracion' then 'agenda:ver' end;
  if accion is null then raise invalid_parameter_value; end if;
  uid:=(cuidared_interno.exigir(cuenta,accion)->>'usuario_id')::uuid;
  if tipo='necesidad' then
    select n.envejeciente_id,n.registrado_por,n.estado in ('pendiente','en_proceso')
      into adulto,creador,abierto from cuidared.envejeciente_necesidad n where n.envejeciente_necesidad_id=referencia;
  elsif tipo='alerta' then
    select a.envejeciente_id,a.estado<>'resuelta' into adulto,abierto from cuidared.alerta_envejeciente a where a.alerta_envejeciente_id=referencia;
  else
    select p.envejeciente_id,n.usuario_responsable_id,o.estado='pendiente'
      into adulto,responsable,abierto from cuidared.cuidado_ocurrencia o join cuidared.plan_cuidado p using(plan_cuidado_id)
      join cuidared.envejeciente_necesidad n using(envejeciente_necesidad_id) where o.cuidado_ocurrencia_id=referencia;
  end if;
  if adulto is null or not cuidared_interno.alcanza_envejeciente(cuenta,adulto,uid)
    or not exists(select from cuidared.envejeciente e where e.envejeciente_id=adulto and e.cuenta_id=cuenta) then raise no_data_found; end if;
  if escritura then
    if not abierto then raise exception 'CR_ESTADO_INVALIDO' using errcode='P0001'; end if;
    perform cuidared_interno.necesidad_adulto_activo(cuenta,adulto,uid);
    if tipo='necesidad' and not (cuidared_interno.tiene_permiso(cuenta,uid,'necesidades:actualizar')
      or (creador=uid and cuidared_interno.tiene_permiso(cuenta,uid,'necesidades:registrar'))) then raise insufficient_privilege; end if;
    if tipo='alerta' and not (cuidared_interno.tiene_permiso(cuenta,uid,'alertas:gestionar')
      or cuidared_interno.tiene_permiso(cuenta,uid,'alertas:cerrar')) then raise insufficient_privilege; end if;
    if tipo='administracion' and (uid is distinct from responsable or not cuidared_interno.cuidados_cuidador_asignado(cuenta,adulto,uid)) then
      raise exception 'CR_CUIDADO_NO_CORRESPONDE' using errcode='P0001';
    end if;
  end if;
  return adulto;
end;
$$;

create function cuidared_interno.cuidado_json(id uuid) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('cuidado_ocurrencia_id',o.cuidado_ocurrencia_id,'plan_cuidado_id',p.plan_cuidado_id,
  'envejeciente_necesidad_id',n.envejeciente_necesidad_id,'envejeciente_id',p.envejeciente_id,
  'necesidad_nombre',c.nombre,'adulto',concat_ws(' ',e.nombres,e.apellidos),'titulo',coalesce(p.medicamento_nombre,c.nombre),'descripcion',n.descripcion,
  'cantidad',n.cantidad,'unidad_medida',n.unidad_medida,'frecuencia_uso',p.frecuencia_uso,
  'fecha_programada',o.fecha_programada,'ordinal',o.ordinal,'estado',o.estado,
  'observacion',o.observacion,'registrado_en',o.registrado_en,'registrado_por',o.registrado_por,
  'registrado_por_nombre',(select nullif(concat_ws(' ',r.nombres,r.apellidos),'') from cuidared.usuario r where r.usuario_id=o.registrado_por),
  'revisado_por_nombre',(select nullif(concat_ws(' ',r.nombres,r.apellidos),'') from cuidared.usuario r where r.usuario_id=o.revisado_por),
  'revision',o.revision,'observacion_revision',o.observacion_revision,'revisado_en',o.revisado_en,
  'responsable',concat_ws(' ',u.nombres,u.apellidos),'usuario_responsable_id',n.usuario_responsable_id,
  'puede_registrar',o.estado='pendiente' and n.usuario_responsable_id=auth.uid() and
    cuidared_interno.cuidados_cuidador_asignado(p.cuenta_id,p.envejeciente_id,auth.uid()),
  'puede_revisar',o.estado in ('realizada','omitida') and cuidared_interno.tiene_permiso(p.cuenta_id,auth.uid(),'evidencias:validar'))
 from cuidared.cuidado_ocurrencia o join cuidared.plan_cuidado p using(plan_cuidado_id)
 join cuidared.envejeciente_necesidad n using(envejeciente_necesidad_id) join cuidared.necesidad c using(necesidad_id)
 join cuidared.envejeciente e on e.envejeciente_id=p.envejeciente_id left join cuidared.usuario u on u.usuario_id=n.usuario_responsable_id
 where o.cuidado_ocurrencia_id=id;
$$;

create function cuidared_api.api_cuidados_responsables(p_cuenta_id bigint,p_envejeciente_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare uid uuid:=(cuidared_interno.exigir(p_cuenta_id,'necesidades:registrar')->>'usuario_id')::uuid; resultado jsonb;
begin
 if not cuidared_interno.alcanza_envejeciente(p_cuenta_id,p_envejeciente_id,uid) then raise no_data_found; end if;
 select coalesce(jsonb_agg(jsonb_build_object('usuario_id',u.usuario_id,'nombre',concat_ws(' ',u.nombres,u.apellidos)) order by u.nombres,u.apellidos,u.usuario_id),'[]')
 into resultado from cuidared.usuario u where cuidared_interno.cuidados_cuidador_asignado(p_cuenta_id,p_envejeciente_id,u.usuario_id);
 return resultado;
end;
$$;

create function cuidared_api.api_cuidados_agenda(p_cuenta_id bigint,p_filtros jsonb,p_limite integer,p_desplazamiento bigint,p_desc boolean default false) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare uid uuid:=(cuidared_interno.exigir(p_cuenta_id,'agenda:ver')->>'usuario_id')::uuid; resultado jsonb;
begin
 if p_limite is null or p_desplazamiento is null or p_limite not between 1 and 100 or p_desplazamiento<0 or p_desc is null
   or jsonb_typeof(p_filtros) is distinct from 'object' or p_filtros-array['envejeciente_id','desde','hasta','estado']<>'{}'::jsonb then raise invalid_parameter_value; end if;
 if p_filtros?'estado' and p_filtros->>'estado' not in ('pendiente','realizada','omitida','cancelada') then raise invalid_parameter_value; end if;
 with filas as materialized (
  select o.* from cuidared.cuidado_ocurrencia o join cuidared.plan_cuidado p using(plan_cuidado_id)
   where p.cuenta_id=p_cuenta_id and cuidared_interno.alcanza_envejeciente(p_cuenta_id,p.envejeciente_id,uid)
    and (not p_filtros?'envejeciente_id' or p.envejeciente_id=cuidared_interno.v_uuid(p_filtros->'envejeciente_id',true))
    and (not p_filtros?'desde' or o.fecha_programada>=((p_filtros->>'desde')::date::timestamp at time zone 'America/Santo_Domingo'))
    and (not p_filtros?'hasta' or o.fecha_programada<(((p_filtros->>'hasta')::date+1)::timestamp at time zone 'America/Santo_Domingo'))
    and (not p_filtros?'estado' or o.estado=p_filtros->>'estado')
 ), pagina as (select * from filas order by case when p_desc then fecha_programada end desc,
   case when not p_desc then fecha_programada end,cuidado_ocurrencia_id limit p_limite offset p_desplazamiento)
 select jsonb_build_object('total',(select count(*) from filas),'items',
  coalesce((select jsonb_agg(cuidared_interno.cuidado_json(cuidado_ocurrencia_id) order by
    case when p_desc then fecha_programada end desc,case when not p_desc then fecha_programada end,cuidado_ocurrencia_id) from pagina),'[]')) into resultado;
 return resultado;
end;
$$;

create function cuidared_api.api_cuidado_registrar(p_cuenta_id bigint,p_ocurrencia_id uuid,p_datos jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare anterior cuidared.cuidado_ocurrencia; uid uuid:=auth.uid(); adulto uuid;
begin
 adulto:=cuidared_interno.cuidados_acceso(p_cuenta_id,'administracion',p_ocurrencia_id,false);
 -- Bloqueo después de comprobar el alcance, antes de revisar el estado.
 select * into anterior from cuidared.cuidado_ocurrencia where cuidado_ocurrencia_id=p_ocurrencia_id for update;
 adulto:=cuidared_interno.cuidados_acceso(p_cuenta_id,'administracion',p_ocurrencia_id,false);
 perform cuidared_interno.exigir(p_cuenta_id,'agenda:ejecutar');
 if anterior.estado in ('realizada','omitida') and anterior.idempotencia=cuidared_interno.v_uuid(p_datos->'idempotencia',true)
    and anterior.registrado_por=uid then
   if anterior.estado is distinct from p_datos->>'resultado' or anterior.observacion is distinct from cuidared_interno.v_texto(p_datos->'observacion',3,500) then raise invalid_parameter_value; end if;
   return cuidared_interno.cuidado_json(p_ocurrencia_id); end if;
 if anterior.estado<>'pendiente' then raise exception 'CR_CUIDADO_YA_REGISTRADO' using errcode='P0001'; end if;
 perform cuidared_interno.cuidados_acceso(p_cuenta_id,'administracion',p_ocurrencia_id,true);
 if anterior.fecha_programada>clock_timestamp() then raise exception 'CR_CUIDADO_AUN_NO_INICIA' using errcode='P0001'; end if;
 if jsonb_typeof(p_datos) is distinct from 'object' or p_datos-array['resultado','observacion','idempotencia']<>'{}'::jsonb
   or p_datos->>'resultado' not in ('realizada','omitida') then raise invalid_parameter_value; end if;
 update cuidared.cuidado_ocurrencia set estado=p_datos->>'resultado',observacion=cuidared_interno.v_texto(p_datos->'observacion',3,500),
   registrado_por=uid,registrado_en=clock_timestamp(),idempotencia=cuidared_interno.v_uuid(p_datos->'idempotencia',true)
   where cuidado_ocurrencia_id=p_ocurrencia_id;
 return cuidared_interno.cuidado_json(p_ocurrencia_id);
end;
$$;
create function cuidared_api.api_cuidado_revisar(p_cuenta_id bigint,p_ocurrencia_id uuid,p_datos jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 perform cuidared_interno.exigir(p_cuenta_id,'evidencias:validar');
 perform cuidared_interno.cuidados_acceso(p_cuenta_id,'administracion',p_ocurrencia_id,false);
 if p_datos-array['resultado','observacion']<>'{}'::jsonb or p_datos->>'resultado' not in ('validada','observada') then raise invalid_parameter_value; end if;
 update cuidared.cuidado_ocurrencia set revision=p_datos->>'resultado',observacion_revision=cuidared_interno.v_texto(p_datos->'observacion',3,500),
  revisado_por=auth.uid(),revisado_en=clock_timestamp()
  where cuidado_ocurrencia_id=p_ocurrencia_id and estado in ('realizada','omitida');
 if not found then raise exception 'CR_ESTADO_INVALIDO' using errcode='P0001'; end if;
 return cuidared_interno.cuidado_json(p_ocurrencia_id);
end;
$$;




create function cuidared_api.api_cuidados_pendientes(p_cuenta_id bigint) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare ctx jsonb:=cuidared_interno.exigir(p_cuenta_id,'adultos:ver'); uid uuid:=(ctx->>'usuario_id')::uuid;
  na int:=0; nn int:=0; nt int:=0; nd int:=0; nl int:=0;
begin
 if cuidared_interno.tiene_permiso(p_cuenta_id,uid,'alertas:ver') then
  select count(*) into na from cuidared_interno.alertas_visibles(p_cuenta_id,uid) a where a.estado in ('pendiente','en_proceso');
  select count(*) into nl from cuidared.notificacion n join cuidared.alerta_envejeciente a using(alerta_envejeciente_id)
    where n.cuenta_id=p_cuenta_id and n.usuario_id=uid and n.estado='no_leida'
      and cuidared_interno.alcanza_envejeciente(p_cuenta_id,a.envejeciente_id,uid);
 end if;
 if cuidared_interno.tiene_permiso(p_cuenta_id,uid,'necesidades:ver') then
  select count(*) into nn from cuidared.envejeciente_necesidad n join cuidared.envejeciente e using(envejeciente_id)
   where e.cuenta_id=p_cuenta_id and n.estado in ('pendiente','en_proceso')
    and cuidared_interno.alcanza_envejeciente(p_cuenta_id,n.envejeciente_id,uid)
    and (ctx->>'rol'<>'cuidador' or n.usuario_responsable_id=uid or n.usuario_responsable_id is null)
    and not exists(select from cuidared.plan_cuidado p where p.envejeciente_necesidad_id=n.envejeciente_necesidad_id);
 end if;
 if cuidared_interno.tiene_permiso(p_cuenta_id,uid,'agenda:ver') then
  select count(*) into nt from cuidared.tarea_agenda t join cuidared.envejeciente e using(envejeciente_id)
    join cuidared.cuidador c using(cuidador_id)
   where e.cuenta_id=p_cuenta_id and t.estado in ('pendiente','en_progreso')
    and t.fecha_programada<=(clock_timestamp() at time zone 'America/Santo_Domingo')::date
    and cuidared_interno.alcanza_envejeciente(p_cuenta_id,e.envejeciente_id,uid)
    and (ctx->>'rol'<>'cuidador' or c.usuario_id=uid);
  select count(*) into nd from cuidared.cuidado_ocurrencia o join cuidared.plan_cuidado p using(plan_cuidado_id)
    join cuidared.envejeciente_necesidad n using(envejeciente_necesidad_id)
   where p.cuenta_id=p_cuenta_id and o.estado='pendiente' and o.fecha_programada<=clock_timestamp()
    and cuidared_interno.alcanza_envejeciente(p_cuenta_id,p.envejeciente_id,uid)
    and (ctx->>'rol'<>'cuidador' or n.usuario_responsable_id=uid);
 end if;
 return jsonb_build_object('alertas_activas',na,'alertas_sin_leer',nl,'necesidades_pendientes',nn,
  'tareas_pendientes',nt,'administraciones_pendientes',nd,'total',greatest(na,nl)+nn+nt+nd);
end;
$$;

-- La política de Storage comprueba exactamente la reserva autorizada; no acepta rutas elegidas por el cliente.
create function cuidared_interno.cuidado_storage_acceso(nombre text,subir boolean) returns boolean
language plpgsql security definer set search_path='' as $$
declare a cuidared.adjunto_cuidado;
begin
 if auth.uid() is null then return false; end if;
 select * into a from cuidared.adjunto_cuidado where ruta=nombre;
 if not found then return false; end if;
 perform cuidared_interno.cuidados_acceso(a.cuenta_id,a.tipo,a.referencia_id,subir);
 return case when subir then a.registrado_por=auth.uid() and a.confirmado_en is null and a.creado_en>clock_timestamp()-interval '2 hours'
   else a.confirmado_en is not null end;
exception when insufficient_privilege or no_data_found or sqlstate 'P0001' then return false;
end;
$$;
create policy cuidado_archivo_subida on storage.objects for insert to authenticated
 with check(bucket_id='evidencias' and cuidared_interno.cuidado_storage_acceso(name,true));
create policy cuidado_archivo_lectura on storage.objects for select to authenticated
 using(bucket_id='evidencias' and cuidared_interno.cuidado_storage_acceso(name,false));

create function cuidared_api.api_cuidado_adjunto_preparar(p_cuenta_id bigint,p_tipo text,p_referencia_id uuid,p_datos jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare adulto uuid; id uuid:=gen_random_uuid(); ruta text; nombre text; mime text; bytes int;
begin
 adulto:=cuidared_interno.cuidados_acceso(p_cuenta_id,p_tipo,p_referencia_id,true);
 if jsonb_typeof(p_datos) is distinct from 'object' or p_datos-array['nombre_archivo','tipo_mime','tamano_bytes']<>'{}'::jsonb then raise invalid_parameter_value; end if;
 nombre:=cuidared_interno.v_texto(p_datos->'nombre_archivo',1,150);
 mime:=p_datos->>'tipo_mime'; bytes:=cuidared_interno.seg_entero_campo(p_datos->'tamano_bytes',1,5242880);
 if nombre ~ '[/\\]' or nombre ~ '[[:cntrl:]]' or mime is null or mime not in ('image/jpeg','image/png','image/webp') or bytes is null then
   raise exception 'CR_CUIDADO_ADJUNTO_INVALIDO' using errcode='P0001'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_cuenta_id||':'||p_tipo||':'||p_referencia_id,0));
 if (select count(*) from cuidared.adjunto_cuidado where cuenta_id=p_cuenta_id and tipo=p_tipo and referencia_id=p_referencia_id
   and (confirmado_en is not null or creado_en>clock_timestamp()-interval '2 hours'))>=5 then
   raise exception 'CR_CUIDADO_ADJUNTO_INVALIDO' using errcode='P0001'; end if;
 ruta:='cuenta/'||p_cuenta_id||'/cuidado/'||id||case mime when 'image/jpeg' then '.jpg' when 'image/png' then '.png' else '.webp' end;
 insert into cuidared.adjunto_cuidado(adjunto_id,cuenta_id,envejeciente_id,tipo,referencia_id,ruta,nombre_archivo,tipo_mime,tamano_bytes,registrado_por)
 values(id,p_cuenta_id,adulto,p_tipo,p_referencia_id,ruta,nombre,mime,bytes,auth.uid());
 return jsonb_build_object('adjunto_id',id,'ruta',ruta);
end;
$$;
create function cuidared_api.api_cuidado_adjunto_registrar(p_cuenta_id bigint,p_tipo text,p_referencia_id uuid,p_datos jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a cuidared.adjunto_cuidado;
begin
 perform cuidared_interno.cuidados_acceso(p_cuenta_id,p_tipo,p_referencia_id,true);
 if jsonb_typeof(p_datos) is distinct from 'object' or p_datos-array['adjunto_id','ruta','nombre_archivo','tipo_mime','tamano_bytes','observacion']<>'{}'::jsonb then raise invalid_parameter_value; end if;
 select * into a from cuidared.adjunto_cuidado where adjunto_id=cuidared_interno.v_uuid(p_datos->'adjunto_id',true)
  and cuenta_id=p_cuenta_id and tipo=p_tipo and referencia_id=p_referencia_id and registrado_por=auth.uid() for update;
 if not found then raise no_data_found; end if;
 if a.ruta is distinct from p_datos->>'ruta' or a.nombre_archivo is distinct from p_datos->>'nombre_archivo'
  or a.tipo_mime is distinct from p_datos->>'tipo_mime' or a.tamano_bytes is distinct from (p_datos->>'tamano_bytes')::int
  or (a.confirmado_en is null and a.creado_en<clock_timestamp()-interval '2 hours')
  or not exists(select from storage.objects o where o.bucket_id='evidencias' and o.name=a.ruta
    and (o.metadata->>'size')::bigint=a.tamano_bytes and o.metadata->>'mimetype'=a.tipo_mime) then
   raise exception 'CR_CUIDADO_ADJUNTO_INVALIDO' using errcode='P0001'; end if;
 update cuidared.adjunto_cuidado set confirmado_en=coalesce(confirmado_en,clock_timestamp()),
   observacion=cuidared_interno.v_texto(p_datos->'observacion',1,300,false) where adjunto_id=a.adjunto_id;
 return jsonb_build_object('adjunto_id',a.adjunto_id,'nombre_archivo',a.nombre_archivo,'tipo_mime',a.tipo_mime,'tamano_bytes',a.tamano_bytes);
end;
$$;
create function cuidared_api.api_cuidado_adjuntos(p_cuenta_id bigint,p_tipo text,p_referencia_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare resultado jsonb;
begin
 perform cuidared_interno.cuidados_acceso(p_cuenta_id,p_tipo,p_referencia_id,false);
 select coalesce(jsonb_agg(jsonb_build_object('adjunto_id',a.adjunto_id,'ruta',a.ruta,'nombre_archivo',a.nombre_archivo,
   'tipo_mime',a.tipo_mime,'tamano_bytes',a.tamano_bytes,'observacion',a.observacion,'creado_en',a.confirmado_en) order by a.confirmado_en,a.adjunto_id),'[]')
 into resultado from cuidared.adjunto_cuidado a where a.cuenta_id=p_cuenta_id and a.tipo=p_tipo and a.referencia_id=p_referencia_id and a.confirmado_en is not null;
 return resultado;
end;
$$;

-- Cerrar la necesidad cancela solo futuras administraciones pendientes; conserva las constancias ya registradas.
create function cuidared_interno.cuidado_necesidad_cierre() returns trigger language plpgsql set search_path='' as $$
begin
 if new.estado in ('resuelta','cancelada') and old.estado is distinct from new.estado then
  update cuidared.cuidado_ocurrencia o set estado='cancelada' from cuidared.plan_cuidado p
   where o.plan_cuidado_id=p.plan_cuidado_id and p.envejeciente_necesidad_id=new.envejeciente_necesidad_id and o.estado='pendiente';
 end if;
 return null;
end;
$$;
create trigger cuidado_necesidad_cierre after update of estado on cuidared.envejeciente_necesidad
 for each row execute function cuidared_interno.cuidado_necesidad_cierre();

create function cuidared_interno.cuidados_mantener_horizonte() returns integer
language plpgsql security definer set search_path='' as $$
declare p record; total int:=0;
begin
 if not pg_try_advisory_xact_lock(hashtextextended('cuidared-cuidados-horizonte',0)) then return 0; end if;
 for p in select pc.plan_cuidado_id from cuidared.plan_cuidado pc join cuidared.envejeciente_necesidad n using(envejeciente_necesidad_id)
   join cuidared.envejeciente a on a.envejeciente_id=pc.envejeciente_id
   where n.estado in ('pendiente','en_proceso') and a.estado='activo' and a.consentimiento_retirado_en is null
     and cuidared_interno.acceso_operativo(pc.cuenta_id) loop
  total:=total+cuidared_interno.cuidados_generar(p.plan_cuidado_id);
 end loop;
 return total;
end;
$$;


CREATE OR REPLACE FUNCTION cuidared_interno.alerta_json(p_alerta cuidared.alerta_envejeciente, p_adulto cuidared.envejeciente, p_tipo cuidared.tipo_alerta, p_prioridad cuidared.prioridad)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'alerta_envejeciente_id', p_alerta.alerta_envejeciente_id,
    'envejeciente_id', p_adulto.envejeciente_id, 'nombres', p_adulto.nombres, 'apellidos', p_adulto.apellidos,
    'tipo', jsonb_build_object('codigo', p_tipo.codigo, 'nombre', p_tipo.nombre),
    'prioridad', jsonb_build_object('nombre', p_prioridad.nombre, 'orden', p_prioridad.orden),
    'descripcion', case when p_alerta.fuente_necesidad_id is not null and
      cuidared_interno.tiene_permiso(p_adulto.cuenta_id,auth.uid(),'necesidades:ver')
      then coalesce((select concat_ws(' ',concat_ws(' ',p_adulto.nombres,p_adulto.apellidos),'necesita',
        coalesce(pc.medicamento_nombre,n.nombre)||'.',en.descripcion)
        from cuidared.envejeciente_necesidad en join cuidared.necesidad n using(necesidad_id)
        left join cuidared.plan_cuidado pc using(envejeciente_necesidad_id)
        where en.envejeciente_necesidad_id=p_alerta.fuente_necesidad_id),p_alerta.descripcion)
      else p_alerta.descripcion end,
    'contexto_necesidad',case when cuidared_interno.tiene_permiso(p_adulto.cuenta_id,auth.uid(),'necesidades:ver') then
      (select jsonb_build_object('necesidad_id',en.envejeciente_necesidad_id,'nombre',coalesce(pc.medicamento_nombre,n.nombre),
        'descripcion',en.descripcion,'cantidad',en.cantidad,'unidad_medida',en.unidad_medida)
       from cuidared.envejeciente_necesidad en join cuidared.necesidad n using(necesidad_id)
       left join cuidared.plan_cuidado pc using(envejeciente_necesidad_id)
       where en.envejeciente_necesidad_id=p_alerta.fuente_necesidad_id) end, 'origen', p_alerta.origen, 'estado', p_alerta.estado,
    'fecha_alerta', p_alerta.fecha_alerta, 'fecha_atencion', p_alerta.fecha_atencion,
    'atendida_por', (
      select nullif(concat_ws(' ',u.nombres,u.apellidos),'')
      from cuidared.usuario u where u.usuario_id = p_alerta.usuario_atendio_id
        and exists (select from cuidared.membresia m
          where m.cuenta_id = p_adulto.cuenta_id and m.usuario_id = u.usuario_id)
    ),
    'cierre_automatico', p_alerta.cierre_automatico,
    'accion_tomada', p_alerta.accion_tomada,
    'es_prioritaria', cuidared_interno.alerta_es_prioritaria(p_tipo.codigo)
      and num_nonnulls(p_alerta.fuente_riesgo_id, p_alerta.fuente_necesidad_id,
        p_alerta.fuente_visita_id, p_alerta.fuente_perfil_id) = 1,
    'fuente', case
      when p_alerta.fuente_riesgo_id is not null then jsonb_build_object('tipo', 'riesgo', 'referencia_id', p_alerta.fuente_riesgo_id::text)
      when p_alerta.fuente_necesidad_id is not null then jsonb_build_object('tipo', 'necesidad', 'referencia_id', p_alerta.fuente_necesidad_id)
      when p_alerta.fuente_visita_id is not null then jsonb_build_object('tipo', 'visita', 'referencia_id', p_alerta.fuente_visita_id)
      when p_alerta.fuente_perfil_id is not null then jsonb_build_object('tipo', 'perfil', 'referencia_id', p_alerta.fuente_perfil_id)
    end
  )
$function$
;
CREATE OR REPLACE FUNCTION cuidared_interno.trg_alerta_avisar()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_cuenta bigint;
  v_tipo text;
begin
  if new.sin_fuente_historica then return null; end if;
  select e.cuenta_id into v_cuenta from cuidared.envejeciente e
    where e.envejeciente_id = new.envejeciente_id and e.estado = 'activo'
      and e.consentimiento_retirado_en is null;
  if not found then return null; end if;
  select codigo into v_tipo from cuidared.tipo_alerta where tipo_alerta_id = new.tipo_alerta_id;
  if not cuidared_interno.acceso_operativo(v_cuenta)
    or (cuidared_interno.alerta_es_prioritaria(v_tipo) and cuidared_interno.alerta_parametro(v_cuenta,'notificar_casos_prioritarios') = 'false') then
    return null;
  end if;
  insert into cuidared.notificacion (usuario_id,cuenta_id,alerta_envejeciente_id,mensaje)
  select distinct m.usuario_id,v_cuenta,new.alerta_envejeciente_id,
    case when v_tipo = 'ausencia_visitas' then 'Hay una alerta de seguimiento por revisar.'
         else 'Hay una alerta de caso prioritario por revisar.' end
  from cuidared.membresia m
  join cuidared_interno.membresia_activa(v_cuenta,m.usuario_id) vigente on vigente.membresia_id = m.membresia_id
  where m.cuenta_id = v_cuenta
    and (vigente.rol in ('coordinador','cuidador') or (vigente.tipo = 'organizacion' and vigente.rol = 'administrador'))
    and cuidared_interno.tiene_permiso(v_cuenta,m.usuario_id,'alertas:ver')
    and cuidared_interno.alcanza_envejeciente(v_cuenta,new.envejeciente_id,m.usuario_id);
  return null;
end;
$function$
;

-- Amplía el catálogo por códigos, sin inventar identificadores ni medicamentos concretos.
insert into cuidared.necesidad(nombre,tipo_necesidad_id,descripcion,activo)
 select x.nombre,t.tipo_necesidad_id,x.descripcion,true
 from (values
  ('medicamentos','Adquisición de medicamento','Conseguir el medicamento indicado por el profesional.'),
  ('medicamentos','Administración de medicamento','Organizar y dejar constancia de las administraciones indicadas.'),
  ('medicamentos','Reposición de medicamento','Gestionar la continuidad del medicamento indicado.'),
  ('alimentacion','Compra de alimentos','Apoyo para obtener alimentos.'),
  ('alimentacion','Preparación de alimentos','Apoyo para preparar las comidas.'),
  ('alimentacion','Apoyo durante la alimentación','Acompañamiento durante las comidas.'),
  ('transporte','Traslado a consulta','Coordinar el traslado a una consulta programada.'),
  ('transporte','Retiro de medicamentos','Transporte para retirar medicamentos.'),
  ('transporte','Traslado a estudio o terapia','Coordinar transporte a un estudio o terapia.'),
  ('compania','Acompañamiento en el hogar','Organizar acompañamiento presencial.'),
  ('compania','Acompañamiento a consulta','Acompañar a la persona a una consulta.'),
  ('compania','Actividad de integración','Organizar una actividad social o comunitaria.'),
  ('otros_apoyos','Apoyo de higiene personal','Apoyo para el cuidado e higiene personal.'),
  ('otros_apoyos','Ayuda técnica de movilidad','Gestionar una ayuda técnica indicada.'),
  ('otros_apoyos','Gestión de documentos o servicios','Apoyar la gestión de un documento o servicio.'),
  ('otros_apoyos','Apoyo en el hogar','Ayudar en una actividad necesaria del hogar.')
 ) x(codigo,nombre,descripcion)
 join cuidared.tipo_necesidad t on t.codigo=x.codigo
 where not exists(select from cuidared.necesidad n where n.tipo_necesidad_id=t.tipo_necesidad_id and lower(n.nombre)=lower(x.nombre));

-- El Familiar autorizado puede registrar necesidades de sus adultos; no se le concede ejecución de cuidados ni visitas operativas.
insert into cuidared.rol_permiso(rol_id,tipo_cuenta_id,accion)
 select r.rol_id,t.tipo_cuenta_id,'necesidades:registrar' from cuidared.rol r cross join cuidared.tipo_cuenta t
 where r.codigo='familiar' and t.codigo in ('familia','organizacion') on conflict do nothing;

-- Vinculación autorizada mientras la invitación está pendiente; se activa junto a la aceptación del familiar.
create table cuidared.invitacion_familiar_adulto (
 membresia_id bigint not null references cuidared.membresia on delete cascade,
 envejeciente_id uuid not null references cuidared.envejeciente,
 autorizado_por uuid references cuidared.usuario on delete set null,
 autorizado_en timestamptz not null default clock_timestamp(),
 primary key(membresia_id,envejeciente_id)
);
alter table cuidared.invitacion_familiar_adulto enable row level security;
revoke all on cuidared.invitacion_familiar_adulto from public,anon,authenticated;
create function cuidared_api.api_agregar_miembro_con_adultos(p_cuenta_id bigint,p_correo text,p_cedula text,p_rol text,p_adultos uuid[]) returns jsonb
language plpgsql security definer set search_path='' as $$
declare uid uuid:=(cuidared_interno.exigir(p_cuenta_id,'usuarios:gestionar')->>'usuario_id')::uuid; miembro jsonb; adulto uuid;
begin
 if p_rol<>'familiar' or p_adultos is null or cardinality(p_adultos) not between 1 and 50 or array_position(p_adultos,null) is not null then raise invalid_parameter_value; end if;
 perform cuidared_interno.exigir(p_cuenta_id,'familiares:autorizar');
 foreach adulto in array p_adultos loop
   perform cuidared_interno.exigir_envejeciente(p_cuenta_id,'familiares:autorizar',adulto);
   if not exists(select from cuidared.envejeciente e where e.envejeciente_id=adulto and e.cuenta_id=p_cuenta_id and e.estado='activo' and e.consentimiento_retirado_en is null) then raise no_data_found; end if;
 end loop;
 miembro:=cuidared_api.api_agregar_miembro(p_cuenta_id,p_correo,p_cedula,p_rol);
 insert into cuidared.invitacion_familiar_adulto(membresia_id,envejeciente_id,autorizado_por)
   select (miembro->>'membresia_id')::bigint,u,uid from unnest(p_adultos) u on conflict do nothing;
 return miembro;
end;
$$;
create function cuidared_interno.invitacion_familiar_aceptada() returns trigger language plpgsql security definer set search_path='' as $$
declare autorizacion record; tipo smallint;
begin
 if new.estado<>'activa' or old.estado='activa' or not exists(select from cuidared.rol r where r.rol_id=new.rol_id and r.codigo='familiar') then return null; end if;
 select tipo_vinculo_id into tipo from cuidared.tipo_vinculo where codigo='familiar_responsable';
 for autorizacion in select * from cuidared.invitacion_familiar_adulto where membresia_id=new.membresia_id loop
   if not cuidared_interno.tiene_permiso(new.cuenta_id,autorizacion.autorizado_por,'familiares:autorizar')
     or not exists(select from cuidared.envejeciente e where e.envejeciente_id=autorizacion.envejeciente_id
        and e.cuenta_id=new.cuenta_id and e.estado='activo' and e.consentimiento_retirado_en is null) then
     raise exception 'CR_FAMILIAR_AUTORIZACION_PENDIENTE' using errcode='P0001'; end if;
   insert into cuidared.vinculo(envejeciente_id,usuario_id,tipo_vinculo_id,autorizado_por_usuario_id,fecha_autorizacion)
    values(autorizacion.envejeciente_id,new.usuario_id,tipo,autorizacion.autorizado_por,autorizacion.autorizado_en)
    on conflict(envejeciente_id,usuario_id) where fecha_revocacion is null do nothing;
 end loop;
 return null;
end;
$$;
create trigger invitacion_familiar_aceptada after update of estado on cuidared.membresia
 for each row execute function cuidared_interno.invitacion_familiar_aceptada();

-- Auditoría sin diagnósticos ni observaciones en su carga: solo referencias, actor y operación.
create trigger plan_cuidado_auditoria after insert or update or delete on cuidared.plan_cuidado
 for each row execute function cuidared_interno.trg_auditoria_referencia('plan_cuidado_id','envejeciente_id');
create trigger cuidado_ocurrencia_auditoria after insert or update or delete on cuidared.cuidado_ocurrencia
 for each row execute function cuidared_interno.trg_auditoria_referencia('cuidado_ocurrencia_id','plan_cuidado_id');
create trigger adjunto_cuidado_auditoria after insert or update or delete on cuidared.adjunto_cuidado
 for each row execute function cuidared_interno.trg_auditoria_referencia('adjunto_id','envejeciente_id');

-- Funciones privadas sin EXECUTE público implícito. Únicamente la política recibe su comprobador limitado.
do $seguridad$
declare f record;
begin
 for f in select p.oid::regprocedure firma from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='cuidared_interno' and (p.proname like 'cuidados_%' or p.proname like 'cuidado_%'
   or p.proname in ('necesidad_crear_base_019','necesidad_json_base_019','invitacion_familiar_aceptada')) loop
  execute format('revoke all on function %s from public,anon,authenticated',f.firma);
 end loop;
 for f in select p.oid::regprocedure firma from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='cuidared_api' and (p.proname like 'api_cuidados_%' or p.proname like 'api_cuidado_%' or p.proname='api_agregar_miembro_con_adultos') loop
  execute format('revoke all on function %s from public,anon',f.firma);
  execute format('grant execute on function %s to authenticated',f.firma);
 end loop;
end;
$seguridad$;
grant execute on function cuidared_interno.cuidado_storage_acceso(text,boolean) to authenticated;
grant execute on function cuidared_interno.cuidados_mantener_horizonte() to service_role;

CREATE OR REPLACE FUNCTION cuidared_api.api_auditoria_filtrada_cuenta(p_cuenta_id bigint,p_limite integer,p_desplazamiento bigint,p_desc boolean,p_filtros jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_items jsonb;
  v_total bigint;
begin
  perform cuidared_interno.exigir(p_cuenta_id, 'auditoria:ver');
  if jsonb_typeof(p_filtros) is distinct from 'object' or p_filtros-array['desde','hasta','accion','entidad','actor']<>'{}'::jsonb
    or (p_filtros?'actor' and length(p_filtros->>'actor') not between 2 and 80)
    or (p_filtros?'accion' and p_filtros->>'accion' not in ('alta','actualizacion','baja','exportacion')) then raise invalid_parameter_value; end if;
  if p_limite is null or p_limite not between 1 and 100
     or p_desplazamiento is null or p_desplazamiento < 0 or p_desc is null then
    raise invalid_parameter_value;
  end if;

  with eventos as materialized (
    select a.auditoria_id,a.registro_id,a.tabla, a.operacion, a.fecha, a.usuario_id,
           coalesce(a.datos_nuevos, a.datos_anteriores) as fila
    from cuidared.auditoria a
    where a.tabla in ('cuenta', 'configuracion_cuenta', 'membresia', 'envejeciente',
      'contacto_emergencia', 'vinculo', 'indicacion_medica', 'envejeciente_riesgo',
      'envejeciente_necesidad', 'alerta_envejeciente',
      'evaluacion_riesgo', 'visita', 'detalle_visita', 'registro_visita',
      'tarea_agenda', 'evidencia', 'evidencia_visita', 'evidencia_indicacion', 'solicitud_visita',
      'exportacion_reporte', 'informe_medico', 'plan_cuidado', 'cuidado_ocurrencia', 'adjunto_cuidado')
  ), propios as (
    select e.auditoria_id,e.registro_id,e.tabla, e.operacion, e.fecha, e.usuario_id
    from eventos e
    where case
      when e.tabla in ('cuenta','configuracion_cuenta','membresia','envejeciente','visita','solicitud_visita',
                       'exportacion_reporte','informe_medico')
        then (e.fila ->> 'cuenta_id') = p_cuenta_id::text
      when e.tabla in ('detalle_visita','registro_visita','evidencia_visita')
        then exists (select 1 from cuidared.visita v where v.visita_id::text = e.fila ->> 'visita_id'
                     and v.cuenta_id = p_cuenta_id)
      when e.tabla = 'cuidado_ocurrencia'
        then exists(select from cuidared.plan_cuidado pc where pc.plan_cuidado_id::text=e.fila->>'plan_cuidado_id' and pc.cuenta_id=p_cuenta_id)
      when e.tabla = 'evidencia'
        then exists (select 1 from cuidared.tarea_agenda t
                     join cuidared.envejeciente a on a.envejeciente_id = t.envejeciente_id
                     where t.tarea_agenda_id::text = e.fila ->> 'tarea_agenda_id' and a.cuenta_id = p_cuenta_id)
      when e.tabla = 'evidencia_indicacion'
        then exists (select 1 from cuidared.indicacion_medica i
                     join cuidared.envejeciente a using (envejeciente_id)
                     where i.indicacion_medica_id::text = e.fila ->> 'indicacion_medica_id' and a.cuenta_id = p_cuenta_id)
      else exists (select 1 from cuidared.envejeciente a where a.envejeciente_id::text = e.fila ->> 'envejeciente_id'
                   and a.cuenta_id = p_cuenta_id)
    end
  ), filtrados as (
    select p.* from propios p left join cuidared.usuario actor on actor.usuario_id=p.usuario_id
    where (not p_filtros?'desde' or p.fecha>=((p_filtros->>'desde')::date::timestamp at time zone 'America/Santo_Domingo'))
      and (not p_filtros?'hasta' or p.fecha<(((p_filtros->>'hasta')::date+1)::timestamp at time zone 'America/Santo_Domingo'))
      and (not p_filtros?'entidad' or p.tabla=p_filtros->>'entidad')
      and (not p_filtros?'accion' or (case when p.tabla in ('exportacion_reporte','informe_medico') then 'exportacion' when p.operacion='I' then 'alta' when p.operacion='U' then 'actualizacion' else 'baja' end)=p_filtros->>'accion')
      and (not p_filtros?'actor' or strpos(lower(concat_ws(' ',actor.nombres,actor.apellidos)),lower(p_filtros->>'actor'))>0)
  ), pagina as (
    select p.*, row_number() over (order by case when p_desc then fecha end desc,
      case when not p_desc then fecha end, auditoria_id desc) as posicion
    from filtrados p
    order by posicion limit p_limite offset p_desplazamiento
  )
  select (select count(*) from filtrados),
    coalesce(jsonb_agg(jsonb_build_object(
      'auditoria_id', p.auditoria_id::text,'referencia',p.registro_id,
      'actor', nullif(concat_ws(' ', u.nombres, u.apellidos), ''),
      'accion', case when p.tabla in ('exportacion_reporte', 'informe_medico') then 'exportacion'
        when p.operacion = 'I' then 'alta' when p.operacion = 'U' then 'actualizacion' else 'baja' end,
      'entidad', p.tabla, 'fecha', p.fecha, 'resultado', 'confirmado'
    ) order by p.posicion), '[]'::jsonb)
  into v_total, v_items
  from pagina p left join cuidared.usuario u on u.usuario_id = p.usuario_id;

  return jsonb_build_object('items', v_items, 'total', v_total);
end;
$function$
;
revoke all on function cuidared_api.api_auditoria_filtrada_cuenta(bigint,integer,bigint,boolean,jsonb) from public,anon;
grant execute on function cuidared_api.api_auditoria_filtrada_cuenta(bigint,integer,bigint,boolean,jsonb) to authenticated;


-- Prevalidación del adulto vinculado ANTES de crear o enviar una identidad Auth.
create function cuidared_api.api_preparar_invitacion_con_adultos(p_cuenta_id bigint,p_correo text,p_cedula text,p_rol text,p_adultos uuid[]) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare adulto uuid; resultado jsonb;
begin
 resultado:=cuidared_api.api_preparar_invitacion(p_cuenta_id,p_correo,p_cedula,p_rol);
 perform cuidared_interno.exigir(p_cuenta_id,'familiares:autorizar');
 if p_rol<>'familiar' or p_adultos is null or cardinality(p_adultos) not between 1 and 50 or array_position(p_adultos,null) is not null then raise invalid_parameter_value; end if;
 foreach adulto in array p_adultos loop
  perform cuidared_interno.exigir_envejeciente(p_cuenta_id,'familiares:autorizar',adulto);
  if not exists(select from cuidared.envejeciente e where e.envejeciente_id=adulto and e.cuenta_id=p_cuenta_id and e.estado='activo' and e.consentimiento_retirado_en is null) then raise no_data_found; end if;
 end loop;
 return resultado;
end;
$$;
revoke all on function cuidared_api.api_preparar_invitacion_con_adultos(bigint,text,text,text,uuid[]) from public,anon;
grant execute on function cuidared_api.api_preparar_invitacion_con_adultos(bigint,text,text,text,uuid[]) to authenticated;

create function cuidared_api.api_cuidados_tipos_necesidad(p_cuenta_id bigint) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare resultado jsonb;
begin
 perform cuidared_interno.exigir(p_cuenta_id,'necesidades:ver');
 select coalesce(jsonb_agg(jsonb_build_object('tipo_necesidad_id',t.tipo_necesidad_id,'nombre',t.nombre,'codigo',t.codigo,
  'medicamento',t.codigo='medicamentos') order by t.tipo_necesidad_id),'[]') into resultado from cuidared.tipo_necesidad t;
 return resultado;
end;
$$;
revoke all on function cuidared_api.api_cuidados_tipos_necesidad(bigint) from public,anon;
grant execute on function cuidared_api.api_cuidados_tipos_necesidad(bigint) to authenticated;

create function cuidared_interno.cuidado_responsable_vigente() returns trigger language plpgsql set search_path='' as $$
declare p cuidared.plan_cuidado;
begin
 if new.usuario_responsable_id is distinct from old.usuario_responsable_id and new.estado in ('pendiente','en_proceso') then
  select * into p from cuidared.plan_cuidado where envejeciente_necesidad_id=new.envejeciente_necesidad_id;
  if found and not cuidared_interno.cuidados_cuidador_asignado(p.cuenta_id,p.envejeciente_id,new.usuario_responsable_id) then
   raise exception 'CR_CUIDADO_SIN_ASIGNACION' using errcode='P0001'; end if;
 end if;
 return new;
end;
$$;
create trigger cuidado_responsable_vigente before update of usuario_responsable_id on cuidared.envejeciente_necesidad
 for each row execute function cuidared_interno.cuidado_responsable_vigente();
revoke all on function cuidared_interno.cuidado_responsable_vigente() from public,anon,authenticated;

-- Horizonte móvil; no se fabrican millones de filas para una recurrencia sin fin.
create extension if not exists pg_cron;
do $cron$
begin
 if exists(select from pg_namespace where nspname='cron') then
  perform cron.schedule('cuidared-cuidados-horizonte','*/10 * * * *','select cuidared_interno.cuidados_mantener_horizonte()');
 end if;
end;
$cron$;

-- Las solicitudes del familiar pasan por el mismo circuito de revisión y correo que las públicas.
alter table cuidared.solicitud_visita
 add column familiar_usuario_id uuid references cuidared.usuario(usuario_id),
 add column adulto_solicitado_id uuid references cuidared.envejeciente(envejeciente_id),
 add column familiar_huella bytea;
create index ix_solicitud_visita_familiar on cuidared.solicitud_visita(familiar_usuario_id,cuenta_id) where familiar_usuario_id is not null;
create function cuidared_api.api_familiar_solicitar_visita(p_cuenta_id bigint,p_envejeciente_id uuid,p_datos jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare ctx jsonb; u cuidared.usuario; a cuidared.envejeciente; resultado jsonb; previa cuidared.solicitud_visita; huella bytea;
begin
 ctx:=cuidared_interno.exigir(p_cuenta_id,'visitas:ver');
 if ctx->>'rol'<>'familiar' or ctx->>'tipo'<>'organizacion' then raise insufficient_privilege; end if;
 perform cuidared_interno.necesidad_adulto_activo(p_cuenta_id,p_envejeciente_id,auth.uid());
 if p_datos is null or jsonb_typeof(p_datos)<>'object' or p_datos-array['fecha_propuesta','hora_propuesta','hora_fin_propuesta','motivo','telefono','correo','cantidad_visitantes','codigo_hash','referencia_codigo']<>'{}'::jsonb then raise invalid_parameter_value; end if;
 if (((p_datos->>'fecha_propuesta')::date + cuidared_interno.v_hora(p_datos->'hora_propuesta')) at time zone 'America/Santo_Domingo')<=clock_timestamp() then raise invalid_parameter_value; end if;
 select * into u from cuidared.usuario where usuario_id=auth.uid();
 select * into a from cuidared.envejeciente where envejeciente_id=p_envejeciente_id;
 perform cuidared_interno.v_uuid(p_datos->'referencia_codigo',true);
 huella:=sha256(convert_to((p_datos-'codigo_hash')::text,'UTF8'));
 perform pg_advisory_xact_lock(hashtextextended('visita-familiar:'||(p_datos->>'referencia_codigo'),0));
 select * into previa from cuidared.solicitud_visita where referencia_codigo=(p_datos->>'referencia_codigo')::uuid;
 if found and (previa.familiar_usuario_id is distinct from auth.uid() or previa.adulto_solicitado_id is distinct from p_envejeciente_id or previa.familiar_huella is distinct from huella) then raise invalid_parameter_value; end if;
 resultado:=cuidared_api.api_publico_crear_solicitud(p_datos || jsonb_build_object(
   'cuenta_id',p_cuenta_id,'nombres',u.nombres,'apellidos',u.apellidos,'cedula',u.cedula,
   'tipo_visita','personal','persona_a_visitar',concat_ws(' ',a.nombres,a.apellidos)));
 update cuidared.solicitud_visita set familiar_usuario_id=auth.uid(),adulto_solicitado_id=p_envejeciente_id,familiar_huella=huella
 where referencia_codigo=(p_datos->>'referencia_codigo')::uuid and familiar_usuario_id is null;
 return resultado;
end;
$$;
create function cuidared_interno.solicitud_familiar_destino() returns trigger language plpgsql set search_path='' as $$
begin
 if old.familiar_usuario_id is not null and (new.familiar_usuario_id is distinct from old.familiar_usuario_id
    or new.adulto_solicitado_id is distinct from old.adulto_solicitado_id
    or (new.envejeciente_id is not null and new.envejeciente_id is distinct from old.adulto_solicitado_id)) then
   raise invalid_parameter_value;
 end if;
 return new;
end;
$$;
create trigger trg_solicitud_familiar_destino before update on cuidared.solicitud_visita for each row execute function cuidared_interno.solicitud_familiar_destino();
revoke all on function cuidared_api.api_familiar_solicitar_visita(bigint,uuid,jsonb) from public,anon;
grant execute on function cuidared_api.api_familiar_solicitar_visita(bigint,uuid,jsonb) to authenticated;
revoke all on function cuidared_interno.solicitud_familiar_destino() from public,anon,authenticated;


do $$
begin
 execute replace(pg_get_functiondef('cuidared_interno.solicitud_json(uuid)'::regprocedure),'FUNCTION cuidared_interno.solicitud_json(', 'FUNCTION cuidared_interno.solicitud_json_base_019(');
end;
$$;
create or replace function cuidared_interno.solicitud_json(p_solicitud_id uuid) returns jsonb
language sql stable set search_path='' as $$
 select cuidared_interno.solicitud_json_base_019(p_solicitud_id)||jsonb_build_object('familiar_autenticado',s.familiar_usuario_id is not null,
   'adulto_solicitado',(select jsonb_build_object('envejeciente_id',e.envejeciente_id,'nombres',e.nombres,'apellidos',e.apellidos)
      from cuidared.envejeciente e where e.envejeciente_id=s.adulto_solicitado_id))
 from cuidared.solicitud_visita s where s.solicitud_visita_id=p_solicitud_id;
$$;
revoke all on function cuidared_interno.solicitud_json_base_019(uuid),cuidared_interno.solicitud_json(uuid) from public,anon,authenticated;


-- Compatibilidad de clientes existentes: la consulta sin filtros también incluye el seguimiento nuevo.
create or replace function cuidared_api.api_auditoria_cuenta(p_cuenta_id bigint,p_limite integer,p_desplazamiento bigint,p_desc boolean) returns jsonb
language sql stable security definer set search_path='' as $$
 select cuidared_api.api_auditoria_filtrada_cuenta(p_cuenta_id,p_limite,p_desplazamiento,p_desc,'{}'::jsonb);
$$;
revoke all on function cuidared_api.api_auditoria_cuenta(bigint,integer,bigint,boolean) from public,anon;
grant execute on function cuidared_api.api_auditoria_cuenta(bigint,integer,bigint,boolean) to authenticated;

notify pgrst,'reload schema';
commit;
