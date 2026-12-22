import {tools,valid} from './commerce.mjs'
const search=tools.find(t=>t.name==='search_restaurants')
const guidance=[
 'Find a dish in an Indian delivery catalogue. Interpret English and Hinglish.',
 'Translate food terms to English. Use query for a single dish keyword or cuisine for a category.',
 'Categories include Healthy, Desserts, Street Food, Chinese, Biryani, Seafood, North Indian and South Indian.',
 'Use min_spice 4 for spicy, max_spice 2 for mild. max_price is inclusive INR for one serving.',
 'Diet is veg, jain, eggetarian or nonveg. Use allergens for exclusions.',
 'Do not invent filters. Do not use breakfast, dinner, light, spicy, healthy or veg as a dish query. For generic meals omit query. For light or healthy use Healthy cuisine. Under 300 means max_price 299.',
 'If ambiguous, conflicting, unsupported or not about food, call clarify.'
].join(' ')

export async function lookup(message,send=fetch,report=()=>{}){
 const fail=reason=>{report(reason);return null}
 if(!process.env.GROQ_API_KEY||process.env.GENIE_AI!=='groq')return fail('Groq is off. Set GENIE_AI=groq and GROQ_API_KEY in the terminal running Node, then restart.')
 if(!message.trim()||message.length>600)return fail('Enter a request of 1–600 characters after /ask.')
 try{
  const reply=await send('https://api.groq.com/openai/v1/chat/completions',{
   method:'POST',signal:AbortSignal.timeout(8000),
   headers:{Authorization:'Bearer '+process.env.GROQ_API_KEY,'Content-Type':'application/json'},
   body:JSON.stringify({
    model:process.env.GROQ_MODEL||'llama-3.3-70b-versatile',temperature:0,
    messages:[{role:'system',content:guidance},{role:'user',content:message}],
    tool_choice:'required',tools:[
     {type:'function',function:{name:search.name,description:search.description,parameters:search.inputSchema}},
     {type:'function',function:{name:'clarify',description:'Ask for more information',parameters:{type:'object',properties:{},additionalProperties:false}}}
    ]
   })
  })
  if(!reply.ok)return fail(({
   401:'Groq rejected the API key (401). Check the key in the server terminal.',
   429:'Groq rate limit reached (429). Wait before trying again.',
   403:'Groq denied access (403). Verify account and model access.',
   400:'Groq rejected the request (400). Check GROQ_MODEL and tool support.'
  })[reply.status]||'Groq returned HTTP '+reply.status+'.')
  const calls=(await reply.json()).choices[0].message.tool_calls
  if(calls?.[0]?.function?.name==='clarify')return fail('Which dish or cuisine should I search for?')
  if(calls.length!==1||calls[0].function.name!==search.name)return fail('Groq did not provide a single valid search.')
  const filters=JSON.parse(calls[0].function.arguments)
  if(!valid(search.inputSchema,filters)||!Object.keys(filters).length)return fail('Groq returned invalid filters. Try a specific dish or cuisine.')
  return filters
  }catch(e){return fail(e.name==='TimeoutError'?'Groq timed out after 8 seconds.':e instanceof SyntaxError?'Groq returned malformed search arguments.':'Unable to read the Groq response. Check the server connection.')}
}

const baseName=d=>d.name.toLowerCase().replace(/\s*\((regular|combo|large|special)\)$/,'')
const cuisines=['South Indian','North Indian','Healthy','Street Food','Chinese','Desserts','Biryani','Seafood']
const dishes=/\b(dosa|idli|vada|upma|paneer|pizza|pasta|biryani|chicken|salad|rice|noodles|prawn|fish|paratha|dal|chaat|khichdi|brownie|rasmalai|chole|mutton|manchurian|tikka|roll|custard|jamun|crab|tofu|momos|pav|chikki)\b/g
const light=/\b(idli|upma|salad|sprouts|khichdi)\b/i
const breakfast=/\b(dosa|idli|upma|vada|paratha|pav)\b/i

// Explicit user constraints take priority over model guesses.
function interpret(m,model){
 const f={...model}
 const words=m.match(dishes)||[]
 const cuisine=cuisines.find(x=>m.includes(x.toLowerCase()))
 if(cuisine)f.cuisine=cuisine
 if(/healthy|halka|\blight\b/.test(m)&&!words.length&&!cuisine)f.cuisine='Healthy'
 if(/dessert|sweet dish/.test(m))f.cuisine='Desserts'
 if(/\b(jain)\b/.test(m))f.diet='jain'
 else if(/\bveg(etarian)?\b/.test(m)&&!/non[ -]?veg/.test(m)&&f.diet!=='jain')f.diet='veg'
 if(/mild|less spicy|not spicy|kam teekha/.test(m)){delete f.min_spice;f.max_spice=2}
 else if(/spicy|teekha|tikha/.test(m)){delete f.max_spice;f.min_spice=4}
 const price=m.match(/(under|below|within|budget|up to|max)\s*₹?\s*(\d+)/)
 const hindi=m.match(/(\d+)\s*(?:rupees?|rs)?\s*(?:ke andar|se kam)/)
 if(price)f.max_price=Math.max(0,+price[2]-Number(/under|below/.test(price[1])))
 else if(hindi)f.max_price=Math.max(0,+hindi[1]-Number(m.includes('se kam')))
 const minutes=m.match(/(\d+)\s*min/)
 if(minutes)f.max_eta=+minutes[1]
 const excluded=m.match(/(?:without|no |avoid|allergic to)[^,.]*/g)?.join(' ').match(/tree nuts?|peanuts?|groundnuts?|milk|dairy|gluten|soy|eggs?|shellfish|wheat/g)
 if(excluded)f.allergens=[...new Set([...(f.allergens||[]),...excluded])]
 if(words.length)f.query=words[0]
 else if(f.query&&/^(healthy|light|spicy|breakfast|lunch|dinner|veg|vegetarian|south indian|north indian|food|healthy food|south indian breakfast)$/i.test(f.query))delete f.query
 return {filters:f,words,breakfast:m.includes('breakfast'),sort:/cheap|lowest|budget/.test(m)?'price':/fast|quick|soon/.test(m)?'eta':'rating'}
}
export async function suggest(input,state,call,cart,useModel){
 const m=input.toLowerCase().trim().replace(/[.!?]+$/,'')
 const follow=/^(more|other options|something else|show more|cheaper|faster|less spicy|anything else)$/.test(m)
 let plan,notice=''
 if(follow){
  if(!state.search)return 'Which dish or cuisine should I search for first?'
  plan=structuredClone(state.search)
  const first=state.options?.[0]?.dish
  if(first&&m==='cheaper'){plan.filters.max_price=first.price-1;plan.sort='price'}
  if(first&&m==='faster'){plan.filters.max_eta=first.eta-1;plan.sort='eta'}
  if(first&&m==='less spicy'){delete plan.filters.min_spice;plan.filters.max_spice=first.spice-1}
 }else{
  state.options=null;state.search=null
  const model=useModel?await lookup(input,fetch,error=>{notice=error}):{}
  if(!model)return notice
  plan=interpret(m,model)
  if(!Object.keys(plan.filters).length&&!plan.breakfast)return 'Which dish, cuisine or budget should I use?'
  state.seen=[]
 }
 const f=plan.filters
 state.search=plan
 state.options=null
 const searchAll=async filters=>{
  const {restaurants}=await call('search_restaurants',filters)
  return restaurants.flatMap(r=>r.dishes.filter(d=>
   plan.words.every(w=>d.name.toLowerCase().includes(w))&&(!plan.breakfast||breakfast.test(d.name))
  ).map(d=>({restaurant:r.name,rating:r.rating,dish:d})))
 }
 let results=await searchAll(f)
 if(!results.length&&f.cuisine==='Healthy'&&!plan.words.length){
  const {cuisine,...rest}=f
  results=(await searchAll(rest)).filter(o=>light.test(o.dish.name))
  if(results.length)notice='No matching Healthy menu. These are alternatives by dish name. Nutrition data is unavailable.\n'
 }
 const current=cart.items[0]?.restaurant_id
 const score=o=>plan.sort==='price'?o.dish.price:plan.sort==='eta'?o.dish.eta:-o.rating
 results.sort((a,b)=>Number(b.dish.restaurant_id===current)-Number(a.dish.restaurant_id===current)||score(a)-score(b)||a.dish.price-b.dish.price)
 const seen=new Set(state.seen||[])
 const choices=[]
 for(const o of results){
  const key=baseName(o.dish)
  if(seen.has(key))continue
  seen.add(key);choices.push(o)
  if(choices.length===3)break
 }
 const summary=Object.entries(f).map(([k,v])=>k.replaceAll('_',' ')+' '+v).join(', ')||'breakfast'
 if(!choices.length)return results.length?'You’ve seen all distinct matches for '+summary+'. Try a different dish.':'No match for '+summary+' in your city with your profile. Which filter would you like to change?'
 state.options=choices
 state.seen=[...seen]
 return notice+choices.map(({restaurant,dish:d},i)=>
  (i+1)+'. '+d.name+' at '+restaurant+' · ₹'+d.price+' · '+d.eta+' min · spice '+d.spice+'/5 · '+d.diet+' · listed allergens: '+(d.allergens.join(', ')||'none')+
  (current&&current!==d.restaurant_id?' · different restaurant':'')
 ).join('\n')+'\nUse “add 1” or “more”.'+(current?' Your cart is unchanged. Use “replace 1” to swap the last line.':'')
}
