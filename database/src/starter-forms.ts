import { buildVersion, type FieldDefinition, type FormLayout } from '@tailor/rules';
import type { Prisma } from './generated/client.js';

/**
 * Starter forms copied into every new shop (BRD, "Starter forms").
 *
 * DRAFT: the fields, limits and Urdu labels must be checked by a working
 * tailor before the pilot. Everything here is plain data, so a change is an
 * edit to the tables below. Shops can also change their copy on screen.
 *
 * Each garment has its own fields (shirt_chest, pants_waist, ...), because the
 * same word can mean a different measurement on another garment. Fields that
 * mean the same thing are linked, so values can be copied between garments (FRM-9).
 */

type Basis = 'body' | 'finished';

/** Measurement kinds: English, Urdu, body or finished garment, limits in inches. */
const KINDS: Record<string, [string, string, Basis, number, number]> = {
  length: ['Length', 'لمبائی', 'finished', 10, 70],
  shoulder: ['Shoulder', 'تیرا', 'body', 10, 30],
  sleeve: ['Sleeve', 'آستین', 'finished', 5, 40],
  chest: ['Chest', 'چھاتی', 'body', 20, 70],
  bust: ['Bust', 'سینہ', 'body', 20, 70],
  waist: ['Waist', 'کمر', 'body', 20, 70],
  hip: ['Hip', 'ہپ', 'body', 20, 70],
  neck: ['Neck', 'گلا', 'body', 10, 25],
  cuff: ['Cuff', 'کف', 'finished', 4, 20],
  daman: ['Daman', 'دامن', 'finished', 15, 80],
  armhole: ['Armhole', 'بغل', 'body', 10, 30],
  thigh: ['Thigh', 'ران', 'body', 12, 45],
  knee: ['Knee', 'گھٹنا', 'body', 10, 35],
  bottom: ['Bottom', 'پائنچہ', 'finished', 5, 30],
  rise: ['Rise', 'رائز', 'finished', 6, 20],
  inseam: ['Inseam', 'اندرونی لمبائی', 'finished', 15, 45],
  shalwar_length: ['Shalwar length', 'شلوار کی لمبائی', 'finished', 20, 50],
  shalwar_bottom: ['Shalwar bottom', 'شلوار کا پائنچہ', 'finished', 5, 30],
  pajama_length: ['Pajama length', 'پاجامے کی لمبائی', 'finished', 20, 50],
  pajama_bottom: ['Pajama bottom', 'پاجامے کا پائنچہ', 'finished', 5, 30],
  trouser_length: ['Trouser length', 'ٹراؤزر کی لمبائی', 'finished', 20, 50],
  trouser_bottom: ['Trouser bottom', 'ٹراؤزر کا پائنچہ', 'finished', 5, 30],
  front_neck_depth: ['Front neck depth', 'سامنے گلے کی گہرائی', 'finished', 2, 15],
  back_neck_depth: ['Back neck depth', 'پیچھے گلے کی گہرائی', 'finished', 1, 15],
};

/** A choice field: key part, English, Urdu, options as [key, English, Urdu], several allowed. */
type Choice = [string, string, string, [string, string, string][], boolean?];

const CHOICES: Record<string, Choice> = {
  collar_or_ban: [
    'collar',
    'Collar or ban',
    'کالر یا بین',
    [
      ['collar', 'Collar', 'کالر'],
      ['ban', 'Ban', 'بین'],
    ],
  ],
  collar_type: [
    'collar',
    'Collar type',
    'کالر کی قسم',
    [
      ['classic', 'Classic', 'سادہ'],
      ['button_down', 'Button down', 'بٹن ڈاؤن'],
      ['cutaway', 'Cutaway', 'کٹ اوے'],
    ],
  ],
  cuff_type: [
    'cuff_type',
    'Cuff type',
    'کف کی قسم',
    [
      ['single', 'Single', 'سنگل'],
      ['double', 'Double', 'ڈبل'],
      ['round', 'Round', 'گول'],
    ],
  ],
  pockets: [
    'pockets',
    'Pockets',
    'جیبیں',
    [
      ['front', 'Front', 'سامنے'],
      ['side', 'Side', 'سائیڈ'],
      ['chest', 'Chest', 'سینے پر'],
    ],
    true,
  ],
  pocket: [
    'pocket',
    'Pocket',
    'جیب',
    [
      ['none', 'None', 'کوئی نہیں'],
      ['one', 'One', 'ایک'],
      ['two', 'Two', 'دو'],
    ],
  ],
  daman_shape: [
    'daman_shape',
    'Daman shape',
    'دامن کی شکل',
    [
      ['straight', 'Straight', 'سیدھا'],
      ['round', 'Round', 'گول'],
    ],
  ],
  shalwar_or_trouser: [
    'bottom_wear',
    'Shalwar or trouser',
    'شلوار یا ٹراؤزر',
    [
      ['shalwar', 'Shalwar', 'شلوار'],
      ['trouser', 'Trouser', 'ٹراؤزر'],
    ],
  ],
  fit: [
    'fit',
    'Fit',
    'فٹنگ',
    [
      ['regular', 'Regular', 'ریگولر'],
      ['slim', 'Slim', 'سلم'],
      ['loose', 'Loose', 'ڈھیلا'],
    ],
  ],
  pleats: [
    'pleats',
    'Pleats',
    'پلیٹس',
    [
      ['none', 'None', 'کوئی نہیں'],
      ['single', 'Single', 'سنگل'],
      ['double', 'Double', 'ڈبل'],
    ],
  ],
  pocket_style: [
    'pocket_style',
    'Pocket style',
    'جیب کا انداز',
    [
      ['slant', 'Slant', 'ترچھی'],
      ['straight', 'Straight', 'سیدھی'],
      ['jeans', 'Jeans', 'جینز'],
    ],
  ],
  neck_shape: [
    'neck_shape',
    'Neck shape',
    'گلے کی شکل',
    [
      ['v', 'V neck', 'وی گلا'],
      ['round', 'Round', 'گول'],
      ['ban', 'Ban', 'بین'],
    ],
  ],
  buttons: [
    'buttons',
    'Buttons',
    'بٹن',
    [
      ['five', 'Five', 'پانچ'],
      ['six', 'Six', 'چھ'],
      ['seven', 'Seven', 'سات'],
    ],
  ],
  neckline: [
    'neckline',
    'Neckline',
    'گلے کا ڈیزائن',
    [
      ['round', 'Round', 'گول'],
      ['v', 'V neck', 'وی'],
      ['square', 'Square', 'چوکور'],
      ['boat', 'Boat', 'بوٹ'],
    ],
  ],
  sleeve_style: [
    'sleeve_style',
    'Sleeve style',
    'آستین کا انداز',
    [
      ['full', 'Full', 'پوری'],
      ['three_quarter', 'Three quarter', 'تین چوتھائی'],
      ['half', 'Half', 'آدھی'],
      ['sleeveless', 'Sleeveless', 'بغیر آستین'],
    ],
  ],
  lining: [
    'lining',
    'Lining',
    'استر',
    [
      ['yes', 'Yes', 'ہاں'],
      ['no', 'No', 'نہیں'],
    ],
  ],
};

interface StarterForm {
  prefix: string;
  nameEn: string;
  nameUr: string;
  measurements: string[];
  choices: string[];
}

const FORMS: StarterForm[] = [
  {
    prefix: 'sk',
    nameEn: 'Shalwar Kameez',
    nameUr: 'شلوار قمیض',
    measurements: [
      'length',
      'shoulder',
      'sleeve',
      'chest',
      'waist',
      'hip',
      'neck',
      'cuff',
      'daman',
      'shalwar_length',
      'shalwar_bottom',
    ],
    choices: ['collar_or_ban', 'cuff_type', 'pockets', 'daman_shape', 'shalwar_or_trouser'],
  },
  {
    prefix: 'kp',
    nameEn: 'Kurta Pajama',
    nameUr: 'کرتا پاجامہ',
    measurements: [
      'length',
      'shoulder',
      'sleeve',
      'chest',
      'waist',
      'neck',
      'cuff',
      'daman',
      'pajama_length',
      'pajama_bottom',
    ],
    choices: ['collar_or_ban', 'pockets', 'daman_shape'],
  },
  {
    prefix: 'shirt',
    nameEn: 'Shirt',
    nameUr: 'شرٹ',
    measurements: ['length', 'shoulder', 'sleeve', 'chest', 'waist', 'neck', 'cuff'],
    choices: ['collar_type', 'cuff_type', 'pocket', 'fit'],
  },
  {
    prefix: 'pants',
    nameEn: 'Pants',
    nameUr: 'پینٹ',
    measurements: ['length', 'waist', 'hip', 'thigh', 'knee', 'bottom', 'rise', 'inseam'],
    choices: ['pleats', 'pocket_style'],
  },
  {
    prefix: 'wc',
    nameEn: 'Waistcoat',
    nameUr: 'واسکٹ',
    measurements: ['length', 'shoulder', 'chest', 'waist', 'neck'],
    choices: ['neck_shape', 'buttons', 'pockets'],
  },
  {
    prefix: 'ladies',
    nameEn: "Ladies' Dress",
    nameUr: 'زنانہ لباس',
    measurements: [
      'length',
      'shoulder',
      'sleeve',
      'bust',
      'waist',
      'hip',
      'armhole',
      'front_neck_depth',
      'back_neck_depth',
      'trouser_length',
      'trouser_bottom',
    ],
    choices: ['neckline', 'sleeve_style', 'lining'],
  },
  {
    prefix: 'generic',
    nameEn: 'Generic',
    nameUr: 'عام',
    measurements: ['length', 'shoulder', 'sleeve', 'chest', 'waist', 'hip'],
    choices: [],
  },
];

/** Kinds that mean the same on every garment, so their fields are linked. Lengths are not. */
const LINKED_KINDS = ['shoulder', 'sleeve', 'chest', 'waist', 'hip', 'neck', 'cuff', 'daman'];
/** Other pairs of kinds that may be copied between garments. */
const LINKED_PAIRS: [string, string][] = [
  ['shalwar_length', 'pajama_length'],
  ['shalwar_bottom', 'pajama_bottom'],
];

/** Every field of the starter forms, with the kind it was made from. */
export function starterFields(): { field: FieldDefinition; kind: string }[] {
  const fields: { field: FieldDefinition; kind: string }[] = [];
  for (const form of FORMS) {
    for (const kind of form.measurements) {
      const [labelEn, labelUr, basis, min, max] = KINDS[kind]!;
      fields.push({
        kind,
        field: {
          key: `${form.prefix}_${kind}`,
          type: 'measurement',
          labelEn,
          labelUr,
          unit: 'inch',
          basis,
          min: String(min),
          max: String(max),
          options: [],
        },
      });
    }
    for (const name of form.choices) {
      const [part, labelEn, labelUr, options, multiple] = CHOICES[name]!;
      fields.push({
        kind: name,
        field: {
          key: `${form.prefix}_${part}`,
          type: multiple ? 'multiple_choice' : 'single_choice',
          labelEn,
          labelUr,
          unit: null,
          basis: null,
          min: null,
          max: null,
          options: options.map(([key, en, ur]) => ({ key, labelEn: en, labelUr: ur })),
        },
      });
    }
  }
  return fields;
}

/** The layout of each starter form: measurements first, then style choices. */
export function starterLayouts(): { nameEn: string; nameUr: string; layout: FormLayout }[] {
  return FORMS.map((form) => {
    const keyOf = (kind: string) =>
      form.measurements.includes(kind)
        ? `${form.prefix}_${kind}`
        : `${form.prefix}_${CHOICES[kind]![0]}`;
    const groups: FormLayout['groups'] = [
      {
        titleEn: 'Measurements',
        titleUr: 'ناپ',
        // Only the length is required; the tailor decides what else is needed.
        fields: form.measurements.map((kind) => ({
          key: keyOf(kind),
          required: kind === 'length',
        })),
      },
    ];
    if (form.choices.length > 0) {
      groups.push({
        titleEn: 'Style',
        titleUr: 'ڈیزائن',
        fields: form.choices.map((name) => ({ key: keyOf(name), required: false })),
      });
    }
    return { nameEn: form.nameEn, nameUr: form.nameUr, layout: { groups } };
  });
}

/** Pairs of field keys to link, each pair once. */
export function starterLinks(): [string, string][] {
  const byKind = new Map<string, string[]>();
  for (const { field, kind } of starterFields()) {
    if (field.type !== 'measurement') continue;
    byKind.set(kind, [...(byKind.get(kind) ?? []), field.key]);
  }
  const pairs: [string, string][] = [];
  const linkAll = (keys: string[]) => {
    for (let i = 0; i < keys.length; i++)
      for (let j = i + 1; j < keys.length; j++) pairs.push([keys[i]!, keys[j]!]);
  };
  for (const kind of LINKED_KINDS) linkAll(byKind.get(kind) ?? []);
  for (const [a, b] of LINKED_PAIRS)
    for (const x of byKind.get(a) ?? []) for (const y of byKind.get(b) ?? []) pairs.push([x, y]);
  return pairs;
}

/**
 * Copies the starter fields and forms into a new shop and publishes version 1
 * of each form. Must run inside a transaction where app.shop_id is shopId.
 */
export async function insertStarterForms(
  tx: Prisma.TransactionClient,
  shopId: string,
): Promise<void> {
  const fields = starterFields().map((f) => f.field);
  await tx.field.createMany({
    data: fields.map((f) => ({
      shopId,
      key: f.key,
      type: f.type,
      labelEn: f.labelEn,
      labelUr: f.labelUr,
      unit: f.unit,
      basis: f.basis,
      min: f.min,
      max: f.max,
      options: f.options as unknown as Prisma.InputJsonValue,
    })),
  });
  const ids = new Map(
    // Filtered by shop as well as by row security, so this also works with the
    // migration role (seed, load test), which is not limited to one shop.
    (await tx.field.findMany({ where: { shopId }, select: { id: true, key: true } })).map((f) => [
      f.key,
      f.id,
    ]),
  );
  // Links are stored in both directions, so either field finds the other.
  await tx.fieldLink.createMany({
    data: starterLinks().flatMap(([a, b]) => [
      { shopId, fieldId: ids.get(a)!, compatibleFieldId: ids.get(b)! },
      { shopId, fieldId: ids.get(b)!, compatibleFieldId: ids.get(a)! },
    ]),
  });
  for (const starter of starterLayouts()) {
    const layout = starter.layout as unknown as Prisma.InputJsonValue;
    const form = await tx.form.create({
      data: { shopId, nameEn: starter.nameEn, nameUr: starter.nameUr, layout },
    });
    await tx.formVersion.create({
      data: {
        shopId,
        formId: form.id,
        versionNo: 1,
        nameEn: starter.nameEn,
        nameUr: starter.nameUr,
        definition: buildVersion(starter.layout, fields) as unknown as Prisma.InputJsonValue,
        layout,
      },
    });
  }
}
