import assert from 'node:assert/strict'
import {lookup} from './groq.mjs'
import {chat} from './agent.mjs'
process.env.GROQ_API_KEY='mock'
process.env.GENIE_AI='groq'
const response=(name,args)=>Response.json({choices:[{message:{tool_calls:[{function:{name,arguments:JSON.stringify(args)}}]}}]})
for(const [name,args] of [['place_order',{}],['search_restaurants',{user_id:'other'}],['search_restaurants',{max_price:'oops'}],['clarify',{}]]){
 assert.equal(await lookup('test',async()=>response(name,args)),null)
}
assert.equal(await lookup('test',async()=>new Response('',{status:429})),null)
const original=globalThis.fetch
let calls=[]
globalThis.fetch=async(url,opts)=>{
 const b=JSON.parse(opts.body)
 if(url.startsWith('https://api.groq.com/')){
  assert.equal(b.messages[1].content,'kuch halka')
  assert.ok(!opts.body.includes('secret-token'))
  return response('search_restaurants',{cuisine:'Healthy'})
 }
 const {name,arguments:args}=b.params
 calls.push(name)
 if(name==='search_restaurants')assert.deepEqual(args,{cuisine:'Healthy'})
 if(name==='add_to_cart')assert.equal(args.dish_id,'D1')
 const dish={name:'Salad',dish_id:'D1',price:100,eta:20,quantity:1,allergens:[],diet:'veg'}
 const result={restaurants:[{name:'Cafe',dishes:[dish]}],items:name==='view_cart'?[]:[dish],total:100,confirmation_id:'preview',order_id:'ok'}
 return Response.json({result:{structuredContent:result}})
}
const state={}
const turn=m=>chat('http://localhost','secret-token',state,m,()=>{})
try{
 await turn('/ask kuch halka')
 assert.deepEqual(calls,['view_cart','search_restaurants'])
 await turn('add 1')
 assert.deepEqual(calls,['view_cart','search_restaurants','view_cart','add_to_cart','preview_order'])
 await turn('yes')
 assert.equal(calls.at(-1),'place_order')
 console.log('Mock Groq and approval checks passed')
}finally{globalThis.fetch=original}
