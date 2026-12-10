// Printshubbs Cloudflare Worker: D1 orders + private R2 artwork, no payments.
const statuses = ['Pending Review','Awaiting Payment','Confirmed','In Production','Shipped','Delivered','Cancelled'];
const catalogueIds=new Set(["royal-shadi-card","gold-laser-shadi-card","floral-pastel-shadi-card","standard-visiting-cards","classic-visiting-cards","rounded-corner-visiting-cards","square-visiting-cards","leaf-visiting-cards","oval-visiting-cards","circle-visiting-cards","custom-shape-visiting-cards","glossy-visiting-cards","matte-visiting-cards","non-tearable-visiting-cards","spot-uv-visiting-cards","raised-foil-visiting-cards","premium-plus-glossy","magnetic-visiting-cards","transparent-visiting-cards","bulk-visiting-cards","velvet-touch-visiting-cards","pearl-visiting-cards","kraft-visiting-cards","id-cards-badges","care-clinic","luxury-dark-monogram","nexus-tech-startup","modern-executive","neeta-rai-classic","studio-rai-creative","flex-printing","pamphlets-posters","tags","office-files","letterheads","custom-envelopes","digital-paper-printing","atm-pouches","bill-books","stickers-labels","custom-pens"]);
const payments = ['Unpaid','Paid','Refunded'];
const allowedMime = new Set(['application/pdf','image/png','image/jpeg','image/webp']);
const globalCors = {'Access-Control-Allow-Methods':'GET,POST,PATCH,OPTIONS','Access-Control-Allow-Headers':'Content-Type,Authorization,X-Order-Phone','Access-Control-Max-Age':'600'};
function response(data, status=200) { return new Response(JSON.stringify(data),{status,headers:{...globalCors,'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}}); }
function fail(message,status=400){return response({error:message},status);}
function phone(x) {return String(x??'').replace(/\D/g,'').slice(-10);}
function validCustomer(raw){let c={};for(const k of ['name','phone','address','city','state','pincode','gstin'])c[k]=typeof raw?.[k]==='string'?raw[k].trim().slice(0,250):'';if(c.name.length<2||phone(c.phone).length!==10||c.address.length<8||!c.city||!c.state||!/^\d{6}$/.test(c.pincode))throw Error('Invalid customer details');c.phone=phone(c.phone);return c;}
function validItems(raw){if(!Array.isArray(raw)||raw.length<1||raw.length>30)throw Error('Invalid cart');return raw.map(item=>{if(typeof item.productId!=='string'||!catalogueIds.has(item.productId)||!Number.isInteger(item.quantity)||item.quantity<1||item.quantity>100000)throw Error('Invalid cart item');const out={};for(const k of ['productId','title','quantity','matter','paperStock','finish','sides','size','color','totalPrice']){const x=item[k];out[k]=typeof x==='string'?x.slice(0,3000):typeof x==='number'&&Number.isFinite(x)?x:null;}return out;});}
async function readJson(request,limit=120000){const reader=request.body?.getReader();if(!reader)throw Error('Invalid JSON');let size=0;const chunks=[];try{while(true){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit){await reader.cancel();throw Error('Payload too large');}chunks.push(value);}}finally{reader.releaseLock();}const bytes=new Uint8Array(size);let i=0;for(const chunk of chunks){bytes.set(chunk,i);i+=chunk.length;}try{return JSON.parse(new TextDecoder().decode(bytes));}catch{throw Error('Invalid JSON');}}
async function authorized(request,env){const key=env.ADMIN_KEY;if(!key||key.length<24)return false;const actual=request.headers.get('Authorization')||'';const expected='Bearer '+key;const a=new TextEncoder().encode(actual),b=new TextEncoder().encode(expected);if(a.length!==b.length)return false;let diff=0;for(let i=0;i<a.length;i++)diff|=a[i]^b[i];return diff===0;}
async function events(db,id){const result=await db.prepare('SELECT status, created_at AS at FROM shop_order_events WHERE order_id=? ORDER BY id ASC').bind(id).all();return result.results||[];}

async function digest(value){const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));return [...new Uint8Array(bytes)].map(v=>v.toString(16).padStart(2,'0')).join('');}
async function limit(request,env,route){
 const ip=request.headers.get('CF-Connecting-IP')||'unknown',hash=await digest(ip),window=600000,bucket=Math.floor(Date.now()/window);
 const max=route==='orders'?5:route==='track'?30:route==='upload'?12:route==='admin_denied'?10:120;
 const key=route+':'+hash;
 const result=await env.DB.prepare('INSERT INTO shop_request_limits(key,bucket,n) VALUES(?,?,1) ON CONFLICT(key,bucket) DO UPDATE SET n=n+1 RETURNING n').bind(key,bucket).first();
 return Number(result?.n||0)<=max;
}
async function validateTurnstile(token,request,env){
 if(!env.TURNSTILE_SECRET)return true;
 if(typeof token!=='string'||!token)return false;
 const form=new URLSearchParams({secret:env.TURNSTILE_SECRET,response:token,remoteip:request.headers.get('CF-Connecting-IP')||''});
 const r=await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',{method:'POST',body:form});const x=await r.json();
 return x.success===true;
}
async function validMagic(file){
 const b=new Uint8Array(await file.slice(0,16).arrayBuffer());
 const head=[...b].map(v=>v.toString(16).padStart(2,'0')).join('');
 if(file.type==='application/pdf')return head.startsWith('255044462d');
 if(file.type==='image/png')return head.startsWith('89504e470d0a1a0a');
 if(file.type==='image/jpeg')return head.startsWith('ffd8ff');
 if(file.type==='image/webp')return head.startsWith('52494646')&&String.fromCharCode(...b.slice(8,12))==='WEBP';
 return false;
}

async function fetchHandler(request,env){
const origin=request.headers.get('Origin');
const allowedOrigins=new Set(['https://www.printhubbs.in','https://printhubbs.in','https://printshubbs.vercel.app','http://localhost:3000','http://127.0.0.1:3000']);
const allowed=!origin||allowedOrigins.has(origin);
const cors={...globalCors,...(origin&&allowed?{'Access-Control-Allow-Origin':origin,'Vary':'Origin'}:{})};
const response=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{...cors,'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY'}});
const fail=(message,status=400)=>response({error:message},status);
if(!allowed)return fail('Origin not permitted',403);
if(request.method==='OPTIONS')return new Response(null,{status:204,headers:cors});if(!env.DB||!env.ARTWORK)return fail('Storage not configured',503);const url=new URL(request.url),p=url.pathname;try{
if(p==='/api/health'&&request.method==='GET')return response({ok:true,storage:'Cloudflare D1 and R2'});
if(p==='/api/products/overrides'&&request.method==='GET'){
 const rows=await env.DB.prepare('SELECT product_id,patch_json FROM product_overrides LIMIT 500').all();
 return response({overrides:(rows.results||[]).map(r=>({productId:r.product_id,patch:{active:JSON.parse(r.patch_json).active!==false}}))});
}
if(p==='/api/orders'&&request.method==='POST'){
 if(!await limit(request,env,'orders'))return fail('Too many orders. Try again later.',429);
 const body=await readJson(request);if(!await validateTurnstile(body.turnstileToken,request,env))return fail('Bot verification failed',403);
 const customer=validCustomer(body.customer),items=validItems(body.items),sum=Number(body.estimatedTotal);
 const idList=[...new Set(items.map(i=>i.productId))];for(const productId of idList){const override=await env.DB.prepare('SELECT patch_json FROM product_overrides WHERE product_id=?').bind(productId).first();if(override?.patch_json&&JSON.parse(override.patch_json).active===false)return fail('One of the selected products is currently unavailable',409);}if(!Number.isFinite(sum)||sum<=0||sum>10000000)throw Error('Invalid estimate');
 const id='PH-'+crypto.randomUUID(),now=new Date().toISOString(),uploadToken=crypto.randomUUID()+'.'+crypto.randomUUID(),uploadHash=await digest(uploadToken);
 await env.DB.batch([env.DB.prepare('INSERT INTO shop_orders(id,phone,customer_json,items_json,total_estimate,status,payment_status,created_at,updated_at,upload_token_hash) VALUES(?,?,?,?,?,?,?,?,?,?)').bind(id,customer.phone,JSON.stringify(customer),JSON.stringify(items),sum,'Pending Review','Unpaid',now,now,uploadHash),env.DB.prepare('INSERT INTO shop_order_events(order_id,status,created_at) VALUES(?,?,?)').bind(id,'Pending Review',now)]);
 return response({id,status:'Pending Review',paymentStatus:'Unpaid',uploadToken,uploadExpiresAt:new Date(Date.now()+2*60*60*1000).toISOString()},201);
}
if(p==='/api/track'&&request.method==='POST'){
 if(!await limit(request,env,'track'))return fail('Too many tracking requests',429);
 const body=await readJson(request,2000),id=String(body.id??'').trim(),num=phone(body.phone);if(!/^PH-[a-f0-9-]{36}$/.test(id)||num.length!==10)return fail('Order not found',404);
 const o=await env.DB.prepare('SELECT id,phone,status,payment_status,created_at,courier,tracking_number FROM shop_orders WHERE id=? AND phone=?').bind(id,num).first();if(!o)return fail('Order not found',404);
 return response({id:o.id,status:o.status,paymentStatus:o.payment_status,createdAt:o.created_at,courier:o.courier,trackingNumber:o.tracking_number,history:await events(env.DB,id)});
}
if(p.startsWith('/api/admin/')){
 if(!await authorized(request,env)){
   if(!await limit(request,env,'admin_denied'))return fail('Too many login attempts',429);
   return fail('Unauthorized',401);
 }
 if(!await limit(request,env,'admin'))return fail('Too many admin requests',429);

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
 const productUpdate=p.match(/^\/api\/admin\/products\/([a-z0-9-]{2,80})$/);
 if(productUpdate&&request.method==='PATCH'){
  const body=await readJson(request,500),id=productUpdate[1];
  if(!catalogueIds.has(id))return fail('Unknown product',404);
  if(typeof body.active!=='boolean')return fail('Availability must be true or false');
  const now=new Date().toISOString();
  await env.DB.prepare("INSERT INTO product_overrides(product_id,patch_json,updated_at) VALUES(?,?,?) ON CONFLICT(product_id) DO UPDATE SET patch_json=excluded.patch_json,updated_at=excluded.updated_at").bind(id,JSON.stringify({active:body.active}),now).run();
  return response({productId:id,patch:{active:body.active},updatedAt:now});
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
  if(o.status!==body.status)cmds.push(env.DB.prepare('INSERT INTO shop_order_events(order_id,status,created_at) VALUES(?,?,?)').bind(id,body.status,now));
  cmds.push(env.DB.prepare('INSERT INTO shop_admin_audit(order_id,action,changes_json,created_at) VALUES(?,?,?,?)').bind(id,'fulfilment_update',JSON.stringify({status:body.status,paymentStatus:body.paymentStatus,courier,trackingNumber}),now));
  await env.DB.batch(cmds);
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
 if(!await limit(request,env,'upload'))return fail('Too many uploads',429);
 const id=upload[1],token=(request.headers.get('Authorization')||'').replace(/^Bearer /,'');if(token.length<60)return fail('Invalid upload authorization',403);
 const o=await env.DB.prepare('SELECT id,status,created_at FROM shop_orders WHERE id=? AND upload_token_hash=?').bind(id,await digest(token)).first();if(!o||['Cancelled','Delivered'].includes(o.status)||Date.now()-Date.parse(o.created_at)>2*60*60*1000)return fail('Upload permission expired or invalid',403);
 const length=Number(request.headers.get('Content-Length')||0);if(length>10*1024*1024+1024)return fail('File too large',413);
 const count=await env.DB.prepare('SELECT COUNT(*) AS n FROM shop_artwork WHERE order_id=?').bind(id).first();if(Number(count?.n||0)>=10)return fail('Maximum 10 files per order',429);
 const form=await request.formData();const file=form.get('file');if(!(file instanceof File))return fail('File required');if(file.size<1||file.size>10*1024*1024)return fail('File must be under 10 MB',413);
 if(!allowedMime.has(file.type)||!await validMagic(file))return fail('Unsupported or invalid file content');const filename=file.name.slice(0,180).replace(/[\x00-\x1f]/g,'_');
 const fid=crypto.randomUUID(),objectKey=['orders',id,fid].join('/');
 await env.ARTWORK.put(objectKey,file.stream(),{httpMetadata:{contentType:'application/octet-stream'},customMetadata:{filename}});
 try{await env.DB.prepare('INSERT INTO shop_artwork(id,order_id,object_key,filename,mime_type,bytes,created_at) VALUES(?,?,?,?,?,?,?)').bind(fid,id,objectKey,filename,file.type,file.size,new Date().toISOString()).run();}catch(e){await env.ARTWORK.delete(objectKey);throw e;}
 return response({id:fid,filename,bytes:file.size},201);
}
return fail('Not found',404);
}catch(e){const msg=String(e.message||'');if(['Invalid JSON','Invalid customer details','Invalid cart','Invalid cart item','Invalid estimate','Payload too large'].includes(msg))return fail(msg,400);console.error(JSON.stringify({type:'request_error',route:p,error:msg}));return fail('Request failed',500);}}
export default {fetch:fetchHandler};
export {fetchHandler, validCustomer, validItems};
