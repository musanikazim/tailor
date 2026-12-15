import { describe, expect, it } from 'vitest';
import {
  buildVersion,
  checkFormValues,
  fieldLabel,
  type FieldDefinition,
  type FormLayout,
} from '../src/forms.js';

const fields: FieldDefinition[] = [
  {
    key: 'chest',
    type: 'measurement',
    labelEn: 'Chest',
    labelUr: 'چھاتی',
    unit: 'inch',
    basis: 'body',
    min: '20',
    max: '70',
    options: [],
  },
  {
    key: 'collar',
    type: 'single_choice',
    labelEn: 'Collar',
    labelUr: null,
    unit: null,
    basis: null,
    min: null,
    max: null,
    options: [
      { key: 'collar', labelEn: 'Collar', labelUr: 'کالر' },
      { key: 'ban', labelEn: 'Ban', labelUr: 'بین' },
    ],
  },
  {
    key: 'pockets',
    type: 'multiple_choice',
    labelEn: 'Pockets',
    labelUr: null,
    unit: null,
    basis: null,
    min: null,
    max: null,
    options: [
      { key: 'front', labelEn: 'Front', labelUr: null },
      { key: 'side', labelEn: 'Side', labelUr: null },
    ],
  },
  {
    key: 'lining',
    type: 'yes_no',
    labelEn: 'Lining',
    labelUr: null,
    unit: null,
    basis: null,
    min: null,
    max: null,
    options: [],
  },
  {
    key: 'buttons',
    type: 'number',
    labelEn: 'Buttons',
    labelUr: null,
    unit: null,
    basis: null,
    min: '1',
    max: '12',
    options: [],
  },
  {
    key: 'remark',
    type: 'text',
    labelEn: 'Remark',
    labelUr: null,
    unit: null,
    basis: null,
    min: null,
    max: null,
    options: [],
  },
];

const layout: FormLayout = {
  groups: [
    { titleEn: 'Measurements', titleUr: 'ناپ', fields: [{ key: 'chest', required: true }] },
    {
      titleEn: 'Style',
      titleUr: null,
      fields: [
        { key: 'collar', required: true },
        { key: 'pockets', required: false },
        { key: 'lining', required: false },
        { key: 'buttons', required: false },
        { key: 'remark', required: false },
      ],
    },
  ],
};

describe('fieldLabel (FRM-4)', () => {
  it('uses Urdu when given and falls back to English', () => {
    expect(fieldLabel(fields[0]!, 'ur')).toBe('چھاتی');
    expect(fieldLabel(fields[1]!, 'ur')).toBe('Collar');
    expect(fieldLabel(fields[0]!, 'en')).toBe('Chest');
  });
});

describe('buildVersion (FRM-10)', () => {
  it('copies each field definition into the version, so later edits do not change it', () => {
    const version = buildVersion(layout, fields);
    expect(version.groups[0]!.fields[0]).toMatchObject({
      key: 'chest',
      labelEn: 'Chest',
      required: true,
    });
    fields[0]!.labelEn = 'Changed later';
    expect(version.groups[0]!.fields[0]!.labelEn).toBe('Chest');
    fields[0]!.labelEn = 'Chest';
  });

  it('refuses a layout with unknown, hidden or repeated fields', () => {
    expect(() =>
      buildVersion(
        { groups: [{ titleEn: 'A', titleUr: null, fields: [{ key: 'nope', required: false }] }] },
        fields,
      ),
    ).toThrow(/nope/);
    const hidden = fields.map((f) => (f.key === 'chest' ? { ...f, hidden: true } : f));
    expect(() => buildVersion(layout, hidden)).toThrow(/chest/);
    const twice: FormLayout = {
      groups: [
        {
          titleEn: 'A',
          titleUr: null,
          fields: [
            { key: 'chest', required: false },
            { key: 'chest', required: false },
          ],
        },
      ],
    };
    expect(() => buildVersion(twice, fields)).toThrow(/chest/);
  });

  it('refuses an empty form', () => {
    expect(() => buildVersion({ groups: [] }, fields)).toThrow();
  });
});

describe('checkFormValues (FRM-3, FRM-5, FRM-6, FRM-7)', () => {
  const version = buildVersion(layout, fields);

  it('refuses a missing required field', () => {
    const result = checkFormValues(version, { collar: 'ban' });
    expect(result.errors).toEqual([{ key: 'chest', code: 'REQUIRED' }]);
  });

  it('saves measurements by key with the canonical value and unit', () => {
    const result = checkFormValues(version, {
      chest: { value: '40¼', unit: 'inch' },
      collar: 'ban',
    });
    expect(result.errors).toEqual([]);
    expect(result.values.chest).toEqual({ value: '40.25', unit: 'inch' });
  });

  it('warns, without refusing, when a value is outside its limits', () => {
    const result = checkFormValues(version, {
      chest: { value: '80', unit: 'inch' },
      collar: 'ban',
      buttons: '20',
    });
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([
      { key: 'chest', code: 'ABOVE_MAX' },
      { key: 'buttons', code: 'ABOVE_MAX' },
    ]);
  });

  it('checks each field type', () => {
    const result = checkFormValues(version, {
      chest: { value: '40.3', unit: 'inch' },
      collar: 'zip',
      pockets: ['front', 'back'],
      lining: 'yes',
      buttons: 'six',
      remark: 42,
    });
    expect(result.errors).toEqual([
      { key: 'chest', code: 'NOT_QUARTER_STEP' },
      { key: 'collar', code: 'UNKNOWN_OPTION' },
      { key: 'pockets', code: 'UNKNOWN_OPTION' },
      { key: 'lining', code: 'INVALID' },
      { key: 'buttons', code: 'INVALID' },
      { key: 'remark', code: 'INVALID' },
    ]);
  });

  it('keeps valid values of every type and drops unknown keys', () => {
    const result = checkFormValues(version, {
      chest: { value: '40', unit: 'inch' },
      collar: 'collar',
      pockets: ['side', 'front'],
      lining: true,
      buttons: '6',
      remark: ' Slim fit ',
      unknown: 'x',
    });
    expect(result.errors).toEqual([]);
    expect(result.values).toEqual({
      chest: { value: '40', unit: 'inch' },
      collar: 'collar',
      pockets: ['side', 'front'],
      lining: true,
      buttons: '6',
      remark: 'Slim fit',
    });
  });

  it('treats empty text, empty lists and missing yes/no as not filled in', () => {
    const result = checkFormValues(version, {
      chest: { value: '', unit: 'inch' },
      collar: '',
      pockets: [],
    });
    expect(result.errors).toEqual([
      { key: 'chest', code: 'REQUIRED' },
      { key: 'collar', code: 'REQUIRED' },
    ]);
  });
});
