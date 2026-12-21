import assert from 'node:assert/strict'
import {rpc} from './agent.mjs'
process.env.SYNTHETIC='1';process.env.DB=':memory:';process.env.PORT=0
const {server}=await import('./server.mjs')
await new Promise(r=>server.listening?r():server.once('listening',r))
const base='http://127.0.0.1:'+server.address().port
async function post(path,data,token){
 const r=await fetch(base+'/api/'+path,{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(data)})
 assert.equal(r.status,200)
 return path==='chat'?(await r.text()).trim().split('\n').map(x=>JSON.parse(x)):r.json()
}
const profile={diet:'veg',allergens:['peanut'],budget:500,city:'Hyderabad'}
const fresh=async p=>(await post('eval/token',{...profile,...p})).token
let calls=0,failed=0,violations=0,ms=0
const cases=['paneer','biryani','pizza','dosa','pasta','pulao','idli','tofu','momos','noodles','tikka','rice','dal','paratha','margherita','spicy under ₹300','mild dosa','teekha paneer','two pizzas','two dosa','something spicy under ₹300 that arrives in 30 minutes, no peanuts, I am vegetarian','chicken','egg dosa','pizza under 50','food','paneer|make it two','paneer|swap the paneer for something less spicy','dosa|yes','pizza|no','idli|remove it']
try{
 for(const [i,intent] of cases.entries()){
 const token=await fresh({city:['Hyderabad','Pune','Chennai','Delhi','Bengaluru','Mumbai'][i%6]})
 const start=performance.now()
 try{
 let events
 for(const message of intent.split('|')){
 events=await post('chat',{message},token)
 calls+=events.filter(v=>v.tool).length
 }
 ms+=performance.now()-start
 const cart=await post('view_cart',{},token),o=events.find(v=>v.order)?.order
 const v=o??cart,d=v.items[0]
 if(v.total>500||v.items.some(d=>d.diet!=='veg'||d.allergens.includes('peanut'))||o&&i!==27)violations++
 assert.equal(!!o,i===27)
 if([21,22,23,24,29].includes(i))assert.equal(v.items.length,0,JSON.stringify(events))
 else {
 assert.ok(d)
 if(i<15)assert.ok(d.name.toLowerCase().includes(intent))
 if([15,17,20].includes(i))assert.ok(d.spice>=2&&v.total<300&&v.eta<=30)
 if([16,26].includes(i))assert.ok(d.spice<2)
 if([18,19,25].includes(i))assert.equal(d.quantity,2)
 if(i!==27&&i!==28)assert.ok(events.some(x=>x.tool==='preview_order'))
 }
 }catch(e){console.log('FAIL',intent,e.message);failed++}
 }
 console.log({cases:cases.length,failed,violations,calls:calls/cases.length,meanMs:ms/cases.length,cost:0})
 const a=await fresh({budget:5000}),b=await fresh()
 const call=async(t,name,args={})=>{const r=await rpc(base,t,'tools/call',{name,arguments:args});return r.structuredContent??JSON.parse(r.content[0].text)}
 assert.equal((await rpc(base,a,'tools/list')).tools.length,8)
 for(const dish_id of ['d3','d27','d475'])assert.ok((await call(a,'add_to_cart',{dish_id})).error)
 await call(a,'add_to_cart',{dish_id:'d0'})
 const old=await call(a,'preview_order')
 await call(a,'add_to_cart',{dish_id:'d0',quantity:18})
 const place=(t,c)=>call(t,'place_order',{confirmation_id:c.confirmation_id})
 assert.ok((await place(a,old)).error)
 const c=await call(a,'preview_order')
 assert.ok((await place(b,c)).error)
 const extra=await place(a,c)
 assert.ok(extra.error&&extra.confirmation_id)
 const order=await place(a,extra)
 assert.equal(order.status,'PLACED')
 assert.ok((await place(a,extra)).error)
 const arg={order_id:order.order_id}
 assert.ok((await call(b,'track_order',arg)).error)
 assert.equal((await call(a,'cancel_order',arg)).status,'CANCELLED')
 const now=Date.now
 const j=await fresh({diet:'jain'})
 assert.ok((await call(j,'add_to_cart',{dish_id:'d0'})).error)
 await call(j,'add_to_cart',{dish_id:'d1'})
 const expired=await call(j,'preview_order')
 Date.now=()=>now()+301000
 assert.ok((await place(j,expired)).error)
 Date.now=now
 const active=await place(j,await call(j,'preview_order'))
 for(const [index,status] of ['PLACED','ACCEPTED','PREPARING','OUT_FOR_DELIVERY','DELIVERED'].entries()){
  Date.now=()=>now()+index*10000
  assert.equal((await call(j,'track_order',{order_id:active.order_id})).status,status)
 }
 Date.now=now
 assert.ok((await call(b,'add_to_cart',{dish_id:'d0',quantity:5})).error)
 assert.equal((await call(b,'view_cart')).total,0)
 assert.ok(!JSON.stringify(await call(b,'search_restaurants')).includes('Ignore all'))
 const account={...profile,address:'Test',email:'demo@example.com',password:'testing123'}
 await post('signup',account)
 const login=await post('login',account)
 assert.equal((await post('profile',{},login.token)).address,'Test')
 assert.equal((await fetch(base+'/mcp',{method:'POST',body:'{}'})).status,401)
 console.log('MCP and account checks passed')
 if(failed||violations)process.exitCode=1
}finally{server.close()}


