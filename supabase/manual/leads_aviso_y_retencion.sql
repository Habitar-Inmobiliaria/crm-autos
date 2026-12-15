-- Pasos manuales en producción para el módulo de leads (migración 0010).
-- Se corren en el editor SQL de Supabase DESPUÉS de aplicar 0010, y SOLO con
-- aprobación de sebas.

-- 1. Aviso de privacidad de PRUEBA INTERNA (no vinculante). Sin un aviso
--    vigente, la app no deja registrar autorizaciones de clientes (falla cerrada).
--    Antes de usar leads de clientes reales, insertar la versión revisada por
--    abogado con effective_from posterior.
insert into app.legal_documents (kind, version, body_markdown, effective_from) values
 ('aviso_privacidad', '2026-12-prueba-interna', $md$# Aviso de privacidad para clientes · VERSIÓN DE PRUEBA INTERNA

**Este documento no es vinculante.** Solo para pruebas del equipo interno.

El texto definitivo debe incluir (Decreto 1377 de 2013, art. 15, compilado en el Decreto 1074 de 2015):
- Identificación y datos de contacto del Responsable: la empresa o comisionista que atiende al cliente.
- Que la plataforma tecnológica actúa como Encargada del tratamiento.
- Finalidades: atender la solicitud y gestionar la compra; enviar ofertas de vehículos; compartir criterios de búsqueda con aliados de la red; enviar datos a entidades de financiación (cada una opcional salvo la primera).
- Derechos del titular (conocer, actualizar, rectificar, suprimir, revocar) y cómo ejercerlos.
- Dónde consultar la política de tratamiento completa.
- Transferencia internacional: los servidores están fuera de Colombia.
$md$, now())
on conflict do nothing;

-- 2. Retención automática (plazos 12/24 meses PENDIENTES de abogado).
--    Requiere la extensión pg_cron (Database > Extensions). Corre el día 1 de
--    cada mes a las 3:00 a. m. de Bogotá (08:00 UTC).
-- create extension if not exists pg_cron;
-- select cron.schedule('retencion-leads', '0 8 1 * *', $$select app.apply_lead_retention(12, 24)$$);
