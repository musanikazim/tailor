import test from 'node:test';
import assert from 'node:assert/strict';
import { initialData } from '../src/store.js';
import { reportData } from '../src/reporting.js';

test('booking, collections and earned revenue use separate event dates', () => {
  const data=initialData();
  const order=data.orders[0];
  order.date='2025-12-19';
  order.lines[0].deliveries=[{date:'2026-01-05',quantity:1},{date:'2026-01-06',quantity:1}];
  data.payments=[
    {orderId:order.id,date:'2025-12-19',method:'Cash',amount:1000},
    {orderId:order.id,date:'2026-01-06',method:'Card',amount:2200},
  ];
  const december={period:'Custom',from:'2025-12-01',to:'2025-12-31'};
  const january={period:'Custom',from:'2026-01-01',to:'2026-01-31'};
  const amount=(name,period)=>reportData(data,name,period).rows.reduce((total,row)=>total+row[3],0);
  assert.equal(amount('Order value',december),3200);
  assert.equal(amount('Order value',january),0);
  assert.equal(amount('Collections',december),1000);
  assert.equal(amount('Collections',january),2200);
  assert.equal(amount('Delivered revenue',december),0);
  assert.equal(amount('Delivered revenue',january),3200);
});
