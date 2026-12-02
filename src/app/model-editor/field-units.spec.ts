import { FormlyFieldConfig } from '@ngx-formly/core';
import { fieldUnit, hasKnownUnit } from './field-units';
import { ModelFieldConfig } from './model';

describe('field units', () => {
  it('knows the unit of every number field', () => {
    const missing = new Set<string>();
    const walk = (fields: FormlyFieldConfig[]) => {
      for (const f of fields) {
        if (
          f.type === 'number' &&
          f.key != null &&
          typeof f.props?.['unit'] !== 'string' &&
          !hasKnownUnit(String(f.key))
        ) {
          missing.add(String(f.key));
        }
        if (f.fieldGroup) walk(f.fieldGroup);
        if (f.fieldArray && typeof f.fieldArray === 'object') {
          walk((f.fieldArray as FormlyFieldConfig).fieldGroup ?? []);
        }
      }
    };
    walk(ModelFieldConfig);
    // Add new number fields' keys to `UNITS` in field-units.ts.
    expect([...missing]).toEqual([]);
  });

  it('reads the unit from the key, or the field itself', () => {
    const field = (key: string, props: Record<string, unknown>) =>
      ({ key, type: 'number', props }) as FormlyFieldConfig;
    expect(fieldUnit(field('depth', { label: 'depth' }))).toBe('mm');
    expect(fieldUnit(field('feedRate', { label: 'feed' }))).toBe('mm/min');
    expect(fieldUnit(field('flutes', { label: 'flutes' }))).toBeNull();
    // A column of a row: no room for it.
    expect(fieldUnit(field('x', {}))).toBeNull();
    expect(fieldUnit(field('lineSpacing', { label: 'l', unit: '×' }))).toBe(
      '×',
    );
    expect(fieldUnit(field('depth', { label: 'd', unit: '' }))).toBeNull();
  });
});
