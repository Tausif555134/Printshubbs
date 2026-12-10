import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import worker from '../cloudflare/worker.mjs';
const schema = [
"CREATE TABLE shop_orders(id TEXT PRIMARY KEY,phone TEXT,customer_json TEXT,items_json TEXT,total_estimate REAL,status TEXT,payment_status TEXT,courier TEXT DEFAULT '',tracking_number TEXT DEFAULT '',created_at TEXT,updated_at TEXT,upload_token_hash TEXT)",
"CREATE TABLE shop_order_events(id INTEGER PRIMARY KEY AUTOINCREMENT,order_id TEXT,status TEXT,created_at TEXT)",
"CREATE TABLE shop_artwork(id TEXT PRIMARY KEY,order_id TEXT,object_key TEXT,filename TEXT,mime_type TEXT,bytes INT,created_at TEXT)",
"CREATE TABLE shop_request_limits(key TEXT,bucket INTEGER,n INTEGER,PRIMARY KEY(key,bucket))",
"CREATE TABLE shop_admin_audit(id INTEGER PRIMARY KEY AUTOINCREMENT,order_id TEXT,action TEXT,changes_json TEXT,created_at TEXT)",
"CREATE TABLE product_overrides(product_id TEXT PRIMARY KEY,patch_json TEXT,updated_at TEXT)"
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
 assert.ok(create.body.uploadToken.length>60);
 assert.equal((await api(e,'/api/orders/'+id+'/artwork','POST',new FormData(),{'X-Order-Phone':customer.phone})).status,403);
 assert.equal((await api(e,'/api/track','POST',{id,phone:'8888888888'})).status,404);
 assert.equal((await api(e,'/api/admin/orders')).status,401);
 assert.equal((await api(e,'/api/admin/orders','GET',null,key)).body.orders.length,1);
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
