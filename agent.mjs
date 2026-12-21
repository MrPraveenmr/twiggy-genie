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
 const yes=/^(yes|yes please|haan|ha|confirm)$/.test(m)
 const pending=state.pending
 state.pending=null
 if(yes){
  if(!pending)return 'Please ask for a cart preview first.'
  const o=await call('place_order',{confirmation_id:pending})
  if(o.error){state.pending=o.confirmation_id;return o.error+'. Say yes to proceed.'}
  state.latest=o.order_id;state.last=o.items;state.filters={}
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
 const last=cart.items.at(-1)
 const qty=Number(m.match(/(?:make it |^|order )(\d+)\b/)?.[1]??(/\b(two|do)\b/.test(m)?2:1))
 if(/make it|^remove/.test(m)){
  if(!last)return 'Which dish would you like?'
  const target=cart.items.find(i=>m.includes(i.name.toLowerCase()))??last
  if(!m.startsWith('remove')&&cart.total+(qty-target.quantity)*target.price>(state.filters?.max_price??Infinity))return 'That exceeds the requested budget. Keep the current quantity?'
  const v=await call('add_to_cart',{dish_id:target.dish_id,set:true,quantity:m.startsWith('remove')?0:qty})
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

