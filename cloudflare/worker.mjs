// Printshubbs Cloudflare Worker: D1 orders + private R2 artwork, no payments.
const statuses = ['Pending Review','Awaiting Payment','Confirmed','In Production','Shipped','Delivered','Cancelled'];
const payments = ['Unpaid','Paid','Refunded'];
const allowedMime = new Set(['application/pdf','image/png','image/jpeg','image/webp']);
const cors = {'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'GET,POST,PATCH,OPTIONS','Access-Control-Allow-Headers':'Content-Type,Authorization,X-Order-Phone','Access-Control-Max-Age':'600'};
function response(data, status=200) { return new Response(JSON.stringify(data),{status,headers:{...cors,'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}}); }
function fail(message,status=400){return response({error:message},status);}
function phone(x) {return String(x??'').replace(/\D/g,'').slice(-10);}
function validCustomer(raw){let c={};for(const k of ['name','phone','address','city','state','pincode','gstin'])c[k]=typeof raw?.[k]==='string'?raw[k].trim().slice(0,250):'';if(c.name.length<2||phone(c.phone).length!==10||c.address.length<8||!c.city||!c.state||!/^\d{6}$/.test(c.pincode))throw Error('Invalid customer details');c.phone=phone(c.phone);return c;}
function validItems(raw){if(!Array.isArray(raw)||raw.length<1||raw.length>30)throw Error('Invalid cart');return raw.map(item=>{if(typeof item.productId!=='string'||!item.productId||!Number.isInteger(item.quantity)||item.quantity<1||item.quantity>100000)throw Error('Invalid cart item');const out={};for(const k of ['productId','title','quantity','matter','paperStock','finish','sides','size','color','totalPrice']){const x=item[k];out[k]=typeof x==='string'?x.slice(0,3000):typeof x==='number'&&Number.isFinite(x)?x:null;}return out;});}
async function readJson(request,limit=120000){const body=await request.text();if(body.length>limit)throw Error('Payload too large');try{return JSON.parse(body);}catch{throw Error('Invalid JSON');}}
async function authorized(request,env){const key=env.ADMIN_KEY;if(!key||key.length<24)return false;const actual=request.headers.get('Authorization')||'';const expected='Bearer '+key;const a=new TextEncoder().encode(actual),b=new TextEncoder().encode(expected);if(a.length!==b.length)return false;let diff=0;for(let i=0;i<a.length;i++)diff|=a[i]^b[i];return diff===0;}
async function events(db,id){const result=await db.prepare('SELECT status, created_at AS at FROM shop_order_events WHERE order_id=? ORDER BY id ASC').bind(id).all();return result.results||[];}
async function fetchHandler(request,env){if(request.method==='OPTIONS')return new Response(null,{status:204,headers:cors});if(!env.DB||!env.ARTWORK)return fail('Storage not configured',503);const url=new URL(request.url),p=url.pathname;try{
if(p==='/api/health'&&request.method==='GET')return response({ok:true,storage:'Cloudflare D1 and R2'});
if(p==='/api/orders'&&request.method==='POST'){
 const body=await readJson(request),customer=validCustomer(body.customer),items=validItems(body.items),sum=Number(body.estimatedTotal);if(!Number.isFinite(sum)||sum<=0||sum>10000000)throw Error('Invalid estimate');
 const id='PH-'+crypto.randomUUID(),now=new Date().toISOString();
 await env.DB.batch([env.DB.prepare('INSERT INTO shop_orders(id,phone,customer_json,items_json,total_estimate,status,payment_status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)').bind(id,customer.phone,JSON.stringify(customer),JSON.stringify(items),sum,'Pending Review','Unpaid',now,now),env.DB.prepare('INSERT INTO shop_order_events(order_id,status,created_at) VALUES(?,?,?)').bind(id,'Pending Review',now)]);
 return response({id,status:'Pending Review',paymentStatus:'Unpaid'},201);
}
if(p==='/api/track'&&request.method==='POST'){
 const body=await readJson(request,2000),id=String(body.id??'').trim(),num=phone(body.phone);if(!/^PH-[a-f0-9-]{36}$/.test(id)||num.length!==10)return fail('Order not found',404);
 const o=await env.DB.prepare('SELECT id,phone,status,payment_status,created_at,courier,tracking_number FROM shop_orders WHERE id=? AND phone=?').bind(id,num).first();if(!o)return fail('Order not found',404);
 return response({id:o.id,status:o.status,paymentStatus:o.payment_status,createdAt:o.created_at,courier:o.courier,trackingNumber:o.tracking_number,history:await events(env.DB,id)});
}
if(p.startsWith('/api/admin/')){
 if(!await authorized(request,env))return fail('Unauthorized',401);

 if(p==='/api/admin/overview'&&request.method==='GET'){
   const [counts,customers,artwork,recent]=await Promise.all([
     env.DB.prepare("SELECT COUNT(*) AS total, COALESCE(SUM(CASE WHEN status IN ('Pending Review','Awaiting Payment') THEN 1 ELSE 0 END),0) AS pending, COALESCE(SUM(CASE WHEN status='In Production' THEN 1 ELSE 0 END),0) AS production, COALESCE(SUM(CASE WHEN status='Shipped' THEN 1 ELSE 0 END),0) AS shipped, COALESCE(SUM(CASE WHEN status='Delivered' THEN 1 ELSE 0 END),0) AS delivered, COALESCE(SUM(CASE WHEN status='Cancelled' THEN 1 ELSE 0 END),0) AS cancelled, COALESCE(SUM(CASE WHEN status='Confirmed' THEN 1 ELSE 0 END),0) AS confirmed, COALESCE(SUM(total_estimate),0) AS estimated_order_value FROM shop_orders").first(),
     env.DB.prepare("SELECT COUNT(DISTINCT phone) AS count FROM shop_orders").first(),
     env.DB.prepare("SELECT COUNT(*) AS count FROM shop_artwork").first(),
     env.DB.prepare("SELECT substr(created_at,1,10) AS day,COUNT(*) AS count FROM shop_orders WHERE created_at >= datetime('now','-30 days') GROUP BY substr(created_at,1,10) ORDER BY day ASC").all()
   ]);
   return response({total:Number(counts.total),pending:Number(counts.pending),production:Number(counts.production),shipped:Number(counts.shipped),delivered:Number(counts.delivered),cancelled:Number(counts.cancelled),confirmed:Number(counts.confirmed),estimatedOrderValue:Number(counts.estimated_order_value),orderingCustomers:Number(customers.count),artworkCount:Number(artwork.count),last30Days:recent.results||[],registeredUsersSupported:false});
 }
 if(p==='/api/admin/customers'&&request.method==='GET'){
   const page=Math.max(1,Math.min(100000,Number(url.searchParams.get('page'))||1)),query=(url.searchParams.get('q')||'').trim().slice(0,80);
   const where=query?"WHERE phone LIKE ? OR customer_json LIKE ?":"";
   const params=query?['%'+query+'%','%'+query+'%']:[];
   const sql="SELECT phone,COUNT(*) AS total_orders,MAX(created_at) AS last_order,COALESCE(SUM(total_estimate),0) AS estimated_total, (SELECT customer_json FROM shop_orders AS latest WHERE latest.phone=shop_orders.phone ORDER BY latest.created_at DESC LIMIT 1) AS customer_json FROM shop_orders "+where+" GROUP BY phone ORDER BY last_order DESC LIMIT 50 OFFSET ?";
   const result=await env.DB.prepare(sql).bind(...params,(page-1)*50).all();
   const count=await env.DB.prepare("SELECT COUNT(DISTINCT phone) AS count FROM shop_orders "+where).bind(...params).first();
   return response({customers:(result.results||[]).map(x=>({phone:x.phone,customer:JSON.parse(x.customer_json),totalOrders:Number(x.total_orders),estimatedTotal:Number(x.estimated_total),lastOrder:x.last_order})),total:Number(count.count),page,source:'ordering_customers_only'});
 }
 if(p==='/api/admin/products'&&request.method==='GET'){
   const entries=await env.DB.prepare('SELECT product_id,patch_json,updated_at FROM product_overrides ORDER BY updated_at DESC LIMIT 250').all();
   return response({overrides:(entries.results||[]).map(row=>({productId:row.product_id,patch:JSON.parse(row.patch_json),updatedAt:row.updated_at})),note:'Only D1 product overrides are shown; base catalogue is stored in storefront JS.'});
 }
 if(p==='/api/admin/orders'&&request.method==='GET'){
   const page=Math.max(1,Math.min(100000,Number(url.searchParams.get('page'))||1)),status=(url.searchParams.get('status')||'').trim(),search=(url.searchParams.get('q')||'').trim().slice(0,80);
   if(status&&!statuses.includes(status)&&!['Pending','Fulfilled'].includes(status))return fail('Invalid status');
   const terms=[],params=[];if(status==='Pending'){terms.push("status IN ('Pending Review','Awaiting Payment')");}else if(status==='Fulfilled'){terms.push("status IN ('Shipped','Delivered')");}else if(status){terms.push('status=?');params.push(status);}if(search){terms.push('(id LIKE ? OR phone LIKE ? OR customer_json LIKE ?)');params.push('%'+search+'%','%'+search+'%','%'+search+'%');}
   const where=terms.length?' WHERE '+terms.join(' AND '):'';
   const q=await env.DB.prepare('SELECT * FROM shop_orders'+where+' ORDER BY created_at DESC LIMIT 50 OFFSET ?').bind(...params,(page-1)*50).all();
   const total=(await env.DB.prepare('SELECT COUNT(*) AS count FROM shop_orders'+where).bind(...params).first()).count;
   return response({orders:(q.results||[]).map(o=>({id:o.id,customer:JSON.parse(o.customer_json),items:JSON.parse(o.items_json),estimatedTotal:o.total_estimate,status:o.status,paymentStatus:o.payment_status,courier:o.courier,trackingNumber:o.tracking_number,createdAt:o.created_at})),page,total:Number(total),pages:Math.ceil(Number(total)/50)});
 }
 const match=p.match(/^\/api\/admin\/orders\/(PH-[a-f0-9-]{36})$/);
 if(match&&request.method==='PATCH'){
  const body=await readJson(request,3000),id=match[1];if(!statuses.includes(body.status)||!payments.includes(body.paymentStatus))return fail('Invalid status');
  const courier=String(body.courier||'').slice(0,100),trackingNumber=String(body.trackingNumber||'').slice(0,100);
  const o=await env.DB.prepare('SELECT status FROM shop_orders WHERE id=?').bind(id).first();if(!o)return fail('Not found',404);const now=new Date().toISOString();
  const cmds=[env.DB.prepare('UPDATE shop_orders SET status=?,payment_status=?,courier=?,tracking_number=?,updated_at=? WHERE id=?').bind(body.status,body.paymentStatus,courier,trackingNumber,now,id)];
  if(o.status!==body.status)cmds.push(env.DB.prepare('INSERT INTO shop_order_events(order_id,status,created_at) VALUES(?,?,?)').bind(id,body.status,now));await env.DB.batch(cmds);
  return response({id,status:body.status,paymentStatus:body.paymentStatus});
 }
 const files=p.match(/^\/api\/admin\/orders\/(PH-[a-f0-9-]{36})\/artwork$/);
 if(files&&request.method==='GET'){
   const rows=await env.DB.prepare('SELECT id,filename,mime_type AS mimeType,bytes,created_at AS createdAt FROM shop_artwork WHERE order_id=? ORDER BY created_at DESC').bind(files[1]).all();return response({files:rows.results||[]});
 }
 const download=p.match(/^\/api\/admin\/artwork\/([a-f0-9-]{36})$/);
 if(download&&request.method==='GET'){
  const record=await env.DB.prepare('SELECT * FROM shop_artwork WHERE id=?').bind(download[1]).first();if(!record)return fail('Not found',404);const obj=await env.ARTWORK.get(record.object_key);if(!obj)return fail('Not found',404);
  return new Response(obj.body,{headers:{...cors,'Content-Type':record.mime_type,'Content-Disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(record.filename),'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
 }
 return fail('Not found',404);
}
const upload=p.match(/^\/api\/orders\/(PH-[a-f0-9-]{36})\/artwork$/);
if(upload&&request.method==='POST'){
 const id=upload[1],num=phone(request.headers.get('X-Order-Phone'));if(num.length!==10)return fail('Invalid order details',403);
 const o=await env.DB.prepare('SELECT id FROM shop_orders WHERE id=? AND phone=?').bind(id,num).first();if(!o)return fail('Invalid order details',403);
 const length=Number(request.headers.get('Content-Length')||0);if(length>10*1024*1024+1024)return fail('File too large',413);
 const count=await env.DB.prepare('SELECT COUNT(*) AS n FROM shop_artwork WHERE order_id=?').bind(id).first();if(Number(count?.n||0)>=10)return fail('Maximum 10 files per order',429);
 const form=await request.formData();const file=form.get('file');if(!(file instanceof File))return fail('File required');if(file.size<1||file.size>10*1024*1024)return fail('File must be under 10 MB',413);
 if(!allowedMime.has(file.type))return fail('Unsupported file type');const filename=file.name.slice(0,180).replace(/[\x00-\x1f]/g,'_');
 const fid=crypto.randomUUID(),objectKey=['orders',id,fid].join('/');
 await env.ARTWORK.put(objectKey,file.stream(),{httpMetadata:{contentType:'application/octet-stream'},customMetadata:{filename}});
 try{await env.DB.prepare('INSERT INTO shop_artwork(id,order_id,object_key,filename,mime_type,bytes,created_at) VALUES(?,?,?,?,?,?,?)').bind(fid,id,objectKey,filename,file.type,file.size,new Date().toISOString()).run();}catch(e){await env.ARTWORK.delete(objectKey);throw e;}
 return response({id:fid,filename,bytes:file.size},201);
}
return fail('Not found',404);
}catch(e){const msg=String(e.message||'');if(['Invalid JSON','Invalid customer details','Invalid cart','Invalid cart item','Invalid estimate','Payload too large'].includes(msg))return fail(msg,400);console.error(JSON.stringify({type:'request_error',route:p,error:msg}));return fail('Request failed',500);}}
export default {fetch:fetchHandler};
export {fetchHandler, validCustomer, validItems};
