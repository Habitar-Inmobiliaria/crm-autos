-- Textos legales SOLO PARA PRUEBAS INTERNAS del equipo (decisión de sebas, 13 dic 2026).
-- No son vinculantes. Antes de invitar al primer aliado real se insertan las
-- versiones revisadas por abogado con un effective_from posterior: la vista
-- app.current_legal_documents toma la más reciente y la app pide aceptar de nuevo.
-- Los documentos legales son inmutables (trigger legal_documents_ro): no se editan ni borran.
insert into app.legal_documents (kind, version, body_markdown, effective_from) values
 ('terminos_saas', '2026-12-prueba-interna', $md$# Términos y condiciones · VERSIÓN DE PRUEBA INTERNA

**Este documento no es vinculante.** Existe solo para que el equipo fundador pruebe la plataforma antes del lanzamiento.

- Si no haces parte del equipo interno, no lo aceptes y no uses la plataforma todavía.
- La versión definitiva, revisada por abogado, reemplazará este texto antes de abrir el servicio a aliados. Cuando eso pase, la plataforma te pedirá aceptarla de nuevo.
- No cargues datos reales de clientes ni de vehículos de terceros durante las pruebas.
$md$, now()),
 ('politica_datos', '2026-12-prueba-interna', $md$# Política de tratamiento de datos personales · VERSIÓN DE PRUEBA INTERNA

**Este documento no es vinculante.** Existe solo para pruebas del equipo interno.

La política definitiva se ajustará a la Ley 1581 de 2012 y al Decreto 1377 de 2013 (compilado en el Decreto 1074 de 2015), será revisada por abogado y reemplazará este texto antes del lanzamiento.

Durante las pruebas solo se tratan los datos de acceso del equipo interno (correo y registros técnicos de seguridad). No se deben registrar datos personales de terceros.
$md$, now()),
 ('contrato_transmision', '2026-12-prueba-interna', $md$# Contrato de transmisión de datos · VERSIÓN DE PRUEBA INTERNA

**Este documento no es vinculante.** Existe solo para pruebas del equipo interno.

El contrato definitivo regulará a la plataforma como Encargada del tratamiento de los datos de los clientes de cada aliado. Será revisado por abogado y reemplazará este texto antes del lanzamiento.
$md$, now()),
 ('contrato_red_aliados', '2026-12-prueba-interna', $md$# Contrato de red de aliados · VERSIÓN DE PRUEBA INTERNA

**Este documento no es vinculante.** Existe solo para pruebas del equipo interno.

El contrato definitivo regulará el reparto de comisiones en co-ventas, la no elusión y la solución de controversias. Será revisado por abogado y reemplazará este texto antes del lanzamiento.
$md$, now())
on conflict (kind, version) do nothing;

select kind, version, effective_from from app.current_legal_documents order by kind;
