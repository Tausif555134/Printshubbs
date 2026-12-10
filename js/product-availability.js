(function(){
const API='https://printhubbs-store-api-v2.tousifalalm5.workers.dev';
async function sync(){
 try{
 const response=await fetch(API+'/api/catalog',{cache:'no-store'});if(!response.ok)throw Error('Catalog unavailable');
 const data=await response.json(),catalog=window.PRINTSHUBB_DATA;if(!catalog)return;
 const original=catalog.products||[];const overrides=new Map((data.overrides||[]).map(x=>[x.productId,x.patch]));
 const fromBase=original.map(p=>({...p}));
 const extra=(data.products||[]).map(p=>({
 ...p,categoryLabel:p.categoryLabel||p.category.replaceAll('-',' '),rating:0,reviewCount:0,popular:false,trending:false,customizable:true,
 paperStocks:[{id:'standard',name:'Standard',priceMult:1,desc:'Confirm material with printing team'}],
 corners:[{id:'standard',name:'Standard',priceAdd:0}],
 finishes:[{id:'standard',name:'Standard Finish',priceAdd:0}],
 sides:[{id:'single',name:'Single Side',priceMult:1}],
 mockType:'card',dimensions:'Custom dimensions - confirm with team'
 }));
 const merged=[...fromBase,...extra].map(product=>{
 const patch=overrides.get(product.id)||{},p={...product,...patch};
 if(p.name)p.fullName=p.name;
 if(Array.isArray(p.quantities)&&p.quantities.length){
 p.quantities=p.quantities.map(q=>({...q,perUnit:(q.price/q.qty).toFixed(2)}));
 p.basePrice=p.quantities[0].price;p.pricePill='From ₹'+p.basePrice;
 p.priceRange=p.quantities[0].qty+' from ₹'+p.basePrice;
 p.pricePerUnit='(₹'+(p.basePrice/p.quantities[0].qty).toFixed(2)+' each)';
 }
 return p;
 }).filter(p=>p.active!==false&&!(p.trackStock===true&&p.stock===0));
 catalog.products=merged;
 const app=window.appRouter;
 if(app){try{app.renderPopularProducts?.();app.renderTrendingProducts?.();app.renderExploreMoreProducts?.();if(app.currentView==='catalog')app.renderCatalogView?.();}catch(e){console.warn('Could not refresh catalogue cards',e)}}
 }catch(e){console.warn('Live product catalogue unavailable; checkout still validates stock',e)}
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',sync);else sync();
})();