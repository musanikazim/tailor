import { describe, expect, it } from 'vitest';
import { alteredValues, copyValues } from '../src/copy.js';
import type { FormVersionDefinition } from '../src/forms.js';

const field = (key: string, type: string, extra: object = {}) => ({
  key,
  type,
  labelEn: key,
  labelUr: null,
  unit: type === 'measurement' ? 'inch' : null,
  basis: null,
  min: null,
  max: null,
  options: [],
  required: false,
  ...extra,
});

const shirt = {
  groups: [
    {
      titleEn: 'Shirt',
      titleUr: null,
      fields: [
        field('shirt_length', 'measurement'),
        field('shirt_chest', 'measurement'),
        field('collar', 'single_choice', {
          options: [{ key: 'band', labelEn: 'Band', labelUr: null }],
        }),
        field('photo', 'image'),
      ],
    },
  ],
} as FormVersionDefinition;

const kurta = {
  groups: [
    {
      titleEn: 'Kurta',
      titleUr: null,
      fields: [
        field('kurta_length', 'measurement'),
        field('kurta_chest', 'measurement'),
        field('collar', 'single_choice', {
          options: [{ key: 'round', labelEn: 'Round', labelUr: null }],
        }),
      ],
    },
  ],
} as FormVersionDefinition;

const values = {
  shirt_length: { value: '29', unit: 'inch' },
  shirt_chest: { value: '42', unit: 'inch' },
  collar: 'band',
  photo: '01900000-0000-7000-8000-000000000001',
};

describe('copyValues (ORD-8, ORD-9)', () => {
  it('copies to the same form by key, leaving out photos', () => {
    expect(copyValues(values, shirt, true, [])).toEqual({
      shirt_length: { value: '29', unit: 'inch' },
      shirt_chest: { value: '42', unit: 'inch' },
      collar: 'band',
    });
  });

  it('copies to another garment through field links only', () => {
    const links = [['shirt_chest', 'kurta_chest']] as const;
    // kurta_length has no link, and the shared "collar" key is not a link.
    expect(copyValues(values, kurta, false, links)).toEqual({
      kurta_chest: { value: '42', unit: 'inch' },
    });
  });

  it('follows links in both directions', () => {
    expect(copyValues(values, kurta, false, [['kurta_length', 'shirt_length']])).toEqual({
      kurta_length: { value: '29', unit: 'inch' },
    });
  });

  it('leaves out values the target field cannot take', () => {
    const links = [['collar', 'collar']] as const;
    // "band" is not an option on the kurta collar.
    expect(copyValues(values, kurta, false, links)).toEqual({});
  });
});

describe('alteredValues (ORD-10)', () => {
  it('applies alterations in order and is null when nothing was altered', () => {
    expect(alteredValues(values, [])).toBeNull();
    expect(alteredValues(values, [{}])).toBeNull();
    expect(
      alteredValues(values, [
        { shirt_chest: { value: '43', unit: 'inch' } },
        { shirt_chest: { value: '43.5', unit: 'inch' } },
      ]),
    ).toEqual({ ...values, shirt_chest: { value: '43.5', unit: 'inch' } });
  });
});
