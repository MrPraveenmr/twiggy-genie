// Creates two disposable identities and one simulated order. Never logs credentials.
import assert from 'node:assert/strict'
const url=new URL(process.env.BASE_URL||'http://127.0.0.1:3000')
assert.ok(url.protocol==='https:'||['localhost','127.0.0.1'].includes(url.hostname),'Use HTTPS for remote tests')
const base=url.origin
const profile={diet:'veg',allergens:['peanut'],city:'Bengaluru',budget:500}
const post=(path,body,token)=>fetch(base+path,{method:'POST',redirect:'error',signal:AbortSignal.timeout(30000),
 headers:{'Content-Type':'application/json',Accept:'application/json, text/event-stream',...(token?{authorization:'Bearer '+token}:{})},body:JSON.stringify(body)})
async function fresh(){
 const res=await post('/api/eval/token',profile)
 assert.equal(res.status,200,'Test token request failed')
 const {token}=await res.json()
 assert.ok(token)
 return token
}
const health=await fetch(base+'/healthz',{signal:AbortSignal.timeout(90000)})
assert.equal(health.status,200,'Check your URL and deploy the health endpoint')
assert.equal((await health.json()).status,'ok')
assert.equal((await post('/mcp',{})).status,401)
const a=await fresh(),b=await fresh()
assert.ok(a!==b)
let id=0
async function rpc(token,method,params={}){
 const res=await post('/mcp',{jsonrpc:'2.0',id:++id,method,params},token)
 assert.equal(res.status,200,method)
 const body=await res.json()
 assert.equal(body.id,id)
 assert.ok(body.result,method)
 return body.result
}
async function call(token,name,args={},fail=false){
 const r=await rpc(token,'tools/call',{name,arguments:args})
 assert.equal(Boolean(r.isError),fail,name)
 return r.structuredContent
}
for(const token of [a,b]){
 const init=await rpc(token,'initialize',{protocolVersion:'2025-06-18',clientInfo:{name:'twiggy-check',version:'1'},capabilities:{}})
 assert.ok(init.capabilities.tools)
 assert.equal((await post('/mcp',{jsonrpc:'2.0',method:'notifications/initialized'},token)).status,202)
}
assert.equal((await rpc(a,'tools/list')).tools.length,8)
const {restaurants}=await call(a,'search_restaurants',{max_price:300,max_eta:30,min_spice:4})
assert.ok(restaurants.length)
const {restaurant_id,dishes}=restaurants[0]
const d=dishes[0]
assert.ok(d.diet==='veg'&&d.price<=300&&d.eta<=30&&d.spice>=4&&!d.allergens.includes('peanut'))
assert.ok((await call(a,'get_menu',{restaurant_id})).dishes.some(x=>x.dish_id===d.dish_id))
await call(a,'add_to_cart',{dish_id:d.dish_id})
assert.equal((await call(b,'view_cart')).items.length,0)
await call(a,'place_order',{},true)
const preview=await call(a,'preview_order')
assert.equal(preview.total,d.price)
const confirmation={confirmation_id:preview.confirmation_id}
await call(b,'place_order',confirmation,true)
const order=await call(a,'place_order',confirmation)
const ref={order_id:order.order_id}
assert.equal(order.status,'PLACED')
assert.equal((await call(a,'cancel_order',ref)).status,'CANCELLED')
assert.equal((await call(a,'track_order',ref)).status,'CANCELLED')
await call(b,'track_order',ref,true)
await call(a,'place_order',confirmation,true)
console.log('PASS: health, authentication, isolation, all eight MCP tools and checkout at',base)
