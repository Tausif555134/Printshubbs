'use strict';
const API="https://printhubbs-store-api-v2.tousifalalm5.workers.dev";
const STATUS=['Pending Review','Awaiting Payment','Confirmed','In Production','Shipped','Delivered','Cancelled'];
const PAYMENT=['Unpaid','Paid','Refunded'];
const $=id=>document.getElementById(id),formatMoney=n=>'₹'+Number(n||0).toLocaleString('en-IN',{maximumFractionDigits:0}),formatDate=value=>value?new Date(value).toLocaleDateString('en-IN',{day:'2-digit',month:'short',year:'numeric'}):'—';
const state={key:'',view:'overview',orders:[],orderPage:1,orderTotal:0,customers:[],customerPage:1,customerTotal:0,selected:null,overview:null};
const text=(value)=>document.createTextNode(String(value??''));const el=(tag,cls,content)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(content!==undefined)x.append(text(content));return x};
function notify(message,error=false){const x=$('notice');x.textContent=message;x.classList.toggle('error',error)}
async function api(path,opts={}){const result=await fetch(API+path,{...opts,headers:{Authorization:'Bearer '+state.key,...(opts.body?{'Content-Type':'application/json'}:{}),...(opts.headers||{})}});let data;try{data=await result.json()}catch{throw Error('Unexpected server response')}if(!result.ok)throw Error(data.error||'Request failed');return data}
function statusClass(s){if(['Delivered','Shipped','Confirmed'].includes(s))return 'success';if(s==='Cancelled')return 'danger';if(['Pending Review','Awaiting Payment'].includes(s))return 'pending';return ''}
function badge(value){return el('span','badge '+statusClass(value),value)}
function cell(row,child){const td=el('td');if(typeof child==='string')td.append(text(child));else td.append(child);row.append(td);return td}
function table(headers){const scroll=el('div','table-overflow'),tbl=el('table','data-table'),head=el('thead'),tr=el('tr');headers.forEach(h=>{const th=el('th','',h);tr.append(th)});head.append(tr);const body=el('tbody');tbl.append(head,body);scroll.append(tbl);return {scroll,body}}
function empty(message){const x=el('div','empty');x.append(el('strong','','No results yet'),el('p','',message));return x}
function nav(view){state.view=view;$('page-title').textContent={overview:'Overview',orders:'All Orders',pending:'Pending Orders',production:'In Production',shipped:'Shipping & Delivery',customers:'Customers',products:'Product Settings'}[view];document.querySelectorAll('.nav-item').forEach(x=>x.classList.toggle('active',x.dataset.view===view));document.querySelectorAll('.page-view').forEach(x=>x.hidden=x.id!==(view==='overview'?'overview-view':['orders','pending','production','shipped'].includes(view)?'orders-view':view+'-view'));$('sidebar').classList.remove('open');notify('');if(view==='overview')loadOverview();else if(['orders','pending','production','shipped'].includes(view)){state.orderPage=1;const select=$('status-filter');select.value=view==='pending'?'Pending':view==='production'?'In Production':view==='shipped'?'Fulfilled':'';$('orders-title').textContent= view==='orders'?'All orders':view==='pending'?'Pending orders':view==='production'?'In production':'Shipping & delivery';loadOrders();}else if(view==='customers'){state.customerPage=1;loadCustomers();}else if(view==='products')loadProducts();}
function updateMetrics(d){const map={total:d.total,pending:d.pending,production:d.production,shipped:d.shipped,delivered:d.delivered,confirmed:d.confirmed,cancelled:d.cancelled,customers:d.orderingCustomers,files:d.artworkCount};for(const [k,v]of Object.entries(map))$('metric-'+k).textContent=Number(v||0).toLocaleString('en-IN');$('metric-value').textContent=formatMoney(d.estimatedOrderValue);$('orders-pill').textContent=d.total;$('date-label').textContent=new Date().toLocaleDateString('en-IN',{day:'numeric',month:'long',year:'numeric'});const chart=$('activity-chart');chart.replaceChildren();const days=d.last30Days||[];if(!days.length){chart.append(el('p','muted','No orders in the past 30 days'));return}const max=Math.max(1,...days.map(x=>x.count));for(const day of days){const bar=el('div','bar');bar.style.height=Math.max(4,Math.round(day.count/max*145))+'px';bar.dataset.label=day.day+': '+day.count;bar.title=bar.dataset.label;chart.append(bar)}}
function orderTable(target,orders){target.replaceChildren();if(!orders.length){target.append(empty('Orders will appear once customers submit print requests.'));return}const {scroll,body}=table(['Order','Customer','Date','Est. total','Status','Payment','Action']);for(const o of orders){const tr=el('tr'),id=el('span','id-label',o.id.slice(0,15)+'…');id.title=o.id;cell(tr,id);const person=el('div','stack');person.append(el('strong','',o.customer?.name||'Unknown'),el('span','muted',o.customer?.phone||''));cell(tr,person);cell(tr,formatDate(o.createdAt));cell(tr,formatMoney(o.referenceEstimate??o.estimatedTotal));cell(tr,badge(o.status));cell(tr,el('span','muted',o.paymentStatus));const btn=el('button','text-button','Manage →');btn.addEventListener('click',()=>openOrder(o));cell(tr,btn);body.append(tr)}target.append(scroll)}
async function loadNotifications(){const target=$('notification-events');if(!target)return;try{const data=await api('/api/admin/notifications');target.replaceChildren();if(!data.notifications.length){target.append(el('p','muted','No new order events recorded.'));return;}const {scroll,body}=table(['Time','Reference','Event','Delivery']);for(const n of data.notifications.slice(0,20)){const tr=el('tr');cell(tr,formatDate(n.createdAt));cell(tr,n.orderId);cell(tr,n.eventType.replaceAll('_',' '));cell(tr,n.deliveredAt?'Sent':'Not configured');body.append(tr)}target.append(scroll)}catch(err){target.textContent='Unable to load notifications: '+err.message}}
async function loadOverview(){try{const [overview,orders]=await Promise.all([api('/api/admin/overview'),api('/api/admin/orders?page=1')]);state.overview=overview;updateMetrics(overview);loadNotifications();orderTable($('recent-orders'),orders.orders.slice(0,5));}catch(err){notify(err.message,true)}}
async function loadOrders(){try{const params=new URLSearchParams({page:String(state.orderPage)}),status=$('status-filter').value,q=$('order-query').value.trim();if(status)params.set('status',status);if(q)params.set('q',q);const d=await api('/api/admin/orders?'+params);state.orders=d.orders;state.orderTotal=d.total;orderTable($('order-table'),d.orders);$('orders-total').textContent=d.total+' results';$('page-info').textContent='Page '+d.page+' of '+Math.max(1,d.pages);$('prev-page').disabled=d.page<=1;$('next-page').disabled=d.page>=d.pages;}catch(err){notify(err.message,true)}}
async function loadCustomers(){try{const params=new URLSearchParams({page:String(state.customerPage)}),q=$('customer-query').value.trim();if(q)params.set('q',q);const data=await api('/api/admin/customers?'+params);state.customerTotal=data.total;$('customers-total').textContent=data.total+' ordering customers';$('customers-page').textContent='Page '+state.customerPage+' of '+Math.max(1,Math.ceil(data.total/50));$('customers-prev').disabled=state.customerPage===1;$('customers-next').disabled=state.customerPage*50>=data.total;const box=$('customers-table');box.replaceChildren();if(!data.customers.length){box.append(empty('Customer records appear after the first order is submitted.'));return}const {scroll,body}=table(['Customer','Phone','Orders','Estimated total','Last order']);for(const c of data.customers){const tr=el('tr');cell(tr,c.customer?.name||'—');cell(tr,c.phone);cell(tr,String(c.totalOrders));cell(tr,formatMoney(c.estimatedTotal));cell(tr,formatDate(c.lastOrder));body.append(tr)}box.append(scroll)}catch(err){notify(err.message,true)}}

const productState={catalog:[],current:null,overrides:new Map()};
function parseTiers(value){
 const lines=value.trim().split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
 if(!lines.length||lines.length>12)throw Error('Enter 1–12 quantity/price tiers.');
 const used=new Set();return lines.map(line=>{
 const pair=line.split(',').map(x=>x.trim());const qty=Number(pair[0]),price=Number(pair[1]);
 if(pair.length!==2||!Number.isSafeInteger(qty)||qty<1||qty>10000000||!Number.isFinite(price)||price<1||price>10000000||used.has(qty))throw Error('Use unique quantity,price lines with positive numbers.');
 used.add(qty);return {qty,price};
 }).sort((a,b)=>a.qty-b.qty);
}
function productAvailable(p){return p.active!==false&&!(p.trackStock===true&&p.stock===0)}
function editorOpen(product,custom=false){
 productState.current=product?{id:product.id,custom}:null;
 $('product-editor').hidden=false;$('product-editor-title').textContent=product?'Edit Product: '+product.id:'Add Printing Product';
 $('product-id').disabled=!!product;$('product-id').value=product?.id||'custom-';
 $('product-name').value=product?.name||'';
 $('product-category').value=product?.category||'visiting-cards';
 $('product-image').value=product?.image||'';
 $('product-description').value=product?.subtitle||'';
 $('product-published').checked=product?.active!==false;
 $('product-track-stock').checked=product?.trackStock===true;
 $('product-stock').disabled=!$('product-track-stock').checked;
 $('product-stock').value=product?.stock??'0';
 $('product-tiers').value=(product?.quantities||[{qty:100,price:250}]).map(x=>x.qty+','+x.price).join('\n');
 $('product-form-error').textContent='';
 $('product-editor').scrollIntoView({behavior:'smooth',block:'start'});
}
function editorClose(){$('product-editor').hidden=true;productState.current=null}
async function saveProduct(event){
 event.preventDefault();const error=$('product-form-error'),button=$('product-save');error.textContent='';
 const id=$('product-id').value.trim().toLowerCase(),stockTracking=$('product-track-stock').checked;
 let quantities;try{quantities=parseTiers($('product-tiers').value)}catch(e){error.textContent=e.message;return}
 const payload={id,name:$('product-name').value.trim(),category:$('product-category').value.trim().toLowerCase(),image:$('product-image').value.trim(),subtitle:$('product-description').value.trim(),active:$('product-published').checked,trackStock:stockTracking,stock:stockTracking?Number($('product-stock').value):null,quantities};
 if(stockTracking&&(!Number.isSafeInteger(payload.stock)||payload.stock<0||!$('product-stock').value.trim())){error.textContent='Enter a valid stock quantity, including zero when out of stock.';return}
 button.disabled=true;try{
 const existing=!!productState.current;
 await api(existing?'/api/admin/catalog/'+encodeURIComponent(id):'/api/admin/catalog',{method:existing?'PATCH':'POST',body:JSON.stringify(payload)});
 editorClose();await loadProducts();notify(existing?'Product updated successfully.':'New product published successfully.');
 }catch(e){error.textContent=e.message;notify(e.message,true)}finally{button.disabled=false}
}
function renderProductTable(){
 const target=$('products-table');target.replaceChildren();
 const query=$('product-query').value.toLowerCase().trim(),filter=$('product-status-filter').value;
 const visible=productState.catalog.filter(p=>{
 const match=!query||[p.id,p.name,p.category,p.subtitle].some(x=>String(x||'').toLowerCase().includes(query));
 return match&&(filter==='all'||filter==='out'&&p.trackStock===true&&p.stock===0||filter==='hidden'&&p.active===false||filter==='in'&&productAvailable(p));
 });
 if(!visible.length){target.append(empty('No products match your filters. Add a new product or change your search.'));return}
 const {scroll,body}=table(['Product','Category','Price tiers','Stock','Availability','Actions']);
 for(const product of visible){
 const tr=el('tr'),name=el('div','product-info'),image=el('img');
 image.loading='lazy';image.alt='';image.src=product.image||'assets/images/products/standard-visiting-cards.jpg';image.onerror=()=>{image.onerror=null;image.src='assets/images/products/standard-visiting-cards.jpg'};
 const details=el('div','stack');details.append(el('strong','',product.name),el('span','product-id-text',product.id));name.append(image,details);cell(tr,name);
 cell(tr,product.categoryLabel||product.category);
 cell(tr,product.quantities.length+' tiers · from '+formatMoney(product.quantities[0].price));
 const quantity=el('span','inventory-pill'+(product.trackStock===true&&product.stock===0?' out':''),product.trackStock===true?(product.stock===0?'Out of stock':product.stock+' units'):'Not tracked');cell(tr,quantity);
 cell(tr,badge(product.active===false?'Unpublished':'Published'));
 const actions=el('div','product-actions'),edit=el('button','outline','Edit'),toggle=el('button','outline',product.active===false?'Publish':'Unpublish');
 edit.addEventListener('click',()=>editorOpen(product,product.id.startsWith('custom-')));
 toggle.addEventListener('click',async()=>{if(!confirm((product.active===false?'Publish':'Unpublish')+' '+product.name+'?'))return;toggle.disabled=true;try{await api('/api/admin/catalog/'+encodeURIComponent(product.id),{method:'PATCH',body:JSON.stringify({active:product.active===false})});await loadProducts();notify('Product availability updated.')}catch(e){notify(e.message,true);toggle.disabled=false}});
 actions.append(edit,toggle);cell(tr,actions);body.append(tr);
 }
 target.append(scroll);
}
async function loadProducts(){
 try{
 const data=await api('/api/admin/catalog'),base=window.PRINTSHUBB_DATA?.products||[];
 const overrides=new Map((data.overrides||[]).map(x=>[x.productId,x.patch]));
 productState.overrides=overrides;
 productState.catalog=[
 ...base.map(p=>({...p,...(overrides.get(p.id)||{})})),
 ...(data.products||[])
 ].map(p=>({...p,quantities:p.quantities||[],active:p.active!==false,trackStock:p.trackStock===true,stock:p.stock??null}));
 renderProductTable();
 }catch(e){notify(e.message,true);$('products-table').replaceChildren(empty('Cannot load live product data. '+e.message))}
}
function row(label,value){const r=el('div','detail-row');r.append(el('span','',label),el('strong','',value||'—'));return r}
function field(label,id,value,options){const wrap=el('label'),title=el('span','',label),input=options?el('select'):el('input');input.id=id;if(options){for(const option of options){const x=el('option','',option);x.value=option;input.append(x)}}input.value=value||'';wrap.append(title,input);return wrap}
async function openOrder(order){state.selected=order;$('detail-id').textContent=order.id;const box=$('detail-content');box.replaceChildren();box.append(el('h3','','Customer details'),row('Name',order.customer?.name),row('Phone',order.customer?.phone),row('Address',[order.customer?.address,order.customer?.city,order.customer?.state,order.customer?.pincode].filter(Boolean).join(', ')),row('GSTIN',order.customer?.gstin),el('h3','','Printing requirements'));for(const item of order.items||[]){box.append(row((item.title||item.productId)+' × '+item.quantity,'Est. '+formatMoney(item.totalPrice)));if(item.matter)box.append(row('Print matter',item.matter))}box.append(row('Customer estimate (not validated)',formatMoney(order.estimatedTotal)),row('Catalogue tier reference',order.referenceEstimate===null||order.referenceEstimate===undefined?'Requires manual quote':formatMoney(order.referenceEstimate)),el('h3','','Fulfilment'),field('Order status','edit-status',order.status,STATUS),field('Payment status (manual)','edit-payment',order.paymentStatus,PAYMENT),field('Courier or delivery partner','edit-courier',order.courier),field('Tracking number','edit-tracking',order.trackingNumber),field('Confirmed quote (₹; leave blank until reviewed)','edit-quote',order.approvedQuote??''),field('Proof approval status','edit-proof',order.proofStatus||'Awaiting Review',['Awaiting Review','Proof Sent','Approved','Changes Requested']),field('Internal production note','edit-note',order.adminNote||''),el('h3','','Artwork uploads'));const files=el('div','artwork-list');files.append(el('p','muted','Loading uploaded artwork…'));box.append(files);$('detail-drawer').hidden=false;$('drawer-backdrop').hidden=false;
try{const data=await api('/api/admin/orders/'+order.id+'/artwork');files.replaceChildren();if(!data.files.length)files.append(el('p','muted','No artwork uploaded'));for(const file of data.files){const b=el('button','', '↓ '+file.filename+' ('+Math.round(file.bytes/1024)+' KB)');b.addEventListener('click',()=>downloadFile(file));files.append(b)}}catch(err){files.textContent='Artwork error: '+err.message}}
async function downloadFile(file){try{const result=await fetch(API+'/api/admin/artwork/'+encodeURIComponent(file.id),{headers:{Authorization:'Bearer '+state.key}});if(!result.ok)throw Error('Artwork download failed');const url=URL.createObjectURL(await result.blob()),link=document.createElement('a');link.href=url;link.download=file.filename;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),20000)}catch(err){notify(err.message,true)}}
function closeDrawer(){state.selected=null;$('detail-drawer').hidden=true;$('drawer-backdrop').hidden=true}
async function saveOrder(){const o=state.selected;if(!o)return;const btn=$('save-order');btn.disabled=true;try{const status=$('edit-status').value,paymentStatus=$('edit-payment').value,courier=$('edit-courier').value.trim(),trackingNumber=$('edit-tracking').value.trim(),proofStatus=$('edit-proof').value,approvedQuote=$('edit-quote').value.trim()||null,adminNote=$('edit-note').value.trim();await api('/api/admin/orders/'+o.id,{method:'PATCH',body:JSON.stringify({status,paymentStatus,courier,trackingNumber,proofStatus,approvedQuote,adminNote})});closeDrawer();notify('Order '+o.id+' updated successfully.');if(state.view==='overview')await loadOverview();else await loadOrders();notify('Order saved successfully.')}catch(err){notify(err.message,true)}finally{btn.disabled=false}}
async function login(event){event.preventDefault();const key=$('key').value.trim(),otp=$('otp').value.trim();$('sign-in').disabled=true;$('login-error').textContent='';try{const r=await fetch(API+'/api/admin/session',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},body:JSON.stringify({otp})});const d=await r.json();if(!r.ok)throw Error(d.error||'Authentication failed');state.key=d.token;$('login').hidden=true;$('dashboard').hidden=false;$('key').value='';$('otp').value='';nav('overview');loadMfaStatus()}catch(err){state.key='';$('login-error').textContent='Access denied: '+err.message}finally{$('sign-in').disabled=false}}
async function logout(){const key=state.key;state.key='';state.orders=[];state.selected=null;closeDrawer();$('dashboard').hidden=true;$('login').hidden=false;$('key').value='';$('login-error').textContent='';try{await fetch(API+'/api/admin/logout',{method:'POST',headers:{Authorization:'Bearer '+key}})}catch{}}
async function loadMfaStatus(){try{const r=await api('/api/admin/mfa/status');$('mfa-status').textContent=r.enabled?'2FA enabled':'2FA not enabled';$('mfa-setup').hidden=r.enabled;}catch(e){$('mfa-status').textContent='Unavailable'}}
async function beginMfa(){if(!confirm('Set up authenticator-based two-factor authentication? Keep the setup secret private.'))return;try{const d=await api('/api/admin/mfa/setup',{method:'POST',body:'{}'});$('mfa-secret').textContent=d.secret;$('mfa-setup-result').hidden=false;}catch(e){notify(e.message,true)}}
async function enableMfa(){try{const otp=$('mfa-enable-code').value.trim();if(!/^[0-9]{6}$/.test(otp)){notify('Enter a valid six-digit code',true);return}const d=await api('/api/admin/mfa/enable',{method:'POST',body:JSON.stringify({otp})});if(d.enabled){alert('Two-factor authentication enabled. Sign in again using your administrator key and authenticator code.');await logout()}}catch(e){notify(e.message,true)}}
$('login-form').addEventListener('submit',login);$('notification-refresh').addEventListener('click',loadNotifications);$('new-product').addEventListener('click',()=>editorOpen(null));$('product-editor-close').addEventListener('click',editorClose);$('product-form').addEventListener('submit',saveProduct);$('product-track-stock').addEventListener('change',()=>{$('product-stock').disabled=!$('product-track-stock').checked});$('product-search').addEventListener('click',renderProductTable);$('product-query').addEventListener('input',renderProductTable);$('product-status-filter').addEventListener('change',renderProductTable);$('mfa-setup').addEventListener('click',beginMfa);$('mfa-enable').addEventListener('click',enableMfa);$('logout').addEventListener('click',logout);$('refresh').addEventListener('click',()=>{if(!state.key)return;nav(state.view)});$('menu').addEventListener('click',()=>$('sidebar').classList.toggle('open'));document.querySelectorAll('.nav-item').forEach(btn=>btn.addEventListener('click',()=>{if(state.key)nav(btn.dataset.view)}));$('see-all').addEventListener('click',()=>nav('orders'));$('orders-search').addEventListener('click',()=>{state.orderPage=1;loadOrders()});$('status-filter').addEventListener('change',()=>{state.orderPage=1;loadOrders()});$('order-query').addEventListener('keydown',e=>{if(e.key==='Enter'){state.orderPage=1;loadOrders()}});$('prev-page').addEventListener('click',()=>{if(state.orderPage>1){state.orderPage--;loadOrders()}});$('next-page').addEventListener('click',()=>{state.orderPage++;loadOrders()});$('customer-search').addEventListener('click',()=>{state.customerPage=1;loadCustomers()});$('customer-query').addEventListener('keydown',e=>{if(e.key==='Enter'){state.customerPage=1;loadCustomers()}});$('customers-prev').addEventListener('click',()=>{if(state.customerPage>1){state.customerPage--;loadCustomers()}});$('customers-next').addEventListener('click',()=>{state.customerPage++;loadCustomers()});$('close-drawer').addEventListener('click',closeDrawer);$('drawer-backdrop').addEventListener('click',closeDrawer);$('save-order').addEventListener('click',saveOrder);document.addEventListener('keydown',e=>{if(e.key==='Escape')closeDrawer()});