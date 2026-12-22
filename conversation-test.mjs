import assert from 'node:assert/strict'
process.env.PORT='0'
process.env.DB=':memory:'
process.env.GROQ_API_KEY='mock'
process.env.GENIE_AI='groq'
const {server}=await import('./server.mjs')
if(!server.listening)await new Promise(resolve=>server.once('listening',resolve))
const base='http://127.0.0.1:'+server.address().port
const original=fetch
let token
globalThis.fetch=async(url,opts)=>{
 if(!url.startsWith('https://api.groq.com/'))return original(url,opts)
 const input=JSON.parse(opts.body).messages.at(-1).content
 if(input==='error')return new Response('',{status:401})
 const args=input.includes('healthy')?{cuisine:'Healthy',query:'healthy',max_price:350}:input.includes('spicy')?{query:'spicy'}:input.includes('dessert')?{cuisine:'Desserts'}:{cuisine:'South Indian',query:'breakfast'}
 return Response.json({choices:[{message:{tool_calls:[{function:{name:'search_restaurants',arguments:JSON.stringify(args)}}]}}]})
}
async function post(path,data={}){
 const res=await fetch(base+'/api/'+path,{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(data)})
 assert.equal(res.status,200)
 if(path!=='chat')return res.json()
 const events=(await res.text()).trim().split('\n').map(x=>JSON.parse(x))
 const msg=events.map(x=>x.text).join('')
 console.log(data.message,'=>',msg)
 return msg
}
const say=message=>post('chat',{message})
try{
 token=(await post('eval/token',{diet:'veg',allergens:['peanut'],city:'Bengaluru',budget:500})).token
 assert.match(await say('/ask I want something healthy and light under 350'),/alternatives/)
 const spicy=await say('/ask Bhai kuch spicy khana hai 300 ke andar')
 assert.match(spicy,/spice [45]/)
 const breakfast=await say('/ask Suggest a vegetarian South Indian breakfast')
 assert.match(breakfast,/Dosa|Idli|Vada|Upma/)
 assert.notEqual(spicy,breakfast)
 assert.match(await say('add 1'),/Say yes/)
 const before=await post('view_cart')
 assert.match(await say('What is in my cart?'),/total/)
 assert.match(await say('How spicy is it?'),/spice/)
 assert.match(await say('Does it contain peanuts?'),/allergens/)
 assert.match(await say('yes'),/preview/)
 const desserts=await say('/ask dessert')
 assert.match(desserts,/different restaurant/)
 assert.match(await say('add 1'),/replace 1/)
 assert.deepEqual(await post('view_cart'),before)
 assert.match(await say('replace 1'),/Say yes/)
 assert.notDeepEqual(await post('view_cart'),before)
 await say('clear cart')
 assert.equal((await post('view_cart')).total,0)
 const first=await say('suggest South Indian breakfast')
 const next=await say('more')
 assert.notEqual(first,next)
 assert.match(await say('/ask error'),/401/)
 console.log('Conversation checks passed')
}finally{globalThis.fetch=original;server.close()}
