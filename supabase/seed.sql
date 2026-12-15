-- Datos iniciales NO productivos. Los textos legales son BORRADORES y deben
-- reemplazarse por la versión revisada por el abogado antes de abrir a aliados.
insert into app.legal_documents (kind, version, body_markdown, effective_from) values
 ('terminos_saas',        '2026-12-borrador', '# Términos y condiciones (BORRADOR)\n\nPendiente de revisión por abogado.', now()),
 ('politica_datos',       '2026-12-borrador', '# Política de tratamiento de datos personales (BORRADOR)\n\nLey 1581 de 2012 y Decreto 1377 de 2013. Pendiente de revisión por abogado.', now()),
 ('contrato_transmision', '2026-12-borrador', '# Contrato de transmisión de datos (BORRADOR)\n\nLa plataforma actúa como Encargada del tratamiento de los datos de los clientes del aliado. Pendiente de revisión por abogado.', now()),
 ('aviso_privacidad',     '2026-12-borrador', '# Aviso de privacidad para clientes del aliado (BORRADOR)\n\nResponsable: la empresa del aliado que atiende al cliente. Pendiente de revisión por abogado.', now()),
 ('contrato_red_aliados', '2026-12-borrador', '# Contrato de red de aliados (BORRADOR)\n\nReparto de comisión, no elusión y solución de controversias. Pendiente de revisión por abogado.', now())
on conflict do nothing;
