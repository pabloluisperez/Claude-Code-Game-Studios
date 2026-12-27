# ADR-039: Avisos fuera de la app con Web Push

- **Estado**: Accepted
- **Fecha**: 2026-12-27
- **Relacionado**: ADR-035 (multijugador asíncrono), ADR-036 (directo), ADR-038 (Copa)

## Contexto

Sin calendario compartido, la comunidad vive de reaccionar: te retan, te invitan a un directo,
tu eliminatoria de Copa se abre con 48 h de plazo. El indicador de Comunidad solo se ve con la
app abierta. No hay servidor de correo disponible en la infraestructura.

## Decisión

Web Push estándar (VAPID) con la librería `web-push`, sin servicios de terceros propios:

- `push_subscriptions(user_id, endpoint único, p256dh, auth)`; una fila por navegador/dispositivo.
- Opt-in explícito: tarjeta "Avisarme fuera de la app" en `/comunidad` → `POST/DELETE /comunidad/push`.
- `src/service-worker.ts` solo gestiona `push` y `notificationclick` (abre/enfoca la URL). Sin caché offline.
- `lib/server/push.ts`: `notify(userId)` / `notifyCareer(playthroughId)` son fire-and-forget y nunca
  lanzan; `sendPush` borra suscripciones que el servicio da por muertas (404/410).
- Disparadores: reto no copero completado contra tu club (al defensor), invitación o revancha de
  directo (al invitado), ronda de Copa abierta (a cada clasificado).
- Claves VAPID en `.env` del despliegue (generadas una vez por `deploy.sh` dentro de la CT; nunca
  en git). Sin claves, el push queda desactivado y la tarjeta no aparece.

## Consecuencias

- Los bots nunca reciben push (no pueden iniciar sesión, así que no se suscriben); sus acciones sí
  avisan a humanos (un bot que te reta te notifica).
- Requiere contexto seguro (HTTPS o localhost) y navegador con servicio push (Chrome/Firefox/Edge;
  Safari 16.4+ solo con la web instalada). En ventanas de incógnito Chrome rechaza la suscripción.
- El servidor necesita salida a Internet hacia los servicios push (FCM, Mozilla, Apple).
- Sin agrupación ni límite de frecuencia: un usuario muy retado recibe un aviso por reto
  (ponytail: añadir agregación si molesta).
