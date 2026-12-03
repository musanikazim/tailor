const pair = (text) => text.split('|');
const fields = (text) => text.split(';').map(pair).map(([en, ur]) => ({ id: en, en, ur }));
const upper = fields('Length|لمبائی;Shoulder Width|کندھے کی چوڑائی;Chest|چھاتی کا ناپ;Waist|کمر;Hip|کولہے کا ناپ;Collar|کالر;Sleeve|آستین;Armhole|بغل کا گھیر;Bicep|بازو کا گھیر;Cuff|کف;Front Length|سامنے کی لمبائی;Back Length|پیچھے کی لمبائی;Cross Back|پیٹھ کی چوڑائی;Side Slit|چاک');
const lower = fields('Length|لمبائی;Waist|کمر;Hip / Seat|کولہے کا ناپ;Thigh|ران;Knee|گھٹنا;Calf|پنڈلی;Inseam|اندرونی لمبائی;Outseam|بیرونی لمبائی;Front Rise|سامنے کی نشست;Back Rise|پیچھے کی نشست;Bottom Opening|پائنچے کا گھیر');
const ladiesUpper = fields('Shoulder Width|کندھے کی چوڑائی;Bust|چھاتی کا ناپ;Upper Bust|اوپری چھاتی;Under Bust|چھاتی کے نیچے کا گھیر;Bust Point|چھاتی کا نقطہ;Bust Point Distance|چھاتی کے نقاط کا فاصلہ;Waist|کمر;Hip|کولہے کا ناپ;Front Neck Depth|سامنے گلے کی گہرائی;Back Neck Depth|پیچھے گلے کی گہرائی;Neck Width|گلے کی چوڑائی;Armhole|بغل کا گھیر;Sleeve|آستین;Upper Arm|اوپری بازو;Elbow|کہنی;Wrist|کلائی;Front Bodice Length|سامنے چولی کی لمبائی;Back Bodice Length|پیچھے چولی کی لمبائی;Shoulder to Waist|کندھے سے کمر;Shoulder to Bust|کندھے سے چھاتی;Waist to Hip|کمر سے کولہے;Garment Length|لباس کی لمبائی;Side Slit|چاک');
const ladiesLower = [...lower, ...fields('High Hip|اوپری کولہا;Ankle|ٹخنہ;Flare|گھیرا')];
const dress = [...ladiesUpper, ...fields('Full Dress Length|پورے لباس کی لمبائی;Flare|گھیرا')];
const shalwar = fields('Shalwar Length|شلوار کی لمبائی;Waist|کمر;Width|چوڑائی;Thigh|ران;Knee|گھٹنا;Rise|نشست;Pancha|پائنچہ');
const coat = upper.filter(({ id }) => id !== 'Side Slit').map(field => field.id === 'Collar' ? { id: 'Neck', en: 'Neck', ur: 'گلا' } : field);
const vest = coat.filter(({ id }) => !['Sleeve', 'Bicep', 'Cuff'].includes(id));
const section = (label, fields) => ({ en: pair(label)[0], ur: pair(label)[1], fields });
const garment = (id, label, gender, rate, sections) => ({ id, en: pair(label)[0], ur: pair(label)[1], gender, rate, sections, active: true });
const single = (id, label, gender, rate, fields) => garment(id, label, gender, rate, [section(label, fields)]);
export const catalogue = [
  single('shirt', 'Shirt|قمیض', 'Men', 1600, upper),
  single('pant', 'Pant / Trousers|پتلون', 'Men', 1800, lower),
  garment('shalwar-men', 'Shalwar Kameez|شلوار قمیض', 'Men', 3000, [section('Kameez|قمیض', upper.filter(field => !['Front Length', 'Back Length'].includes(field.id))), section('Shalwar|شلوار', shalwar)]),
  single('kurta', 'Kurta|کرتا', 'Men', 1700, upper),
  single('pajama', 'Pajama|پاجامہ', 'Men', 1000, lower),
  garment('safari', 'Safari Suit|سفاری سوٹ', 'Men', 5500, [section('Shirt / Jacket|قمیض یا جیکٹ', upper), section('Pant|پتلون', lower)]),
  garment('two-piece', 'Two-piece Suit|دو پیس سوٹ', 'Men', 9000, [section('Coat|کوٹ', coat), section('Pant|پتلون', lower)]),
  garment('three-piece', 'Three-piece Suit|تین پیس سوٹ', 'Men', 12000, [section('Coat|کوٹ', coat), section('Pant|پتلون', lower), section('Waistcoat|واسکٹ', vest)]),
  single('waistcoat', 'Waistcoat|واسکٹ', 'Men', 2800, vest),
  single('blazer', 'Blazer / Coat|بلیزر یا کوٹ', 'Men', 6500, coat),
  single('sherwani', 'Sherwani|شیروانی', 'Men', 11500, coat),
  single('prince', 'Prince Coat|پرنس کوٹ', 'Men', 6500, coat),
  garment('pathani', 'Pathani Suit|پٹھانی سوٹ', 'Men', 3800, [section('Kameez|قمیض', upper), section('Shalwar|شلوار', shalwar)]),
  garment('shalwar-ladies', 'Shalwar Kameez|شلوار قمیض', 'Ladies', 3400, [section('Kameez|قمیض', ladiesUpper), section('Shalwar|شلوار', shalwar)]),
  single('kurti', 'Kurti|کرتی', 'Ladies', 1900, ladiesUpper),
  single('trouser', 'Trouser|ٹراؤزر', 'Ladies', 1500, ladiesLower),
  single('palazzo', 'Palazzo|پلازو', 'Ladies', 1700, ladiesLower),
  single('frock', 'Frock|فراک', 'Ladies', 3500, dress),
  single('maxi', 'Maxi|میکسی', 'Ladies', 4400, dress),
  single('abaya', 'Abaya|عبایا', 'Ladies', 4500, dress),
  single('blouse', 'Blouse|بلاؤز', 'Ladies', 1800, ladiesUpper),
  single('lehenga', 'Lehenga|لہنگا', 'Ladies', 5000, [...ladiesLower, ...fields('Lehenga Length|لہنگے کی لمبائی')]),
  single('gharara', 'Gharara|غرارہ', 'Ladies', 3600, ladiesLower),
  single('sharara', 'Sharara|شرارہ', 'Ladies', 3600, ladiesLower),
  single('gown', 'Gown|گاؤن', 'Ladies', 6500, dress),
  single('bridal', 'Bridal Dress|عروسی لباس', 'Ladies', 18000, dress),
];
export const services = fields('New stitching|نئی سلائی;Alteration|رد و بدل;Repair|مرمت;Resizing|ناپ کی تبدیلی;Restitching|دوبارہ سلائی;Urgent stitching|فوری سلائی;Embroidery|کڑھائی');
export const methods = fields('Cash|نقد;Bank transfer|بینک منتقلی;Raast|راست;JazzCash|جاز کیش;Easypaisa|ایزی پیسہ;Card|کارڈ;Other|دیگر');
export const stages = fields('Pending assignment|تفویض باقی;Assigned|تفویض شدہ;Cutting|کٹائی;Stitching|سلائی جاری;Trial pending|ٹرائل باقی;Alteration required|رد و بدل درکار;On hold|موقوف;Ready|تیار;Partially delivered|جزوی وصولی;Delivered|حوالے کر دیا;Cancelled|منسوخ');

export const menDesigns = fields('Collar|کالر;Cuff|کف;Fit|فٹنگ;Pockets|جیبیں;Shirt bottom|قمیض کا دامن;Kameez style|قمیض کا انداز;Shalwar style|شلوار کا انداز;Trouser pleats and closure|پتلون کی پلیٹیں اور بندش;Coat style|کوٹ کا انداز;Vent|کوٹ کا چاک;Lapel|کوٹ کا کالر;Buttons|بٹن');
export const ladiesDesigns = fields('Neck design|گلے کا ڈیزائن;Sleeve style|آستین کا انداز;Fitting|فٹنگ;Trouser style|ٹراؤزر کا انداز;Kameez style|قمیض کا انداز;Embroidery|کڑھائی;Lace|لیس;Lining|استر;Closure|بندش;Hem design|دامن کا ڈیزائن');
