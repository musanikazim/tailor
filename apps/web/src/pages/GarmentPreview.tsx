import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  fieldLabel,
  parseMeasurement,
  type FormVersionDefinition,
  type Language,
  type MeasurementUnit,
} from '@tailor/rules';
import { Button, Dialog, SelectField } from '@tailor/ui';

type Shape = 'shirt' | 'pants' | 'vest' | 'tunic' | 'dress';
function shapeFor(name: string): Shape {
  if (/waistcoat|vest/i.test(name)) return 'vest';
  if (/kurta|kameez|kurti/i.test(name)) return 'tunic';
  if (/dress|frock/i.test(name)) return 'dress';
  if (/pant|trouser|shalwar|pajama/i.test(name)) return 'pants';
  return 'shirt';
}
interface Garment {
  name: string;
  values: Record<string, unknown>;
  fabric?: string | undefined;
}
function Drawing({ shape, values, fabric }: { shape: Shape } & Omit<Garment, 'name'>) {
  const id = 'swatch' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const pants = shape === 'pants';
  const long = shape === 'tunic' || shape === 'dress';
  const vest = shape === 'vest';
  // Read compound field names first so a trouser length cannot resize the top.
  const lower = /(?:shalwar|trouser|pajama)_(?:length|bottom)$/;
  const sizes = new Map<string, number>();
  for (const [key, value] of Object.entries(values)) {
    if (
      !value ||
      typeof value !== 'object' ||
      !('value' in value) ||
      typeof value.value !== 'string'
    )
      continue;
    const unit = 'unit' in value && value.unit === 'cm' ? 'cm' : 'inch';
    const parsed = parseMeasurement(value.value, unit);
    if (!parsed.ok) continue;
    const kind = key.match(/(?:front|back)_neck_depth$/)?.[0] ?? key.split('_').at(-1)!;
    sizes.set(
      (lower.test(key) ? 'lower_' : '') + kind,
      Number(parsed.value) / (unit === 'cm' ? 2.54 : 1),
    );
  }
  // A smooth scale keeps large and small garments in frame without a hard cut-off.
  function size(key: string, base: number) {
    const ratio = (sizes.get(key) ?? base) / base;
    return 1 + 0.36 * Math.tanh((ratio - 1) * 2.6);
  }
  const w = 44 * size(pants ? 'waist' : sizes.has('bust') ? 'bust' : 'chest', pants ? 34 : 40);
  const waist = 40 * size('waist', 34);
  const hip = (pants ? 50 : 47) * size('hip', 40);
  const hem =
    shape === 'dress' ? hip + 23 : long ? 55 * size('daman', 24) : sizes.has('hip') ? hip : w;
  const h = (long ? 174 : vest ? 134 : 157) * size('length', long ? 41 : vest ? 26 : 30);
  const shoulder = 45 * size('shoulder', 17);
  const sleeve = 123 * size('sleeve', 24);
  const cuff = 11 * size('cuff', 9);
  const arm = 53 * size('armhole', 18);
  const neck = 16 * size('neck', 16);
  const front = (vest ? 52 : 22) * size('front_neck_depth', 6);
  const back = 10 * size('back_neck_depth', 4);
  const paired = sizes.has('lower_length') || sizes.has('lower_bottom');
  const bottom = 176 * size(paired ? 'lower_length' : 'length', 40);
  const foot = 10 + 32 * size(paired ? 'lower_bottom' : 'bottom', 16);
  const thigh = 48 * size('thigh', 24);
  const knee = 40 * size('knee', 18);
  const rise = 58 * size('rise', 11);
  const crotch = rise + 32 * (1 - size('inseam', 30));
  const mid = (crotch + bottom) / 2;
  const fill = fabric ? 'url(#' + id + ')' : 'var(--tl-status-peach)';
  return (
    <svg preserveAspectRatio="none" viewBox="-106 0 212 260" aria-hidden="true" data-shape={shape}>
      <defs>
        <pattern id={id} width="70" height="70" patternUnits="userSpaceOnUse">
          {fabric && (
            <image href={fabric} width="70" height="70" preserveAspectRatio="xMidYMid slice" />
          )}
        </pattern>
      </defs>
      <g
        stroke="var(--tl-maroon)"
        strokeWidth="1.6"
        strokeLinejoin="round"
        fill={fill}
        transform="translate(0 12)"
      >
        {pants ? (
          <>
            <path
              d={`M${-w} 5 H${w} Q${hip} 28 ${hip} ${rise * 0.7} L${thigh} ${crotch} L${knee} ${mid} L${foot} ${bottom} H10 L0 ${crotch} L-10 ${bottom} H${-foot} L${-knee} ${mid} L${-thigh} ${crotch} L${-hip} ${rise * 0.7} Q${-hip} 28 ${-w} 5Z`}
            />
            <path
              fill="none"
              d={`M${-w} 16 H${w} M0 16 V${rise - 4} Q9 ${rise - 7} 9 24 V16 M${-hip + 4} 39 l16 -21 M${hip - 4} 39 l-16 -21 M-10 ${bottom - 7} H${-foot} M10 ${bottom - 7} H${foot}`}
            />
            {[-1, 1].map((side) => (
              <path
                key={side}
                fill="none"
                strokeDasharray="4 3"
                d={`M${side * 23} 40 L${side * knee * 0.58} ${mid} L${(side * (foot + 10)) / 2} ${bottom}`}
              />
            ))}
          </>
        ) : (
          <>
            {!vest &&
              [-1, 1].map((side) => (
                <g key={side} transform={`scale(${side} 1)`}>
                  <path
                    d={`M${shoulder} 15 Q${shoulder + 9} 16 ${81 + cuff} ${sleeve} L${81 - cuff} ${sleeve + 6} L${w - 6} ${arm}Z`}
                  />
                  <path d={`M${81 - cuff} ${sleeve + 6} l${2 * cuff} -6 2 9 ${-2 * cuff} 6Z`} />
                </g>
              ))}
            <path
              d={`M${-neck} 4 L${-shoulder} 15 Q${vest ? -w + 14 : -w - 4} 38 ${-w} ${arm} L${-waist} ${arm + (h - arm) * 0.38} L${-hip} ${arm + (h - arm) * 0.72} L${-hem} ${h} Q0 ${h + 10} ${hem} ${h} L${hip} ${arm + (h - arm) * 0.72} L${waist} ${arm + (h - arm) * 0.38} L${w} ${arm} Q${vest ? w - 14 : w + 4} 38 ${shoulder} 15 L${neck} 4 ${vest ? 'L0 ' + front : 'Q0 ' + front * 2} Z`}
            />
            {!vest && (
              <path
                d={`M${-neck} 4 L${-neck - 5} 17 L-9 ${front + 7} L0 ${front} L9 ${front + 7} L${neck + 5} 17 L${neck} 4 Q0 ${back * 2} ${-neck} 4Z`}
              />
            )}
            <path
              strokeDasharray="3 2"
              d={`M0 ${front} V${long ? 83 : h + 4} M${-hem + 2} ${h - 6} Q0 ${h + 4} ${hem - 2} ${h - 6}`}
              fill="none"
            />
            {[36, 56, 76, 96, 116, 136]
              .filter((y) => y < h - 7 && (!long || y < 84) && (!vest || y > 54))
              .map((y) => (
                <circle key={y} cx="0" cy={y} r="2.3" fill="var(--tl-cream)" />
              ))}
          </>
        )}
      </g>
    </svg>
  );
}

function Photo({ name, values, fabric, initial }: { initial: Shape } & Garment) {
  const { t } = useTranslation();
  const [person, setPerson] = useState('');
  const [swatch, setSwatch] = useState('');
  const [x, setX] = useState(0),
    [y, setY] = useState(initial === 'pants' ? 48 : 20),
    [width, setWidth] = useState(55),
    [height, setHeight] = useState(50);
  const [error, setError] = useState(false);
  useEffect(
    () => () => {
      if (person) URL.revokeObjectURL(person);
    },
    [person],
  );
  useEffect(
    () => () => {
      if (swatch) URL.revokeObjectURL(swatch);
    },
    [swatch],
  );
  function pick(file: File | undefined, set: (url: string) => void) {
    if (!file) return;
    if (
      !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
      file.size > 12 * 1024 * 1024
    ) {
      setError(true);
      return;
    }
    setError(false);
    set(URL.createObjectURL(file));
  }
  return (
    <div className="try-on">
      <p>{t('fitting.consent')}</p>
      <div className="photo-canvas">
        {person && (
          <img
            src={person}
            alt={t('fitting.person')}
            onError={() => {
              setPerson('');
              setError(true);
            }}
          />
        )}
        <div style={{ left: 50 + x + '%', top: y + '%', width: width + '%', height: height + '%' }}>
          <Drawing shape={initial} values={values} fabric={swatch || fabric} />
        </div>
      </div>
      <strong>{name}</strong>
      <div className="tl-row">
        {(['person', 'fabric'] as const).map((key) => (
          <label className="tl-button tl-button--secondary" key={key}>
            {t('fitting.' + key)}
            <input
              type="file"
              hidden
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => {
                pick(e.target.files?.[0], key === 'person' ? setPerson : setSwatch);
                e.target.value = '';
              }}
            />
          </label>
        ))}
      </div>
      {error && <p role="alert">{t('fitting.invalid')}</p>}
      {person && (
        <div className="photo-sliders" dir="ltr">
          {(
            [
              ['horizontal', x, setX, -50, 50],
              ['vertical', y, setY, -20, 90],
              ['width', width, setWidth, 10, 150],
              ['height', height, setHeight, 10, 120],
            ] as const
          ).map(([key, value, set, min, max]) => (
            <label key={key}>
              {t('fitting.' + key)}
              <input
                type="range"
                min={min}
                max={max}
                value={value}
                onChange={(e) => set(Number(e.target.value))}
              />
            </label>
          ))}
        </div>
      )}
      {(person || swatch) && (
        <Button
          variant="secondary"
          onClick={() => {
            setPerson('');
            setSwatch('');
          }}
        >
          {t('fitting.remove')}
        </Button>
      )}
    </div>
  );
}

export function PhotoButton({ shape, ...props }: Garment & { shape?: Shape }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        {t('fitting.photo')}
      </Button>
      {open && (
        <Dialog open title={t('fitting.photo')} onClose={() => setOpen(false)}>
          <Photo {...props} initial={shape ?? shapeFor(props.name)} />
          <Button onClick={() => setOpen(false)}>{t('fitting.close')}</Button>
        </Dialog>
      )}
    </>
  );
}

export function GarmentPreview({
  name,
  values,
  definition,
  language,
  unit,
}: Garment & { definition: FormVersionDefinition; language: Language; unit: MeasurementUnit }) {
  const { t } = useTranslation();
  const [shape, setShape] = useState(shapeFor(name));
  const fields = definition.groups.flatMap((g) => g.fields).filter((f) => f.type === 'measurement');
  return (
    <div className="garment-preview">
      <SelectField
        label={t('fitting.diagram')}
        value={shape}
        options={['shirt', 'pants', 'vest', 'tunic', 'dress'].map((value) => ({
          value,
          label: t('fitting.' + value),
        }))}
        onChange={(e) => setShape(e.target.value as Shape)}
      />
      <div className="garment-drawings">
        <Drawing shape={shape} values={values} />
        {shape !== 'pants' &&
          fields.some((f) => /(shalwar|pajama|trouser)_length$/.test(f.key)) && (
            <Drawing shape="pants" values={values} />
          )}
      </div>
      <dl>
        {fields.map((f) => {
          const v = values[f.key] as { value: string; unit: MeasurementUnit } | undefined;
          return (
            <div key={f.key}>
              <dt>{fieldLabel(f, language)}</dt>
              <dd>
                <bdi>{v?.value || '—'}</bdi> {v?.value ? t('forms.units.' + (v.unit ?? unit)) : ''}
              </dd>
            </div>
          );
        })}
      </dl>
      <PhotoButton name={name} values={values} shape={shape} />
    </div>
  );
}
