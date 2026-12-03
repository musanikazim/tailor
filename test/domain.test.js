import test from 'node:test';
import assert from 'node:assert/strict';
import { catalogue } from '../src/catalog.js';
import { balance, lineTotal, measurement, orderStatus, recordPayment, submitOrder } from '../src/domain.js';
import { createRepository, today } from '../src/store.js';

const storage = () => {
  const map = new Map();
  return { getItem: key => map.get(key) ?? null, setItem: (key,value) => map.set(key,value) };
};
test('compound and ladies templates use garment-specific fields', () => {
  assert.equal(catalogue.find(g=>g.id==='three-piece').sections.length,3);
  assert.equal(catalogue.find(g=>g.id==='shalwar-ladies').sections.length,2);
  assert.ok(catalogue.find(g=>g.id==='kurti').sections[0].fields.some(f=>f.id==='Bust'));
  assert.ok(!catalogue.find(g=>g.id==='pant').sections[0].fields.some(f=>f.id==='Chest'));
});
test('measurement parsing and discount validation', () => {
  for (const value of ['32.25','32 ¼','32 1/4']) assert.equal(measurement(value),32.25);
  for (const value of ['0','-1','1/0','0x20','12abc']) assert.throws(()=>measurement(value));
  assert.equal(lineTotal({quantity:2,rate:2000,charges:1000,discount:10,discountType:'percent'}),4500);
  assert.throws(()=>lineTotal({quantity:1,rate:10,charges:0,discount:11,discountType:'Fixed'}));
});
test('multi-garment submission, payment ledger, snapshot and backup', async () => {
  const repo=createRepository(storage());
  const draft={token:'first',customerId:'RT-000001',wearer:'',advance:3000,method:'Cash',lines:[
    {garmentId:'shirt',quantity:2,rate:3000,charges:0,discount:0,tailorId:'bilal',due:today(),values:{Chest:32}},
    {garmentId:'pant',quantity:1,rate:4000,charges:0,discount:0,due:today(),values:{Waist:30}},
  ]};
  const id=await repo.update(db=>submitOrder(db,draft,'admin'));
  assert.equal(await repo.update(db=>submitOrder(db,draft,'admin')),id);
  await repo.update(db=>{
    const order=db.orders.find(entry=>entry.id===id);
    assert.equal(order.total,10000);
    assert.equal(balance(db,order),7000);
    recordPayment(db,order,2000,'Card','admin','payment');
    recordPayment(db,order,2000,'Card','admin','payment');
    assert.equal(balance(db,order),5000);
    assert.throws(()=>recordPayment(db,order,5001,'Cash','admin','invalid'));
    recordPayment(db,order,500,'Cash','admin','refund',true);
    assert.equal(balance(db,order),5500);
    order.lines[0].status='Ready';
    order.lines[0].delivered=1;
    assert.equal(orderStatus(order),'Partially delivered');
  });
  draft.lines[0].values.Chest=35;
  assert.equal(repo.load().orders.find(order=>order.id===id).lines[0].values.Chest,32);
  const restored=createRepository(storage());
  await restored.restore(repo.backup());
  assert.deepEqual(restored.load(),repo.load());
  await assert.rejects(restored.restore('{}'));
});
