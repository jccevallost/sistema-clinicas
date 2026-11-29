import { FDI_GROUPS, SERVICE_CATALOG } from '@dental/shared';
import { money } from './PracticeUI';

export function ServiceOptions() {
  return (
    <>
      {SERVICE_CATALOG.map((service) => (
        <option key={service.code} value={service.code}>
          {service.name} · {money(service.cents)}
        </option>
      ))}
    </>
  );
}
export function ToothOptions({ required = false }: { required?: boolean }) {
  return (
    <>
      <option value="">{required ? 'Seleccionar pieza' : 'Sin pieza'}</option>
      {FDI_GROUPS.map((group) => (
        <optgroup key={group.label} label={group.label}>
          {group.teeth.map((tooth) => (
            <option value={tooth} key={tooth}>
              {tooth}
            </option>
          ))}
        </optgroup>
      ))}
    </>
  );
}
