-- CUIDARED-021: pruebas en base desechable, siempre ROLLBACK. Sin correo ni identidades reales.
begin;
do $$
declare
  actor uuid := pruebas.usuario('bo-alta@example.test','00100007801');
  sesion uuid := pruebas.como(actor);
  titular uuid := pruebas.usuario('titular-existente@example.test','00100007802');
  otro uuid := pruebas.usuario('otra-familia@example.test','00100007803');
  familiar bigint := pruebas.cuenta('familia',otro);
  categoria smallint;
  datos jsonb;
  creada jsonb;
  reglas jsonb;
  cid bigint;
  cantidad integer;
  membresia bigint;
begin
  insert into cuidared.usuario_backoffice(usuario_id,rol) values(actor,'super_admin');
  insert into cuidared.bo_sesion_admitida(sesion_id) values(sesion);
  perform pruebas.miembro(familiar,titular,'cuidador');
  select k.categoria_cuenta_id into strict categoria from cuidared.categoria_cuenta k join cuidared.tipo_cuenta t using(tipo_cuenta_id)
    where k.activo and t.codigo='organizacion' order by k.categoria_cuenta_id limit 1;
  update cuidared.configuracion_sistema set valor=9 where clave='prueba_duracion_dias';
  datos := jsonb_build_object('idempotencia',gen_random_uuid(),'nombre','Organización de prueba asistida','categoria_cuenta_id',categoria,
    'municipio_cod','0101','titular',jsonb_build_object('correo','titular-existente@example.test','cedula','00100007802','nombres','Titular','apellidos','Sintético'));
  perform pruebas.afirmar((cuidared_api.api_bo_registro_preparar(actor,sesion,'aal2',datos)->>'usuario_existe')::boolean,
    'se reutiliza el correo existente de otra cuenta sin crear una identidad');
  creada := cuidared_api.api_bo_registro_crear(actor,sesion,'aal2',datos,'Alta asistida de prueba',null,null);
  cid := (creada->>'cuenta_id')::bigint;
  perform pruebas.afirmar(exists(select 1 from cuidared.cuenta where cuenta_id=cid and usuario_titular_id=titular
    and fecha_fin_prueba=fecha_inicio_prueba+interval '9 days' and suscripcion_estado='prueba' and plan_id is null),
    'la duración proviene de configuración y no de un valor fijo de 14 días');
  perform pruebas.afirmar(exists(select 1 from cuidared.membresia m join cuidared.rol r using(rol_id)
    where m.cuenta_id=cid and m.usuario_id=titular and m.estado='pendiente' and r.codigo='administrador'),
    'el titular recibe una invitación pendiente como administrador, sin activación silenciosa');
  perform pruebas.afirmar(exists(select 1 from cuidared.membresia m join cuidared.rol r using(rol_id)
    where m.cuenta_id=familiar and m.usuario_id=titular and m.estado='activa' and r.codigo='cuidador'),
    'se conserva su membresía y rol en la otra cuenta');
  select membresia_id into strict membresia from cuidared.membresia where cuenta_id=cid and usuario_id=titular;
  perform pruebas.como(titular);
  perform cuidared_api.api_aceptar_membresia(membresia);
  perform pruebas.afirmar(cuidared_api.api_contexto_cuenta(cid)->>'rol'='administrador'
    and cuidared_api.api_contexto_cuenta(familiar)->>'rol'='cuidador','la aceptación y el cambio de cuenta resuelven roles independientes');
  perform pruebas.afirmar(exists(select 1 from cuidared.auditoria_backoffice where cuenta_id=cid and accion='cuenta.registrar'
    and usuario_id=actor and motivo='Alta asistida de prueba'),'el alta queda auditada');
  select count(*) into cantidad from cuidared.cuenta;
  perform pruebas.afirmar(cuidared_api.api_bo_registro_crear(actor,sesion,'aal2',datos,'Reintento sintético',null,null)->>'cuenta_id'=cid::text,
    'el reintento devuelve la misma cuenta');
  perform pruebas.afirmar((select count(*)=cantidad from cuidared.cuenta),'el reintento no duplica la cuenta');
  perform pruebas.error(format('select cuidared_api.api_bo_registro_crear(%L,%L,%L,%L::jsonb,%L,null,null)',
    actor,sesion,'aal2',datos||'{"nombre":"Otra organización"}'::jsonb,'Reintento alterado'),'P0001','CR_BO_ALTA_CONFLICTO');
  perform pruebas.error(format('select cuidared_api.api_bo_registro_preparar(%L,%L,%L,%L::jsonb)',actor,sesion,'aal1',datos),'42501');
  update cuidared.usuario_backoffice set rol='auditor' where usuario_id=actor;
  perform pruebas.error(format('select cuidared_api.api_bo_registro_preparar(%L,%L,%L,%L::jsonb)',actor,sesion,'aal2',datos),'42501');
  update cuidared.usuario_backoffice set rol='soporte' where usuario_id=actor;
  perform pruebas.error(format('select cuidared_api.api_bo_registro_catalogos(%L,%L,%L)',actor,sesion,'aal2'),'42501');
  update cuidared.usuario_backoffice set rol='super_admin' where usuario_id=actor;
  perform pruebas.afirmar(not has_function_privilege('authenticated','cuidared_api.api_bo_registro_crear(uuid,uuid,text,jsonb,text,inet,text)','EXECUTE')
    and not has_function_privilege('anon','cuidared_api.api_bo_registro_preparar(uuid,uuid,text,jsonb)','EXECUTE')
    and not has_table_privilege('service_role','cuidared.bo_alta_cuenta','SELECT'),'RLS y RPC restringidas: no hay acceso directo a los registros de idempotencia');
  update cuidared.configuracion_sistema set valor=14 where clave='prueba_max_dias_extension';
  update cuidared.configuracion_sistema set valor=2 where clave='prueba_max_extensiones';
  reglas := cuidared_api.api_bo_prueba_reglas(actor,sesion,'aal2',cid);
  perform pruebas.afirmar(reglas->'dias_permitidos'='[7,14]'::jsonb,'30 días no se ofrecen si el máximo es 14');
  perform pruebas.error(format('select cuidared_api.api_bo_mutar(%L,%L,%L,%L,%L::jsonb,%L,null,null)',actor,sesion,'aal2',
    'prueba.extender',jsonb_build_object('cuenta',cid,'dias',30),'Extensión inválida'),'P0001','CR_BO_EXTENSION_LIMITE');
  perform cuidared_api.api_bo_mutar(actor,sesion,'aal2','prueba.extender',jsonb_build_object('cuenta',cid,'dias',7),'Primera extensión de prueba',null,null);
  perform cuidared_api.api_bo_mutar(actor,sesion,'aal2','prueba.extender',jsonb_build_object('cuenta',cid,'dias',7),'Segunda extensión de prueba',null,null);
  perform pruebas.afirmar(cuidared_api.api_bo_prueba_reglas(actor,sesion,'aal2',cid)->>'motivo_bloqueo'='Tope alcanzado',
    'la ficha y el listado pueden identificar el tope antes de enviar');
  perform pruebas.error(format('select cuidared_api.api_bo_mutar(%L,%L,%L,%L,%L::jsonb,%L,null,null)',actor,sesion,'aal2',
    'prueba.extender',jsonb_build_object('cuenta',cid,'dias',7),'Tercera extensión de prueba'),'P0001','CR_BO_EXTENSION_LIMITE');
end $$;

-- Umbral general frente al valor propio, sin volver a habilitar visitas en cuentas Familia.
do $$
declare
  t1 uuid := pruebas.usuario('umbral-general@example.test','00100007811');
  t2 uuid := pruebas.usuario('umbral-propio@example.test','00100007812');
  tf uuid := pruebas.usuario('familia-sin-visitas@example.test','00100007813');
  c1 bigint := pruebas.cuenta('organizacion',t1);
  c2 bigint := pruebas.cuenta('organizacion',t2);
  cf bigint := pruebas.cuenta('familia',tf);
  a1 uuid := pruebas.envejeciente(c1);
  a2 uuid := pruebas.envejeciente(c2);
  af uuid := pruebas.envejeciente(cf);
  v_parametro smallint;
begin
  select parametro_id into strict v_parametro from cuidared.parametro where nombre='dias_sin_visita_alerta';
  update cuidared.parametro set valor='10' where parametro_id=v_parametro;
  insert into cuidared.configuracion_cuenta(cuenta_id,parametro_id,valor) values(c2,v_parametro,'20');
  update cuidared.envejeciente set fecha_creacion=((cuidared_interno.hoy()-11)::timestamp at time zone 'America/Santo_Domingo')
    where envejeciente_id in (a1,a2,af);
  perform cuidared_interno.bo_alertas_seguimiento();
  perform pruebas.afirmar(exists(select 1 from cuidared.alerta_envejeciente a join cuidared.tipo_alerta t using(tipo_alerta_id)
    where a.envejeciente_id=a1 and t.codigo='ausencia_visitas' and a.estado='pendiente'),'la organización sin valor propio usa el umbral general');
  perform pruebas.afirmar(not exists(select 1 from cuidared.alerta_envejeciente a join cuidared.tipo_alerta t using(tipo_alerta_id)
    where a.envejeciente_id in(a2,af) and t.codigo='ausencia_visitas'),'el valor propio 20 se conserva y Familia no recibe alertas de un módulo excluido');
  perform pruebas.afirmar(exists(select 1 from cuidared.notificacion where usuario_id=t1 and cuenta_id=c1),'se genera el aviso interno para el administrador');
  perform pruebas.afirmar(cuidared_interno.bo_alertas_seguimiento()=0,'el mantenimiento no duplica las alertas al repetirse');
end $$;
rollback;
