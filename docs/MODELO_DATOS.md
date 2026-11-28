# Modelo de datos

Las migraciones multisucursal incorporan `member_sites`, `sites.timezone`, el emisor de WhatsApp por sede e `integration_settings` cifrado. Los registros clínicos operativos y las interacciones llevan `site_id` con clave compuesta de clínica. El historial anterior conserva la sede demostrable a partir del sillón o de una única sede histórica. Los registros ambiguos permanecen disponibles en el consolidado.

La migración `20261128003000_typed_schedule` mueve citas a `appointments`, presupuestos a `quotes` y `quote_lines`, y vacaciones a `leaves`. La línea conserva posición, pieza, cantidad y precio unitario decimal en USD. La API devuelve centavos enteros. Las citas almacenan inicio y fin en UTC y la duración en minutos. Dos exclusiones GiST comprueban los intervalos por profesional y por sillón en toda la clínica. Citas consecutivas pueden compartir la hora de fin e inicio. Las canceladas o ausencias liberan el horario. La vista de solo lectura `practice_timeline` aplica RLS del usuario y presenta una ficha unificada.

Esquema lógico completo del prompt v2 (§7.1–§7.14).
- **Implementado en la Fase 0** (migraciones `20261126001000_init` y `20261126001100_security`): §7.1 completo, §7.2 completo y las tablas transversales. Están marcados con ✔.
- **Cada fase siguiente** agrega sus tablas con su propia migración y con las mismas convenciones. Una prueba de CI falla si una tabla nueva con `clinic_id` no tiene RLS.

Fuente física: [apps/api/prisma/schema.prisma](../apps/api/prisma/schema.prisma).

## Convenciones

| Regla | Detalle |
|---|---|
| Claves | `id uuid` generado con `uuidv7()` (PostgreSQL 18), ordenable por tiempo. La auditoría usa `bigint` |
| Tenant | `clinic_id uuid NOT NULL` en toda tabla de negocio. FK compuesta `(clinic_id, x_id) → (clinic_id, id)` entre entidades de una clínica |
| Trazabilidad de fila | `created_at`, `updated_at`, `created_by`, `updated_by`; `deleted_at` (borrado lógico) en datos clínicos y financieros |
| Dinero | `numeric(12,2)` en USD; tarifas de terceros en `numeric(12,5)` |
| Tiempo | `timestamptz` (UTC) que se muestra en `America/Guayaquil`; `date` para fechas sin hora |
| JSONB | Solo para estructuras que se leen completas: odontograma, periodontograma, configuración, pasos de protocolo. Se validan con zod |
| Nombres | Base en `snake_case`; TypeScript en `camelCase` (`@map`) |
| Borrado | Clínica: `RESTRICT` (una sola sentencia no puede borrar su historia). El rol de la API no tiene `DELETE` sobre datos clínicos ni financieros |

## Roles de base de datos

| Rol | Uso | Privilegios |
|---|---|---|
| `dental_admin` | Superusuario del contenedor; **solo** para crear roles y bases | — |
| `dental_owner` | Dueño de las tablas: migraciones, provisión de clínicas, seed | No está sujeto a RLS; la API nunca lo usa |
| `dental_app` | API y worker | `SELECT/INSERT/UPDATE` bajo RLS; sin `INSERT` en `clinics`; auditoría solo `INSERT/SELECT`; outbox solo por funciones; `NOBYPASSRLS` |

---

## 7.1 Tenancy e identidad ✔

```mermaid
erDiagram
  clinics ||--o{ sites : "sedes"
  clinics ||--o{ clinic_modules : "BASE|COMMERCIAL|TRACE|FINANCE|LOYALTY"
  clinics ||--o{ usage_counters : "uso por mes y métrica"
  clinics ||--o{ clinic_memberships : ""
  users ||--o{ clinic_memberships : "1 usuario · n clínicas"
  users ||--o{ refresh_tokens : "sesiones (familias)"
  sites ||--o{ chairs : "sillones"
  clinics ||--o{ pricing_config : "tarifas (NULL = plataforma)"
  clinics {
    uuid id PK
    text name
    text slug UK
    text ruc
    jsonb brand_colors
    text timezone
    enum deployment_mode "SAAS|DEDICATED"
    text plan_code
    jsonb settings "sessionIdleMinutes, messagingWindow…"
  }
  users {
    uuid id PK
    text email UK
    text password_hash "argon2id"
    text totp_secret_enc "AES-256-GCM"
    bool totp_enabled
    int failed_login_count
    timestamptz locked_until
    text professional_registry
  }
  clinic_memberships {
    uuid id PK
    uuid clinic_id FK
    uuid user_id FK
    enum role "OWNER…PATIENT"
    jsonb permissions_override
    text specialty
    bool active
  }
  refresh_tokens {
    uuid id PK
    text token_hash UK
    uuid family_id
    uuid clinic_id
    uuid membership_id
    bool mfa
    timestamptz last_used_at "inactividad"
    timestamptz revoked_at
  }
  usage_counters {
    uuid clinic_id PK
    char7 period PK
    text metric PK
    numeric quantity
    numeric cost_usd
  }
```

## 7.2 Pacientes ✔

```mermaid
erDiagram
  patients ||--o{ clinical_alerts : ""
  patients ||--o{ data_consents : "DATA|WHATSAPP|MARKETING|THIRD_PARTY_SHARE"
  patients |o--o{ patients : "referido por"
  patients {
    uuid id PK
    enum id_type "CEDULA|PASAPORTE|RUC"
    text id_number "UK (clinic_id, id_type, id_number)"
    text first_name "índice trigram"
    text last_name
    text phone_e164
    bool whatsapp_opt_in
    bool marketing_opt_in
    jsonb guardian
    jsonb insurance
    enum status "ACTIVE|INACTIVE|ARCHIVED"
    text_arr tags
    smallint risk_score
    timestamptz deleted_at
  }
  clinical_alerts {
    uuid id PK
    enum type "ALLERGY|MEDICATION|CONDITION|PREGNANCY|OTHER"
    text code "ANTICOAGULANT, LATEX…"
    enum severity "LOW|MEDIUM|HIGH"
    uuid verified_by
    timestamptz verified_at "más de 12 meses: pedir verificación"
  }
  data_consents {
    uuid id PK
    enum kind
    bool granted
    jsonb scope
    uuid evidence_file_id
    timestamptz revoked_at
  }
```

## 7.3 Agenda (Fase 1)

```mermaid
erDiagram
  appointments }o--|| patients : ""
  appointments }o--|| clinic_memberships : "provider"
  appointments }o--o| chairs : ""
  appointments }o--o| phases : "plan_phase_id"
  availability_rules }o--|| clinic_memberships : ""
  time_blocks }o--o| clinic_memberships : ""
  time_blocks }o--o| chairs : ""
  appointments {
    uuid id PK
    timestamptz starts_at
    timestamptz ends_at "EXCLUDE gist por proveedor y por sillón [inicio, fin)"
    enum status "SCHEDULED→CONFIRMED→CHECKED_IN→IN_CHAIR→COMPLETED | NO_SHOW | CANCELLED"
    enum source "PANEL|ONLINE|CHATBOT|PORTAL|IMPORT"
    jsonb reminder_state
    uuid deposit_payment_id
    bool allow_overbook
    int version
  }
```

## 7.4 Clínico (Fase 1)

```mermaid
erDiagram
  patients ||--o{ clinical_notes : "SOAP; firmada ⇒ solo adendas"
  patients ||--o{ attachments : "XRAY|PHOTO|CONSENT_SCAN|LAB|DOC"
  patients ||--o{ odontograms : "versión por guardado"
  patients ||--o{ perio_charts : ""
  clinical_notes { jsonb soap  timestamptz signed_at  uuid amends_id }
  attachments { text file_key  text sha256  uuid phase_id  text photo_view_code }
  odontograms { int version  enum dentition  jsonb data "teeth.FDI.surfaces M,O,D,V,L + findings EXISTING|PLANNED|DONE" }
  perio_charts { timestamptz recorded_at  jsonb data "6 sitios: PD, MG, CAL, BOP, supuración; movilidad, furca, placa" }
```

## 7.5 Catálogo y presupuestos (Fase 1)

```mermaid
erDiagram
  treatments ||--o{ quote_items : ""
  quotes ||--|{ quote_options : "BASIC|RECOMMENDED|PREMIUM|CUSTOM"
  quote_options ||--|{ quote_items : ""
  quotes ||--o| treatment_plans : "al aceptar"
  treatments { numeric default_price  int duration_min  uuid consent_template_id  uuid checklist_template_id  uuid protocol_template_id  text_arr required_photo_views  jsonb materials  bool lab_required  bool commissionable  uuid warranty_template_id }
  quotes { enum status "DRAFT→SENT→OPENED→ACCEPTED|REJECTED|EXPIRED"  text public_token_hash  int open_count  enum presented_mode "NONE|CALL|VIDEO|IN_PERSON" }
  quote_items { smallint tooth  text_arr surfaces  numeric unit_price  numeric discount_pct  int phase_order }
```

## 7.6 Planes, fases y trazabilidad clínica (Fase 2)

```mermaid
erDiagram
  treatment_plans ||--|{ phases : ""
  phases ||--o{ phase_dependencies : "DAG, min_wait_days"
  phases ||--o{ handoffs : "hecho / pendiente / riesgos + acuse"
  phases ||--o{ checklist_runs : ""
  checklist_runs ||--|{ checklist_answers : "quién y cuándo"
  checklist_templates ||--o{ checklist_runs : ""
  phases ||--o{ consents : "GENERATED|SIGNED_UPLOADED|VOID"
  consent_templates ||--o{ consents : "versión"
  phases { enum status "PENDING|READY|IN_PROGRESS|BLOCKED|STALLED|COMPLETED|CANCELLED"  date target_date  numeric value  text_arr blocked_reasons }
  handoffs { text done_text  text pending_text  text risks_text  uuid ai_summary_id  timestamptz acknowledged_at }
  consents { int template_version  text generated_pdf_key  uuid signed_scan_attachment_id  text scan_sha256 }
```

## 7.7 Colaboración (Fase 2)

```mermaid
erDiagram
  patients ||--o{ interconsults : ""
  patients ||--o{ referrals : "OUT|IN"
  referrals }o--|| data_consents : "THIRD_PARTY_SHARE"
  interconsults { enum status "OPEN|ANSWERED|CLOSED|OVERDUE"  timestamptz due_at "SLA 48 h"  uuid converted_plan_id }
  referrals { text secure_link_token_hash  timestamptz link_expires_at "14 d"  date expected_return_by  jsonb referral_fee  enum status "SENT|SEEN|REPORTED|RETURNED|LOST" }
```

## 7.8 Protocolos (Fase 2)

```mermaid
erDiagram
  protocol_templates ||--o{ protocol_runs : "versión fijada al iniciar"
  protocol_runs ||--|{ scheduled_actions : ""
  protocol_templates { text_arr treatment_ids  jsonb steps "DSL §8.3.4"  int version }
  scheduled_actions { text step_code  timestamptz due_at "ajustado a la ventana de envío"  enum kind  enum status "PENDING|SENT|DONE|SKIPPED|FAILED|CANCELLED"  text idempotency_key "run_id + step_code" }
```

## 7.9 Tareas (Fase 2)

```mermaid
erDiagram
  task_rules ||--o{ tasks : "evento → tarea"
  task_rules { text event_type  jsonb condition  text assignee_strategy  int due_in_hours  text value_expr  text dedupe_key_template  int escalate_after_hours }
  tasks { enum priority "LOW|MEDIUM|HIGH|CRITICAL"  numeric value_usd  enum status "OPEN|IN_PROGRESS|DONE|CANCELLED"  text dedupe_key "UK parcial si está abierta"  timestamptz escalated_at  text outcome }
```

## 7.10 Materiales y esterilización (Fase 4)

```mermaid
erDiagram
  material_products ||--o{ material_lots : ""
  material_lots ||--o{ material_usages : "paciente · pieza · fase"
  sterilizers ||--o{ sterilization_cycles : ""
  sterilization_cycles ||--o{ kit_loads : ""
  kits ||--o{ kit_loads : ""
  kits ||--o{ kit_usages : "paciente · fase · cita"
  material_products { text gtin  text ref  enum kind "IMPLANT|ABUTMENT|GRAFT|MEMBRANE|OTHER" }
  material_lots { text lot  text serial  date expiry_date  enum recall_status "NONE|FLAGGED|CONFIRMED" }
  material_usages { text raw_scan "GS1/HIBC · parser en packages/domain ✔" }
  sterilization_cycles { int cycle_number  enum chemical_indicator  enum biological_indicator  enum status "OK|FAILED|QUARANTINE" }
  kits { text code_qr  enum status "DIRTY→STERILIZING→STERILE→IN_USE"  }
```

## 7.11 Laboratorio (Fase 4)

```mermaid
erDiagram
  labs ||--o{ lab_orders : ""
  lab_orders ||--o{ lab_order_events : "hitos"
  lab_orders { text work_type  date promised_at  date received_at  uuid delivery_appointment_id  enum status "DRAFT…DELIVERED|REMAKE|CANCELLED"  int remake_count  numeric cost  text external_token_hash }
```

## 7.12 Finanzas (Fase 3; `payments` y Deuna ya tienen puerto y adaptador)

```mermaid
erDiagram
  patients ||--o{ charges : ""
  patients ||--o{ payments : "CASH|CARD|LINK|DEUNA_QR|TRANSFER|MEMBERSHIP_CREDIT"
  payments ||--o{ payment_allocations : ""
  charges ||--o{ payment_allocations : ""
  installment_plans ||--|{ installments : ""
  cash_sessions ||--o{ payments : ""
  patients ||--o{ invoices : "SRI"
  commission_rules ||--o{ commission_settlements : ""
  inventory_items ||--o{ stock_movements : "FEFO"
  payments { text provider  text provider_ref "UK con provider"  numeric fee  enum status "PENDING|CONFIRMED|FAILED|REFUNDED"  uuid proof_attachment_id  timestamptz reconciled_at }
  invoices { text access_key "49 dígitos"  enum status "DRAFT|SENT|AUTHORIZED|REJECTED|VOID"  text xml_key  text ride_pdf_key }
  commission_rules { enum basis "COLLECTED|BILLED"  enum type "PERCENT|FIXED"  bool deduct_lab  bool deduct_materials  int priority }
```

## 7.13 Fidelización y CRM (Fases 1 y 3)

```mermaid
erDiagram
  membership_plans ||--o{ memberships : ""
  memberships ||--o{ membership_benefit_usage : ""
  warranty_templates ||--o{ warranties : "ACTIVE|AT_RISK|VOID|EXPIRED"
  patients ||--o{ patient_referrals : "referente"
  patients ||--o{ surveys : "1..5"
  leads }o--o| patients : "conversión"
  campaigns { jsonb segment  text template_code  jsonb stats }
  leads { enum channel "WHATSAPP|INSTAGRAM|FACEBOOK|WEB|REFERRAL|WALKIN"  enum stage "NEW→CONTACTED→EVAL_SCHEDULED→QUOTED→WON|LOST"  text lost_reason }
```

## 7.14 Mensajería, IA y auditoría

```mermaid
erDiagram
  message_templates ||--o{ messages : ""
  opt_outs }o--|| clinics : ""
  ai_runs }o--|| clinics : ""
  audit_logs }o--o| clinics : "✔"
  outbox_events }o--|| clinics : "✔"
  webhook_events }o--o| clinics : "✔ global"
  message_templates { text code  enum category "UTILITY|MARKETING|AUTHENTICATION"  text provider_template_name  enum status "DRAFT|PENDING_APPROVAL|APPROVED|REJECTED" }
  messages { enum direction  text provider_message_id  enum status  numeric cost_usd  bool in_service_window }
  ai_runs { text prompt_version  text model  int tokens_in  int tokens_out  numeric cost_usd  jsonb sources  uuid reviewed_by }
  audit_logs { bigint id PK  enum action  text entity  text entity_id  uuid patient_id  jsonb diff  text ip  text request_id  timestamptz at  text prev_hash  text hash }
  outbox_events { text type  jsonb payload  timestamptz available_at "arrendamiento"  timestamptz processed_at  int attempts }
```

**Otras transversales de la Fase 0 ✔**:
- `idempotency_keys`, por `(clinic_id, actor_user_id, key)`;
- `pricing_config`: tarifas de terceros con margen del proveedor (por defecto 0 %), donde `clinic_id NULL` es la tarifa de la plataforma (regla 23.8).
