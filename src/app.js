import '@fontsource/dm-sans/latin-400.css';
import '@fontsource/dm-sans/latin-700.css';
import '@fontsource/instrument-serif/latin-400.css';
import '@fontsource/instrument-serif/latin-400-italic.css';
import '@fontsource/noto-naskh-arabic/arabic-400.css';
import './style.css';
import { reportData } from './reporting.js';
import { ladiesDesigns, menDesigns, services, stages } from './catalog.js';
import { createRepository, today, uid } from './store.js';
import { balance, customerName, lineTotal, measurement, money, netPaid, nextNumber, orderStatus, recordPayment, submitOrder } from './domain.js';

const app = document.querySelector('#app');
const repo = createRepository(localStorage);
let data = repo.load();
let user = data.users.find(entry => entry.id === sessionStorage.getItem('tailor-user'));
let page = 'dashboard';
let detail = '';
let draft;
let query = '';
const reportFilters = {period:'Month'};
let reportSort=0;
let reportDescending=true;
let reportPage=0;
let productionFilter='All';
let busy = false;
let printFormat = 'A4';
let messageTemplate='automatic';
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c]);
const bi = (en, ur) => escape(en) + '<span class="urdu" lang="ur" dir="rtl">' + escape(ur) + '</span>';
const status = value => {
  const item = stages.find(stage => stage.id === value);
  return '<span class="status">' + bi(value, item?.ur ?? '') + '</span>';
};
const pkr = value => new Intl.NumberFormat('en-PK', { style: 'currency', currency: data.settings.currency || 'PKR', maximumFractionDigits: 2 }).format(value);
const field = (en, ur, name, value = '', type = 'text', extras = '') => '<label>' + bi(en, ur) + '<input name="' + name + '" type="' + type + '" value="' + escape(value) + '" ' + extras + '></label>';
const textarea = (en, ur, name, value = '') => '<label>' + bi(en, ur) + '<textarea name="' + name + '">' + escape(value) + '</textarea></label>';
const options = (entries, selected) => entries.map(({ id, en, ur }) => '<option value="' + escape(id) + '"' + (id === selected ? ' selected' : '') + '>' + escape(en + (ur ? ' — ' + ur : '')) + '</option>').join('');
const choices = (...pairs) => pairs.map(([id, ur]) => ({ id, en: id, ur }));
const select = (en, ur, name, entries, value = '') => '<label>' + bi(en, ur) + '<select name="' + name + '">' + options(entries, value) + '</select></label>';
const button = (en, ur, action, id = '', variant = '') => '<button type="button" class="' + variant + '" data-action="' + action + '" data-id="' + escape(id) + '">' + bi(en, ur) + '</button>';
const submit = (en, ur) => '<button class="primary" type="submit">' + bi(en, ur) + '</button>';
const form = (name, content, id = '') => '<form data-form="' + name + '" data-id="' + escape(id) + '">' + content + '</form>';
const person = id => data.customers.find(entry => entry.id === id);
const tailor = id => data.tailors.find(entry => entry.id === id);
const garments = () => data.catalogue.filter(g => g.active);
const genders = choices(['Men','مرد'], ['Ladies','خواتین'], ['Other','دیگر']);
const people = () => [{ id: '', en:'Select customer', ur:'گاہک منتخب کریں' }, ...data.customers.filter(c => c.active).map(c => ({ id: c.id, en: customerName(c) + ' · ' + c.id }))];
const defaultExpenses=['Rent','Utilities','Salaries','Tailor payments','Consumables','Equipment maintenance','Miscellaneous'];
const workflowStages = current => {
  const available=data.settings.simpleWorkflow?stages.filter(s=>['Pending assignment','Assigned','Stitching','Ready',current].includes(s.id)):stages.slice(0,8);
  return available;
};
const staff = () => [{ id: '', en:'Unassigned', ur:'غیر تفویض شدہ' }, ...data.tailors.filter(t => t.active).map(t => ({ id:t.id, en:t.name }))];
const title = (label, copy, controls = '') => '<header class="page-heading"><div><h1>' + escape(label) + '</h1><p>' + escape(copy) + '</p></div><div class="actions">' + controls + '</div></header>';
const section = (heading, content) => '<section class="panel"><h2>' + escape(heading) + '</h2>' + content + '</section>';
const table = (heads, rows) => '<div class="table-wrap"><table><thead><tr>' + heads.map(h => '<th>' + escape(h) + '</th>').join('') + '</tr></thead><tbody>' + (rows.length ? rows.map(row => '<tr>' + row.map(cell => '<td>' + cell + '</td>').join('') + '</tr>').join('') : '<tr><td colspan="' + heads.length + '"><div class="empty">' + bi('No records to show', 'دکھانے کے لیے کوئی ریکارڈ نہیں') + '</div></td></tr>') + '</tbody></table></div>';
const cards = entries => '<div class="cards">' + entries.map(([label, value]) => '<article><span>' + escape(label) + '</span><strong>' + escape(value) + '</strong></article>').join('') + '</div>';
const search = (placeholder, ur) => '<div class="search">' + field(placeholder, ur, 'query', query, 'search', 'autocomplete="off"') + '</div>';
const match = (...values) => values.some(value => String(value ?? '').toLowerCase().includes(query.toLowerCase().trim()));
const nav = [['dashboard','Dashboard','ڈیش بورڈ'], ['customers','Customers','گاہک'], ['orders','Orders','آرڈر'], ['production','Tailors','درزی'], ['finance','Finance','مالیات'], ['reports','Reports','رپورٹس'], ['settings','Settings','ترتیبات']];
const groups = {
  customers: [['Customer directory','گاہکوں کی فہرست','go','customers'],['New customer','نیا گاہک','customerForm','']],
  orders: [['Order register','آرڈر رجسٹر','go','orders'],['New order','نیا آرڈر','newOrder',''],
    ['Trials','ٹرائل','queue','Trials'],['Ready for delivery','حوالگی کے لیے تیار','queue','Ready']],
  production: [['Tailors and assignments','درزی اور تفویض','queue','All'],['Overdue work','تاخیر شدہ کام','queue','Overdue'],['Deliveries','حوالگیاں','queue','Delivered']],
  finance: [['Receivables','بقایا جات','financeSection','Receivables'],['Collections','وصولیاں','financeSection','Allocate a collection'],
    ['Expenses','اخراجات','financeSection','Expenses'],['Cash register','نقد رجسٹر','financeSection','Cash register']],
};
const eligible = (order, line) => !order.cancelled && line.tailorId === user.id;
const allLines = () => data.orders.filter(o => !o.cancelled).flatMap(o => o.lines.map(l => [o,l]));
const workLines = () => allLines().filter(([o,l]) => user.role === 'admin' || eligible(o,l));

function login() {
  app.innerHTML = '<main class="login"><aside class="atelier"><div class="thread"></div><div class="emblem">✂</div><p class="kicker">THE TAILOR’S WORKSPACE</p><h1>Good work.<br><i>Perfect fit.</i></h1><p>From the first measurement to the final fitting.</p></aside><article class="login-card"><div class="brand"><span>✂</span> ' + escape(data.settings.name) + '</div><h1>Welcome back</h1><p>Select your workspace to begin.</p>' +
    form('login', select('User','صارف','user',data.users.map(u => ({ id:u.id,en:u.name }))) +
      field('Password','پاس ورڈ','password','','password','required autocomplete="current-password"') +
      submit('Sign in','داخل ہوں')) + '<p class="demo">Demo password for both accounts <code>demo123</code></p><div id="feedback" role="alert"></div></article></main>';
}
function render() {
  data = repo.load();
  document.documentElement.style.setProperty('--accent', /^#[0-9a-f]{6}$/i.test(data.settings.color) ? data.settings.color : '#15574a');
  if (!user) return login();
  const admin = user.role === 'admin';
  const pages = { dashboard, customers, profile, customerForm, orders, orderForm, invoice, production, finance, reports, settings };
  if (!admin && !['dashboard','production'].includes(page)) page = 'production';
  app.innerHTML = '<header class="top"><div class="brand"><span>✂</span>' + escape(data.settings.name) + '</div><nav aria-label="Main navigation">' +
    nav.filter(([route]) => admin || ['dashboard','production'].includes(route)).map(([route,en,ur]) =>
      admin&&groups[route]?'<details class="nav-group"><summary class="'+(route===page?'current':'')+'">'+bi(en,ur)+
      '</summary><div class="nav-menu">'+groups[route].map(([label,urdu,action,id])=>button(label,urdu,action,id)).join('')+'</div></details>':
      button(en,ur,'go',route,route === page ? 'current' : '')).join('') +
    '</nav><div class="account"><span>' + escape(user.name) + '</span>' + button('Sign out','خروج','logout') + '</div></header>' +
    '<main class="workspace"><div id="feedback" role="alert"></div>' + (pages[page] ?? dashboard)() + '</main>';
}
function dashboard() {
  if (user.role !== 'admin') {
    const lines = workLines();
    return title('My work', 'See your assignments and update garment progress.') + cards([
      ['Assigned', lines.filter(([,l]) => l.status === 'Assigned').length],
      ['In progress', lines.filter(([,l]) => !['Assigned','Ready'].includes(l.status)).length],
      ['Completed', lines.filter(([,l]) => l.status === 'Ready').reduce((n,[,l]) => n + l.quantity,0)],
    ]) + workTable(lines);
  }
  const lines = allLines();
  const due = lines.filter(([,l]) => l.due < today() && l.delivered < l.quantity);
  const notices = [
    ...due.map(([o])=>({orderId:o.id,date:today(),kind:'Overdue garment'})),
    ...lines.filter(([,l])=>l.trial===today()&&l.delivered<l.quantity).map(([o])=>({orderId:o.id,date:today(),kind:'Trial today'})),
    ...data.orders.filter(o=>balance(data,o)>0&&o.lines.some(l=>l.status==='Ready')).map(o=>({orderId:o.id,date:today(),kind:'Outstanding payment'})),
    ...data.notifications.filter(n=>n.recipient==='admin').slice().reverse(),
  ].slice(0,10);
  return title('Shop overview', 'Orders, fittings and collections at a glance.', button('New order','نیا آرڈر','newOrder','','primary')) +
    cards([['Orders',data.orders.length],['Garments stitched',lines.filter(([,l]) => l.status === 'Ready').reduce((n,[,l])=>n+l.quantity,0)],
      ['Pending stitching',lines.filter(([,l]) => l.status !== 'Ready').reduce((n,[,l])=>n+l.quantity,0)],
      ['Ready for delivery',lines.filter(([,l]) => l.status === 'Ready').reduce((n,[,l])=>n+l.quantity-l.delivered,0)],
      ['Delivered garments',lines.reduce((n,[,l])=>n+l.delivered,0)],['Overdue groups',due.length],
      ['Order value',pkr(data.orders.reduce((n,o)=>n+(o.adjustedTotal??o.total),0))],
      ['Collections',pkr(data.payments.reduce((n,p)=>n+p.amount,0))],['Receivables',pkr(data.orders.reduce((n,o)=>n+balance(data,o),0))],
      ['Expenses',pkr(data.expenses.reduce((n,e)=>n+e.amount,0))]]) +
    section('Recent orders', ordersTable(data.orders.slice(-8).reverse())) +
    section('Notifications', table(['Date','Order','Update'],notices.map(n => [escape(n.date),button(n.orderId,'آرڈر','invoice',n.orderId),escape(n.kind)])));
}
function customers() {
  const rows = data.customers.filter(c => match(c.id,c.first,c.last,customerName(c),c.mobile,c.whatsapp,c.cnic,c.reference,
    ...data.orders.filter(o=>o.customerId===c.id).flatMap(o=>[o.id,o.invoice])));
  return title('Customers','Search by name, phone, CNIC, customer ID or invoice.',button('New customer','نیا گاہک','customerForm','','primary')) +
    section('Customer directory',search('Search customers','گاہک تلاش کریں') + table(['Customer','Customer ID','Mobile','Status'],rows.map(c => [
      button(customerName(c),'گاہک کی تفصیل','profile',c.id),escape(c.id),escape(c.mobile),c.active ? bi('Active','فعال') : bi('Inactive','غیر فعال'),
    ])));
}
function customerForm() {
  const c = person(detail) ?? {};
  return title(detail ? 'Edit customer' : 'New customer','Keep customer contact details and garment history together.') +
    section('Customer information',form('customer','<div class="fields">' +
      field('First name','پہلا نام','first',c.first,'text','required') + field('Last name','خاندانی نام','last',c.last) +
      select('Gender','جنس','gender',genders,c.gender) + field('Mobile','موبائل','mobile',c.mobile,'tel',data.settings.mobileRequired ? 'required' : '') +
      field('Alternate mobile','متبادل موبائل','alternate',c.alternate,'tel') + field('WhatsApp','واٹس ایپ','whatsapp',c.whatsapp,'tel') +
      field('CNIC','شناختی کارڈ نمبر','cnic',c.cnic) + field('Manual reference','دستی حوالہ','reference',c.reference) +
      field('Date of birth','تاریخ پیدائش','dob',c.dob,'date') + field('Address','پتہ','address',c.address) +
      field('Registration date','اندراج کی تاریخ','registered',c.registered??today(),'date','required') +
      select('Status','حالت','active',choices(['Active','فعال'],['Inactive','غیر فعال']),c.active===false?'Inactive':'Active') +
      field('Photograph','تصویر','photo','','file','accept="image/*"') + textarea('Notes','نوٹس','notes',c.notes) +
      '</div>' + submit('Save customer','گاہک محفوظ کریں'),detail));
}
function profile() {
  const c = person(detail);
  if (!c) return customers();
  const orders = data.orders.filter(o=>o.customerId===c.id);
  const measurements = data.measurements.filter(m=>m.customerId===c.id);
  const payments = data.payments.filter(p=>orders.some(o=>o.id===p.orderId));
  return title(customerName(c),c.id + ' · ' + (c.mobile || ''),button('Edit customer','گاہک میں ترمیم','customerForm',c.id) +
    button('New order','نیا آرڈر','newOrder',c.id,'primary')) +
    section('Profile', (c.photo ? '<img class="photo" alt="Customer" src="' + escape(c.photo) + '">' : '') +
      '<p>' + escape([c.address,c.whatsapp,c.notes].filter(Boolean).join(' · ')) + '</p>') +
    section('Family members',table(['Name','Gender','Preferences'],c.family.map(m=>[escape(m.name),escape(m.gender),escape(m.preferences)])) +
      form('family','<div class="fields">' + field('Name','نام','name','','text','required') +
      select('Gender','جنس','gender',genders) + field('Preferences','پسند','preferences') + '</div>' + submit('Add family member','خاندان کا فرد شامل کریں'),c.id)) +
    section('Orders and deliveries',ordersTable(orders)) +
    section('Measurement history',table(['Date','Wearer','Garment','Order','Measurements'],measurements.map(m=>[
      escape(m.date),escape(c.family.find(f=>f.id===m.wearer)?.name??customerName(c)),escape(data.catalogue.find(g=>g.id===m.garmentId)?.en),
      escape(m.orderId),escape(Object.entries(m.values).map(([key,value])=>key.split(':').at(-1)+' '+value).join(', ')+' '+m.unit),
    ]))) + section('Customer statement',table(['Date','Order','Method','Amount'],payments.map(p=>[escape(p.date),escape(p.orderId),escape(p.method),pkr(p.amount)])) +
      '<p>' + bi('Outstanding Balance','بقایا رقم') + ' <strong>' + pkr(orders.reduce((n,o)=>n+balance(data,o),0)) + '</strong></p>');
}
const blankLine = () => {
  const garment = garments()[0];
  return { garmentId:garment?.id, quantity:1, rate:garment?.rate??0, charges:0, discount:0, discountType:'Fixed',
    due:today(), trial:'', priority:'Normal', tailorId:'', fabric:'', color:'', service:services[0].id, unit:'in', type:'Body', values:{}, design:'', choices:{}, images:[] };
};
const newDraft = (customerId = '') => ({ token:uid(),customerId,wearer:'',notes:'',date:today(),advance:0,method:data.settings.methods[0]?.id,splitAdvance:0,splitMethod:data.settings.methods[0]?.id,lines:[blankLine()] });
function ordersTable(records) {
  return table(['Order / invoice','Customer','Date','Garments','Status','Total','Balance'],records.map(o=>[
    button(o.id,'آرڈر دیکھیں','invoice',o.id) + '<small>' + escape(o.invoice) + '</small>',escape(customerName(person(o.customerId))),escape(o.date),
    o.lines.reduce((n,l)=>n+Number(l.quantity),0),status(orderStatus(o)),pkr(o.adjustedTotal??o.total),pkr(balance(data,o)),
  ]));
}
function orders() {
  return title('Orders','Track garment groups, invoices and outstanding balances.',button('New order','نیا آرڈر','newOrder','','primary')) +
    section('Order register',search('Search orders','آرڈر تلاش کریں') + ordersTable(data.orders.filter(o=>match(o.id,o.invoice,customerName(person(o.customerId)),orderStatus(o))).reverse()));
}
function loadLatest(line) {
  const latest = data.measurements.findLast(m=>m.customerId===draft.customerId && m.wearer===draft.wearer && m.garmentId===line.garmentId);
  line.values = structuredClone(latest?.values ?? {});
  line.unit = latest?.unit ?? 'in';
  line.type = latest?.type ?? 'Body';
  line.design = latest?.design ?? '';
  line.choices = structuredClone(latest?.choices ?? {});
}
function orderForm() {
  const customer = person(draft.customerId);
  const wearers = [{ id:'',en:'Customer',ur:'گاہک' },...(customer?.family??[]).map(m=>({id:m.id,en:m.name}))];
  const chunks = draft.lines.map((line,index)=>{
    const key = name => index + '/' + name;
    const garment = data.catalogue.find(g=>g.id===line.garmentId);
    const revisions = data.measurements.filter(m=>m.customerId===draft.customerId && m.wearer===draft.wearer && m.garmentId===line.garmentId);
    const designFields=garment?.designs??(garment?.gender==='Ladies'?ladiesDesigns:menDesigns);
    const measure = (garment?.sections??[]).map((part,partIndex)=>'<fieldset><legend>' + bi(part.en,part.ur) + '</legend><div class="fields">' +
      part.fields.flatMap(f=>(f.sides?['Left','Right']:['']).map(side=>{
        const id = partIndex + ':' + f.id + (side?':'+side:'');
        return field(f.en + (side?' · '+side:''),f.ur + (side==='Left'?' · بائیں':side==='Right'?' · دائیں':''),key('m:'+id),line.values[id],'text',
          (f.required?'required ':'') + 'placeholder="32 ¼"') + (f.instructions?'<small>'+escape(f.instructions)+'</small>':'');
      })).join('') + '</div></fieldset>').join('');
    return section('Garment group ' + (index+1), '<div class="fields">' +
      select('Garment','لباس',key('garmentId'),garments().map(g=>({...g,en:g.en+' · '+g.gender})),line.garmentId) +
      select('Service','خدمت',key('service'),services,line.service) + field('Quantity','تعداد',key('quantity'),line.quantity,'number','required min="1"') +
      select('Assigned tailor','متعین درزی',key('tailorId'),staff(),line.tailorId) +
      field('Delivery Date','کپڑے دینے کی تاریخ',key('due'),line.due,'date','required') + field('Trial date','ٹرائل کی تاریخ',key('trial'),line.trial,'date') +
      select('Priority','ترجیح',key('priority'),choices(['Normal','معمول'],['Urgent','فوری']),line.priority) +
      field('Fabric description','کپڑے کی تفصیل',key('fabric'),line.fabric) + field('Colour','رنگ',key('color'),line.color) +
      field('Stitching rate','سلائی کا نرخ',key('rate'),line.rate,'number','required min="0" step="0.01"') +
      field('Additional charges','اضافی واجبات',key('charges'),line.charges,'number','min="0" step="0.01"') +
      select('Discount type','رعایت کی قسم',key('discountType'),choices(['Fixed','مقررہ'],['percent','فیصد']),line.discountType) +
      field('Discount','رعایت',key('discount'),line.discount,'number','min="0" step="0.01"') +
      select('Unit','اکائی',key('unit'),choices(['in','انچ'],['cm','سینٹی میٹر']),line.unit) +
      select('Measurement type','ناپ کی قسم',key('type'),choices(['Body','جسم کا ناپ'],['Finished','تیار لباس'],['Existing','موجودہ لباس']),line.type) +
      select('Earlier measurement','پرانا ناپ',key('revision'),[{id:'',en:'Choose revision',ur:'ترمیم منتخب کریں'},...revisions.map(m=>({id:m.id,en:m.date+' · '+m.orderId}))]) +
      '</div>' + measure + '<div class="fields">' + designFields.map(f=>f.options?.length?
        select(f.en,f.ur,key('design:'+f.id),[{id:'',en:'Select option',ur:'انتخاب کریں'},...f.options],line.choices?.[f.id]):
        field(f.en,f.ur,key('design:'+f.id),line.choices?.[f.id])).join('') + textarea('Design and instructions','ڈیزائن اور ہدایات',key('design'),line.design) +
      field('Reference images','حوالہ جاتی تصاویر',key('images'),'','file','multiple accept="image/*"') +
      '</div>' + (line.images.length ? '<p>'+line.images.length+' reference images</p>' : '') +
      (draft.lines.length > 1 ? button('Remove group','گروپ ہٹائیں','removeLine',index) : ''));
  }).join('');
  return title('New order','Record measurements, assign work and generate the invoice.') +
    form('order',section('Customer and wearer','<div class="fields">' +
      select('Customer Name','گاہک کا نام','customerId',people(),draft.customerId) +
      select('Wearer','لباس پہننے والا','wearer',wearers,draft.wearer) + field('Order date','آرڈر کی تاریخ','date',draft.date,'date','required') + textarea('Order notes','آرڈر نوٹس','notes',draft.notes) + '</div>') +
      chunks + button('Add garment group','لباس گروپ شامل کریں','addLine') +
      section('Payment','<div class="fields">' + field('Advance Payment','پیشگی ادائیگی','advance',draft.advance,'number','min="0" step="0.01"') +
      select('Payment method','ادائیگی کا طریقہ','method',data.settings.methods,draft.method) +
      field('Split advance amount','تقسیم شدہ پیشگی رقم','splitAdvance',draft.splitAdvance,'number','min="0" step="0.01"')+
      select('Split payment method','دوسری ادائیگی کا طریقہ','splitMethod',data.settings.methods,draft.splitMethod)+
      '<div id="draft-total"></div></div>' + submit('Create order and invoice','آرڈر اور رسید بنائیں')));
}
function invoice() {
  const o = data.orders.find(order=>order.id===detail);
  if (!o) return orders();
  const c = person(o.customerId);
  const phone = (c.whatsapp || c.mobile || '').replace(/\D/g,'').replace(/^0/,'92');
  const messageValues={shop:data.settings.name,order:o.id,customer:customerName(c),delivery:o.lines.map(l=>l.due).join(', '),balance:pkr(balance(data,o))};
  const messageKey=messageTemplate==='automatic'?(orderStatus(o)==='Ready'?'ready':'confirmation'):messageTemplate;
  const defaults={advance:'{shop} · {order}\nThank you for your advance payment. Balance: {balance}',
    trial:'{shop} · {order}\nPlease contact us to confirm your fitting. Delivery: {delivery}',
    ready:'{shop} · {order}\nYour garments are ready. Balance: {balance}',
    balance:'{shop} · {order}\nYour outstanding balance is {balance}.'};
  const template=data.settings.messages?.[messageKey] || defaults[messageKey] ||
    '{shop} · {order}\nDelivery: {delivery}\nOutstanding: {balance}';
  const message=template.replace(/\{(shop|order|customer|delivery|balance)\}/g,(_,key)=>messageValues[key]);
  return title(o.invoice,'Order ' + o.id + (o.sourceOrderId?' · Related to '+o.sourceOrderId:''), button('Repeat order','آرڈر دہرائیں','repeat',o.id) + button('Create alteration','رد و بدل کا آرڈر بنائیں','alter',o.id) +
    select('Paper size','کاغذ کا سائز','printFormat',choices(['A4','اے فور'],['A5','اے فائیو'],['80mm','۸۰ ملی میٹر']),printFormat) +
    button('Print / Save PDF','پرنٹ یا پی ڈی ایف','print') +
    (phone?select('Message template','پیغام کا سانچہ','messageTemplate',[
      {id:'automatic',en:'Automatic',ur:'خودکار'},{id:'confirmation',en:'Order confirmation',ur:'آرڈر کی تصدیق'},
      {id:'advance',en:'Advance receipt',ur:'پیشگی رسید'},{id:'trial',en:'Trial reminder',ur:'ٹرائل یاد دہانی'},
      {id:'ready',en:'Ready notification',ur:'تیاری کی اطلاع'},{id:'balance',en:'Balance reminder',ur:'بقایا یاد دہانی'},
    ],messageTemplate):'') +
    (phone?'<a class="button" target="_blank" rel="noopener noreferrer" href="https://wa.me/'+phone+'?text='+encodeURIComponent(message)+'">'+bi('WhatsApp','واٹس ایپ')+'</a>':'')) +
    '<article class="panel printable">'+(data.settings.logo?'<img class="photo" alt="Shop logo" src="'+escape(data.settings.logo)+'">':'')+'<h2>'+escape(data.settings.name)+'</h2><p>'+escape([data.settings.address,data.settings.phone].join(' · '))+'</p><p>'+escape(o.invoice+' · '+o.id+' · '+o.date)+'</p><p>'+bi('Customer Name','گاہک کا نام')+' '+escape(customerName(c)+' · '+c.id)+'</p>' +
    table(['Garment','Quantity','Rate','Charges','Discount','Total','Delivery','Status'],o.lines.map(l=>[
      bi(l.en,l.ur),escape(l.quantity),pkr(l.rate),pkr(l.charges),pkr(Number(l.quantity)*Number(l.rate)+Number(l.charges)-l.total),
      pkr(l.total),escape(l.due),status(l.delivered===Number(l.quantity)?'Delivered':l.status),
    ])) + '<p>'+bi('Total','کل رقم')+' <strong>'+pkr(o.adjustedTotal??o.total)+'</strong></p><p>'+bi('Paid','ادا شدہ')+' '+pkr(netPaid(data,o.id))+'</p><p>'+bi('Outstanding Balance','بقایا رقم')+' <strong>'+pkr(balance(data,o))+'</strong></p><p>'+escape(data.settings.terms)+'</p>' +
    (data.settings.showBank ? '<p>'+bi('Bank details','بینک کی تفصیل')+escape([data.settings.bankTitle,data.settings.bankName,data.settings.iban].filter(Boolean).join(' · '))+'</p>' : '') + '</article>' +
    section('Payments',table(['Date','Method','Amount'],data.payments.filter(p=>p.orderId===o.id).map(p=>[escape(p.date),escape(p.method),pkr(p.amount)+button('Receipt','رسید','receipt',p.id)])) +
      form('payment','<div class="fields">'+field('Amount','رقم','amount','','number','required min="0.01" step="0.01"')+
      select('Payment method','ادائیگی کا طریقہ','method',data.settings.methods)+
      field('Split amount','تقسیم شدہ رقم','splitAmount',0,'number','min="0" step="0.01"')+
      select('Split payment method','دوسری ادائیگی کا طریقہ','splitMethod',data.settings.methods)+select('Transaction','لین دین','kind',choices(['Payment','ادائیگی'],['Refund','واپسی']))+'</div>'+submit('Record transaction','لین دین درج کریں'),o.id)) +
    section('Production and delivery',workTable(o.lines.map(l=>[o,l]),true)) +
    (!o.cancelled && o.lines.every(l=>!l.delivered)?button('Cancel order','آرڈر منسوخ کریں','cancel',o.id,'danger'):'');
}
function workTable(lines, invoiceView = false) {
  const admin = user.role === 'admin';
  return table(['Order','Garment and measurements','Deadline','Production'],lines.map(([o,l])=>{
    const fitting=l.fittings?.at(-1);
    const closed = o.cancelled || l.delivered === Number(l.quantity);
    const reference = o.id + '/' + l.id;
    return [admin && !invoiceView ? button(o.id,'آرڈر دیکھیں','invoice',o.id) : escape(o.id),
      bi(l.en,l.ur) + '<small>' + escape(l.quantity + ' × · ' + l.priority + ' · ' + (tailor(l.tailorId)?.name ?? 'Unassigned')) + '</small>' +
      '<details><summary>' + bi('Measurements and design','ناپ اور ڈیزائن') + '</summary><p>' +
      escape(Object.entries(fitting?.values??l.values).map(([key,value])=>key.split(':').slice(1).join(' ')+' '+value).join(', ') + ' ' + l.unit) +
      '</p><p>' + escape((fitting?.feedback?l.design+' · '+fitting.feedback:l.design)) + '</p>' + Object.entries(l.choices??{}).filter(([,value])=>value).map(([key,value])=>'<p>'+escape(key+': '+value)+'</p>').join('') + (l.images??[]).map(src=>'<img class="photo" alt="Garment reference" src="'+escape(src)+'">').join('') + '</details>',
      escape(l.due) + (l.due < today() && !closed ? '<small class="warning">'+bi('Overdue','تاخیر')+'</small>' : '') +
      (l.trial?'<small>'+bi('Trial date','ٹرائل کی تاریخ')+escape(l.trial)+'</small>':''),
      status(o.cancelled?'Cancelled':closed?'Delivered':l.delivered?'Partially delivered':l.status) +
      (!closed ? '<details><summary>'+bi('Update work','کام کی حالت بدلیں')+'</summary>' +
        form('work', (admin ? select('Assigned tailor','متعین درزی','tailorId',staff(),l.tailorId) : '') +
          select('Status','حالت','status',workflowStages(l.status),l.status) + field('Issue or remarks','مسئلہ یا تبصرہ','issue') +
          (admin?field('Next trial','اگلا ٹرائل','trial',l.trial,'date'):'') +
          submit('Save update','تبدیلی محفوظ کریں'),reference) + '</details>' : '') +
      (admin && !closed && l.status==='Ready' ? '<details><summary>'+bi('Deliver garments','لباس حوالے کریں')+'</summary>' +
        form('deliver',field('Quantity','تعداد','quantity',1,'number','required min="1" max="'+(l.quantity-l.delivered)+'"') +
          field('Delivery date','کپڑے دینے کی تاریخ','date',today(),'date','required') + field('Remarks','تبصرہ','remarks') +
          '<p>'+bi('Outstanding Balance','بقایا رقم')+pkr(balance(data,o))+'</p>'+submit('Record delivery','حوالگی درج کریں'),reference)+'</details>':'') +
      (admin && !closed ? '<details><summary>'+bi('Record fitting','فٹنگ درج کریں')+'</summary>'+
        form('fitting',field('Actual trial date','اصل ٹرائل کی تاریخ','date',today(),'date','required')+
          field('Next trial date','اگلے ٹرائل کی تاریخ','nextTrial',l.trial,'date')+
          textarea('Fitting feedback','فٹنگ پر تبصرہ','feedback')+
          Object.entries(fitting?.values??l.values).map(([key,value])=>{
            const [part,identifier,side]=key.split(':');
            const definition=data.catalogue.find(g=>g.id===l.garmentId)?.sections[Number(part)]?.fields.find(f=>f.id===identifier);
            return field((definition?.en??identifier)+(side?' · '+side:''),(definition?.ur??'ناپ')+(side==='Left'?' · بائیں':side==='Right'?' · دائیں':''),'m:'+key,value);
          }).join('') + submit('Save fitting','فٹنگ محفوظ کریں'),reference)+'</details>':'') +
      (admin && l.fittings?.length ? '<details><summary>'+bi('Fitting history','فٹنگ کی تاریخ')+'</summary>'+
        l.fittings.map(f=>'<p>'+escape([f.date,f.feedback,f.nextTrial].filter(Boolean).join(' · '))+'</p>').join('')+'</details>':'')+
      (admin && l.deliveries.length ? '<details><summary>'+bi('Delivery history','حوالگی کی تاریخ')+'</summary>' +
        l.deliveries.map(d=>'<p>'+escape([d.date,d.quantity,d.actor,d.remarks].join(' · '))+'</p>'+(d.id?button('Delivery receipt','حوالگی کی رسید','deliveryReceipt',o.id+'/'+l.id+'/'+d.id):'')).join('')+'</details>':''),
    ];
  }));
}
function production() {
  const queue=workLines().filter(([,line])=>{
    if(productionFilter==='Ready') return line.status==='Ready'&&line.delivered<line.quantity;
    if(productionFilter==='Overdue') return line.due<today()&&line.delivered<line.quantity;
    if(productionFilter==='Trials') return !!line.trial&&line.delivered<line.quantity;
    if(productionFilter==='Delivered') return line.delivered>0;
    return true;
  });
  const lines = queue.filter(([o,l])=>match(o.id,l.en,l.status,tailor(l.tailorId)?.name));
  const notifications = data.notifications.filter(n=>n.recipient===user.id).slice(-8).reverse();
  return title(user.role==='admin'?'Production and delivery':'Tailor work queue','Assignments, deadlines, fittings and garment progress.') +
    (user.role==='admin'?section('Tailor directory',table(['Name','Contact','Specialization','Open groups'],data.tailors.map(t=>[
      escape(t.name),escape(t.contact),escape(t.specialization),
      allLines().filter(([,l])=>l.tailorId===t.id && l.delivered<l.quantity).length,
    ]))+form('tailor','<div class="fields">'+field('Name','نام','name','','text','required')+
      field('Contact','رابطہ','contact','','tel')+field('Specialization','مہارت','specialization')+
      field('CNIC','شناختی کارڈ نمبر','cnic')+field('Joining date','شمولیت کی تاریخ','joined',today(),'date')+
      field('Employment type','ملازمت کی قسم','employment')+field('Availability','دستیابی','availability')+
      field('Per-piece compensation','فی لباس معاوضہ','pieceRate',0,'number','min="0" step="0.01"')+
      field('Monthly salary','ماہانہ تنخواہ','salary',0,'number','min="0" step="0.01"')+
      '</div>'+submit('Add tailor','درزی شامل کریں')) +
      '<details><summary>'+bi('Edit tailor profiles','درزی کی معلومات بدلیں')+'</summary>'+
      data.tailors.map(t=>form('tailor','<div class="fields">'+field('Name','نام','name',t.name,'text','required')+
        field('Contact','رابطہ','contact',t.contact,'tel')+field('Specialization','مہارت','specialization',t.specialization)+
        field('CNIC','شناختی کارڈ نمبر','cnic',t.cnic)+field('Joining date','شمولیت کی تاریخ','joined',t.joined,'date')+
        field('Employment type','ملازمت کی قسم','employment',t.employment)+field('Availability','دستیابی','availability',t.availability)+
        field('Per-piece compensation','فی لباس معاوضہ','pieceRate',t.pieceRate??0,'number','min="0" step="0.01"')+
        field('Monthly salary','ماہانہ تنخواہ','salary',t.salary??0,'number','min="0" step="0.01"')+
        select('Status','حالت','active',choices(['Active','فعال'],['Inactive','غیر فعال']),t.active?'Active':'Inactive')+
        '</div>'+submit('Save tailor','درزی محفوظ کریں'),t.id)).join('')+'</details>')+
      section('Tailor compensation',table(['Tailor','Completed garments','Piece pay','Monthly salary','Paid this month'],data.tailors.map(t=>{
        const own=allLines().filter(([,l])=>l.completedAt?.startsWith(today().slice(0,7))&&l.tailorId===t.id);
        const quantity=own.reduce((n,[,l])=>n+l.quantity,0);
        const earned=own.reduce((n,[,l])=>n+l.quantity*(l.compensationRate??0),0);
        const paid=data.expenses.filter(e=>e.tailorId===t.id&&e.date.startsWith(today().slice(0,7))).reduce((n,e)=>n+e.amount,0);
        return [escape(t.name),quantity,pkr(earned),pkr(t.salary??0),pkr(paid)];
      }))+form('compensation','<div class="fields">'+select('Tailor','درزی','tailorId',staff())+
        field('Amount','رقم','amount','','number','required min="0.01" step="0.01"')+
        select('Payment method','ادائیگی کا طریقہ','method',data.settings.methods)+
        field('Notes','نوٹس','notes')+'</div>'+submit('Record tailor payment','درزی کی ادائیگی درج کریں'))):'') +
    section('Work queue','<div class="fields">'+select('Queue','کام کی فہرست','productionFilter',choices(
      ['All','تمام'],['Ready','تیار'],['Overdue','تاخیر'],['Trials','ٹرائل'],['Delivered','حوالہ شدہ']),productionFilter)+
      search('Search work','کام تلاش کریں')+'</div>'+workTable(lines)) +
    section('Notifications',table(['Date','Order','Update'],notifications.map(n=>[escape(n.date),escape(n.orderId),escape(n.kind)])));
}
function collectionForm() {
  const invoices=data.orders.filter(o=>balance(data,o)>0);
  return form('collection','<div class="fields">'+
    select('Customer Name','گاہک کا نام','collectionCustomer',people())+
    select('Payment method','ادائیگی کا طریقہ','method',data.settings.methods)+'</div>'+
    '<div id="collection-invoices" class="fields">'+invoices.map(o=>field(o.invoice+' · '+customerName(person(o.customerId)),
      'رسید میں مختص رقم','allocation:'+o.id,'','number','min="0" step="0.01" max="'+balance(data,o)+'" data-customer="'+escape(o.customerId)+'"')).join('')+
    '</div>'+submit('Allocate collection','وصولی مختص کریں'));
}
function finance() {
  const orders = data.orders.filter(o=>balance(data,o)>0 && match(o.id,o.invoice,customerName(person(o.customerId))));
  const cashToday = data.payments.filter(p=>p.method==='Cash' && p.date===today()).reduce((n,p)=>n+p.amount,0);
  const expensesToday = data.expenses.filter(e=>e.method==='Cash' && e.date===today()).reduce((n,e)=>n+e.amount,0);
  const register = data.cash.find(c=>c.date===today()) ?? {opening:0,withdrawal:0};
  return title('Finance','Track balances, expenses and the daily cash register.') +
    section('Receivables',search('Search receivables','بقایا جات تلاش کریں')+ordersTable(orders)) +
    section('Allocate a collection',collectionForm())+
    section('Expenses',table(['Date','Category','Amount','Method','Notes'],data.expenses.map(e=>[escape(e.date),escape(e.category),pkr(e.amount),escape(e.method),escape(e.notes)])) +
      form('expense','<div class="fields">'+field('Date','تاریخ','date',today(),'date','required')+
        select('Category','زمرہ','category',(data.settings.expenseCategories??defaultExpenses).map(id=>({id,en:id})))+
        field('Amount','رقم','amount','','number','required min="0.01" step="0.01"')+
        select('Payment method','ادائیگی کا طریقہ','method',data.settings.methods)+field('Notes','نوٹس','notes')+
        '</div>'+submit('Record expense','خرچ درج کریں'))) +
    section('Cash register · '+today(),cards([['Cash receipts, net of refunds',pkr(cashToday)],['Cash expenses',pkr(expensesToday)],['Closing cash',pkr(register.opening+cashToday-expensesToday-register.withdrawal)]]) +
      form('cash','<div class="fields">'+field('Opening cash','ابتدائی نقد','opening',register.opening,'number','required min="0" step="0.01"')+
        field('Withdrawals','نکلوائی گئی رقم','withdrawal',register.withdrawal,'number','required min="0" step="0.01"')+
        '</div>'+submit('Save cash register','نقد رجسٹر محفوظ کریں')));
}
let reportType = 'Collections';
function reportRecords() {
  const result=reportData(data,reportType,reportFilters);
  result.rows=result.rows.filter(row=>match(...row)).sort((a,b)=>
    (reportDescending?-1:1)*String(a[reportSort]??'').localeCompare(String(b[reportSort]??''),undefined,{numeric:true}));
  return result;
}
function reports() {
  const {heads,rows,amount}=reportRecords();
  const size=25;
  const filters=[['Garment','لباس','garment',data.catalogue],['Gender','جنس','gender',genders],
    ['Tailor','درزی','tailor',staff().filter(t=>t.id)],['Status','حالت','status',stages],
    ['Payment status','ادائیگی کی حالت','payment',choices(['Paid','ادا شدہ'],['Unpaid','غیر ادا شدہ'],['Partial','جزوی'])],
    ['Customer Name','گاہک کا نام','customer',people().filter(c=>c.id)],
    ['Priority','ترجیح','priority',choices(['Normal','معمول'],['Urgent','فوری'])]];
  return title('Reports','Compare order value, collections and delivered revenue by their event dates.',button('Export Excel','ایکسل برآمد کریں','excel')+button('Export CSV','سی ایس وی برآمد کریں','export')+
    button('Print / Save PDF','پرنٹ یا پی ڈی ایف','print')) +
    section('Report filters','<div class="fields">'+select('Report','رپورٹ','reportType',choices(
      ['Collections','وصولیاں'],['Delivered revenue','حوالہ شدہ آمدنی'],['Order value','آرڈر کی مالیت'],['Receivables','بقایا جات'],
      ['Expenses','اخراجات'],['Net cash flow','خالص نقد بہاؤ'],['Estimated profit','تخمینی منافع'],['Customers','گاہک'],['Measurements','ناپ'],['Production','سلائی'],['Completed work','مکمل کام'],
      ['Deliveries','حوالگی'],['Cash register','نقد رجسٹر']),reportType)+
      select('Period','مدت','rf-period',choices(['Today','آج'],['Yesterday','کل'],['Week','ہفتہ'],['Month','مہینہ'],
        ['Previous month','گزشتہ ماہ'],['Year','سال'],['Previous year','گزشتہ سال'],['Custom','مخصوص'],['All','تمام']),reportFilters.period)+
      (reportFilters.period==='Custom'?field('From','سے','rf-from',reportFilters.from,'date')+field('To','تک','rf-to',reportFilters.to,'date'):'')+
      filters.map(([en,ur,key,entries])=>select(en,ur,'rf-'+key,[{id:'',en:'All',ur:'تمام'},...entries],reportFilters[key])).join('')+
      field('Delivery Date','کپڑے دینے کی تاریخ','rf-delivery',reportFilters.delivery,'date')+
      select('Sort by','ترتیب','reportSort',heads.map((en,index)=>({id:String(index),en})),String(reportSort))+
      select('Direction','سمت','reportDirection',choices(['Descending','نزولی'],['Ascending','صعودی']),reportDescending?'Descending':'Ascending')+
      search('Search report','رپورٹ تلاش کریں')+'</div>') +
    '<article class="panel printable"><h2>'+escape(reportType)+'</h2>'+cards([['Records',rows.length],
      ...(amount===undefined?[]:[['Total',pkr(rows.reduce((n,row)=>n+row[amount],0))]])])+
    '<div class="screen-report">'+table(heads,rows.slice(reportPage*size,(reportPage+1)*size).map(row=>row.map((value,i)=>i===amount?pkr(value):escape(value))))+'</div>'+
    '<div class="print-report">'+table(heads,rows.map(row=>row.map((value,i)=>i===amount?pkr(value):escape(value))))+'</div></article>'+
    (reportPage>0?button('Previous page','پچھلا صفحہ','reportPage',reportPage-1):'')+
    ((reportPage+1)*size<rows.length?button('Next page','اگلا صفحہ','reportPage',reportPage+1):'');
}
function settings() {
  const s = data.settings;
  return title('Settings','Manage shop branding, numbering, catalogue and browser backups.') +
    section('Shop profile',form('settings','<div class="fields">'+field('Shop name','دکان کا نام','name',s.name,'text','required')+
      field('Address','پتہ','address',s.address)+field('Contact','رابطہ','phone',s.phone,'tel')+
      field('Customer prefix','گاہک کا سابقہ','prefix',s.prefix,'text','required')+
      field('Order prefix','آرڈر کا سابقہ','orderPrefix',s.orderPrefix,'text','required')+
      field('Invoice prefix','رسید کا سابقہ','invoicePrefix',s.invoicePrefix,'text','required')+
      field('Next customer sequence','اگلا گاہک نمبر','customerSequence',data.sequences.customer,'number','required min="'+data.sequences.customer+'"')+
      field('Next order sequence','اگلا آرڈر نمبر','orderSequence',data.sequences.order,'number','required min="'+data.sequences.order+'"')+
      field('Next invoice sequence','اگلا رسید نمبر','invoiceSequence',data.sequences.invoice,'number','required min="'+data.sequences.invoice+'"')+
      field('Currency code','کرنسی کوڈ','currency',s.currency,'text','required pattern="[A-Za-z]{3}"')+
      field('Theme colour','تھیم کا رنگ','color',s.color,'color')+
      field('Shop logo','دکان کا لوگو','logo','','file','accept="image/*"')+
      field('Bank name','بینک کا نام','bankName',s.bankName)+field('Account title','اکاؤنٹ کا عنوان','bankTitle',s.bankTitle)+
      field('IBAN','آئی بین','iban',s.iban)+select('Show bank details','بینک کی تفصیل دکھائیں','showBank',choices(['Yes','ہاں'],['No','نہیں']),s.showBank?'Yes':'No')+
      select('Allow delivery on credit','ادھار پر حوالگی کی اجازت','credit',choices(['Yes','ہاں'],['No','نہیں']),s.credit?'Yes':'No')+
      select('Require mobile number','موبائل نمبر لازمی','mobileRequired',choices(['Yes','ہاں'],['No','نہیں']),s.mobileRequired?'Yes':'No')+
      select('Simple workflow','سادہ ورک فلو','simpleWorkflow',choices(['Yes','ہاں'],['No','نہیں']),s.simpleWorkflow?'Yes':'No')+
      textarea('Expense categories, one per line','اخراجات کے زمرے، ہر سطر میں ایک','expenseCategories',(s.expenseCategories??defaultExpenses).join('\n'))+
      textarea('Invoice terms','رسید کی شرائط','terms',s.terms)+'</div>'+submit('Save settings','ترتیبات محفوظ کریں'))) +
    section('Garment catalogue',data.catalogue.map(g=>'<details><summary>'+bi(g.en,g.ur)+'</summary>'+garmentEditor(g)+'</details>').join('') +
      '<details><summary>'+bi('Add garment','لباس شامل کریں')+'</summary>'+garmentEditor({id:'',sections:[],active:true})+'</details>') +
    section('Payment methods',form('methods',textarea('One method per line: English | Urdu','ہر سطر میں ایک طریقہ: انگریزی | اردو','methods',s.methods.map(m=>m.en+' | '+m.ur).join('\n'))+
      submit('Save methods','طریقے محفوظ کریں'))) +
    section('WhatsApp message templates',form('messages','<p>Available fields: {shop}, {order}, {customer}, {delivery}, {balance}.</p>'+
      [['confirmation','Order confirmation','آرڈر کی تصدیق'],['advance','Advance receipt','پیشگی رسید'],
       ['trial','Trial reminder','ٹرائل کی یاد دہانی'],['ready','Ready notification','تیار ہونے کی اطلاع'],['balance','Balance reminder','بقایا کی یاد دہانی']]
      .map(([key,en,ur])=>textarea(en,ur,key,s.messages?.[key])).join('')+submit('Save messages','پیغامات محفوظ کریں'))) +
    section('Backups',button('Download backup','بیک اپ ڈاؤن لوڈ کریں','backup')+button('Download daily recovery copy','روزانہ بحالی کا بیک اپ ڈاؤن لوڈ کریں','recovery')+
      form('restore',field('Backup file','بیک اپ فائل','backup','','file','required accept="application/json,.json"')+submit('Restore backup','بیک اپ بحال کریں')));
}
function garmentEditor(g) {
  const structure = g.sections.map(s=>[s.en,s.ur,...s.fields.map(f=>[f.en,f.ur,f.required?'required':'',f.sides?'sides':'',f.instructions??'',f.id].join(' | '))].join('\n')).join('\n\n');
  return form('garment','<div class="fields">'+field('English name','انگریزی نام','en',g.en,'text','required')+
    field('Urdu name','اردو نام','ur',g.ur,'text','required dir="rtl"')+
    select('Gender','جنس','gender',genders,g.gender)+field('Default rate','طے شدہ نرخ','rate',g.rate??0,'number','required min="0" step="0.01"')+
    select('Availability','دستیابی','active',choices(['Active','فعال'],['Inactive','غیر فعال']),g.active?'Active':'Inactive')+'</div>'+
    '<p>Separate sections with a blank line. Begin each section with its English and Urdu titles on separate lines. Each field line uses English | Urdu | required (optional) | sides (optional) | instructions (optional) | existing identifier.</p>'+
    textarea('Measurement template','ناپ کا سانچہ','template',structure)+
    textarea('Design fields: English | Urdu | English option : Urdu option','ڈیزائن کے خانے اور انتخاب','designs',
      (g.designs??(g.gender==='Ladies'?ladiesDesigns:g.id?menDesigns:[])).map(f=>
        [f.en,f.ur,...(f.options??[]).map(o=>o.en+' : '+o.ur)].join(' | ')).join('\n'))+submit('Save garment','لباس محفوظ کریں'),g.id);
}
function go(route,id='') {
  page=route;
  detail=id;
  query='';
  render();
  window.scrollTo(0,0);
}
const fail = error => {
  const [en,ur] = String(error.message).split('|');
  document.querySelector('#feedback').innerHTML=bi(en,ur??'درخواست مکمل نہیں ہوئی');
  document.querySelector('#feedback').scrollIntoView({block:'nearest'});
};
const readImage = async file => {
  if (!file?.size) return '';
  if (!['image/png','image/jpeg','image/webp','image/gif'].includes(file.type) || file.size>800000) {
    throw new Error('Choose a PNG, JPEG, WebP or GIF under 800 KB|۸۰۰ کے بی سے کم حجم کی تصویر منتخب کریں');
  }
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result);
    reader.onerror=reject;
    reader.readAsDataURL(file);
  });
};
const download = (name,content,type) => {
  const url=URL.createObjectURL(new Blob([content],{type}));
  const link=document.createElement('a');
  link.href=url;
  link.download=name;
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
};
function printReceipt(en,ur,lines,order) {
  const receipt=document.createElement('article');
  receipt.className='panel printable temporary-print';
  receipt.innerHTML='<h2>'+escape(data.settings.name)+'</h2><p>'+escape(data.settings.address)+' · '+escape(data.settings.phone)+
    '</p><h3>'+bi(en,ur)+'</h3><p>'+escape(lines.filter(Boolean).join(' · '))+
    '</p><p>'+bi('Outstanding Balance','بقایا رقم')+pkr(balance(data,order))+'</p>';
  app.querySelector('.workspace').append(receipt);
  document.body.classList.add('print-receipt');
  try { window.print(); } finally { receipt.remove(); document.body.classList.remove('print-receipt'); }
}
function showTotal() {
  const node=document.querySelector('#draft-total');
  if (!node) return;
  try {
    const total=draft.lines.reduce((n,l)=>n+lineTotal(l),0);
    node.innerHTML=bi('Order total','کل رقم')+' <strong>'+pkr(total)+'</strong><br>'+bi('Outstanding Balance','بقایا رقم')+' '+pkr(total-Number(draft.advance)-Number(draft.splitAdvance));
  } catch (error) {
    const [en,ur]=error.message.split('|');
    node.innerHTML=bi(en,ur);
  }
}
function pricesAndFields(line) {
  const g=data.catalogue.find(item=>item.id===line.garmentId && item.active);
  if (!g) throw new Error('Choose an active garment|فعال لباس منتخب کریں');
  const values={};
  g.sections.forEach((s,i)=>s.fields.forEach(f=>{
    for (const side of f.sides?[':Left',':Right']:['']) {
      const key=i+':'+f.id+side;
      const number=measurement(line.values[key]??'');
      if (number===null && f.required) throw new Error('Complete required measurements|لازمی ناپ مکمل کریں');
      if (number!==null) values[key]=number;
    }
  }));
  return {...line, values, quantity:Number(line.quantity), rate:money(line.rate), en:g.en, ur:g.ur};
}
app.addEventListener('input',event=>{
  const {name,value,type}=event.target;
  if (name==='query') {
    const caret=event.target.selectionStart;
    query=value;
    reportPage=0;
    render();
    const input=app.querySelector('[name=query]');
    input?.focus();
    input?.setSelectionRange(caret,caret);
  } else if (page==='orderForm' && name && type!=='file' && !['customerId','wearer'].includes(name)) {
    if (name.includes('/')) {
      const slash=name.indexOf('/');
      const line=draft.lines[Number(name.slice(0,slash))];
      const key=name.slice(slash+1);
      if (key.startsWith('m:')) line.values[key.slice(2)]=value;
      else if (key.startsWith('design:')) (line.choices??={})[key.slice(7)]=value;
      else if (!['garmentId','revision'].includes(key)) line[key]=value;
    } else draft[name]=value;
    showTotal();
  }
});
app.addEventListener('change',async event=>{
  const {name,value,files}=event.target;
  if (name==='printFormat') printFormat=value;
  if (name==='messageTemplate') { messageTemplate=value; render(); app.querySelector('[name=messageTemplate]')?.focus(); }
  if (name==='collectionCustomer') {
    app.querySelectorAll('#collection-invoices input').forEach(input=>{
      input.disabled=input.dataset.customer!==value;
      input.closest('label').hidden=input.disabled;
      if(input.disabled) input.value='';
    });
  }
  if (name?.startsWith('rf-')) { reportFilters[name.slice(3)]=value; reportPage=0; render(); }
  if (name==='reportType') { reportType=value; reportSort=0; reportPage=0; render(); }
  if (name==='reportSort') { reportSort=Number(value); reportPage=0; render(); }
  if (name==='productionFilter') { productionFilter=value; render(); }
  if (name==='reportDirection') { reportDescending=value==='Descending'; reportPage=0; render(); }
  if (page!=='orderForm') return;
  try {
    if (name==='customerId' || name==='wearer') {
      draft[name]=value;
      if(name==='customerId') draft.wearer='';
      draft.lines.forEach(loadLatest);
    } else if (name.endsWith('/garmentId')) {
      const line=draft.lines[Number(name.split('/')[0])];
      line.garmentId=value;
      line.rate=data.catalogue.find(g=>g.id===value).rate;
      loadLatest(line);
    } else if (name.endsWith('/revision') && value) {
      const entry=data.measurements.find(m=>m.id===value);
      const line=draft.lines[Number(name.split('/')[0])];
      Object.assign(line,{values:structuredClone(entry.values),unit:entry.unit,type:entry.type,design:entry.design,choices:structuredClone(entry.choices??{})});
    } else if (name.endsWith('/images')) {
      const line=draft.lines[Number(name.split('/')[0])];
      const images=await Promise.all(Array.from(files,readImage));
      line.images.push(...images.filter(Boolean));
    } else return;
    render();
    showTotal();
  } catch(error) { fail(error); }
});
app.addEventListener('click',async event=>{
  const target=event.target.closest('[data-action]');
  if (!target || busy) return;
  const {action,id}=target.dataset;
  if (action==='logout') { user=null; sessionStorage.removeItem('tailor-user'); go('dashboard'); return; }
  if (action==='go') { go(id); return; }
  if (!user || user.role!=='admin') return;
  try {
    if (action==='queue') { productionFilter=id; go('production'); }
    if (action==='financeSection') {
      go('finance');
      [...app.querySelectorAll('h2')].find(h=>h.textContent.startsWith(id))?.scrollIntoView({block:'start'});
    }
    if (['customerForm','profile','invoice'].includes(action)) go(action,id);
    if (['newOrder','repeat','alter'].includes(action)) {
      const order=data.orders.find(o=>o.id===id);
      draft=newDraft(order?.customerId??id);
      if (['repeat','alter'].includes(action) && order) {
        draft.wearer=order.wearer;
        draft.sourceOrderId=order.id;
        draft.lines=order.lines.map(line=>{
          const garment=garments().find(g=>g.id===line.garmentId);
          return {...blankLine(),garmentId:garment?.id??blankLine().garmentId,rate:garment?.rate??blankLine().rate,
            quantity:line.quantity,service:action==='alter'?'Alteration':services[0].id,values:structuredClone(line.values),unit:line.unit,type:line.type,design:line.design,choices:structuredClone(line.choices??{}),images:structuredClone(line.images)};
        });
        if(action==='alter') {
          draft.lines.forEach(line=>{ line.rate=0; line.quantity=1; });
        }
      } else draft.lines.forEach(loadLatest);
      go('orderForm');
      showTotal();
    }
    if (action==='addLine' || action==='removeLine') {
      if (action==='addLine') { const line=blankLine(); loadLatest(line); draft.lines.push(line); }
      else draft.lines.splice(Number(id),1);
      render(); showTotal();
    }
    if (action==='reportPage') { reportPage=Number(id); render(); }
    if (action==='print') {
      const paper=document.createElement('style');
      const size=page==='invoice'?printFormat:'A4';
      paper.textContent=size==='80mm'?'@media print{.printable{width:72mm} .printable table{font-size:8px} .printable td,.printable th{padding:2px;overflow-wrap:anywhere}} @page{size:80mm 200mm;margin:4mm}':'@page{size:'+size+';margin:12mm}';
      document.head.append(paper);
      try { window.print(); } finally { paper.remove(); }
    }
    if (action==='recovery') {
      const snapshot=repo.recovery();
      if (!snapshot) throw new Error('No recovery snapshot is available yet|بحالی کا بیک اپ ابھی دستیاب نہیں ہے');
      download('tailor-recovery.json',snapshot,'application/json');
    }
    if (action==='backup') download('tailor-backup-'+today()+'.json',repo.backup(),'application/json');
    if (action==='deliveryReceipt') {
      const [orderId,lineId,deliveryId]=id.split('/');
      const order=data.orders.find(o=>o.id===orderId);
      const line=order.lines.find(l=>l.id===lineId);
      const delivery=line.deliveries.find(d=>d.id===deliveryId);
      printReceipt('Delivery receipt','حوالگی کی رسید',
        [order.invoice,delivery.date,customerName(person(order.customerId)),line.en+' × '+delivery.quantity,delivery.remarks],order);
    }
    if (action==='receipt') {
      const payment=data.payments.find(p=>p.id===id);
      const order=data.orders.find(o=>o.id===payment.orderId);
      printReceipt(payment.amount<0?'Refund receipt':'Payment receipt',payment.amount<0?'واپسی کی رسید':'ادائیگی کی رسید',
        [order.invoice,payment.date,customerName(person(order.customerId)),pkr(Math.abs(payment.amount)),payment.method],order);
    }
    if (action==='excel') {
      busy=true;
      const {default:writeExcelFile}=await import('write-excel-file/browser');
      const {heads,rows}=reportRecords();
      await writeExcelFile([heads,...rows].map(row=>row.map(value=>({value})))).toFile('tailor-report.xlsx');
    }
    if (action==='export') {
      const {heads,rows}=reportRecords();
      const csv=value=>'"'+String(value).replace(/^[=+@-](?=\D)/,"'$&").replaceAll('"','""')+'"';
      download('tailor-report.csv','\uFEFF'+[heads,...rows].map(row=>row.map(csv).join(',')).join('\r\n'),'text/csv');
    }
    if (action==='cancel' && confirm('Cancel this order and retain its history?\nیہ آرڈر منسوخ کریں اور تاریخ برقرار رکھیں؟')) {
      busy=true;
      await repo.update(db=>{
        const o=db.orders.find(order=>order.id===id);
        if (o.cancelled || o.lines.some(l=>l.delivered)) return;
        if (netPaid(db,o.id)!==0) throw new Error('Refund recorded payments before cancellation|منسوخی سے پہلے ادائیگی واپس کریں');
        o.cancelled=true;
        o.cancelledOn=today();
        o.cancelledBy=user.id;
        o.adjustedTotal=0;
      });
      render();
    }
  } catch(error) { fail(error); } finally { busy=false; }
});
app.addEventListener('submit',async event=>{
  event.preventDefault();
  if (busy) return;
  const element=event.target;
  const {form:name,id}=element.dataset;
  const values=Object.fromEntries(new FormData(element));
  busy=true;
  try {
    if (name==='login') {
      const entry=repo.load().users.find(u=>u.id===values.user && u.password===values.password && (u.role==='admin'||tailor(u.id)?.active));
      if (!entry) throw new Error('Check your password and try again|پاس ورڈ چیک کریں اور دوبارہ کوشش کریں');
      user=entry;
      sessionStorage.setItem('tailor-user',entry.id);
      go('dashboard');
      return;
    }
    if (!user || (user.role!=='admin' && name!=='work')) return;
    if (name==='restore') {
      if (!confirm('Replace current shop data with this backup?\nموجودہ ریکارڈ کو بیک اپ سے تبدیل کریں؟')) return;
      await repo.restore(await values.backup.text());
      render();
      return;
    }
    const photo=name==='customer'?await readImage(values.photo):'';
    const logo=name==='settings'?await readImage(values.logo):'';
    if(name==='customer' && values.mobile && data.customers.some(c=>c.id!==id && c.mobile===values.mobile) &&
       !confirm('This mobile already belongs to a customer. Continue?\nیہ موبائل پہلے سے درج ہے۔ جاری رکھیں؟')) return;
    const route=await repo.update(db=>{
      if (name==='customer') {
        const existing=db.customers.find(c=>c.id===id);
        const customer={...values,id:existing?.id??nextNumber(db,'customer',db.settings.prefix),active:values.active==='Active',
          photo:photo||existing?.photo||'',family:existing?.family??[],updatedBy:user.id,updatedAt:new Date().toISOString()};
        if(existing) Object.assign(existing,customer);
        else db.customers.push(customer);
        return ['profile',customer.id];
      }
      if (name==='family') {
        db.customers.find(c=>c.id===id).family.push({id:uid(),...values});
      }
      if (name==='order') {
        const order=submitOrder(db,{...draft,lines:draft.lines.map(pricesAndFields)},user.id);
        return ['invoice',order];
      }
      if (name==='collection') {
        const token=element.dataset.token ||= uid();
        const allocations=Object.entries(values).filter(([key,amount])=>key.startsWith('allocation:')&&money(amount)>0);
        if(!values.collectionCustomer||!allocations.length) throw new Error('Choose a customer and allocate an amount|گاہک منتخب کریں اور رقم مختص کریں');
        for(const [key,amount] of allocations) {
          const order=db.orders.find(o=>o.id===key.slice(11)&&o.customerId===values.collectionCustomer&&!o.cancelled);
          if(!order) throw new Error('Invalid invoice allocation|رسید میں مختص رقم درست نہیں ہے');
          recordPayment(db,order,amount,values.method,user.id,token+'/'+order.id);
        }
      }
      if (name==='payment') {
        const order=db.orders.find(o=>o.id===id);
        if(order.cancelled) throw new Error('This order is cancelled|یہ آرڈر منسوخ ہے');
        const token=element.dataset.token ||= uid();
        recordPayment(db,order,values.amount,values.method,user.id,token,values.kind==='Refund');
        if (money(values.splitAmount)) recordPayment(db,order,values.splitAmount,values.splitMethod,user.id,token+'/split',values.kind==='Refund');
      }
      if (name==='work' || name==='deliver' || name==='fitting') {
        const [orderId,lineId]=id.split('/');
        const order=db.orders.find(o=>o.id===orderId);
        const line=order.lines.find(l=>l.id===lineId);
        if(order.cancelled || line.delivered>=line.quantity || (user.role==='tailor' && !eligible(order,line))) {
          throw new Error('This work is unavailable|یہ کام دستیاب نہیں ہے');
        }
        if (name==='work') {
          const changedTailor=user.role==='admin' && line.tailorId!==values.tailorId;
          if(changedTailor) {
            line.tailorId=values.tailorId;
            line.assignments.push({tailorId:values.tailorId,date:today(),actor:user.id});
            if(values.tailorId) db.notifications.push({id:uid(),recipient:values.tailorId,date:today(),orderId,kind:line.priority==='Urgent'?'Urgent assignment':'New assignment'});
          }
          const before=line.status;
          line.status=changedTailor && ['Pending assignment','Assigned'].includes(values.status)
            ? line.tailorId?'Assigned':'Pending assignment' : values.status;
          if(user.role==='admin') line.trial=values.trial;
          line.history.push({status:line.status,issue:values.issue,trial:line.trial,actor:user.id,time:new Date().toISOString()});
          if(line.status==='Ready' && before!=='Ready') {
            line.completedAt=new Date().toISOString();
            line.compensationRate=db.tailors.find(t=>t.id===line.tailorId)?.pieceRate??0;
          }
          if((line.status==='Ready' && before!=='Ready') || values.issue) db.notifications.push({
            id:uid(),recipient:'admin',date:today(),orderId,kind:values.issue?'Issue: '+values.issue:'Garment ready',
          });
        } else if (name==='fitting') {
          const measurements=Object.fromEntries(Object.entries(values).filter(([key,value])=>key.startsWith('m:')&&value.trim()).map(([key,value])=>[key.slice(2),measurement(value)]));
          const fitting={date:values.date,nextTrial:values.nextTrial,feedback:values.feedback,values:measurements,actor:user.id};
          (line.fittings??=[]).push(fitting);
          line.trial=values.nextTrial;
          db.measurements.push({id:uid(),customerId:order.customerId,wearer:order.wearer,garmentId:line.garmentId,date:values.date,
            orderId,values:structuredClone(measurements),unit:line.unit,type:line.type,design:line.design,choices:structuredClone(line.choices??{}),actor:user.id});
          if (line.tailorId) db.notifications.push({id:uid(),recipient:line.tailorId,date:today(),orderId,kind:'Fitting updated'});
        } else {
          const quantity=Number(values.quantity);
          if(line.status!=='Ready' || !Number.isInteger(quantity) || quantity<1 || quantity>line.quantity-line.delivered) {
            throw new Error('Choose a valid ready quantity|تیار لباس کی درست تعداد منتخب کریں');
          }
          if(!db.settings.credit && balance(db,order)>0) throw new Error('Collect the outstanding balance first|پہلے بقایا رقم وصول کریں');
          line.delivered+=quantity;
          line.deliveries.push({id:uid(),date:values.date,quantity,remarks:values.remarks,actor:user.id});
          db.notifications.push({id:uid(),recipient:'admin',date:values.date,orderId,kind:'Delivery recorded'});
        }
      }
      if (name==='tailor') {
        const existing=db.tailors.find(t=>t.id===id);
        const record={...values,id:existing?.id??uid(),active:values.active!=='Inactive',pieceRate:money(values.pieceRate),salary:money(values.salary)};
        if(existing) {
          Object.assign(existing,record);
          const account=db.users.find(u=>u.id===id);
          if(account) account.name=record.name;
        } else {
          db.tailors.push(record);
          db.users.push({id:record.id,name:record.name,password:'demo123',role:'tailor'});
        }
      }
      if (name==='compensation') {
        if(!db.tailors.some(t=>t.id===values.tailorId)) throw new Error('Select a tailor|درزی منتخب کریں');
        db.expenses.push({...values,id:uid(),date:today(),category:'Tailor payments',actor:user.id,amount:money(values.amount)});
      }
      if (name==='expense') db.expenses.push({...values,id:uid(),actor:user.id,amount:money(values.amount)});
      if (name==='cash') {
        const entry={date:today(),opening:money(values.opening),withdrawal:money(values.withdrawal),actor:user.id};
        db.cash=db.cash.filter(c=>c.date!==entry.date).concat(entry);
      }
      if (name==='settings') {
        const {customerSequence,orderSequence,invoiceSequence,...fields}=values;
        Object.assign(db.settings,{...fields,currency:fields.currency.toUpperCase(),logo:logo||db.settings.logo||'',
          showBank:values.showBank==='Yes',credit:values.credit==='Yes',mobileRequired:values.mobileRequired==='Yes',
          simpleWorkflow:values.simpleWorkflow==='Yes',expenseCategories:values.expenseCategories.split('\n').map(value=>value.trim()).filter(Boolean)});
        for(const [key,value] of Object.entries({customer:customerSequence,order:orderSequence,invoice:invoiceSequence})) {
          const next=Number(value);
          if(Number.isSafeInteger(next)) db.sequences[key]=Math.max(db.sequences[key],next);
        }
      }
      if (name==='messages') db.settings.messages=values;
      if (name==='methods') {
        const methods=values.methods.trim().split('\n').map(line=>line.split('|').map(x=>x.trim()));
        if(methods.some(([en,ur])=>!en||!ur) || new Set(methods.map(([en])=>en)).size!==methods.length) {
          throw new Error('Use unique English and Urdu method names|منفرد انگریزی اور اردو نام درج کریں');
        }
        db.settings.methods=methods.map(([en,ur])=>({id:en,en,ur}));
      }
      if (name==='garment') {
        const sections=values.template.trim().split(/\n\s*\n/).map(block=>{
          const [en,ur,...rows]=block.split('\n').map(x=>x.trim());
          const fields=rows.map(row=>{
            const [en,ur,required,sides,instructions,id]=row.split('|').map(x=>x.trim());
            if(!en||!ur) throw new Error('Each field needs English and Urdu names|ہر خانے کے لیے انگریزی اور اردو نام ضروری ہیں');
            return {id:id||uid(),en,ur,required:required==='required',sides:sides==='sides',instructions};
          });
          if(!en||!ur||!fields.length) throw new Error('Each component needs two names and at least one field|ہر حصے کے لیے دو نام اور کم از کم ایک خانہ ضروری ہے');
          return {en,ur,fields};
        });
        const designs=values.designs.trim()?values.designs.trim().split('\n').map(row=>{
          const [en,ur,...options]=row.split('|').map(x=>x.trim());
          if(!en||!ur) throw new Error('Each design field needs English and Urdu names|ہر ڈیزائن کے خانے کے دو نام ضروری ہیں');
          return {id:en,en,ur,options:options.map(option=>{
            const [en,ur]=option.split(':').map(x=>x.trim());
            if(!en||!ur) throw new Error('Each design option needs English and Urdu names|ہر ڈیزائن انتخاب کے دو نام ضروری ہیں');
            return {id:en,en,ur};
          })};
        }):[];
        const garment={designs,id:id||uid(),en:values.en,ur:values.ur,rate:money(values.rate),active:values.active==='Active',gender:values.gender,sections};
        const index=db.catalogue.findIndex(g=>g.id===id);
        if(index<0) db.catalogue.push(garment);
        else db.catalogue[index]=garment;
      }
      return null;
    });
    if(route) go(...route);
    else render();
  } catch(error) { fail(error); } finally { busy=false; }
});
window.addEventListener('storage',()=>{ if(page!=='orderForm') render(); });
render();
