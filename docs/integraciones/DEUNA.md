# Integración con Deuna (cobro por QR o código)

Estado: **adaptador implementado y probado contra el simulador; pendiente de credenciales de sandbox.** Fecha: 26 de noviembre de 2026. Decisión: D-028.

## 1. Qué es cada cosa

- **Deuna**: la billetera de Banco Pichincha. Es la que usa el paciente para pagar.
- **DEUNA**: la plataforma de orquestación de pagos ([docs.deuna.com](https://docs.deuna.com/docs/deuna-wallet-via-widget)). Es la vía documentada para que un comercio cobre con la billetera Deuna, y es la que usa el sistema.
- No encontramos una API pública de Banco Pichincha para cobrar directamente con Deuna. Su [página](https://www.pichincha.com/deuna) solo describe el QR impreso del negocio.
- Payvalida ([docs.payvalida.com/api-deuna](https://docs.payvalida.com/api-deuna/)) ofrece otra vía, pero es un tercero y no documenta cómo confirma los pagos. Por eso no se usa.

## 2. Flujo

```mermaid
sequenceDiagram
  participant R as Recepción / paciente
  participant API as API (DeunaAdapter)
  participant D as DEUNA
  participant W as Widget DEUNA (portal)
  R->>API: cobrar anticipo (payments: PENDING)
  API->>D: POST /merchants/orders (X-Api-Key, X-Idempotency-Key)
  D-->>API: order_token
  API-->>W: orderToken + llave pública
  W->>R: muestra QR dinámico (15 min) o código de 6 dígitos (3 min)
  R->>R: paga desde la app Deuna
  D->>API: POST /api/v1/webhooks/deuna (X-Signature)
  API->>API: verifica la firma → webhook_events (idempotente)
  Note over API: el worker aplica el pago (Fase 1)
  API->>D: GET /merchants/orders/{token} (respaldo por polling)
```

- **Lo único que confirma un pago es `order.payment.data.status`**, ya llegue por webhook o por la consulta. Los callbacks del widget (`onSuccess`, `onPending`) **no prueban** que se haya cobrado, y `order.status` describe el ciclo del carrito, no el pago.
- Los estados de pago se traducen en [deuna-status.ts](../../apps/api/src/modules/payments/domain/deuna-status.ts). Cualquier estado desconocido se trata como `PENDING`: el sistema nunca da por cobrado algo que no reconoce.
- **Montos**: se envían en centavos y en USD, y se cumple `sub_total + total_tax_amount = total_amount`. El IVA es 0 % para servicios de salud (D-022).
- **Webhook**: se acepta solo si la firma `X-Signature` (HMAC-SHA256 en Base64 con la llave privada) coincide; la comparación es en tiempo constante. Una firma inválida recibe `401`. El evento se guarda en `webhook_events` con clave `order_token:estado`, porque DEUNA no garantiza entrega única ni orden. Un duplicado responde `200` y no se aplica otra vez.
- **Reembolsos**: según DEUNA, para la billetera Deuna solo se permiten el mismo día y por el monto total.

## 3. Código

| Archivo | Qué hace |
|---|---|
| [qr-payment.port.ts](../../apps/api/src/modules/payments/domain/qr-payment.port.ts) | Puerto `QrPaymentProvider` y conversión a centavos |
| [deuna.adapter.ts](../../apps/api/src/modules/payments/infrastructure/deuna.adapter.ts) | Adaptador real: crear orden, consultar estado, verificar y leer el webhook |
| [simulated-qr.adapter.ts](../../apps/api/src/modules/payments/infrastructure/simulated-qr.adapter.ts) | Simulador con el mismo contrato (orden, estados, webhook firmado) |
| [deuna-webhook.controller.ts](../../apps/api/src/modules/payments/presentation/deuna-webhook.controller.ts) | `POST /api/v1/webhooks/deuna` |
| [deuna.adapter.spec.ts](../../apps/api/src/modules/payments/infrastructure/deuna.adapter.spec.ts) | Pruebas: centavos, estados, cabeceras, firma, simulador |

## 4. Activarlo

1. Hacer el onboarding comercial con DEUNA. Su TAM entrega el Merchant ID, la llave pública, la llave privada y un usuario del Admin, una vez para sandbox y otra para producción.
2. En el [Admin de DEUNA](https://admin.deuna.com/orders), ir a *Connections → Payment Methods → Deuna Wallet* y cargar los datos de la cuenta Deuna de Banco Pichincha de la clínica:
   - API Key;
   - API Secret;
   - punto de venta (CAJA);
   - formato: `QR` o `CODIGO_6_DIGITOS`.

   La moneda tiene que ser USD y el cliente debe estar en Ecuador.
3. En `apps/api/.env`:
   ```
   QR_PAYMENT_PROVIDER=deuna
   DEUNA_ENV=sandbox
   DEUNA_PRIVATE_KEY=…
   DEUNA_PUBLIC_KEY=…
   DEUNA_STORE_CODE=…
   DEUNA_NOTIFY_URL=https://<dominio público>/api/v1/webhooks/deuna
   ```
   Si falta alguna llave, la API no arranca y el error dice cuál es.
4. Registrar la URL del webhook con el TAM y hacer un pago de prueba en sandbox. Luego completar los puntos de la §5.

**SaaS**: cada clínica tiene su propia cuenta de comercio. En la Fase 1, sus llaves se guardan cifradas por clínica (en `clinic_settings`, con `FIELD_ENCRYPTION_KEY`) y el adaptador se construye por clínica. Las variables de entorno quedan para la instancia propia.

## 5. Pendiente de confirmar con DEUNA (en sandbox)

La documentación pública no aclara tres detalles. El adaptador los aísla para poder ajustarlos sin tocar el dominio:

1. **Cuerpo de `POST /merchants/orders`.** Se envía `{ "order": { … } }` con los campos documentados del objeto orden (`order_id`, `store_code`, `currency`, `total_amount`, `sub_total`, `total_tax_amount`, `items`, `expires_at`, `webhook_urls.notify_order`, `metadata`). Falta confirmar ese envoltorio.
2. **Qué cadena exacta se firma en el webhook.** Se asume el cuerpo crudo. La documentación dice "el procedimiento certificado para el flujo de entrega".
3. **Forma de la respuesta de `GET /merchants/orders/{token}`.** El adaptador lee `order.payment.data.status` y, si no está, `payment.data.status`.

Además, en el panel del portal del paciente hay que integrar el SDK del widget (`DeunaSDK.initPaymentWidget` con `paymentMethod: 'voucher'` y `processors: ['deuna_wallet']`, configurables). Esa parte llega con el "presupuesto visual con anticipo" de la Fase 1.

## 6. Qué falta para cobrar de punta a punta (Fase 1)

- El caso de uso "cobrar con Deuna": crea el `payments` en `PENDING`, llama a `createCharge` y guarda el `order_token` en `provider_reference`.
- El worker de la cola `webhooks`: toma los `webhook_events` pendientes, resuelve la clínica a partir de `order_id`, actualiza `payments.status` y `received_at`, escribe la auditoría y concilia en el cierre de caja.
- El polling de respaldo para órdenes pendientes cuyo webhook no llegó.
