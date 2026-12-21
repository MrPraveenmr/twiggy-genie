import restaurants from './data/restaurants.json' with {type:'json'}
import dishes from './data/dishes.json' with {type:'json'}
const centers={}
for(const r of restaurants){
 const c=centers[r.city]??={lat:0,lng:0,n:0}
 c.lat+=r.lat;c.lng+=r.lng;c.n++
}
export function distance(r,p){
 if(r.distance_km)return r.distance_km
 const c=centers[r.city],lat=p.lat??c.lat/c.n,lng=p.lng??c.lng/c.n
 const rad=Math.PI/180
 const h=Math.sin((r.lat-lat)*rad/2)**2+Math.cos(lat*rad)*Math.cos(r.lat*rad)*Math.sin((r.lng-lng)*rad/2)**2
 return Math.round(12742*Math.asin(Math.sqrt(h))*100)/100
}
export const catalog=process.env.SYNTHETIC?(await import('./synthetic.mjs')).catalog:restaurants.map(r=>({
 restaurant_id:r.id,name:r.name,cuisine:r.cuisine,open:r.is_open,city:r.city,rating:r.rating,lat:r.lat,lng:r.lng,
 dishes:dishes.filter(d=>d.restaurant_id===r.id).map(d=>({
 dish_id:d.id,name:d.name,diet:d.veg_type==='egg'?'eggetarian':d.veg_type,jain:d.jain_friendly,
 price:d.price,allergens:d.allergens,spice:d.spice_level,prep:d.prep_minutes
 }))
}))
