-- CUIDARED-020: solo base local desechable, datos sintéticos y ROLLBACK. © 2026 Equipo CuidaRed – INTEC.
begin;
do $$
declare
 admin uuid:=pruebas.usuario('admin-cuidados@ejemplo.test','00100020001','Administradora','Cuidados');
 cuidador uuid:=pruebas.usuario('cuidador-cuidados@ejemplo.test','00100020002','Cuidador','Asignado');
 otro uuid:=pruebas.usuario('otro-cuidados@ejemplo.test','00100020003','Otro','Cuidador');
 coordinador uuid:=pruebas.usuario('coord-cuidados@ejemplo.test','00100020005','Coordinación','Cuidados');
 familiar uuid:=pruebas.usuario('familiar-cuidados@ejemplo.test','00100020004','Familiar','Vinculado');
 cuenta bigint:=pruebas.cuenta('organizacion',admin);
 familia bigint:=pruebas.cuenta('familia',otro);
 adulto uuid:=pruebas.envejeciente(cuenta,'Persona','Cuidados');
 privado uuid:=pruebas.envejeciente(cuenta,'Persona','Privada');
 catalogo smallint; general smallint; prioridad smallint; tipo_cuidado smallint; necesidad uuid; primera uuid; reserva jsonb;
 body jsonb; extra jsonb; prueba_necesidad uuid; plan_extra uuid; resultado jsonb; membresia bigint; nonce uuid:=gen_random_uuid(); nonce_dosis uuid:=gen_random_uuid();
 inicio text:=((clock_timestamp() at time zone 'America/Santo_Domingo')::date-1)::text;
begin
 perform pruebas.miembro(cuenta,cuidador,'cuidador');
 perform pruebas.miembro(cuenta,coordinador,'coordinador');
 perform pruebas.miembro(cuenta,otro,'cuidador');
 perform pruebas.miembro(familia,cuidador,'cuidador');
 perform pruebas.miembro(familia,familiar,'cuidador');
 insert into cuidared.tipo_cuidado(nombre) values('Cuidado sintético 020') returning tipo_cuidado_id into tipo_cuidado;
 insert into cuidared.cuidador(usuario_id,tipo_cuidado_id,cuidador_independiente) values(cuidador,tipo_cuidado,true),(otro,tipo_cuidado,true);
 perform pruebas.como(admin);
 perform cuidared_interno.seg_vincular(cuenta,adulto,cuidador,'cuidador_asignado',admin);
 perform cuidared_interno.seg_vincular(cuenta,privado,otro,'cuidador_asignado',admin);
 select n.necesidad_id into catalogo from cuidared.necesidad n join cuidared.tipo_necesidad t using(tipo_necesidad_id) where t.codigo='medicamentos' and n.nombre='Administración de medicamento';
 select n.necesidad_id into general from cuidared.necesidad n join cuidared.tipo_necesidad t using(tipo_necesidad_id) where t.codigo='compania' and n.nombre like '%(general)' limit 1;
 select prioridad_id into prioridad from cuidared.prioridad where codigo='alta';
 body:=jsonb_build_object('idempotencia',nonce,'necesidad_id',catalogo,'prioridad_id',prioridad,'descripcion','Indicación sintética para validar el seguimiento.',
  'cantidad',1,'unidad_medida','unidad','usuario_responsable_id',cuidador,
  'medicamento',jsonb_build_object('nombre','Medicamento sintético','frecuencia_uso','Según indicación sintética'),
  'programacion',jsonb_build_object('fecha_inicio',inicio,'frecuencia','diaria','horas',jsonb_build_array('00:00','12:00'),'fin','ocurrencias','ocurrencias',4));
 perform pruebas.error(format('select cuidared_api.api_necesidad_crear(%s,%L,%L)',cuenta,adulto,body-'medicamento'),'P0001','CR_CUIDADO_MEDICAMENTO_INCOMPLETO');
 perform pruebas.error(format('select cuidared_api.api_necesidad_crear(%s,%L,%L)',cuenta,adulto,body||jsonb_build_object('usuario_responsable_id',otro)),'P0001','CR_CUIDADO_SIN_ASIGNACION');
 resultado:=cuidared_api.api_necesidad_crear(cuenta,adulto,body);
 necesidad:=(resultado->>'envejeciente_necesidad_id')::uuid;
 perform cuidared_interno.alertas_reconciliar_adulto(adulto,cuidared_interno.hoy(),'medicamento_pendiente');
 perform pruebas.afirmar(exists(select from cuidared.notificacion n join cuidared.alerta_envejeciente a using(alerta_envejeciente_id) where a.fuente_necesidad_id=necesidad and n.usuario_id=cuidador),'el cuidador asignado recibe aviso de la alerta');
 perform pruebas.afirmar(exists(select from cuidared.notificacion n join cuidared.alerta_envejeciente a using(alerta_envejeciente_id) where a.fuente_necesidad_id=necesidad and n.usuario_id=coordinador),'coordinación recibe aviso del caso prioritario');
 perform pruebas.afirmar(not exists(select from cuidared.notificacion n join cuidared.alerta_envejeciente a using(alerta_envejeciente_id) where a.fuente_necesidad_id=necesidad and n.usuario_id=otro),'otro cuidador no recibe avisos de adultos ajenos');
 perform pruebas.afirmar(resultado#>>'{plan_cuidado,medicamento,nombre}'='Medicamento sintético','persiste medicamento y programación');
 perform pruebas.afirmar(cuidared_api.api_necesidad_crear(cuenta,adulto,body)->>'envejeciente_necesidad_id'=necesidad::text,'reintentar no duplica la necesidad');
 perform pruebas.error(format('select cuidared_api.api_necesidad_crear(%s,%L,%L)',cuenta,adulto,body||'{"descripcion":"Otro contenido con la misma clave"}'::jsonb),'22023');
 resultado:=cuidared_api.api_cuidados_agenda(cuenta,jsonb_build_object('envejeciente_id',adulto),100,0,false);
 perform pruebas.afirmar((resultado->>'total')::int=4,'fin después de cuatro ocurrencias');
 primera:=(resultado#>>'{items,0,cuidado_ocurrencia_id}')::uuid;
 perform pruebas.como(otro);
 perform pruebas.error(format('select cuidared_api.api_cuidado_registrar(%s,%L,%L)',cuenta,primera,jsonb_build_object('resultado','realizada','observacion','Constancia de prueba','idempotencia',nonce_dosis)),'P0002');
 perform pruebas.como(cuidador);
 resultado:=cuidared_api.api_cuidado_registrar(cuenta,primera,jsonb_build_object('resultado','realizada','observacion','Constancia de prueba','idempotencia',nonce_dosis));
 perform pruebas.afirmar(resultado->>'estado'='realizada','el cuidador asignado registra la administración');
 perform pruebas.afirmar(cuidared_api.api_cuidado_registrar(cuenta,primera,jsonb_build_object('resultado','realizada','observacion','Constancia de prueba','idempotencia',nonce_dosis))->>'estado'='realizada','reintento de dosis idempotente');
 perform pruebas.error(format('select cuidared_api.api_cuidado_registrar(%s,%L,%L)',cuenta,primera,jsonb_build_object('resultado','omitida','observacion','Contenido diferente','idempotencia',nonce_dosis)),'22023');
 resultado:=cuidared_api.api_notificaciones_alerta_listar(cuenta,'{"estado":"no_leida"}',array['-fecha_notificacion','notificacion_id'],20,0);
 perform pruebas.afirmar((resultado->>'total')::int>0,'el cuidador puede leer su bandeja real de avisos');
 perform cuidared_api.api_notificacion_alerta_leer(cuenta,(resultado#>>'{items,0,notificacion_id}')::uuid);
 perform pruebas.afirmar((select estado='pendiente' from cuidared.envejeciente_necesidad where envejeciente_necesidad_id=necesidad),'una administración no cierra toda la necesidad');
 perform pruebas.afirmar(cuidared_api.api_contexto_cuenta(familia)->>'tipo'='familia' and cuidared_api.api_contexto_cuenta(cuenta)->>'tipo'='organizacion','la misma identidad cambia de contexto por cuenta');
 perform pruebas.afirmar(not (cuidared_api.api_contexto_cuenta(familia)->'permisos')?'visitas:ver','Familia conserva la exclusión de visitas operativas');
 reserva:=cuidared_api.api_cuidado_adjunto_preparar(cuenta,'necesidad',necesidad,'{"nombre_archivo":"indicacion.png","tipo_mime":"image/png","tamano_bytes":3}');
 perform pruebas.error(format('select cuidared_api.api_cuidado_adjunto_registrar(%s,%L,%L,%L)',cuenta,'necesidad',necesidad,reserva||'{"nombre_archivo":"indicacion.png","tipo_mime":"image/png","tamano_bytes":3}'),'P0001','CR_CUIDADO_ADJUNTO_INVALIDO');
 insert into storage.objects(bucket_id,name,metadata) values('evidencias',reserva->>'ruta','{"size":3,"mimetype":"image/png"}');
 perform cuidared_api.api_cuidado_adjunto_registrar(cuenta,'necesidad',necesidad,reserva||'{"nombre_archivo":"indicacion.png","tipo_mime":"image/png","tamano_bytes":3}');
 perform pruebas.afirmar(jsonb_array_length(cuidared_api.api_cuidado_adjuntos(cuenta,'necesidad',necesidad))=1,'solo el archivo confirmado se presenta en el expediente');
 perform pruebas.como(otro);
 perform pruebas.error(format('select cuidared_api.api_cuidado_adjuntos(%s,%L,%L)',cuenta,'necesidad',necesidad),'P0002');
 perform pruebas.como(admin);
 resultado:=cuidared_api.api_cuidado_revisar(cuenta,primera,'{"resultado":"validada","observacion":"Constancia revisada"}');
 perform pruebas.afirmar(resultado->>'revision'='validada','coordinación revisa después de registrar');
 resultado:=cuidared_api.api_preparar_invitacion_con_adultos(cuenta,'familiar-cuidados@ejemplo.test','00100020004','familiar',array[adulto]);
 perform pruebas.afirmar((resultado->>'usuario_existe')::boolean,'reutiliza la identidad registrada');
 resultado:=cuidared_api.api_agregar_miembro_con_adultos(cuenta,'familiar-cuidados@ejemplo.test','00100020004','familiar',array[adulto]);
 membresia:=(resultado->>'membresia_id')::bigint;
 perform pruebas.como(familiar);
 perform cuidared_api.api_aceptar_membresia(membresia);
 perform pruebas.afirmar(cuidared_api.api_contexto_cuenta(cuenta)->>'rol'='familiar' and cuidared_api.api_contexto_cuenta(familia)->>'rol'='cuidador','una misma identidad conserva roles distintos por cuenta');
 perform pruebas.afirmar(cuidared_interno.alcanza_envejeciente(cuenta,adulto,familiar) and not cuidared_interno.alcanza_envejeciente(cuenta,privado,familiar),'el familiar aceptado accede solo al adulto autorizado');
 resultado:=cuidared_api.api_necesidad_crear(cuenta,adulto,jsonb_build_object('necesidad_id',general,'prioridad_id',prioridad,'descripcion','Apoyo de compañía solicitado por su familiar.'));
 perform pruebas.afirmar(resultado->>'registrado_por'=familiar::text,'el familiar responsable registra necesidades');
 perform pruebas.error(format('select cuidared_api.api_necesidad_crear(%s,%L,%L)',cuenta,privado,jsonb_build_object('necesidad_id',general,'prioridad_id',prioridad,'descripcion','Intento fuera de su alcance')),'P0002');
 extra:=jsonb_build_object('fecha_propuesta',cuidared_interno.hoy()+2,'hora_propuesta','10:00','hora_fin_propuesta','11:00','motivo','Visita familiar sintética','telefono','8095550101','correo','familiar@ejemplo.test','cantidad_visitantes',1,'codigo_hash',repeat('c',64),'referencia_codigo',gen_random_uuid());
 resultado:=cuidared_api.api_familiar_solicitar_visita(cuenta,adulto,extra);
 perform pruebas.afirmar(resultado->>'estado'='pendiente','familiar solicita una visita futura al adulto autorizado');
 perform cuidared_api.api_familiar_solicitar_visita(cuenta,adulto,extra);
 perform pruebas.afirmar((select count(*)=1 from cuidared.solicitud_visita where codigo_hash=repeat('c',64)),'reintento familiar no duplica visitas');
 perform pruebas.error(format('select cuidared_api.api_familiar_solicitar_visita(%s,%L,%L)',cuenta,privado,extra),'P0002');
 perform pruebas.como(admin);
 resultado:=cuidared_api.api_auditoria_filtrada_cuenta(cuenta,20,0,true,'{"entidad":"envejeciente_necesidad","accion":"alta"}');
 perform pruebas.afirmar((resultado->>'total')::int>=2,'auditoría filtrada devuelve altas de necesidades');
 perform pruebas.afirmar(not has_table_privilege('authenticated','cuidared.adjunto_cuidado','SELECT') and not has_table_privilege('anon','cuidared.plan_cuidado','INSERT'),'las tablas privadas no se exponen directamente');
 perform pruebas.afirmar(not has_function_privilege('authenticated','cuidared_interno.cuidados_mantener_horizonte()','EXECUTE'),'el mantenimiento no es ejecutable por usuarios');
 resultado:=cuidared_api.api_auditoria_filtrada_cuenta(cuenta,100,0,true,'{"entidad":"cuidado_ocurrencia"}');
 perform pruebas.afirmar((resultado->>'total')::int>0,'auditoría incluye las constancias sin copiar datos clínicos');
 perform cuidared_interno.cuidados_mantener_horizonte();
 perform cuidared_api.api_necesidad_estado(cuenta,necesidad,'{"estado":"resuelta","motivo":"Seguimiento sintético finalizado"}');
 perform pruebas.afirmar(not exists(select from cuidared.cuidado_ocurrencia o join cuidared.plan_cuidado p using(plan_cuidado_id) where p.envejeciente_necesidad_id=necesidad and o.estado='pendiente'),'cerrar la necesidad cancela ocurrencias pendientes');
 perform pruebas.afirmar((select estado='realizada' from cuidared.cuidado_ocurrencia where cuidado_ocurrencia_id=primera),'el cierre no borra la administración registrada');
 -- Semanal, intervalo en horas, fecha final y sin fin: se prueba la generación real, no solo el validador.
 foreach extra in array array[
 jsonb_build_object('fecha_inicio',inicio,'frecuencia','semanal','dias_semana',jsonb_build_array(extract(isodow from inicio::date)::int),'horas',jsonb_build_array('00:00','12:00'),'fin','fecha','fecha_fin',inicio::date+6),
 jsonb_build_object('fecha_inicio',inicio,'frecuencia','por_horas','intervalo_horas',6,'horas',jsonb_build_array('00:00'),'fin','ocurrencias','ocurrencias',5),
 jsonb_build_object('fecha_inicio',inicio,'frecuencia','diaria','horas',jsonb_build_array('00:00','12:00'),'fin','fecha','fecha_fin',inicio),
 jsonb_build_object('fecha_inicio',inicio,'frecuencia','diaria','horas',jsonb_build_array('00:00'),'fin','nunca')
 ] loop
  resultado:=cuidared_api.api_necesidad_crear(cuenta,adulto,(body-'idempotencia')||jsonb_build_object('idempotencia',gen_random_uuid(),'programacion',extra));
  prueba_necesidad:=(resultado->>'envejeciente_necesidad_id')::uuid; plan_extra:=(resultado#>>'{plan_cuidado,plan_cuidado_id}')::uuid;
  if extra->>'frecuencia'='por_horas' then
   perform pruebas.afirmar((select count(*)=5 from cuidared.cuidado_ocurrencia where plan_cuidado_id=plan_extra),'intervalo genera cinco ocurrencias');
   perform pruebas.afirmar((select max(fecha_programada)-min(fecha_programada)=interval '24 hours' from cuidared.cuidado_ocurrencia where plan_cuidado_id=plan_extra),'intervalo UTC conserva las seis horas');
  elsif extra->>'fin'='fecha' then
   perform pruebas.afirmar((select count(*)=2 from cuidared.cuidado_ocurrencia where plan_cuidado_id=plan_extra),'fecha final inclusiva y día semanal correcto');
  else
   perform pruebas.afirmar((select count(*) between 30 and 33 from cuidared.cuidado_ocurrencia where plan_cuidado_id=plan_extra),'sin fin usa horizonte acotado');
   perform cuidared_interno.cuidados_mantener_horizonte();
   perform pruebas.afirmar((select count(*) between 30 and 33 from cuidared.cuidado_ocurrencia where plan_cuidado_id=plan_extra),'mantener horizonte no duplica');
  end if;
  perform cuidared_api.api_necesidad_estado(cuenta,prueba_necesidad,'{"estado":"cancelada","motivo":"Fin de caso sintético"}');
 end loop;
end;
$$;
-- Misma identidad: Cuidador en Familia, Coordinador en Organización, sin otro usuario Auth.
do $$
declare
  gestor uuid:=pruebas.usuario('gestor-multicuenta@ejemplo.test','00100021001');
  titular uuid:=pruebas.usuario('titular-multicuenta@ejemplo.test','00100021002');
  persona uuid:=pruebas.usuario('persona-multicuenta@ejemplo.test','00100021003');
  familia bigint:=pruebas.cuenta('familia',titular);
  organizacion bigint:=pruebas.cuenta('organizacion',gestor);
  original bigint; invitacion bigint; resultado jsonb; contexto_familia jsonb; contexto_org jsonb;
begin
  original:=pruebas.miembro(familia,persona,'cuidador');
  perform pruebas.como(gestor);
  resultado:=cuidared_api.api_preparar_invitacion(organizacion,'PERSONA-MULTICUENTA@EJEMPLO.TEST','00100021003','coordinador');
  perform pruebas.afirmar((resultado->>'usuario_existe')::boolean,'el correo existente en Familia se reutiliza en Organización');
  perform pruebas.error(format('select cuidared_api.api_preparar_invitacion(%s,%L,%L,%L)',organizacion,'persona-multicuenta@ejemplo.test','00100021999','coordinador'),'P0001','CR_IDENTIDAD_NO_COINCIDE');
  resultado:=cuidared_api.api_agregar_miembro(organizacion,'persona-multicuenta@ejemplo.test','00100021003','coordinador');
  invitacion:=(resultado->>'membresia_id')::bigint;
  perform pruebas.afirmar(resultado->>'estado'='pendiente' and resultado#>>'{usuario,id}'=persona::text,'la invitación pendiente conserva la identidad existente');
  perform pruebas.error(format('select cuidared_api.api_preparar_invitacion(%s,%L,%L,%L)',organizacion,'persona-multicuenta@ejemplo.test','00100021003','cuidador'),'P0001','CR_YA_ES_MIEMBRO');
  perform pruebas.error(format('select cuidared_api.api_aceptar_membresia(%s)',invitacion),'P0002');
  perform pruebas.como(persona);
  perform cuidared_api.api_aceptar_membresia(invitacion);
  contexto_familia:=cuidared_api.api_contexto_cuenta(familia);
  contexto_org:=cuidared_api.api_contexto_cuenta(organizacion);
  perform pruebas.afirmar(contexto_familia->>'tipo'='familia' and contexto_familia->>'rol'='cuidador','se conserva el rol Cuidador en Familia');
  perform pruebas.afirmar(contexto_org->>'tipo'='organizacion' and contexto_org->>'rol'='coordinador','se aplica solo el rol Coordinador de la Organización');
  perform pruebas.afirmar(not ((contexto_familia->'permisos') ? 'visitas:ver') and (contexto_org->'permisos') ? 'visitas:ver','Visitas depende del tipo de cuenta y no se hereda a Familia');
  perform pruebas.afirmar(not ((contexto_org->'permisos') ? 'usuarios:gestionar'),'Coordinador de Organización no hereda la administración de miembros');
  perform pruebas.afirmar((select count(*)=1 from auth.users where lower(email)='persona-multicuenta@ejemplo.test'),'se conserva una sola identidad Auth');
  perform pruebas.afirmar((select estado::text='activa' from cuidared.membresia where membresia_id=original),'la membresía familiar original permanece activa');
end $$;

rollback;
