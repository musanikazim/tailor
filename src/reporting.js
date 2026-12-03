import { balance, customerName, orderStatus } from './domain.js';
import { today } from './store.js';

const shift = (date, days) => {
  const value = new Date(date + 'T12:00:00Z');
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
};
export function inPeriod(value, filters) {
  const date = today();
  const { period, from, to } = filters;
  if (!value) return false;
  if (period === 'Today') return value === date;
  if (period === 'Yesterday') return value === shift(date, -1);
  if (period === 'Week') return value >= shift(date, -6) && value <= date;
  if (period === 'Month') return value.slice(0,7) === date.slice(0,7);
  if (period === 'Previous month') return value.slice(0,7) === shift(date.slice(0,7) + '-01', -1).slice(0,7);
  if (period === 'Year') return value.slice(0,4) === date.slice(0,4);
  if (period === 'Previous year') return Number(value.slice(0,4)) === Number(date.slice(0,4)) - 1;
  if (period === 'Custom') return (!from || value >= from) && (!to || value <= to);
  return true;
}
export function reportData(data, type, filters) {
  const dated = date => inPeriod(date, filters);
  const byCustomer = id => data.customers.find(c => c.id === id);
  const byOrder = id => data.orders.find(o => o.id === id);
  const payment = o => balance(data,o) === 0 ? 'Paid' : balance(data,o) === o.total ? 'Unpaid' : 'Partial';
  const lineMatches = (o,l) => (!filters.garment || l.garmentId === filters.garment) &&
    (!filters.tailor || l.tailorId === filters.tailor) && (!filters.priority || l.priority === filters.priority) &&
    (!filters.status || [orderStatus(o),l.status].includes(filters.status)) && (!filters.delivery || l.due === filters.delivery);
  const orderMatches = o => o && (!filters.customer || o.customerId === filters.customer) &&
    (!filters.gender || (byCustomer(o.customerId)?.family.find(f => f.id === o.wearer)?.gender ?? byCustomer(o.customerId)?.gender) === filters.gender) &&
    (!filters.payment || payment(o) === filters.payment) && o.lines.some(l => lineMatches(o,l));
  const orders = data.orders.filter(orderMatches);
  const lines = orders.flatMap(o=>o.lines.filter(l=>lineMatches(o,l)).map(l=>[o,l]));
  const financial = (head,rows) => ({ heads: ['Date','Reference',head,'Amount'], rows, amount: 3 });
  if (type === 'Collections') return financial('Method',data.payments.filter(p=>dated(p.date)&&orderMatches(byOrder(p.orderId))).map(p=>[p.date,p.orderId,p.method,p.amount]));
  if (type === 'Expenses') return financial('Method',data.expenses.filter(e=>dated(e.date)).map(e=>[e.date,e.category,e.method,e.amount]));
  if (type === 'Delivered revenue') return financial('Garment',lines.flatMap(([o,l])=>l.deliveries.filter(d=>dated(d.date)).map(d=>[d.date,o.id,l.en,Math.round(l.total*d.quantity/l.quantity*100)/100])));
  if (type === 'Receivables') return financial('Customer',orders.filter(o=>balance(data,o)>0).map(o=>[o.date,o.id,customerName(byCustomer(o.customerId)),balance(data,o)]));
  if (type === 'Net cash flow' || type === 'Estimated profit') {
    const flows=new Map();
    const add=(date,amount)=>flows.set(date,(flows.get(date)??0)+amount);
    if(type==='Net cash flow') {
      data.payments.filter(p=>dated(p.date)&&orderMatches(byOrder(p.orderId))).forEach(p=>add(p.date,p.amount));
      data.cash.filter(c=>dated(c.date)).forEach(c=>add(c.date,-c.withdrawal));
    } else {
      lines.forEach(([,line])=>line.deliveries.filter(d=>dated(d.date)).forEach(d=>add(d.date,line.total*d.quantity/line.quantity)));
    }
    data.expenses.filter(e=>dated(e.date)).forEach(e=>add(e.date,-e.amount));
    return financial('Basis',Array.from(flows,([date,amount])=>[date,'',type==='Net cash flow'?'Recorded movements':'Delivered revenue less recorded expenses',Math.round(amount*100)/100]));
  }
  if (type === 'Order value') return financial('Customer',orders.filter(o=>dated(o.date)&&!o.cancelled).map(o=>[o.date,o.id,customerName(byCustomer(o.customerId)),o.total]));
  if (type === 'Customers') return { heads:['Registered','Customer','Customer ID','Orders'],rows:data.customers.filter(c=>dated(c.registered)&&(!filters.gender||c.gender===filters.gender)&&(!filters.customer||c.id===filters.customer)).map(c=>[c.registered,customerName(c),c.id,data.orders.filter(o=>o.customerId===c.id).length]) };
  if (type === 'Measurements') return { heads:['Date','Customer','Garment','Order'],rows:data.measurements.filter(m=>dated(m.date)&&orderMatches(byOrder(m.orderId))).map(m=>[m.date,customerName(byCustomer(m.customerId)),data.catalogue.find(g=>g.id===m.garmentId)?.en??'',m.orderId]) };
  if (type === 'Deliveries') return { heads:['Date','Order','Garment','Quantity','Staff'],rows:lines.flatMap(([o,l])=>l.deliveries.filter(d=>dated(d.date)).map(d=>[d.date,o.id,l.en,d.quantity,d.actor])) };
  if (type === 'Cash register') return { heads:['Date','Opening','Cash receipts','Refunds','Expenses','Withdrawals','Closing'],rows:data.cash.filter(r=>dated(r.date)).map(r=>{
    const cash=data.payments.filter(p=>p.date===r.date&&p.method==='Cash');
    const receipts=cash.filter(p=>p.amount>0).reduce((n,p)=>n+p.amount,0);
    const refunds=-cash.filter(p=>p.amount<0).reduce((n,p)=>n+p.amount,0);
    const expenses=data.expenses.filter(e=>e.date===r.date&&e.method==='Cash').reduce((n,e)=>n+e.amount,0);
    return [r.date,r.opening,receipts,refunds,expenses,r.withdrawal,r.opening+receipts-refunds-expenses-r.withdrawal];
  }) };
  return { heads:['Date','Order','Garment','Tailor','Quantity','Status'],rows:lines.filter(([o,l])=>type==='Completed work'?l.completedAt&&dated(l.completedAt.slice(0,10)):dated(o.date)).map(([o,l])=>[
    type==='Completed work'?l.completedAt.slice(0,10):o.date,o.id,l.en,data.tailors.find(t=>t.id===l.tailorId)?.name??'',l.quantity,o.cancelled?'Cancelled':l.status,
  ]) };
}
