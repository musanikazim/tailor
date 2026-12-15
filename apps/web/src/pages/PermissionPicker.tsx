import { useTranslation } from 'react-i18next';
import { PERMISSIONS, type PermissionGroup } from '@tailor/rules';
import { Checkbox } from '@tailor/ui';

const GROUPS: PermissionGroup[] = [
  'customers',
  'orders',
  'work',
  'payments',
  'administration',
  'insight',
];

/** Tick boxes for every permission, grouped as in the BRD (ACC-5). */
export function PermissionPicker({
  value,
  onChange,
}: {
  value: string[];
  onChange: (next: string[]) => void;
}) {
  const { t } = useTranslation();
  const toggle = (key: string, on: boolean) =>
    onChange(on ? [...value, key] : value.filter((k) => k !== key));

  return (
    <div className="tl-grid">
      {GROUPS.map((group) => (
        <fieldset
          key={group}
          style={{
            border: '1px solid var(--tl-border)',
            borderRadius: 'var(--tl-radius)',
            marginBlockEnd: '1rem',
          }}
        >
          <legend style={{ fontWeight: 600 }}>{t(`permissionGroups.${group}`)}</legend>
          {PERMISSIONS.filter((p) => p.group === group).map((p) => (
            <Checkbox
              key={p.key}
              label={
                <>
                  {t(`permissions.${p.key}`)}
                  {p.sensitive && <span className="tl-muted"> ({t('roles.sensitive')})</span>}
                </>
              }
              checked={value.includes(p.key)}
              onChange={(e) => toggle(p.key, e.target.checked)}
            />
          ))}
        </fieldset>
      ))}
    </div>
  );
}
