(function(){
const API="https://printhubbs-store-api-v2.tousifalalm5.workers.dev";
function boot(){
const e=window.cartEngine;
if(!e)return;
const old=window.appRouter?.navigate?.bind(window.appRouter);
if(old)window.appRouter.navigate=function(view,...args){if(view==='admin'){window.location.assign('admin-orders.html');return;}return old(view,...args);};
const render=e.renderCheckoutStep.bind(e);
e.handleAddressSubmit=function(ev){ev.preventDefault();const get=k=>document.getElementById('co-'+k)?.value.trim()||'';this.customer=Object.fromEntries(['name','phone','address','city','state','pincode','gstin'].map(k=>[k,get(k)]));if(!/^\d{6}$/.test(this.customer.pincode)||!this.customer.state||!/^\d{10}$/.test(this.customer.phone.replace(/\D/g,''))){window.showToast('Enter valid mobile number, PIN and state','warning');return;}this.deliveryPincode=this.customer.pincode;this.selectedDeliverySpeed='standard';this.renderCheckoutStep(3);};
e.renderCheckoutStep=function(step){if(step===1){render(1);for(const k of ['name','phone','address','city','state','pincode','gstin']){const el=document.getElementById('co-'+k);if(el)el.value=this.customer?.[k]||'';}return;}if(step!==3)return render(step);
this.activeCheckoutStep=3;const total=this.getCalculations().grandTotal,box=document.getElementById('checkout-step-content');
box.innerHTML='<h3 class="font-bold text-lg">Send print order request</h3><p class="my-4">Estimated total: ₹'+total.toLocaleString('en-IN')+'. Final pricing, delivery and artwork will be confirmed by our team. No payment is collected here.</p><label class="block font-semibold text-sm" for="order-artwork">Upload artwork (optional; PDF/JPG/PNG/WebP, max 10 MB each)</label><input id="order-artwork" type="file" multiple accept=".pdf,.jpg,.jpeg,.png,.webp" class="block w-full my-3"><button class="btn-outline px-4 py-2" onclick="cartEngine.renderCheckoutStep(1)">Back</button> <button id="send-order" class="btn-primary px-4 py-2" onclick="cartEngine.placeFinalOrder()">Send request</button>';
};
e.placeFinalOrder=async function(){if(this.sending||!this.customer||!this.items.length)return;const files=Array.from(document.getElementById('order-artwork')?.files||[]);if(files.length>10||files.some(f=>f.size>10*1024*1024)){window.showToast('Max 10 files, 10 MB each','warning');return;}this.sending=true;const b=document.getElementById('send-order');b.disabled=true;const customer=this.customer;try{
const r=await fetch(API+'/api/orders',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({customer,items:this.items.map(({productId,title,quantity,matter,paperStock,finish,sides,size,color,totalPrice})=>({productId,title,quantity,matter,paperStock,finish,sides,size,color,totalPrice})),estimatedTotal:this.getCalculations().grandTotal})});const d=await r.json();if(!r.ok)throw Error(d.error||'Request failed');
const problems=[];for(const file of files){try{const f=new FormData();f.set('file',file);const ur=await fetch(API+'/api/orders/'+encodeURIComponent(d.id)+'/artwork',{method:'POST',headers:{'X-Order-Phone':customer.phone},body:f});if(!ur.ok)throw Error((await ur.json()).error||'Upload failed');}catch(err){problems.push(file.name);}}
this.clearCart();const box=document.getElementById('checkout-step-content');box.replaceChildren();const p=document.createElement('p');p.textContent='Order request received! Reference: '+d.id+'. No payment collected.';box.append(p);
const status=document.createElement('p');status.textContent=problems.length?'Important: Upload failed for '+problems.join(', ')+'. Contact the printing team with your order reference.':files.length?files.length+' artwork file(s) uploaded successfully.':'You can contact the team to share artwork later.';box.append(status);
const a=document.createElement('a');a.href='track-order.html';a.textContent='Track your order';a.className='btn-primary inline-block px-4 py-2 mt-4';box.append(a);this.customer=null;
}catch(err){window.showToast(err.message||'Could not submit order','warning');b.disabled=false;}finally{this.sending=false;}};}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot);else boot();
})();