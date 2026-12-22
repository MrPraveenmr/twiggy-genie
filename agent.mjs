export async function rpc(url,token,method,params={}){
 const r=await fetch(url+'/mcp',{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json',accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})})
 const j=await r.json()
 if(!j.result)throw Error(j.error?.message||j.error)
 return j.result
}
export async function chat(url,token,state,input,emit){
 async function call(name,args={}){
  const r=await rpc(url,token,'tools/call',{name,arguments:args})
  const v=r.structuredContent??JSON.parse(r.content[0].text)
  emit({tool:name,args,summary:v.error||v.status||(v.restaurants?v.restaurants.length+' matches':'₹'+v.total)})
  if(v.error&&!v.confirmation_id)throw Error(v.error)
  return v
 }
 const m=input.toLowerCase().trim().replace(/[.!?]+$/,'')
 const ask=/^\/ask(?:\s|$)/.test(m)
 const follow=/^(more|other options|something else|show more|cheaper|faster|anything else)$/.test(m)||m==='less spicy'&&state.options
 const browsing=/^(suggest|recommend|what|which|can you suggest|show me|find me|any |how |do you |is there|are there)/.test(m)||/healthy|halka|breakfast/.test(m)
 const cartQuestion=/^(what|which|when|how|does|is|are|tell me|can you tell)/.test(m)&&/\b(cart|my total|delivery time|how much is it|how spicy is it|does it|is it|when will it|how long|what is the total)\b/.test(m)
 if(ask||follow||browsing||cartQuestion||/^(clear|empty)( my| the)? cart$/.test(m)){
  state.pending=null
  const cart=await call('view_cart')
  if(!ask&&/^(clear|empty)( my| the)? cart$/.test(m)){
   for(const line of cart.items)await call('add_to_cart',{dish_id:line.dish_id,quantity:0,set:true})
   Object.assign(state,{options:null,search:null,filters:{},seen:[]})
   return 'Your cart is empty.'
  }
  if(!ask&&cartQuestion){
   if(cart.items.length){
    if(/allerg|contain|peanut|dairy|gluten|ingredient/.test(m))return cart.items.map(i=>i.name+' · listed allergens: '+(i.allergens.join(', ')||'none')).join('\n')+'. Cross-contact information is unavailable.'
    if(/spic|hot/.test(m))return cart.items.map(i=>i.name+' · spice '+i.spice+'/5').join('\n')
    if(/veg|jain|diet/.test(m))return cart.items.map(i=>i.name+' · '+i.diet+(i.jain?' · Jain-friendly':' · not marked Jain-friendly')).join('\n')
    if(/time|when|long/.test(m))return 'Estimated delivery in '+cart.eta+' minutes after checkout.'
   }
   return cart.items.length?cart.items.map(i=>i.quantity+' × '+i.name+' (₹'+i.price*i.quantity+')').join(', ')+' · total ₹'+cart.total+' · ETA '+cart.eta+' min. Type preview to check out.':'Your cart is empty.'
  }
  const {suggest}=await import('./groq.mjs')
  return suggest(ask?input.trim().slice(4).trim():input,state,call,cart,ask)
 }
 const options=state.options
 state.options=null
 const yes=/^(yes|yes please|haan|ha|confirm)$/.test(m)
 const pending=state.pending
 state.pending=null
 if(yes){
  if(!pending)return 'Please ask for a cart preview first.'
  const o=await call('place_order',{confirmation_id:pending})
  if(o.error){state.pending=o.confirmation_id;return o.error+'. Say yes to proceed.'}
  state.latest=o.order_id;state.last=o.items;state.filters={};state.search=null
  emit({order:o})
  return 'Order placed! Estimated arrival in '+o.eta+' minutes.'
 }
 if(/^(no|nahi|stop)$/.test(m))return 'Checkout paused. Your cart is saved.'
 if(/track|status|cancel/.test(m)){
  if(!state.latest)return 'Which order would you like to check?'
  const o=await call(m.includes('cancel')?'cancel_order':'track_order',{order_id:state.latest})
  emit({order:o});return o.status.replaceAll('_',' ')
 }
 const cart=await call('view_cart')
 async function preview(){
  const v=await call('preview_order')
  state.pending=v.confirmation_id
  return v.items.map(i=>i.quantity+' × '+i.name).join(', ')+' · ₹'+v.total+' · '+v.eta+' min to '+v.address+'. Place this order? Say yes to confirm.'
 }
 if(/^(cart|checkout|preview|view cart|place order)$/.test(m))return cart.items.length?preview():'Your cart is empty. What would you like?'
 const selection=m.match(/^(add|replace|swap) (?:option )?(\d+)$/)
 if(selection){
  state.options=options
  const choice=options?.[Number(selection[2])-1]
  if(!choice)return 'Choose a number from the latest suggestions or search again.'
  const last=cart.items.at(-1),swap=selection[1]!=='add'
  if(swap&&!last)return 'Your cart is empty. Use add followed by the option number.'
  if(last&&choice.dish.restaurant_id!==last.restaurant_id&&(!swap||cart.items.length>1)){
   return 'Your cart is from a different restaurant. '+(cart.items.length===1?'Use “replace '+selection[2]+'” to swap '+last.name+' for '+choice.dish.name+'.':'Finish this order or clear the cart before changing restaurants.')
  }
  const quantity=swap?last.quantity:1
  const cap=Math.min(state.search?.filters.max_price??Infinity,swap&&cart.items.length===1?Infinity:state.filters?.max_price??Infinity)
  if(cart.total+(choice.dish.price-(swap?last.price:0))*quantity>cap)return 'The new total would exceed ₹'+cap+'. Your cart is unchanged.'
  await call('add_to_cart',{dish_id:choice.dish.dish_id,quantity,...(swap?{replace_dish_id:last.dish_id}:{})})
  state.options=null
  state.filters=Number.isFinite(cap)?{max_price:cap}:{}
  return preview()
 }
 const last=cart.items.at(-1)
 const qty=Number(m.match(/(?:make it |^|order )(\d+)\b/)?.[1]??(/\b(two|do)\b/.test(m)?2:1))
 if(/make it|^remove/.test(m)){
  if(!last)return 'Which dish would you like?'
  const target=cart.items.find(i=>m.includes(i.name.toLowerCase()))??last
  if(!m.startsWith('remove')&&cart.total+(qty-target.quantity)*target.price>(state.filters?.max_price??Infinity))return 'That exceeds the requested budget. Keep the current quantity?'
  const v=await call('add_to_cart',{dish_id:target.dish_id,set:true,quantity:m.startsWith('remove')?0:qty})
  if(!v.items.length)Object.assign(state,{filters:{},search:null,seen:[]})
  return v.items.length?preview():'Your cart is empty.'
 }
 if(/usual|reorder/.test(m)){
  if(!state.last||cart.items.length)return 'Which dish should I order?'
  for(const i of state.last)await call('add_to_cart',{dish_id:i.dish_id,quantity:i.quantity})
  return preview()
 }
 const swap=/swap|less spicy|replace/.test(m)
 const target=swap?(cart.items.find(i=>i.name.toLowerCase().split(' ').some(w=>m.includes(w)))??last):null
 if(swap&&!target)return 'Which dish should I replace?'
 if(/\bor\b/.test(m)&&!m.includes('allergic'))return 'Which option do you prefer?'
 if(target&&target.spice===0)return 'This is already mild. Would you like a different dish?'
 const f=structuredClone(state.filters??{})
 const price=m.match(/(under|below|within|budget|max|up to)\s*₹?\s*(\d+)/)
 if(price)f.max_price=+price[2]-Number(/under|below/.test(price[1]))
 const eta=m.match(/(\d+)\s*min/)
 if(eta)f.max_eta=+eta[1]
 if(/mild|less spicy|not spicy/.test(m)){delete f.min_spice;f.max_spice=target?Math.max(0,target.spice-1):1}
 else if(/spicy|teekha|tikha/.test(m)){delete f.max_spice;f.min_spice=process.env.SYNTHETIC?2:4}
 if(/\bjain\b/.test(m))f.diet='jain'
 else if(/\bveg(etarian)?\b/.test(m)&&!/non.?veg/.test(m)&&!f.diet)f.diet='veg'
 const avoid=m.match(/(?:no |without |allergic to |avoid )([a-z ]+)/)?.[1]
 if(avoid){
  const allergens=avoid.match(/tree nuts?|groundnuts?|peanuts?|nuts?|dairy|milk|eggs?|soy|wheat|gluten|cashews?|almonds?/g)
  if(!allergens)return 'Which allergen should I exclude?'
  f.allergens=[...new Set([...(f.allergens??[]),...allergens])]
 }
 if(/gluten[ -]free/.test(m))f.allergens=[...(f.allergens??[]),'gluten']
 const restaurant=m.match(/from ([a-z ]+ \d+)/)?.[1]
 if(/^(order |get me )?something( nice| good| tasty)?$/.test(m))return 'What dish or cuisine would you like?'
 const terms=m.replace(/\b(pizza|dosa|idli|biryani|paratha)s\b/g,'$1').split(/\W+/).filter(w=>/^(paneer|biryani|chicken|pizza|dosa|pasta|pulao|idli|tofu|momos|noodles|tikka|egg|rice|dal|paratha|margherita|chinese|italian|dessert|prawn|curry|fish|crab|mutton|salad|pav|vada|roll|chole|bhature|rasmalai|jamun|upma|khichdi|chaat|butter|kadai|brownie|manchurian|masala|chilli|custard)$/.test(w))
 if(!terms.length&&!restaurant&&!swap&&f.min_spice==null&&f.max_spice==null&&!/usual|anything|something|recommend|dinner|lunch|jain/.test(m))return 'What dish or cuisine would you like?'
 state.filters=f
 const count=target?.quantity??qty
 const search={...f,...(restaurant?{query:restaurant}:{})}
 if(f.max_price!=null)search.max_price=Math.max(0,Math.floor((f.max_price-cart.total+(target?target.price*count:0))/count))
 const {restaurants}=await call('search_restaurants',search)
 const choices=restaurants.filter(r=>!last||r.restaurant_id===last.restaurant_id).flatMap(r=>r.dishes.filter(d=>d.dish_id!==target?.dish_id&&(!swap||d.spice<target.spice)&&(swap||terms.every(w=>(r.cuisine+' '+d.name).toLowerCase().includes(w)))))
 if(!choices.length)return 'No match in your city within your preferences. Would you like a different dish?'
 const pick=choices[0]
 if(!m.startsWith('order')&&/show|suggest|recommend/.test(m))return 'Try '+pick.name+' for ₹'+pick.price+'. Say “order '+pick.name+'” to add it.'
 await call('add_to_cart',{dish_id:pick.dish_id,quantity:count,...(target?{replace_dish_id:target.dish_id}:{})})
 return preview()
}

