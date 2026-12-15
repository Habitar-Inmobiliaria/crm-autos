# Integraciones: Google Calendar, correo y WhatsApp Cloud API

Migración `20261215000015_integraciones.sql` (depende de `0010` leads y `0014` contactos). Pantalla: `/panel/integraciones`.
En la ficha del lead: tarjetas **Citas** y **Mensajes**; todo lo enviado y recibido entra a la **Bitácora**.

## Cómo está armado

| Pieza | Decisión | Por qué |
|---|---|---|
| Calendario | OAuth por asesor, alcance `calendar.events.owned` | Sensible, **no restringido**: verificación gratuita de Google, sin auditoría CASA. No lee la agenda. |
| Correo | Resend desde el dominio de la plataforma, `Reply-To` = correo del asesor | `gmail.send` es sensible (no restringido) pero leer respuestas exigiría `gmail.readonly`/`modify` (restringidos, CASA anual). Así no tocamos el buzón de nadie. |
| WhatsApp | Cloud API directa de Meta, una cuenta por empresa (`app.whatsapp_accounts`), webhook único que enruta por `phone_number_id` | Sin BSP ni mensualidad. Cada aliado es el responsable de sus datos y de su número. |
| Credenciales | Cifradas AES-256-GCM en la app (`INTEGRATIONS_ENC_KEY`), atadas al dueño (AAD) | Las tablas no tienen permisos para usuarios: solo `service_role`. |
| Envíos | Siempre por `app.queue_message`: la base aprueba o bloquea ANTES de llamar al proveedor | Ley 1581 (autorización), Ley 2300 (horario, una vez por semana entre todos los canales), ventana de 24 h de Meta. Un insert directo en `communications` (registro manual del módulo de contactos) queda como `registrado`: no puede fingir un envío. |
| Entrantes | Webhook firmado (`X-Hub-Signature-256`), idempotente por `wamid` | Meta reintenta; no se duplica. |
| Autorización por WhatsApp | Al primer mensaje de alguien sin autorización se responde el aviso de privacidad con 3 botones | Evidencia = `wamid` + texto del botón + versión del aviso. |
| Opt-out | `BAJA`/`STOP`/`No autorizo` cierra el canal y deja constancia en `data_subject_requests` | Política de Meta y art. 8 lit. e Ley 1581. |
| Supresión | Borra cuerpo, asunto y destinatario de mensajes, lugar y notas de citas, y los eventos de Google | Los mensajes son datos personales. |

## Reglas de envío (las aplica la base)

- **WhatsApp libre**: solo si el cliente escribió en las últimas 24 h. Se registra como `solicitada_por_titular` (o `comercial` si el asesor marca que es una oferta).
- **Plantilla**: la categoría la fija Meta. `marketing` ⇒ `comercial` ⇒ Ley 2300. `utility` ⇒ `servicio`.
- **Fuera de la ventana** (plantillas) y **todo correo**: exige autorización `gestion_venta` vigente.
- **Comercial** (cualquier canal): canal autorizado + finalidad `contacto_comercial` + L-V 7:00–19:00, sáb 8:00–15:00, ni domingos ni festivos + **máximo un contacto comercial por semana entre todos los canales**.
- Un envío fallido no cuenta para el límite semanal.

## Puesta en marcha (orden)

1. **Llave de cifrado**: `openssl rand -base64 32` → `wrangler secret put INTEGRATIONS_ENC_KEY`. Guardarla también en el gestor de contraseñas.
2. **Migración** `0015` en Supabase prod (después de `0010` y `0014`).
3. **Google** (Cloud Console, proyecto nuevo con la cuenta de la plataforma):
   1. Habilitar Google Calendar API.
   2. Pantalla de consentimiento: externa; nombre, logo, correo de soporte, dominio autorizado, enlaces a inicio y política de privacidad.
   3. Acceso a datos: agregar `calendar.events.owned` (además de `openid` y `email`).
   4. Credencial OAuth “Aplicación web” con redirección `https://<host>/api/google/callback`.
   5. `wrangler secret put GOOGLE_CLIENT_ID` y `GOOGLE_CLIENT_SECRET`.
   6. Mientras el estado sea **Prueba**: máx. 100 usuarios de prueba y los permisos **vencen a los 7 días** (hay que reconectar). Para uso real: **Publicar**. Sin verificar se ve la advertencia “app no verificada” y hay tope de 100 usuarios en toda la vida del proyecto. La verificación (gratis, hasta ~10 días hábiles de revisión) pide dominio propio verificado en Search Console, página de inicio y política de privacidad en ese dominio, y un video en YouTube (en inglés) mostrando el flujo.
4. **Correo**: verificar el dominio de la marca en Resend (SPF, DKIM, DMARC), `RESEND_API_KEY` y `EMAIL_FROM="Notificaciones <no-responder@dominio>"`.
5. **WhatsApp** (por empresa):
   1. Número nuevo que no esté registrado en la app de WhatsApp (o eliminar la cuenta de la app primero).
   2. Portafolio comercial en Meta Business → app en developers.facebook.com con producto WhatsApp → agregar el número.
   3. Método de pago en WhatsApp Manager (desde el 1 oct 2026 sin pago no salen ni las respuestas de servicio).
   4. Usuario del sistema con permisos `whatsapp_business_messaging` y `whatsapp_business_management` → token permanente.
   5. Webhook: URL `https://<host>/api/whatsapp/webhook`, token de verificación = `WHATSAPP_VERIFY_TOKEN`, suscribir `messages`. `wrangler secret put WHATSAPP_APP_SECRET` y `WHATSAPP_VERIFY_TOKEN`.
   6. En `/panel/integraciones`: pegar Phone number ID, WABA ID, número y token. La app prueba el token antes de guardarlo.
   7. Crear plantillas en WhatsApp Manager (ej. `recordatorio_cita`, utilidad) y pulsar “Sincronizar plantillas”.

## Pendientes conocidos

- Multimedia entrante (fotos, audios) no se descarga: se registra “[image sin texto]”. Descargarla implica guardar más datos personales.
- Recordatorios automáticos de cita por plantilla: falta un cron (Workers Cron Trigger).
- Que cada aliado conecte su número sin tocar Meta a mano requiere *Embedded Signup* y ser *Tech Provider* (verificación de negocio de la plataforma + revisión de la app).
- Las respuestas por correo llegan al buzón del asesor y NO a la bitácora (decisión para evitar permisos restringidos de Gmail).
