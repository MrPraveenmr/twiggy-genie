import {catalog,distance} from './catalog.mjs'
import {randomUUID as id} from 'node:crypto'
const str={type:'string',minLength:1},num={type:'number',minimum:0},bool={type:'boolean'},list={type:'array',items:str}
const obj=(properties,required=Object.keys(properties))=>({type:'object',properties,required,additionalProperties:false})
const dish=obj({dish_id:str,name:str,price:num,diet:str,jain:bool,allergens:list,spice:num,prep:num,eta:num,restaurant_id:str})
const arr=items=>({type:'array',items})
const cart={items:arr(obj({...dish.properties,quantity:num})),total:num,eta:num}
const order={...cart,order_id:str,status:str,address:str}
const filters={query:str,cuisine:str,veg:bool,diet:str,allergens:list,max_price:num,min_rating:num,max_eta:num,min_spice:num,max_spice:num}
const defs={
 search_restaurants:['Find open restaurants and matching safe dishes in your city. Spice 1–5, ETA minutes, prices INR.',filters,[],{restaurants:arr(obj({restaurant_id:str,name:str,cuisine:str,rating:num,distance_km:num,eta:num,dishes:arr(dish)}))}],
 get_menu:['List compatible dishes at an open restaurant.',{restaurant_id:str,...filters},['restaurant_id'],{dishes:arr(dish)}],
 add_to_cart:['Increment quantity. Use set=true for absolute quantity, zero to remove. replace_dish_id swaps a line.',{dish_id:str,quantity:{type:'integer',minimum:0,maximum:50},set:bool,replace_dish_id:str},['dish_id'],cart],
 view_cart:['Review current cart.',{},[],cart],
 preview_order:['Review checkout. Confirmation expires after five minutes.',{},[],{...cart,confirmation_id:str,expires_at:num,extra_confirmation_required:bool,address:str}],
 place_order:['Only after explicit approval. Above INR 2000 call again with the new ID after separate approval.',{confirmation_id:str},['confirmation_id'],order],
 track_order:['Get current status of your order.',{order_id:str},['order_id'],order],
 cancel_order:['Cancel before preparation starts.',{order_id:str},['order_id'],order]
}
export const tools=Object.entries(defs).map(([name,[description,input,req,out]])=>({name,description,inputSchema:obj(input,req),outputSchema:obj(out)}))
export function check(ok,msg){if(!ok)throw Error(msg)}
export function valid(s,v){
 if(s.type==='object')return v&&typeof v==='object'&&!Array.isArray(v)&&s.required.every(k=>Object.hasOwn(v,k))&&Object.keys(v).every(k=>Object.hasOwn(s.properties,k)&&valid(s.properties[k],v[k]))
 if(s.type==='array')return Array.isArray(v)&&v.every(x=>valid(s.items,x))
 if(s.type==='string')return typeof v==='string'&&!!v.trim()
 if(s.type==='boolean')return typeof v==='boolean'
 return Number.isFinite(v)&&v>=s.minimum&&(s.type!=='integer'||Number.isInteger(v)&&v<=s.maximum)
}
export const lower=x=>x.trim().toLowerCase()
export const diets=['veg','jain','eggetarian','nonveg']
function allows(d,diet){
 return diet==='nonveg'||diet==='eggetarian'&&d.diet!=='nonveg'||d.diet==='veg'&&(diet==='veg'||diet==='jain'&&d.jain)
}
function allergy(a){
 const key=lower(a).replace(/[- _]/g,'').replace(/s$/,'')
 return ({groundnut:'peanut',dairy:'milk',lactose:'milk',gluten:'wheat',soya:'soy',cashew:'treenut',almond:'treenut'})[key]||key
}
function safe(d,p){
 return diets.includes(d.diet)&&allows(d,p.diet)&&!p.allergens.map(allergy).some(a=>d.allergens.map(allergy).some(b=>a===b||a==='nut'&&b.endsWith('nut')))
}
const city=x=>lower(x).replace('bangalore','bengaluru').replace('new delhi','delhi')
function quote(r,d){return {...d,restaurant_id:r.restaurant_id,eta:d.prep+Math.ceil(r.distance_km*4)}}
export function run(u,name,a={}){
 const t=tools.find(t=>t.name===name)
 check(t&&valid(t.inputSchema,a),'Invalid tool or arguments')
 const p=u.profile,local=catalog.filter(r=>city(r.city)===city(p.city)&&r.open===true).map(r=>({...r,distance_km:distance(r,p)}))
 function menu(r){
  return r.dishes.filter(d=>safe(d,p)&&safe(d,{diet:a.veg?'veg':a.diet??'nonveg',allergens:a.allergens??[]}))
   .map(d=>quote(r,d)).filter(d=>d.price<=Math.min(p.budget,a.max_price??Infinity)&&d.eta<=(a.max_eta??Infinity)&&
   d.spice>=(a.min_spice??0)&&d.spice<=(a.max_spice??5)&&lower([r.name,r.cuisine,d.name].join(' ')).includes(lower(a.query??'')))
 }
 function line(dish_id,quantity){
  const r=local.find(r=>r.dishes.some(d=>d.dish_id===dish_id))
  check(r,'Restaurant closed or dish unavailable')
  const d=r.dishes.find(d=>d.dish_id===dish_id)
  check(safe(d,p),'Diet or allergy conflict')
  return {...quote(r,d),quantity}
 }
 function view(){
  const items=Object.entries(u.cart).map(([k,q])=>line(k,q))
  check(new Set(items.map(i=>i.restaurant_id)).size<=1,'Choose one restaurant per order')
  const total=items.reduce((s,i)=>s+i.price*i.quantity,0)
  check(total<=p.budget,'Cart exceeds your budget')
  return {items,total,eta:Math.max(0,...items.map(i=>i.eta))}
 }
 if(name==='search_restaurants'){
  return {restaurants:local.filter(r=>r.rating>=(a.min_rating??0)&&lower(r.cuisine).includes(lower(a.cuisine??''))).map(r=>{
   const {restaurant_id,name,cuisine,rating,distance_km}=r,dishes=menu(r)
   return {restaurant_id,name,cuisine,rating,distance_km,dishes,eta:Math.min(...dishes.map(d=>d.eta))}
  }).filter(r=>r.dishes.length)}
 }
 if(name==='get_menu'){
  const r=local.find(r=>r.restaurant_id===a.restaurant_id)
  check(r,'Restaurant unavailable')
  return {dishes:menu(r)}
 }
 if(name==='add_to_cart'){
  const k=a.dish_id
  line(k,1)
  if(a.replace_dish_id){check(Object.hasOwn(u.cart,a.replace_dish_id),'Missing line');delete u.cart[a.replace_dish_id]}
  const q=a.quantity??1
  u.cart[k]=q&&!a.set?(u.cart[k]??0)+q:q
  if(!q)delete u.cart[k]
  check(!q||u.cart[k]<=50,'Maximum quantity 50')
  u.confirm=null
  return view()
 }
 if(name==='view_cart')return view()
 if(name==='preview_order'||name==='place_order'){
  const v=view(),snapshot=JSON.stringify([v,p])
  check(v.items.length,'Cart is empty')
  if(name==='preview_order'){
   const c=u.confirm={confirmation_id:id(),expires_at:Date.now()+300000,snapshot}
   return {...v,address:p.address,confirmation_id:c.confirmation_id,expires_at:c.expires_at,extra_confirmation_required:v.total>2000}
  }
  const c=u.confirm
  check(c&&c.confirmation_id===a.confirmation_id&&Date.now()<c.expires_at&&snapshot===c.snapshot,'Preview your cart again')
  if(v.total>2000&&!c.second){
   c.second=true;c.confirmation_id=id()
   return {error:'Please confirm again above ₹2,000',confirmation_id:c.confirmation_id}
  }
  const order_id=id()
  u.orders[order_id]={...v,address:p.address,order_id,created:Date.now()}
  u.cart={};u.confirm=null;u.latest=order_id
  a={order_id}
 }
 check(Object.hasOwn(u.orders,a.order_id),'Order unavailable')
 const o=u.orders[a.order_id],{created,cancelled,...data}=o
 const step=Math.min(4,Math.floor((Date.now()-created)/10000))
 if(name==='cancel_order'){check(step<2&&!cancelled,'Cancellation unavailable');o.cancelled=true}
 return {...data,status:o.cancelled?'CANCELLED':['PLACED','ACCEPTED','PREPARING','OUT_FOR_DELIVERY','DELIVERED'][step]}
}


