import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import worker from '../cloudflare/worker.mjs';
const schema = [
"CREATE TABLE shop_orders(id TEXT PRIMARY KEY,phone TEXT,customer_json TEXT,items_json TEXT,total_estimate REAL,status TEXT,payment_status TEXT,courier TEXT DEFAULT '',tracking_number TEXT DEFAULT '',created_at TEXT,updated_at TEXT,upload_token_hash TEXT,customer_id TEXT,approved_quote REAL,proof_status TEXT NOT NULL DEFAULT 'Awaiting Review',admin_note TEXT NOT NULL DEFAULT '',reference_estimate REAL)",
"CREATE TABLE shop_order_events(id INTEGER PRIMARY KEY AUTOINCREMENT,order_id TEXT,status TEXT,created_at TEXT)",
"CREATE TABLE shop_artwork(id TEXT PRIMARY KEY,order_id TEXT,object_key TEXT,filename TEXT,mime_type TEXT,bytes INT,created_at TEXT)",
"CREATE TABLE shop_request_limits(key TEXT,bucket INTEGER,n INTEGER,PRIMARY KEY(key,bucket))",
"CREATE TABLE shop_admin_audit(id INTEGER PRIMARY KEY AUTOINCREMENT,order_id TEXT,action TEXT,changes_json TEXT,created_at TEXT)",
"CREATE TABLE product_overrides(product_id TEXT PRIMARY KEY,patch_json TEXT,updated_at TEXT)",
"CREATE TABLE shop_customers(id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,phone TEXT NOT NULL,name TEXT NOT NULL,password_salt TEXT NOT NULL,password_hash TEXT NOT NULL,created_at TEXT NOT NULL)",
"CREATE TABLE shop_customer_sessions(token_hash TEXT PRIMARY KEY,customer_id TEXT NOT NULL,expires_at TEXT NOT NULL,created_at TEXT NOT NULL)",
"CREATE TABLE shop_order_notifications(id INTEGER PRIMARY KEY AUTOINCREMENT,order_id TEXT NOT NULL,event_type TEXT NOT NULL,payload_json TEXT NOT NULL,created_at TEXT NOT NULL,delivered_at TEXT)",
"CREATE TABLE shop_admin_mfa(id INTEGER PRIMARY KEY CHECK(id=1),secret TEXT NOT NULL,enabled INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL)",
"CREATE TABLE shop_admin_sessions(token_hash TEXT PRIMARY KEY,expires_at TEXT NOT NULL,created_at TEXT NOT NULL)",
"CREATE TABLE shop_custom_products(id TEXT PRIMARY KEY,product_json TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL)",
"CREATE TABLE shop_inventory_reservations(order_id TEXT NOT NULL,product_id TEXT NOT NULL,quantity INTEGER NOT NULL,PRIMARY KEY(order_id,product_id))"
].join(';')+';';
function environment() {
 const db=new DatabaseSync(':memory:');db.exec(schema);const objects=new Map();
 const DB={prepare(sql){let args=[];return {bind(...values){args=values;return this},first(){return db.prepare(sql).get(...args)||null},all(){return {results:db.prepare(sql).all(...args)}},run(){return db.prepare(sql).run(...args)}}},async batch(stmts){return stmts.map(x=>x.run())}};
 const ARTWORK={async put(k,v){objects.set(k,v)},async get(k){return objects.has(k)?{body:objects.get(k)}:null},async delete(k){objects.delete(k)}};
 return {DB,ARTWORK,ADMIN_KEY:'test-key-longer-than-twenty-four-chars'};
}
const customer={name:'Sandbox Customer',phone:'9123456789',address:'Station Road, Gaya',city:'Gaya',state:'Bihar',pincode:'823001'};
const order={customer,items:[{productId:'standard-visiting-cards',quantity:100,title:'Visiting Cards',totalPrice:200}],estimatedTotal:236};
async function api(env,path,method='GET',data=null,headers={}){
 const request=new Request('https://example.test'+path,{method,headers:data instanceof FormData?headers:{'Content-Type':'application/json',...headers},body:data===null?undefined:data instanceof FormData?data:JSON.stringify(data)});
 const result=await worker.fetch(request,env);
 return {status:result.status,body:result.headers.get('Content-Type')?.includes('json')?await result.json():await result.text()};
}
test('order -> tracking -> admin -> artwork',async()=>{
 const e=environment(),key={Authorization:'Bearer '+e.ADMIN_KEY};
 assert.equal((await api(e,'/api/health')).status,200);
 const create=await api(e,'/api/orders','POST',order);assert.equal(create.status,201);const id=create.body.id;
 assert.equal(create.body.paymentStatus,'Unpaid');
 assert.equal(create.body.referenceEstimate,200);
 assert.ok(create.body.uploadToken.length>60);
 assert.equal((await api(e,'/api/orders/'+id+'/artwork','POST',new FormData(),{'X-Order-Phone':customer.phone})).status,403);
 assert.equal((await api(e,'/api/track','POST',{id,phone:'8888888888'})).status,404);
 assert.equal((await api(e,'/api/admin/orders')).status,401);
 assert.equal((await api(e,'/api/admin/orders','GET',null,key)).body.orders.length,1);
 assert.equal((await api(e,'/api/admin/orders','GET',null,key)).body.orders[0].referenceEstimate,200);
 assert.equal((await api(e,'/api/admin/orders/'+id,'PATCH',{status:'In Production',paymentStatus:'Unpaid',courier:'Local',trackingNumber:'A123'},key)).status,200);
 const tracked=(await api(e,'/api/track','POST',{id,phone:customer.phone})).body;
 assert.equal((await api(e,'/api/admin/overview','GET',null,key)).body.total,1);
 assert.equal((await api(e,'/api/admin/customers','GET',null,key)).body.total,1);
 assert.equal(tracked.status,'In Production');assert.equal(tracked.history.length,2);
 const form=new FormData();form.set('file',new File([new Uint8Array([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,1,2])],'proof.png',{type:'image/png'}));
 assert.equal((await api(e,'/api/orders/'+id+'/artwork','POST',form,{Authorization:'Bearer '+create.body.uploadToken})).status,201);
 const list=await api(e,'/api/admin/orders/'+id+'/artwork','GET',null,key);
 assert.equal(list.body.files.length,1);
 assert.equal((await api(e,'/api/admin/artwork/'+list.body.files[0].id,'GET',null,key)).status,200);
});
test('rejects invalid orders and admin status',async()=>{
 const e=environment();
 assert.equal((await api(e,'/api/orders','POST',{...order,customer:{...customer,pincode:'invalid'}})).status,400);
 assert.equal((await api(e,'/api/orders','POST',{...order,items:[]})).status,400);
 assert.equal((await api(e,'/api/orders','POST',{...order,estimatedTotal:-1})).status,400);
});

test('rejects invalid file signature',async()=>{const e=environment();const orderResponse=await api(e,'/api/orders','POST',order);const {id,uploadToken}=orderResponse.body;const f=new FormData();f.set('file',new File(['fake image'], 'fake.png',{type:'image/png'}));assert.equal((await api(e,'/api/orders/'+id+'/artwork','POST',f,{Authorization:'Bearer '+uploadToken})).status,400);});

test('registered customer signs in, links new order, and signs out',async()=>{
 const e=environment(),created=await api(e,'/api/account/register','POST',{name:'Test Account',email:'test@example.org',phone:'9123456789',password:'long-safe-password-123'});
 assert.equal(created.status,201);assert.ok(created.body.token);
 const session=created.body.token,auth={Authorization:'Bearer '+session};
 const own=await api(e,'/api/account/me','GET',null,auth);assert.equal(own.status,200);assert.equal(own.body.user.email,'test@example.org');
 const buy=await api(e,'/api/orders','POST',order,auth);assert.equal(buy.status,201);
 const history=await api(e,'/api/account/orders','GET',null,auth);assert.equal(history.status,200);assert.equal(history.body.orders[0].id,buy.body.id);
 const duplicate=await api(e,'/api/account/register','POST',{name:'Test Account',email:'test@example.org',phone:'9123456789',password:'long-safe-password-123'});assert.equal(duplicate.status,409);
 const login=await api(e,'/api/account/login','POST',{email:'test@example.org',password:'long-safe-password-123'});assert.equal(login.status,200);
 const bad=await api(e,'/api/account/login','POST',{email:'test@example.org',password:'wrong-password-12'});assert.equal(bad.status,401);
 const logout=await api(e,'/api/account/logout','POST',{},auth);assert.equal(logout.status,200);assert.equal((await api(e,'/api/account/me','GET',null,auth)).status,401);
});
test('admin approves quote and proof status without changing client estimate',async()=>{
 const e=environment(),headers={Authorization:'Bearer '+e.ADMIN_KEY},created=await api(e,'/api/orders','POST',order);
 const id=created.body.id;
 const updated=await api(e,'/api/admin/orders/'+id,'PATCH',{status:'Confirmed',paymentStatus:'Unpaid',courier:'',trackingNumber:'',proofStatus:'Proof Sent',approvedQuote:580,adminNote:'Proof requested'},headers);
 assert.equal(updated.status,200);assert.equal(updated.body.approvedQuote,580);
 const tracked=await api(e,'/api/track','POST',{id,phone:customer.phone});
 assert.equal(tracked.body.approvedQuote,580);assert.equal(tracked.body.proofStatus,'Proof Sent');
 assert.equal((await api(e,'/api/admin/orders','GET',null,headers)).body.orders[0].estimatedTotal,236);
 const invalid=await api(e,'/api/admin/orders/'+id,'PATCH',{status:'Confirmed',paymentStatus:'Unpaid',approvedQuote:-5,proofStatus:'Proof Sent'},headers);
 assert.equal(invalid.status,400);
});

test('reference estimate cannot be changed by browser-submitted price',async()=>{const e=environment();const altered=await api(e,'/api/orders','POST',{...order,estimatedTotal:1,items:[{productId:'standard-visiting-cards',quantity:100,totalPrice:1}]});assert.equal(altered.status,201);assert.equal(altered.body.referenceEstimate,200);const row=(await api(e,'/api/admin/orders','GET',null,{Authorization:'Bearer '+e.ADMIN_KEY})).body.orders[0];assert.equal(row.estimatedTotal,1);assert.equal(row.referenceEstimate,200);});

test('administrator gets expiring session; MFA enrollment requires verified code',async()=>{
 const e=environment(),key={Authorization:'Bearer '+e.ADMIN_KEY};
 const bad=await api(e,'/api/admin/session','POST',{}, {Authorization:'Bearer wrong'});assert.equal(bad.status,401);
 const login=await api(e,'/api/admin/session','POST',{},key);assert.equal(login.status,200);assert.match(login.body.token,/^[a-f0-9]{64}$/);
 const auth={Authorization:'Bearer '+login.body.token};assert.equal((await api(e,'/api/admin/overview','GET',null,auth)).status,200);
 const setup=await api(e,'/api/admin/mfa/setup','POST',{},auth);assert.equal(setup.status,200);assert.match(setup.body.secret,/^[A-Z2-7]{32}$/);
 assert.equal((await api(e,'/api/admin/mfa/enable','POST',{otp:'000000'},auth)).status,401);
 const out=await api(e,'/api/admin/logout','POST',{},auth);assert.equal(out.status,200);
 assert.equal((await api(e,'/api/admin/overview','GET',null,auth)).status,401);
});

test('change password revokes existing customer sessions',async()=>{const e=environment();const registered=await api(e,'/api/account/register','POST',{name:'Customer QA',email:'password@example.org',phone:'9123456789',password:'old-long-password-123'});assert.equal(registered.status,201);const auth={Authorization:'Bearer '+registered.body.token};const changed=await api(e,'/api/account/password','POST',{currentPassword:'old-long-password-123',newPassword:'new-long-password-123'},auth);assert.equal(changed.status,200);assert.equal((await api(e,'/api/account/me','GET',null,auth)).status,401);const login=await api(e,'/api/account/login','POST',{email:'password@example.org',password:'new-long-password-123'});assert.equal(login.status,200);});
test('admin notification queue does not pretend events were delivered',async()=>{const e=environment(),auth={Authorization:'Bearer '+e.ADMIN_KEY};await api(e,'/api/orders','POST',order);const r=await api(e,'/api/admin/notifications','GET',null,auth);assert.equal(r.status,200);assert.equal(r.body.deliveryConfigured,false);assert.equal(r.body.notifications[0].deliveredAt,null);});

test('admin can create custom product, edit price, manage stock, and unpublish',async()=>{
 const e=environment(),auth={Authorization:'Bearer '+e.ADMIN_KEY},id='custom-foil-label';
 const body={id,name:'Foil Labels',category:'stickers-labels',subtitle:'Custom foil labels',image:'https://example.org/labels.jpg',active:true,trackStock:true,stock:120,quantities:[{qty:50,price:450},{qty:100,price:800}]};
 assert.equal((await api(e,'/api/admin/catalog','POST',body,auth)).status,201);
 let data=await api(e,'/api/catalog');assert.equal(data.status,200);assert.equal(data.body.products.length,1);
 assert.equal((await api(e,'/api/admin/catalog','POST',body,auth)).status,409); // duplicate
 const update=await api(e,'/api/admin/catalog/'+id,'PATCH',{name:'Foil Labels Premium',stock:80,quantities:[{qty:50,price:550},{qty:100,price:999}]},auth);
 assert.equal(update.status,200);assert.equal(update.body.product.stock,80);
 const orderBody={...order,items:[{productId:id,quantity:100,totalPrice:1}],estimatedTotal:1};
 const oversized=await api(e,'/api/orders','POST',orderBody);assert.equal(oversized.status,409);
 const ok=await api(e,'/api/orders','POST',{...orderBody,items:[{productId:id,quantity:50,totalPrice:1}]});
 assert.equal(ok.status,201);assert.equal(ok.body.referenceEstimate,550);
 const hidden=await api(e,'/api/admin/catalog/'+id,'PATCH',{active:false},auth);assert.equal(hidden.status,200);
 assert.equal((await api(e,'/api/orders','POST',{...orderBody,items:[{productId:id,quantity:50,totalPrice:550}]})).status,409);
});
test('legacy catalogue price and stock changes affect server reference',async()=>{
 const e=environment(),auth={Authorization:'Bearer '+e.ADMIN_KEY};
 const change=await api(e,'/api/admin/catalog/standard-visiting-cards','PATCH',{name:'Premium Updated Cards',active:true,trackStock:true,stock:100,quantities:[{qty:100,price:340}]},auth);
 assert.equal(change.status,200);
 const catalog=await api(e,'/api/catalog');assert.equal(catalog.body.overrides[0].patch.name,'Premium Updated Cards');
 const quote=await api(e,'/api/orders','POST',{...order,estimatedTotal:1,items:[{productId:'standard-visiting-cards',quantity:100,totalPrice:1}]});
 assert.equal(quote.status,201);assert.equal(quote.body.referenceEstimate,340);
 assert.equal((await api(e,'/api/orders','POST',{...order,items:[{productId:'standard-visiting-cards',quantity:100,totalPrice:340},{productId:'standard-visiting-cards',quantity:100,totalPrice:340}],estimatedTotal:680})).status,409);
 assert.equal((await api(e,'/api/admin/catalog/standard-visiting-cards','PATCH',{trackStock:true,stock:0},auth)).status,200);
 assert.equal((await api(e,'/api/orders','POST',order)).status,409);
});
