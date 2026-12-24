import assert from 'node:assert/strict'
process.env.PORT='0'
process.env.HOST='127.0.0.1'
process.env.DB=':memory:'
delete process.env.GROQ_API_KEY
const {server}=await import('./server.mjs')
try{
 if(!server.listening)await new Promise(resolve=>server.once('listening',resolve))
 const base=process.env.BASE_URL='http://127.0.0.1:'+server.address().port
 await import('./deployment-test.mjs')
 const {token}=await (await fetch(base+'/api/eval/token',{method:'POST',body:JSON.stringify({city:'Delhi',diet:'veg',allergens:[],budget:500})})).json()
 const now=Date.now
 try{
  const fixed=now()
  Date.now=()=>fixed
  for(let i=1;i<=13;i++){
   const r=await fetch(base+'/api/chat',{method:'POST',headers:{authorization:'Bearer '+token},body:JSON.stringify({message:'/ask test'})})
   assert.equal(r.status,i===13?429:200)
   await r.text()
  }
 }finally{Date.now=now}
 console.log('PASS: Groq request limit')
}finally{server.close()}
