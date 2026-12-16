-- CUIDARED-021 · Alta asistida auditada y reglas de pruebas gratuitas.
-- Autorización funcional: 04/12/2026. No cambia las cuentas ni las membresías existentes.
begin;

-- Visitas es un módulo de Organización. El mantenimiento usa el mismo alcance que el motor de alertas vigente.
create or replace function cuidared_interno.bo_alertas_seguimiento() returns integer
language plpgsql set search_path = '' as $$
declare
  v_adulto uuid;
  v_hoy date := cuidared_interno.hoy();
  v_total integer := 0;
begin
  perform pg_advisory_xact_lock(hashtextextended('cuidared.bo.alertas_seguimiento',0));
  for v_adulto in
    select e.envejeciente_id from cuidared.envejeciente e
    join cuidared.cuenta c using(cuenta_id) join cuidared.tipo_cuenta t using(tipo_cuenta_id)
    where t.codigo='organizacion' and e.estado='activo' and e.consentimiento_retirado_en is null
      and cuidared_interno.acceso_operativo(c.cuenta_id)
    order by e.envejeciente_id
  loop
    v_total := v_total+cuidared_interno.alertas_reconciliar_adulto(v_adulto,v_hoy,'ausencia_visitas');
  end loop;
  return v_total;
end $$;

create table cuidared.bo_alta_cuenta (
  actor_id uuid not null references auth.users(id),
  idempotencia uuid not null,
  huella text not null check (length(huella) = 64),
  cuenta_id bigint not null references cuidared.cuenta(cuenta_id),
  creado_en timestamptz not null default now(),
  primary key (actor_id,idempotencia)
);
alter table cuidared.bo_alta_cuenta enable row level security;
revoke all on cuidared.bo_alta_cuenta from public,anon,authenticated,service_role;

create function cuidared_api.api_bo_prueba_reglas(p_actor uuid,p_sesion uuid,p_aal text,p_cuenta bigint default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_rol text := cuidared_interno.bo_rol(p_actor,p_sesion);
  v_max integer := cuidared_interno.bo_parametro('prueba_max_extensiones');
  v_dias integer := cuidared_interno.bo_parametro('prueba_max_dias_extension');
  v_reglas jsonb;
  v_c cuidared.cuenta%rowtype;
  v_extensiones integer;
  v_bloqueo text;
begin
  if v_rol is null or (v_rol='super_admin' and p_aal is distinct from 'aal2') then raise insufficient_privilege; end if;
  v_reglas := jsonb_build_object(
    'duracion_dias',cuidared_interno.bo_parametro('prueba_duracion_dias'),
    'max_extensiones',v_max,'max_dias_extension',v_dias,
    'dias_reactivacion',cuidared_interno.bo_parametro('prueba_dias_reactivacion'),
    'dias_permitidos',coalesce((select jsonb_agg(d order by d) from unnest(array[7,14,30]) d where d<=v_dias),'[]'::jsonb));
  if p_cuenta is not null then
    select * into strict v_c from cuidared.cuenta where cuenta_id=p_cuenta;
    select count(*) into v_extensiones from cuidared.extension_prueba where cuenta_id=p_cuenta;
    v_bloqueo := case
      when v_extensiones>=v_max then 'Tope alcanzado'
      when v_dias<7 then 'Las extensiones están deshabilitadas'
      when v_c.estado<>'activa' or v_c.fecha_fin_prueba is null then 'Esta cuenta no tiene una prueba extensible'
      when v_c.fecha_fin_prueba<now()-make_interval(days=>cuidared_interno.bo_parametro('prueba_dias_reactivacion')) then 'Plazo de reactivación vencido'
      when v_c.plan_id is not null or v_c.suscripcion_estado not in ('prueba','vencida') then 'Esta cuenta no tiene una prueba extensible'
      when exists(select 1 from cuidared.cuenta c where c.cuenta_id<>p_cuenta and c.usuario_titular_id=v_c.usuario_titular_id
        and c.suscripcion_estado='prueba' and c.fecha_fin_prueba>now()) then 'El titular ya tiene otra prueba vigente'
    end;
    v_reglas := v_reglas || jsonb_build_object('extensiones_aplicadas',v_extensiones,'motivo_bloqueo',v_bloqueo);
  end if;
  return v_reglas;
end $$;

create function cuidared_interno.bo_validar_alta(p_actor uuid,p_sesion uuid,p_aal text,p_datos jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_t jsonb := p_datos->'titular';
  v_uid uuid;
  v_cedula text;
  v_estado text;
  v_confirmado boolean;
  v_invitado boolean;
  v_bloqueado boolean;
  v_idempotencia uuid;
  v_huella text;
  v_previa cuidared.bo_alta_cuenta%rowtype;
begin
  if cuidared_interno.bo_rol(p_actor,p_sesion) is distinct from 'super_admin' or p_aal is distinct from 'aal2' then raise insufficient_privilege; end if;
  if jsonb_typeof(p_datos) is distinct from 'object'
    or p_datos-array['nombre','categoria_cuenta_id','municipio_cod','direccion','telefono','correo','titular','idempotencia']<>'{}'::jsonb
    or jsonb_typeof(v_t) is distinct from 'object' or v_t-array['correo','cedula','nombres','apellidos']<>'{}'::jsonb
    or jsonb_typeof(v_t->'correo') is distinct from 'string' or jsonb_typeof(v_t->'cedula') is distinct from 'string'
    or jsonb_typeof(v_t->'nombres') is distinct from 'string' or jsonb_typeof(v_t->'apellidos') is distinct from 'string'
    or coalesce(jsonb_typeof(p_datos->'direccion'),'null') not in ('string','null')
    or coalesce(jsonb_typeof(p_datos->'telefono'),'null') not in ('string','null')
    or coalesce(jsonb_typeof(p_datos->'correo'),'null') not in ('string','null')
    or jsonb_typeof(p_datos->'nombre') is distinct from 'string'
    or jsonb_typeof(p_datos->'categoria_cuenta_id') is distinct from 'number'
    or jsonb_typeof(p_datos->'municipio_cod') is distinct from 'string'
    or jsonb_typeof(p_datos->'idempotencia') is distinct from 'string'
    or char_length(btrim(p_datos->>'nombre')) not between 2 and 120
    or coalesce(v_t->>'correo','') !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'
    or char_length(v_t->>'correo')>254 or coalesce(v_t->>'cedula','') !~ '^\d{11}$'
    or coalesce(char_length(btrim(v_t->>'nombres')),0) not between 1 and 100
    or coalesce(char_length(btrim(v_t->>'apellidos')),0) not between 1 and 100
    or char_length(p_datos->>'direccion')>150
    or nullif(p_datos->>'telefono','') !~ '^\+?\d{10,15}$'
    or (nullif(p_datos->>'correo','') is not null and (char_length(p_datos->>'correo')>254 or p_datos->>'correo' !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'))
    or not exists(select 1 from cuidared.categoria_cuenta k join cuidared.tipo_cuenta t using(tipo_cuenta_id)
      where k.categoria_cuenta_id=(p_datos->>'categoria_cuenta_id')::smallint and k.activo and t.activo and t.codigo='organizacion')
    or not exists(select 1 from cuidared.municipio where municipio_cod=p_datos->>'municipio_cod') then raise invalid_parameter_value; end if;
  v_idempotencia := (p_datos->>'idempotencia')::uuid;
  v_huella := encode(sha256(convert_to((p_datos-'idempotencia')::text,'UTF8')),'hex');
  select * into v_previa from cuidared.bo_alta_cuenta where actor_id=p_actor and idempotencia=v_idempotencia;
  if found then
    if v_previa.huella<>v_huella then raise exception 'CR_BO_ALTA_CONFLICTO'; end if;
    return jsonb_build_object('cuenta_id',v_previa.cuenta_id::text,'repetida',true);
  end if;
  select u.usuario_id,u.cedula,u.estado,a.email_confirmed_at is not null,a.invited_at is not null,coalesce(a.banned_until>now(),false)
    into v_uid,v_cedula,v_estado,v_confirmado,v_invitado,v_bloqueado
    from cuidared.usuario u join auth.users a on a.id=u.usuario_id
    where lower(a.email)=lower(btrim(v_t->>'correo')) and a.deleted_at is null;
  if (v_uid is not null and (v_cedula<>v_t->>'cedula' or v_estado<>'activo' or v_bloqueado))
    or exists(select 1 from cuidared.usuario where cedula=v_t->>'cedula' and usuario_id is distinct from v_uid)
    then raise exception 'CR_BO_TITULAR_CONFLICTO'; end if;
  if v_uid is not null and exists(select 1 from cuidared.cuenta where usuario_titular_id=v_uid and suscripcion_estado='prueba' and fecha_fin_prueba>now())
    then raise exception 'CR_PRUEBA_EN_CURSO'; end if;
  return jsonb_build_object('usuario_existe',v_uid is not null,'usuario_id',v_uid,'confirmado',coalesce(v_confirmado,false),'invitado',coalesce(v_invitado,false));
end $$;
revoke all on function cuidared_interno.bo_validar_alta(uuid,uuid,text,jsonb) from public,anon,authenticated,service_role;

create function cuidared_api.api_bo_registro_catalogos(p_actor uuid,p_sesion uuid,p_aal text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if cuidared_interno.bo_rol(p_actor,p_sesion) is distinct from 'super_admin' or p_aal is distinct from 'aal2' then raise insufficient_privilege; end if;
  return jsonb_build_object(
    'categorias',coalesce((select jsonb_agg(jsonb_build_object('id',k.categoria_cuenta_id,'nombre',k.nombre) order by k.nombre)
      from cuidared.categoria_cuenta k join cuidared.tipo_cuenta t using(tipo_cuenta_id) where k.activo and t.activo and t.codigo='organizacion'),'[]'::jsonb),
    'provincias',coalesce((select jsonb_agg(jsonb_build_object('codigo',provincia_cod,'nombre',nombre) order by nombre) from cuidared.provincia),'[]'::jsonb),
    'municipios',coalesce((select jsonb_agg(jsonb_build_object('codigo',municipio_cod,'provincia',provincia_cod,'nombre',nombre) order by nombre) from cuidared.municipio),'[]'::jsonb),
    'duracion_prueba_dias',cuidared_interno.bo_parametro('prueba_duracion_dias'));
end $$;

create function cuidared_api.api_bo_registro_preparar(p_actor uuid,p_sesion uuid,p_aal text,p_datos jsonb)
returns jsonb language sql security definer set search_path = '' as $$
  select cuidared_interno.bo_validar_alta(p_actor,p_sesion,p_aal,p_datos)
$$;

create function cuidared_api.api_bo_registro_crear(p_actor uuid,p_sesion uuid,p_aal text,p_datos jsonb,p_motivo text,p_ip inet,p_agente text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_validacion jsonb;
  v_uid uuid;
  v_cuenta bigint;
  v_ahora timestamptz := now();
  v_tipo smallint;
  v_fin timestamptz;
begin
  if p_motivo is null or char_length(btrim(p_motivo)) not between 5 and 400 then raise invalid_parameter_value; end if;
  -- Serializa los reintentos de la misma solicitud antes de volver a validar.
  perform pg_advisory_xact_lock(hashtextextended('bo.alta:'||p_actor::text||':'||(p_datos->>'idempotencia'),0));
  v_validacion := cuidared_interno.bo_validar_alta(p_actor,p_sesion,p_aal,p_datos);
  if v_validacion ? 'cuenta_id' then return v_validacion; end if;
  select u.usuario_id into strict v_uid from cuidared.usuario u join auth.users a on a.id=u.usuario_id
    where lower(a.email)=lower(btrim(p_datos->'titular'->>'correo')) and a.deleted_at is null and u.estado='activo';
  -- Comparte la exclusión por titular con el autorregistro y las extensiones.
  perform pg_advisory_xact_lock(hashtextextended('cuidared.registrar_cuenta:'||v_uid::text,0));
  v_validacion := cuidared_interno.bo_validar_alta(p_actor,p_sesion,p_aal,p_datos);
  select tipo_cuenta_id into strict v_tipo from cuidared.tipo_cuenta where codigo='organizacion' and activo;
  insert into cuidared.cuenta(nombre,tipo_cuenta_id,categoria_cuenta_id,municipio_cod,direccion,telefono,correo,
    suscripcion_estado,prueba_gratuita,fecha_inicio_prueba,fecha_fin_prueba,usuario_titular_id)
  values(btrim(p_datos->>'nombre'),v_tipo,(p_datos->>'categoria_cuenta_id')::smallint,p_datos->>'municipio_cod',
    nullif(btrim(p_datos->>'direccion'),''),nullif(p_datos->>'telefono',''),nullif(lower(btrim(p_datos->>'correo')),''),
    'prueba',true,v_ahora,v_ahora+make_interval(days=>cuidared_interno.bo_parametro('prueba_duracion_dias')),v_uid)
  returning cuenta_id,fecha_fin_prueba into v_cuenta,v_fin;
  insert into cuidared.membresia(usuario_id,cuenta_id,rol_id,estado,fecha_inicio)
    select v_uid,v_cuenta,rol_id,'pendiente',cuidared_interno.hoy() from cuidared.rol where codigo='administrador';
  if not found then raise exception 'Rol de administrador no configurado'; end if;
  insert into cuidared.bo_alta_cuenta(actor_id,idempotencia,huella,cuenta_id)
    values(p_actor,(p_datos->>'idempotencia')::uuid,encode(sha256(convert_to((p_datos-'idempotencia')::text,'UTF8')),'hex'),v_cuenta);
  perform cuidared_interno.bo_auditar(p_actor,'super_admin',v_cuenta,'cuenta.registrar','cuenta',v_cuenta::text,null,
    jsonb_build_object('nombre',btrim(p_datos->>'nombre'),'titular',v_uid,'fecha_fin_prueba',v_fin,'membresia','pendiente'),btrim(p_motivo),p_ip,p_agente);
  return jsonb_build_object('cuenta_id',v_cuenta::text,'fecha_fin_prueba',v_fin,'repetida',false);
end $$;

revoke all on function cuidared_api.api_bo_prueba_reglas(uuid,uuid,text,bigint),
  cuidared_api.api_bo_registro_catalogos(uuid,uuid,text),cuidared_api.api_bo_registro_preparar(uuid,uuid,text,jsonb),
  cuidared_api.api_bo_registro_crear(uuid,uuid,text,jsonb,text,inet,text) from public,anon,authenticated;
grant execute on function cuidared_api.api_bo_prueba_reglas(uuid,uuid,text,bigint),
  cuidared_api.api_bo_registro_catalogos(uuid,uuid,text),cuidared_api.api_bo_registro_preparar(uuid,uuid,text,jsonb),
  cuidared_api.api_bo_registro_crear(uuid,uuid,text,jsonb,text,inet,text) to service_role;
notify pgrst,'reload schema';
commit;
