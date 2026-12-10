// Printshubbs Cloudflare Worker: D1 orders + private R2 artwork, no payments.
const referenceTiers={"royal-shadi-card":[[50,450],[100,850],[250,1950],[500,3600],[1000,6500]],"gold-laser-shadi-card":[[50,520],[100,980],[250,2250],[500,4200],[1000,7800]],"floral-pastel-shadi-card":[[50,380],[100,720],[250,1650],[500,3100],[1000,5800]],"standard-visiting-cards":[[100,200],[250,450],[500,800],[1000,1400],[2500,3250]],"classic-visiting-cards":[[100,230],[250,520],[500,920]],"rounded-corner-visiting-cards":[[100,250],[250,550],[500,990],[1000,1750]],"square-visiting-cards":[[100,250],[250,550],[500,990]],"leaf-visiting-cards":[[100,270],[250,600]],"oval-visiting-cards":[[100,270],[250,600]],"circle-visiting-cards":[[100,270],[250,600]],"custom-shape-visiting-cards":[[100,350],[250,800]],"glossy-visiting-cards":[[100,200],[250,450],[500,800],[1000,1400]],"matte-visiting-cards":[[100,200],[250,450],[500,800],[1000,1400]],"non-tearable-visiting-cards":[[100,385],[250,875],[500,1600]],"spot-uv-visiting-cards":[[100,620],[250,1400],[500,2600]],"raised-foil-visiting-cards":[[100,900],[250,2100],[500,3900]],"premium-plus-glossy":[[100,305],[250,700],[500,1300]],"magnetic-visiting-cards":[[25,355],[50,650],[100,1150]],"transparent-visiting-cards":[[100,1050],[250,2400],[500,4400]],"bulk-visiting-cards":[[1500,1500],[3000,2700],[5000,4250]],"velvet-touch-visiting-cards":[[100,300],[250,700],[500,1300]],"pearl-visiting-cards":[[100,530],[250,1250],[500,2350]],"kraft-visiting-cards":[[100,530],[250,1250],[500,2350]],"id-cards-badges":[[10,150],[25,325],[50,550],[100,900],[250,2000]],"care-clinic":[[100,200],[250,450],[500,800],[1000,1400]],"luxury-dark-monogram":[[100,250],[250,550],[500,990]],"nexus-tech-startup":[[100,220],[250,490],[500,880]],"modern-executive":[[100,240],[250,530]],"neeta-rai-classic":[[100,200],[250,450]],"studio-rai-creative":[[100,260],[250,580]],"flex-printing":[[1,180],[2,340],[5,800],[10,1500]],"pamphlets-posters":[[100,350],[500,1250],[1000,1950],[2500,4200]],"tags":[[100,220],[250,480],[500,850],[1000,1500]],"office-files":[[25,420],[50,780],[100,1450],[250,3250]],"letterheads":[[100,450],[250,950],[500,1650],[1000,2800]],"custom-envelopes":[[100,350],[250,780],[500,1400],[1000,2400]],"digital-paper-printing":[[50,150],[100,260],[250,580],[500,1050]],"atm-pouches":[[100,280],[250,620],[500,1100],[1000,1900]],"bill-books":[[5,320],[10,580],[25,1350],[50,2500]],"stickers-labels":[[100,250],[250,550],[500,950],[1000,1650]],"custom-pens":[[25,350],[50,620],[100,1100],[250,2400]]};
function referenceEstimate(items){let total=0;for(const item of items){const tiers=referenceTiers[item.productId]||[];const matching=tiers.find(x=>x[0]===item.quantity);if(!matching)return null;total+=matching[1];}return Number(total.toFixed(2));}

function validCatalogueProduct(raw,id) {
 const name=String(raw.name||'').trim(),category=String(raw.category||'').trim(),subtitle=String(raw.subtitle||'').trim(),image=String(raw.image||'').trim();
 if(name.length<2||name.length>120||! /^[a-z0-9-]{2,60}$/.test(category)||subtitle.length>700)throw Error('Invalid product details');
 if(image&&image.length>500)throw Error('Invalid image URL');
 if(image&&!(/^https:\/\/[^\s"'<>]+$/i.test(image)||/^assets\/images\/products\/[a-zA-Z0-9_.-]+$/.test(image)))throw Error('Image must use HTTPS or an approved catalogue asset');
 const active=raw.active!==false,trackStock=raw.trackStock===true;
 const stock=raw.stock===null||raw.stock===undefined||raw.stock===''?null:Number(raw.stock);
 if(trackStock&&(!Number.isSafeInteger(stock)||stock<0||stock>10000000))throw Error('Stock quantity must be a positive or zero whole number');
 const tiers=raw.quantities;
 if(!Array.isArray(tiers)||tiers.length<1||tiers.length>12)throw Error('Provide 1-12 quantity/price tiers');
 const seen=new Set(),quantities=[];
 for(const t of tiers){const qty=Number(t.qty),price=Number(t.price);if(!Number.isSafeInteger(qty)||qty<1||qty>10000000||!Number.isFinite(price)||price<1||price>10000000||seen.has(qty))throw Error('Invalid quantity pricing');seen.add(qty);quantities.push({qty,price:Math.round(price*100)/100,perUnit:(price/qty).toFixed(2)});}
 quantities.sort((a,b)=>a.qty-b.qty);
 return {id,name,fullName:name,category,categoryLabel:category.replaceAll('-',' '),subtitle,image,active,trackStock,stock:trackStock?stock:null,quantities};
}
function catalogPatch(product){return {name:product.name,fullName:product.name,category:product.category,categoryLabel:product.categoryLabel,subtitle:product.subtitle,image:product.image,active:product.active,trackStock:product.trackStock,stock:product.stock,quantities:product.quantities};}
async function loadCatalogue(env){
 const [overrides,custom]=await Promise.all([env.DB.prepare('SELECT product_id,patch_json FROM product_overrides').all(),env.DB.prepare('SELECT id,product_json FROM shop_custom_products').all()]);
 const existing=new Map((overrides.results||[]).map(x=>[x.product_id,JSON.parse(x.patch_json)]));
 const extra=new Map((custom.results||[]).map(x=>[x.id,JSON.parse(x.product_json)]));
 return {existing,extra};
}
function productTier(id,quantity,entry,custom){
 const tiers=custom?.quantities||entry?.quantities||referenceTiers[id]?.map(([qty,price])=>({qty,price}))||[];
 return tiers.find(t=>t.qty===quantity)?.price??null;
}

const statuses = ['Pending Review','Awaiting Payment','Confirmed','In Production','Shipped','Delivered','Cancelled'];
const catalogueIds=new Set(["royal-shadi-card","gold-laser-shadi-card","floral-pastel-shadi-card","standard-visiting-cards","classic-visiting-cards","rounded-corner-visiting-cards","square-visiting-cards","leaf-visiting-cards","oval-visiting-cards","circle-visiting-cards","custom-shape-visiting-cards","glossy-visiting-cards","matte-visiting-cards","non-tearable-visiting-cards","spot-uv-visiting-cards","raised-foil-visiting-cards","premium-plus-glossy","magnetic-visiting-cards","transparent-visiting-cards","bulk-visiting-cards","velvet-touch-visiting-cards","pearl-visiting-cards","kraft-visiting-cards","id-cards-badges","care-clinic","luxury-dark-monogram","nexus-tech-startup","modern-executive","neeta-rai-classic","studio-rai-creative","flex-printing","pamphlets-posters","tags","office-files","letterheads","custom-envelopes","digital-paper-printing","atm-pouches","bill-books","stickers-labels","custom-pens"]);
const payments = ['Unpaid','Paid','Refunded'];
const allowedMime = new Set(['application/pdf','image/png','image/jpeg','image/webp']);
const globalCors = {'Access-Control-Allow-Methods':'GET,POST,PATCH,OPTIONS','Access-Control-Allow-Headers':'Content-Type,Authorization,X-Order-Phone','Access-Control-Max-Age':'600'};
function response(data, status=200) { return new Response(JSON.stringify(data),{status,headers:{...globalCors,'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}}); }
function fail(message,status=400){return response({error:message},status);}
function phone(x) {return String(x??'').replace(/\D/g,'').slice(-10);}
function validCustomer(raw){let c={};for(const k of ['name','phone','address','city','state','pincode','gstin'])c[k]=typeof raw?.[k]==='string'?raw[k].trim().slice(0,250):'';if(c.name.length<2||phone(c.phone).length!==10||c.address.length<8||!c.city||!c.state||!/^\d{6}$/.test(c.pincode))throw Error('Invalid customer details');c.phone=phone(c.phone);return c;}
function validItems(raw){if(!Array.isArray(raw)||raw.length<1||raw.length>30)throw Error('Invalid cart');return raw.map(item=>{if(typeof item.productId!=='string'||! /^[a-z0-9-]{2,80}$/.test(item.productId)||!Number.isInteger(item.quantity)||item.quantity<1||item.quantity>100000)throw Error('Invalid cart item');const out={};for(const k of ['productId','title','quantity','matter','paperStock','finish','sides','size','color','totalPrice']){const x=item[k];out[k]=typeof x==='string'?x.slice(0,3000):typeof x==='number'&&Number.isFinite(x)?x:null;}return out;});}
async function readJson(request,limit=120000){const reader=request.body?.getReader();if(!reader)throw Error('Invalid JSON');let size=0;const chunks=[];try{while(true){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit){await reader.cancel();throw Error('Payload too large');}chunks.push(value);}}finally{reader.releaseLock();}const bytes=new Uint8Array(size);let i=0;for(const chunk of chunks){bytes.set(chunk,i);i+=chunk.length;}try{return JSON.parse(new TextDecoder().decode(bytes));}catch{throw Error('Invalid JSON');}}
async function authorized(request,env){const key=env.ADMIN_KEY;if(!key||key.length<24)return false;const actual=request.headers.get('Authorization')||'';const expected='Bearer '+key;const a=new TextEncoder().encode(actual),b=new TextEncoder().encode(expected);if(a.length!==b.length)return false;let diff=0;for(let i=0;i<a.length;i++)diff|=a[i]^b[i];return diff===0;}
async function events(db,id){const result=await db.prepare('SELECT status, created_at AS at FROM shop_order_events WHERE order_id=? ORDER BY id ASC').bind(id).all();return result.results||[];}

async function digest(value){const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));return [...new Uint8Array(bytes)].map(v=>v.toString(16).padStart(2,'0')).join('');}
async function limit(request,env,route){
 const ip=request.headers.get('CF-Connecting-IP')||'unknown',hash=await digest(ip),window=600000,bucket=Math.floor(Date.now()/window);
 const max=route==='orders'?5:route==='track'?30:route==='upload'?12:route==='admin_denied'?10:route==='account'?8:120;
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


const hex=bytes=>[...new Uint8Array(bytes)].map(v=>v.toString(16).padStart(2,'0')).join('');
async function hashPassword(password,salt){const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveBits']);return hex(await crypto.subtle.deriveBits({name:'PBKDF2',salt:new TextEncoder().encode(salt),iterations:160000,hash:'SHA-256'},key,256));}
function sameString(a,b){const x=new TextEncoder().encode(a),y=new TextEncoder().encode(b);if(x.length!==y.length)return false;let mismatch=0;for(let i=0;i<x.length;i++)mismatch|=x[i]^y[i];return mismatch===0;}
function bearer(request){const header=request.headers.get('Authorization')||'';return header.startsWith('Bearer ')?header.slice(7):'';}
async function customerSession(request,env){const token=bearer(request);if(!/^[a-f0-9]{64}$/.test(token))return null;return env.DB.prepare("SELECT c.id,c.email,c.name,c.phone FROM shop_customer_sessions AS s JOIN shop_customers AS c ON c.id=s.customer_id WHERE s.token_hash=? AND s.expires_at>?").bind(await digest(token),new Date().toISOString()).first();}
async function createSession(env,id){const token=hex(crypto.getRandomValues(new Uint8Array(32))),now=new Date(),expiry=new Date(now.getTime()+12*60*60*1000).toISOString();await env.DB.prepare("INSERT INTO shop_customer_sessions(token_hash,customer_id,expires_at,created_at) VALUES(?,?,?,?)").bind(await digest(token),id,expiry,now.toISOString()).run();return {token,expiresAt:expiry};}
function safeUser(user){return {id:user.id,email:user.email,name:user.name,phone:user.phone};}


const b32Alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function toBase32(bytes){let bits=0,val=0,out='';for(const byte of bytes){val=(val<<8)|byte;bits+=8;while(bits>=5){out+=b32Alphabet[(val>>>(bits-5))&31];bits-=5;}}if(bits)out+=b32Alphabet[(val<<(5-bits))&31];return out;}
function fromBase32(value){let bits=0,val=0,output=[];for(const char of value){const v=b32Alphabet.indexOf(char);if(v<0)throw Error('Invalid MFA secret');val=(val<<5)|v;bits+=5;if(bits>=8){output.push((val>>>(bits-8))&255);bits-=8;}}return new Uint8Array(output);}
async function totp(secret,counter){const bytes=new Uint8Array(8);let n=BigInt(counter);for(let i=7;i>=0;i--){bytes[i]=Number(n&255n);n>>=8n;}const key=await crypto.subtle.importKey('raw',fromBase32(secret),{name:'HMAC',hash:'SHA-1'},false,['sign']);const digestBytes=new Uint8Array(await crypto.subtle.sign('HMAC',key,bytes));const offset=digestBytes[digestBytes.length-1]&15;const value=((digestBytes[offset]&127)<<24)|((digestBytes[offset+1]&255)<<16)|((digestBytes[offset+2]&255)<<8)|(digestBytes[offset+3]&255);return String(value%1000000).padStart(6,'0');}
async function validOtp(secret,code){if(!/^\d{6}$/.test(String(code??'')))return false;const time=Math.floor(Date.now()/30000);for(const drift of [-1,0,1])if(sameString(await totp(secret,time+drift),String(code)))return true;return false;}
async function adminMfa(env){return env.DB.prepare('SELECT secret,enabled FROM shop_admin_mfa WHERE id=1').first();}
async function adminAuthenticated(request,env){const token=bearer(request);if(/^[a-f0-9]{64}$/.test(token)){const current=await env.DB.prepare('SELECT token_hash FROM shop_admin_sessions WHERE token_hash=? AND expires_at>?').bind(await digest(token),new Date().toISOString()).first();if(current)return true;}const mfa=await adminMfa(env);return !mfa?.enabled&&await authorized(request,env);}
async function adminLogin(request,env,response,fail){if(!await limit(request,env,'admin_denied'))return fail('Too many login attempts',429);if(!await authorized(request,env))return fail('Invalid credentials',401);const b=await readJson(request,1000),mfa=await adminMfa(env);if(mfa?.enabled&&!await validOtp(mfa.secret,b.otp))return fail('Invalid verification code',401);const token=hex(crypto.getRandomValues(new Uint8Array(32))),now=new Date().toISOString(),expiresAt=new Date(Date.now()+8*60*60*1000).toISOString();await env.DB.prepare('INSERT INTO shop_admin_sessions(token_hash,expires_at,created_at) VALUES(?,?,?)').bind(await digest(token),expiresAt,now).run();return response({token,expiresAt,mfaEnabled:!!mfa?.enabled});}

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

if(p==='/api/account/register'&&request.method==='POST'){
 if(!await limit(request,env,'account'))return fail('Too many account requests',429);
 const b=await readJson(request,3000),email=String(b.email||'').trim().toLowerCase(),name=String(b.name||'').trim().slice(0,100),num=phone(b.phone),password=String(b.password||'');
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>200||name.length<2||num.length!==10||password.length<12||password.length>128)return fail('Enter valid name, email, phone, and password of at least 12 characters');
 if(!await validateTurnstile(b.turnstileToken,request,env))return fail('Bot verification failed',403);
 const existing=await env.DB.prepare('SELECT id FROM shop_customers WHERE email=?').bind(email).first();if(existing)return fail('Unable to register this email',409);
 const id=crypto.randomUUID(),salt=hex(crypto.getRandomValues(new Uint8Array(16))),hash=await hashPassword(password,salt);
 try{await env.DB.prepare('INSERT INTO shop_customers(id,email,phone,name,password_salt,password_hash,created_at) VALUES(?,?,?,?,?,?,?)').bind(id,email,num,name,salt,hash,new Date().toISOString()).run();}catch{return fail('Unable to register this email',409);}
 const session=await createSession(env,id);return response({user:{id,email,phone:num,name},...session,emailVerified:false},201);
}
if(p==='/api/account/login'&&request.method==='POST'){
 if(!await limit(request,env,'account'))return fail('Too many account requests',429);
 const b=await readJson(request,3000),email=String(b.email||'').trim().toLowerCase(),password=String(b.password||'');
 if(!email||!password)return fail('Invalid credentials',401);
 const user=await env.DB.prepare('SELECT * FROM shop_customers WHERE email=?').bind(email).first();
 // Constant additional work for unknown accounts.
 const salt=user?.password_salt||'d41d8cd98f00b204e9800998ecf8427e';
 const hash=await hashPassword(password.slice(0,128),salt);
 if(!user||!sameString(hash,user.password_hash))return fail('Invalid credentials',401);
 const session=await createSession(env,user.id);
 return response({user:safeUser(user),...session,emailVerified:false});
}
if(p==='/api/account/me'&&request.method==='GET'){
 const user=await customerSession(request,env);return user?response({user:safeUser(user),emailVerified:false}):fail('Unauthorized',401);
}
if(p==='/api/account/orders'&&request.method==='GET'){
 const user=await customerSession(request,env);if(!user)return fail('Unauthorized',401);
 const rows=await env.DB.prepare("SELECT id,status,proof_status,payment_status,created_at,total_estimate,reference_estimate,approved_quote,courier,tracking_number FROM shop_orders WHERE customer_id=? ORDER BY created_at DESC LIMIT 50").bind(user.id).all();
 return response({orders:(rows.results||[]).map(o=>({id:o.id,status:o.status,proofStatus:o.proof_status,paymentStatus:o.payment_status,createdAt:o.created_at,estimatedTotal:o.total_estimate,referenceEstimate:o.reference_estimate,approvedQuote:o.approved_quote,courier:o.courier,trackingNumber:o.tracking_number}))});
}
if(p==='/api/account/password'&&request.method==='POST'){
 if(!await limit(request,env,'account'))return fail('Too many password changes',429);
 const user=await customerSession(request,env);if(!user)return fail('Unauthorized',401);
 const body=await readJson(request,1500),current=String(body.currentPassword||''),next=String(body.newPassword||'');
 if(next.length<12||next.length>128||current.length>128)return fail('New password must contain 12–128 characters');
 const record=await env.DB.prepare('SELECT password_salt,password_hash FROM shop_customers WHERE id=?').bind(user.id).first();
 if(!record||!sameString(await hashPassword(current,record.password_salt),record.password_hash))return fail('Current password incorrect',401);
 const salt=hex(crypto.getRandomValues(new Uint8Array(16))),hash=await hashPassword(next,salt),now=new Date().toISOString();
 await env.DB.batch([env.DB.prepare('UPDATE shop_customers SET password_salt=?,password_hash=? WHERE id=?').bind(salt,hash,user.id),env.DB.prepare('DELETE FROM shop_customer_sessions WHERE customer_id=?').bind(user.id)]);
 const session=await createSession(env,user.id);return response({ok:true,...session});
}
if(p==='/api/account/logout'&&request.method==='POST'){
 const token=bearer(request);if(/^[a-f0-9]{64}$/.test(token))await env.DB.prepare('DELETE FROM shop_customer_sessions WHERE token_hash=?').bind(await digest(token)).run();return response({ok:true});
}


if(p==='/api/catalog'&&request.method==='GET'){
 const catalogue=await loadCatalogue(env);
 return response({overrides:[...catalogue.existing].map(([productId,patch])=>({productId,patch})),products:[...catalogue.extra.values()]});
}

if(p==='/api/products/overrides'&&request.method==='GET'){
 const rows=await env.DB.prepare('SELECT product_id,patch_json FROM product_overrides LIMIT 500').all();
 return response({overrides:(rows.results||[]).map(r=>({productId:r.product_id,patch:{active:JSON.parse(r.patch_json).active!==false}}))});
}
if(p==='/api/orders'&&request.method==='POST'){
 if(!await limit(request,env,'orders'))return fail('Too many orders. Try again later.',429);
 const body=await readJson(request);if(!await validateTurnstile(body.turnstileToken,request,env))return fail('Bot verification failed',403);
 const customer=validCustomer(body.customer),items=validItems(body.items),sum=Number(body.estimatedTotal);
 const catalogue=await loadCatalogue(env);let reference=0,referenceAvailable=true;
 const orderedById=new Map();for(const line of items)orderedById.set(line.productId,(orderedById.get(line.productId)||0)+line.quantity);
 for(const item of items){
  const isBase=catalogueIds.has(item.productId),added=catalogue.extra.get(item.productId),override=catalogue.existing.get(item.productId);
  if(!isBase&&!added)return fail('Unknown product',400);
  const p=added||override||{},stock=p.trackStock===true?p.stock:null;
  if(p.active===false||stock!==null&&stock!==undefined&&stock<orderedById.get(item.productId))return fail('Product unavailable or insufficient stock: '+item.productId,409);
  const tier=productTier(item.productId,item.quantity,override,added);
  if(tier===null)referenceAvailable=false;else reference+=tier;
 }
 reference=referenceAvailable?Math.round(reference*100)/100:null;if(!Number.isFinite(sum)||sum<=0||sum>10000000)throw Error('Invalid estimate');
 const owner=await customerSession(request,env);
 const id='PH-'+crypto.randomUUID(),now=new Date().toISOString(),uploadToken=crypto.randomUUID()+'.'+crypto.randomUUID(),uploadHash=await digest(uploadToken);
 await env.DB.batch([env.DB.prepare('INSERT INTO shop_orders(id,phone,customer_json,items_json,total_estimate,status,payment_status,created_at,updated_at,upload_token_hash,customer_id,reference_estimate) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').bind(id,customer.phone,JSON.stringify(customer),JSON.stringify(items),sum,'Pending Review','Unpaid',now,now,uploadHash,owner?.id||null,reference),env.DB.prepare('INSERT INTO shop_order_events(order_id,status,created_at) VALUES(?,?,?)').bind(id,'Pending Review',now),env.DB.prepare('INSERT INTO shop_order_notifications(order_id,event_type,payload_json,created_at) VALUES(?,?,?,?)').bind(id,'order_received',JSON.stringify({reference:id}),now)]);
 return response({id,status:'Pending Review',paymentStatus:'Unpaid',referenceEstimate:reference,uploadToken,uploadExpiresAt:new Date(Date.now()+2*60*60*1000).toISOString()},201);
}
if(p==='/api/track'&&request.method==='POST'){
 if(!await limit(request,env,'track'))return fail('Too many tracking requests',429);
 const body=await readJson(request,2000),id=String(body.id??'').trim(),num=phone(body.phone);if(!/^PH-[a-f0-9-]{36}$/.test(id)||num.length!==10)return fail('Order not found',404);
 const o=await env.DB.prepare('SELECT id,phone,status,payment_status,created_at,courier,tracking_number,proof_status,approved_quote FROM shop_orders WHERE id=? AND phone=?').bind(id,num).first();if(!o)return fail('Order not found',404);
 return response({id:o.id,status:o.status,paymentStatus:o.payment_status,createdAt:o.created_at,courier:o.courier,trackingNumber:o.tracking_number,proofStatus:o.proof_status,approvedQuote:o.approved_quote,history:await events(env.DB,id)});
}

if(p==='/api/admin/session'&&request.method==='POST')return adminLogin(request,env,response,fail);
if(p==='/api/admin/logout'&&request.method==='POST'){
 const token=bearer(request);if(/^[a-f0-9]{64}$/.test(token))await env.DB.prepare('DELETE FROM shop_admin_sessions WHERE token_hash=?').bind(await digest(token)).run();return response({ok:true});
}
if(p==='/api/admin/mfa/setup'&&request.method==='POST'){
 if(!await adminAuthenticated(request,env))return fail('Unauthorized',401);
 const mfa=await adminMfa(env);if(mfa?.enabled)return fail('MFA already enabled',409);
 const secret=toBase32(crypto.getRandomValues(new Uint8Array(20))),now=new Date().toISOString();
 await env.DB.prepare("INSERT INTO shop_admin_mfa(id,secret,enabled,created_at) VALUES(1,?,0,?) ON CONFLICT(id) DO UPDATE SET secret=excluded.secret,enabled=0,created_at=excluded.created_at").bind(secret,now).run();
 return response({secret,otpauth:'otpauth://totp/Printshubbs:Administrator?secret='+secret+'&issuer=Printshubbs&algorithm=SHA1&digits=6&period=30'});
}
if(p==='/api/admin/mfa/enable'&&request.method==='POST'){
 if(!await adminAuthenticated(request,env))return fail('Unauthorized',401);
 if(!await limit(request,env,'admin_denied'))return fail('Too many verification attempts',429);
 const b=await readJson(request,1000),mfa=await adminMfa(env);
 if(!mfa||mfa.enabled)return fail('MFA setup not available',409);
 if(!await validOtp(mfa.secret,b.otp))return fail('Invalid verification code',401);
 await env.DB.batch([env.DB.prepare('UPDATE shop_admin_mfa SET enabled=1 WHERE id=1'),env.DB.prepare('DELETE FROM shop_admin_sessions')]);
 return response({enabled:true,reloginRequired:true});
}
if(p==='/api/admin/mfa/status'&&request.method==='GET'){
 if(!await adminAuthenticated(request,env))return fail('Unauthorized',401);
 const mfa=await adminMfa(env);return response({enabled:!!mfa?.enabled});
}

if(p.startsWith('/api/admin/')){
 if(!await adminAuthenticated(request,env)){
   if(!await limit(request,env,'admin_denied'))return fail('Too many login attempts',429);
   return fail('Unauthorized',401);
 }
 if(!await limit(request,env,'admin'))return fail('Too many admin requests',429);

 if(p==='/api/admin/notifications'&&request.method==='GET'){
   const q=await env.DB.prepare("SELECT id,order_id,event_type,payload_json,created_at,delivered_at FROM shop_order_notifications ORDER BY created_at DESC LIMIT 100").all();
   return response({notifications:(q.results||[]).map(x=>({id:x.id,orderId:x.order_id,eventType:x.event_type,details:JSON.parse(x.payload_json),createdAt:x.created_at,deliveredAt:x.delivered_at})),deliveryConfigured:false});
 }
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

 if(p==='/api/admin/catalog'&&request.method==='GET'){
   const catalogue=await loadCatalogue(env);
   return response({overrides:[...catalogue.existing].map(([productId,patch])=>({productId,patch})),products:[...catalogue.extra.values()]});
 }
 if(p==='/api/admin/catalog'&&request.method==='POST'){
   const body=await readJson(request,12000),id=String(body.id||'').trim().toLowerCase();
   if(!/^custom-[a-z0-9-]{3,55}$/.test(id))return fail('Custom product ID must begin with custom-',400);
   if(catalogueIds.has(id))return fail('Product already exists',409);
   const catalogue=await loadCatalogue(env);if(catalogue.extra.has(id))return fail('Product already exists',409);
   const product=validCatalogueProduct(body,id),now=new Date().toISOString();
   await env.DB.prepare('INSERT INTO shop_custom_products(id,product_json,created_at,updated_at) VALUES(?,?,?,?)').bind(id,JSON.stringify(product),now,now).run();
   return response({product},201);
 }
 const editProduct=p.match(/^\/api\/admin\/catalog\/([a-z0-9-]{2,80})$/);
 if(editProduct&&request.method==='PATCH'){
   const id=editProduct[1],body=await readJson(request,12000),catalogue=await loadCatalogue(env);
   const isBase=catalogueIds.has(id),added=catalogue.extra.get(id);
   if(!isBase&&!added)return fail('Unknown product',404);
   // Legacy products have original name/image/options in static data; allow field-specific edits instead of requiring full product replacement.
   if(isBase){
    const previous=catalogue.existing.get(id)||{};
    const update={...previous};
    if(Object.hasOwn(body,'active')){if(typeof body.active!=='boolean')return fail('Invalid availability');update.active=body.active;}
    if(Object.hasOwn(body,'trackStock')){if(typeof body.trackStock!=='boolean')return fail('Invalid stock tracking');update.trackStock=body.trackStock;}
    if(Object.hasOwn(body,'stock')){const n=body.stock===null?null:Number(body.stock);if(n!==null&&(!Number.isSafeInteger(n)||n<0||n>10000000))return fail('Invalid stock quantity');update.stock=n;}
    if(Object.hasOwn(body,'category')){if(typeof body.category!=='string'||! /^[a-z0-9-]{2,60}$/.test(body.category))return fail('Invalid category');update.category=body.category;update.categoryLabel=body.category.replaceAll('-',' ');}
    if(Object.hasOwn(body,'name')){if(typeof body.name!=='string'||body.name.trim().length<2||body.name.length>120)return fail('Invalid product name');update.name=body.name.trim();}
    if(Object.hasOwn(body,'subtitle')){if(typeof body.subtitle!=='string'||body.subtitle.length>700)return fail('Invalid description');update.subtitle=body.subtitle.trim();}
    if(Object.hasOwn(body,'image')){const v=String(body.image||'');if(v&& !(/^https:\/\/[^\s"'<>]+$/i.test(v)||/^assets\/images\/products\/[a-zA-Z0-9_.-]+$/.test(v))||v.length>500)return fail('Invalid image URL');update.image=v;}
    if(Object.hasOwn(body,'quantities')){
     if(!Array.isArray(body.quantities)||!body.quantities.length||body.quantities.length>12)return fail('Invalid price tiers');
     const seen=new Set();update.quantities=[];
     for(const row of body.quantities){const qty=Number(row.qty),price=Number(row.price);if(!Number.isSafeInteger(qty)||qty<1||qty>10000000||!Number.isFinite(price)||price<1||price>10000000||seen.has(qty))return fail('Invalid quantity or price');seen.add(qty);update.quantities.push({qty,price:Math.round(price*100)/100,perUnit:(price/qty).toFixed(2)});}
     update.quantities.sort((a,b)=>a.qty-b.qty);
    }
    if(update.trackStock===true&&!Number.isSafeInteger(update.stock))return fail('Enter stock quantity to enable tracking');
    await env.DB.prepare("INSERT INTO product_overrides(product_id,patch_json,updated_at) VALUES(?,?,?) ON CONFLICT(product_id) DO UPDATE SET patch_json=excluded.patch_json,updated_at=excluded.updated_at").bind(id,JSON.stringify(update),new Date().toISOString()).run();
    return response({productId:id,patch:update});
   }
   const product=validCatalogueProduct({...added,...body},id);
   await env.DB.prepare('UPDATE shop_custom_products SET product_json=?,updated_at=? WHERE id=?').bind(JSON.stringify(product),new Date().toISOString(),id).run();
   return response({product});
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
   return response({orders:(q.results||[]).map(o=>({id:o.id,customer:JSON.parse(o.customer_json),items:JSON.parse(o.items_json),estimatedTotal:o.total_estimate,referenceEstimate:o.reference_estimate,status:o.status,paymentStatus:o.payment_status,courier:o.courier,trackingNumber:o.tracking_number,proofStatus:o.proof_status,approvedQuote:o.approved_quote,adminNote:o.admin_note,createdAt:o.created_at})),page,total:Number(total),pages:Math.ceil(Number(total)/50)});
 }
 const match=p.match(/^\/api\/admin\/orders\/(PH-[a-f0-9-]{36})$/);
 if(match&&request.method==='PATCH'){
  const body=await readJson(request,3000),id=match[1];if(!statuses.includes(body.status)||!payments.includes(body.paymentStatus))return fail('Invalid status');
  const proofStatus=String(body.proofStatus||'Awaiting Review');if(!['Awaiting Review','Proof Sent','Approved','Changes Requested'].includes(proofStatus))return fail('Invalid proof status');
  const approvedQuote=body.approvedQuote===null||body.approvedQuote===''||body.approvedQuote===undefined?null:Number(body.approvedQuote);if(approvedQuote!==null&&(!Number.isFinite(approvedQuote)||approvedQuote<=0||approvedQuote>10000000))return fail('Invalid confirmed quote');
  const adminNote=String(body.adminNote||'').slice(0,1000);
  const courier=String(body.courier||'').slice(0,100),trackingNumber=String(body.trackingNumber||'').slice(0,100);
  const o=await env.DB.prepare('SELECT status FROM shop_orders WHERE id=?').bind(id).first();if(!o)return fail('Not found',404);const now=new Date().toISOString();
  const cmds=[env.DB.prepare('UPDATE shop_orders SET status=?,payment_status=?,courier=?,tracking_number=?,proof_status=?,approved_quote=?,admin_note=?,updated_at=? WHERE id=?').bind(body.status,body.paymentStatus,courier,trackingNumber,proofStatus,approvedQuote,adminNote,now,id)];
  if(o.status!==body.status)cmds.push(env.DB.prepare('INSERT INTO shop_order_events(order_id,status,created_at) VALUES(?,?,?)').bind(id,body.status,now));
  cmds.push(env.DB.prepare('INSERT INTO shop_admin_audit(order_id,action,changes_json,created_at) VALUES(?,?,?,?)').bind(id,'fulfilment_update',JSON.stringify({status:body.status,paymentStatus:body.paymentStatus,courier,trackingNumber,proofStatus,approvedQuote}),now));
  cmds.push(env.DB.prepare('INSERT INTO shop_order_notifications(order_id,event_type,payload_json,created_at) VALUES(?,?,?,?)').bind(id,'order_updated',JSON.stringify({reference:id,status:body.status,proofStatus}),now));await env.DB.batch(cmds);
  return response({id,status:body.status,paymentStatus:body.paymentStatus,proofStatus,approvedQuote});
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
