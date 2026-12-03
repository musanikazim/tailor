import { catalogue, methods } from './catalog.js';

const key = 'tailor-shop-v1';
const recoveryKey = key + '-daily-recovery';
export const today = () => new Date().toLocaleDateString('sv-SE');
export const uid = () => crypto.randomUUID();
export const demoUsers = [
  { id: 'admin', name: 'Shop Owner', password: 'demo123', role: 'admin' },
  { id: 'bilal', name: 'Bilal Ahmed', password: 'demo123', role: 'tailor' },
];
export function initialData() {
  const date=today();
  const orderId='RT-ORD-000001';
  const sampleLine={id:'demo-shirt',garmentId:'shirt',en:'Shirt',ur:'قمیض',quantity:2,rate:1600,total:3200,charges:0,discount:0,
    discountType:'Fixed',due:date,trial:'',priority:'Normal',tailorId:'bilal',service:'New stitching',unit:'in',type:'Body',
    values:{'0:Chest':39.5,'0:Shoulder Width':17,'0:Sleeve':23},design:'Classic collar, single chest pocket, off-white cotton.',
    images:[],status:'Assigned',delivered:0,deliveries:[],assignments:[{tailorId:'bilal',date,actor:'admin'}],history:[]};
  return structuredClone({
    version: 1,
    settings: { name: 'Mehr Tailoring Studio', address: 'Gulberg, Lahore', phone: '0300 017 2040', color: '#15574a', currency: 'PKR', prefix: 'RT', orderPrefix: 'ORD', invoicePrefix: 'INV', mobileRequired: true, credit: true, terms: 'Please bring your order receipt at collection.', methods },
    sequences: { customer: 3, order: 2, invoice: 2 },
    customers: [
      { id: 'RT-000001', first: 'Ahmed', last: 'Raza', gender: 'Men', mobile: '03001234567', whatsapp: '03001234567', registered: today(), active: true, family: [] },
      { id: 'RT-000002', first: 'Ayesha', last: 'Malik', gender: 'Ladies', mobile: '03214567890', whatsapp: '03214567890', registered: today(), active: true, family: [] },
    ],
    tailors: [{ id: 'bilal', name: 'Bilal Ahmed', contact: '03301234567', specialization: 'Suits and formalwear', active: true }],
    users: demoUsers, catalogue,
    orders: [{id:orderId,invoice:'RT-INV-'+date.slice(0,4)+'-000001',token:'demo-order',customerId:'RT-000001',wearer:'',
      date,total:3200,lines:[sampleLine],actor:'admin',notes:'Repeat customer'}],
    measurements: [{id:'demo-measure',customerId:'RT-000001',wearer:'',garmentId:'shirt',date,orderId,
      values:sampleLine.values,unit:'in',type:'Body',design:sampleLine.design,actor:'admin'}],
    payments: [{id:'demo-payment',orderId,date,amount:1000,method:'Cash',actor:'admin',token:'demo-advance'}],
    expenses: [], cash: [], notifications: [{id:'demo-assignment',recipient:'bilal',date,orderId,kind:'New assignment'}],
  });
}
export function createRepository(storage) {
  const decode = (raw) => {
    const data = JSON.parse(raw);
    if (data?.version !== 1 || !data.settings || !data.sequences ||
        !['customers', 'tailors', 'users', 'catalogue', 'orders', 'measurements', 'payments', 'expenses', 'cash', 'notifications'].every(name => Array.isArray(data[name]))) {
      throw new Error('Invalid shop backup|دکان کا بیک اپ درست نہیں ہے');
    }
    return data;
  };
  const load = () => {
    const raw = storage.getItem(key);
    return raw === null ? initialData() : decode(raw);
  };
  const save = data => storage.setItem(key, JSON.stringify(data));
  const dailyRecovery = () => {
    const previous = storage.getItem(recoveryKey);
    if (!previous || JSON.parse(previous).date !== today()) {
      try { storage.setItem(recoveryKey, JSON.stringify({date:today(),data:load()})); }
      catch (error) { if (error.name !== 'QuotaExceededError') throw error; }
    }
  };
  return {
    load,
    async update(change) {
      const commit = () => {
        const data = load();
        dailyRecovery();
        const result = change(data);
        save(data);
        return result;
      };
      return globalThis.navigator?.locks ? navigator.locks.request(key, commit) : commit();
    },
    backup: () => JSON.stringify(load(), null, 2),
    recovery: () => {
      const snapshot = storage.getItem(recoveryKey);
      return snapshot ? JSON.stringify(JSON.parse(snapshot).data, null, 2) : null;
    },
    async restore(raw) {
      const data = decode(raw);
      if (globalThis.navigator?.locks) await navigator.locks.request(key, () => save(data));
      else save(data);
    },
  };
}
