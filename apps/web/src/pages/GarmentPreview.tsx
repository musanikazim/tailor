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
  function size(key: string, base: number) {
    const found = Object.entries(values).find(([k]) => k === key || k.endsWith('_' + key))?.[1] as
      { value: string; unit: MeasurementUnit } | undefined;
    if (!found?.value) return 1;
    const parsed = parseMeasurement(found.value, found.unit);
    if (!parsed.ok) return 1;
    return Math.min(
      1.2,
      Math.max(0.78, Number(parsed.value) / (found.unit === 'cm' ? 2.54 : 1) / base),
    );
  }
  const w = 46 * size(pants ? 'waist' : 'chest', pants ? 34 : 40);
  const hem = long ? (shape === 'dress' ? 86 : 57) : w;
  const h = (long ? 197 : vest ? 139 : 165) * size('length', long ? 41 : vest ? 26 : 30);
  const sleeve = 126 * size('sleeve', 24);
  const bottom = 192 * size('length', 40);
  const waist = 44 * size('waist', 36);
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
              d={`M${-w} 5 H${w} Q${w + 7} 47 44 ${bottom} H10 L0 66 L-10 ${bottom} H-44 Q${-w - 7} 47 ${-w} 5Z`}
            />
            <path
              fill="none"
              d={`M${-w} 16 H${w} M0 16 V62 Q9 59 9 46 V16 M${-w} 42 l18 -24 M${w} 42 l-18 -24 M-44 ${bottom - 7} h34 M44 ${bottom - 7} h-34`}
            />
            <path strokeDasharray="4 3" d={`M-23 40 L-26 ${bottom} M23 40 L26 ${bottom}`} />
          </>
        ) : (
          <>
            {!vest &&
              [-1, 1].map((side) => (
                <g key={side} transform={`scale(${side} 1)`}>
                  <path d={`M${w} 15 Q${w + 15} 16 91 ${sleeve} L71 ${sleeve + 6} L${w - 5} 59Z`} />
                  <path d={`M71 ${sleeve + 6} l20 -6 2 9 -20 6Z`} />
                </g>
              ))}
            <path
              d={`M-17 4 L${-w} 15 Q${vest ? -w + 14 : -w - 4} 42 ${-w} 61 L${-waist} 99 L${-hem} ${h} Q0 ${h + 11} ${hem} ${h} L${waist} 99 L${w} 61 Q${vest ? w - 14 : w + 4} 42 ${w} 15 L17 4 ${vest ? 'L0 54' : 'Q0 26'} Z`}
            />
            {!vest && <path d="M-17 4 L-23 19 L-9 30 L0 17 L9 30 L23 19 L17 4 Q0 12 -17 4Z" />}
            <path
              strokeDasharray="3 2"
              d={`M0 ${vest ? 54 : 18} V${long ? 83 : h + 4} M${-hem + 2} ${h - 6} Q0 ${h + 4} ${hem - 2} ${h - 6}`}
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
      <Drawing shape={shape} values={values} />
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
