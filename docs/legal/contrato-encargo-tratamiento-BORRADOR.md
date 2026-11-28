# Contrato de encargo de tratamiento de datos personales — BORRADOR

> **Borrador técnico para revisión de un abogado. No usar con clínicas sin validación legal** (LOPDP Ecuador y su reglamento).

**Partes**: la clínica (responsable del tratamiento) y New Era Software Ecuador (encargado del tratamiento).

Cláusulas a desarrollar:
1. **Objeto**: tratamiento de datos de pacientes, incluidos **datos de salud** (categoría sensible), solo para prestar el servicio de la plataforma.
2. **Instrucciones**: el encargado trata los datos solo según las instrucciones documentadas del responsable.
3. **Confidencialidad** del personal del encargado.
4. **Medidas de seguridad**:
   - cifrado en tránsito y en reposo;
   - aislamiento por clínica (RLS);
   - auditoría inmutable de lecturas y cambios;
   - 2FA para el Dueño;
   - respaldos cifrados con prueba de restauración.

   Referencia: docs/ARQUITECTURA.md §5.
5. **Subencargados**: AWS (región São Paulo, Brasil — **evaluar la transferencia internacional**), Meta (WhatsApp, cuando se active), DEUNA / Banco Pichincha (pagos), proveedor de facturación SRI y proveedor de IA (desactivado por defecto; sin datos identificables, sin entrenamiento).
6. **Derechos de los titulares** (acceso, rectificación, eliminación, oposición y portabilidad): exportación por paciente en PDF + JSON.
7. **Notificación de brechas**: plazo y contenido.
8. **Retención y devolución**: exportación completa disponible siempre; al terminar el contrato, 90 días de solo lectura y exportación (§15); luego, eliminación certificada.
9. **Auditorías** del responsable sobre el encargado.
10. **Consentimientos**: la clínica obtiene los consentimientos (tratamiento, WhatsApp, marketing por separado y terceros por derivación); la plataforma los registra (`data_consents`).
