import http from 'node:http'
import {DatabaseSync} from 'node:sqlite'
import {randomBytes,createHash,scryptSync,timingSafeEqual} from 'node:crypto'
import fs from 'node:fs'
import {tools,run,check,valid,diets,lower} from './commerce.mjs'
import {chat} from './agent.mjs'
const db=new DatabaseSync(process.env.DB||'genie.sqlite')
db.exec('CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,email TEXT UNIQUE,salt TEXT,hash BLOB,data TEXT); CREATE TABLE IF NOT EXISTS sessions(key TEXT PRIMARY KEY,uid INTEGER,expiry INTEGER)')
const rand=()=>randomBytes(32).toString('hex')
const digest=t=>createHash('sha256').update(t).digest('hex')
const states=new Map(),busy=new Set()
const load=id=>JSON.parse(db.prepare('SELECT data FROM users WHERE id=?').get(id).data)
function execute(uid,name,args){
 const u=load(uid),out=run(u,name,args)
 if(!out.error)check(valid(tools.find(t=>t.name===name).outputSchema,out),'Invalid result')
 db.prepare('UPDATE users SET data=? WHERE id=?').run(JSON.stringify(u),uid)
 return out
}
export const server=http.createServer(async(req,res)=>{
 const path=req.url
 function send(data,status=200){
  res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'})
  res.end(JSON.stringify(data))
 }
 try{
  if(req.headers.origin&&new URL(req.headers.origin).host!==req.headers.host)return send({error:'Origin denied'},403)
  if(path==='/'&&req.method==='GET'){res.setHeader('content-type','text/html; charset=utf-8');return res.end(fs.readFileSync(new URL('index.html',import.meta.url)))}
  if(req.method!=='POST')return send({},405)
  let raw=''
  req.setEncoding('utf8')
  for await(const part of req){raw+=part;check(raw.length<32768,'Body too large')}
  const b=JSON.parse(raw||'{}')
  if(['/api/eval/token','/api/signup','/api/login'].includes(path)){
   const test=path==='/api/eval/token',email=test?null:lower(b.email)
   if(!test)check(email.includes('@')&&typeof b.password==='string'&&b.password.length>=8,'Enter email and password (8+ characters)')
   let uid
   if(path==='/api/login'){
    const row=db.prepare('SELECT * FROM users WHERE email=?').get(email)
    check(row&&timingSafeEqual(row.hash,scryptSync(b.password,row.salt,64)),'Invalid credentials')
    uid=row.id
   }else{
    const {diet,city,allergens,budget,address='City centre'}=b
    check(diets.includes(diet)&&typeof city==='string'&&city.trim()&&Array.isArray(allergens)&&allergens.every(a=>typeof a==='string'&&a.trim())&&Number.isSafeInteger(budget)&&budget>0&&typeof address==='string'&&address.trim(),'Invalid profile')
    const {lat,lng}=b
    if(lat!=null||lng!=null)check(Number.isFinite(lat)&&Number.isFinite(lng)&&Math.abs(lat)<=90&&Math.abs(lng)<=180,'Invalid coordinates')
    const salt=rand()
    uid=db.prepare('INSERT INTO users(email,salt,hash,data) VALUES(?,?,?,?)').run(email,salt,test?null:scryptSync(b.password,salt,64),JSON.stringify({profile:{diet,city,allergens,budget,address,lat,lng},cart:{},orders:{}})).lastInsertRowid
   }
   const token=rand()
   db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(digest(token),uid,Date.now()+86400000)
   return send({token})
  }
  const token=req.headers.authorization?.match(/^Bearer ([a-f0-9]{64})$/i)?.[1]
  const uid=token&&db.prepare('SELECT uid FROM sessions WHERE key=? AND expiry>?').get(digest(token),Date.now())?.uid
  if(!uid){res.setHeader('WWW-Authenticate','Bearer');return send({error:'Sign in required'},401)}
  if(path==='/api/profile')return send(load(uid).profile)
  if(path==='/api/chat'){
   check(typeof b.message==='string'&&b.message.trim(),'Missing message')
   check(!busy.has(uid),'Wait for previous response')
   busy.add(uid)
   res.writeHead(200,{'content-type':'application/x-ndjson','cache-control':'no-store','x-accel-buffering':'no'})
   const emit=x=>res.write(JSON.stringify(x)+'\n')
   try{
    if(!states.has(token)){
     const u=load(uid)
     states.set(token,{latest:u.latest,last:u.orders[u.latest]?.items})
    }
    const reply=await chat('http://127.0.0.1:'+server.address().port,token,states.get(token),b.message,emit)
    for(const word of reply.match(/\S+\s*/g)??[]){emit({text:word});if(process.env.DB!==':memory:')await new Promise(r=>setTimeout(r,18))}
   }catch(e){emit({text:e.message})}finally{busy.delete(uid);res.end()}
   return
  }
  if(path.startsWith('/api/'))return send(execute(uid,path.slice(5),b))
  if(path!=='/mcp')return send({},404)
  const {id,method,params}=b
  if(id===undefined){res.writeHead(202);return res.end()}
  const reply=result=>send({jsonrpc:'2.0',id,result})
  if(method==='initialize')return reply({protocolVersion:['2025-03-26','2025-06-18','2025-11-25'].includes(params.protocolVersion)?params.protocolVersion:'2025-06-18',capabilities:{tools:{}},serverInfo:{name:'Twiggy',version:'1.0.0'}})
  if(method==='ping')return reply({})
  if(method==='tools/list')return reply({tools})
  if(method==='tools/call'){
   let v
   try{v=execute(uid,params.name,params.arguments)}catch(e){v={error:e.message}}
   return reply({content:[{type:'text',text:JSON.stringify(v)}],...(v.error?{isError:true}:{structuredContent:v})})
  }
  send({jsonrpc:'2.0',id,error:{code:-32601,message:'Unknown method'}})
 }catch(e){send({error:e.message.includes('UNIQUE')?'Account exists':e.message},400)}
})
server.listen(Number(process.env.PORT??3000),process.env.HOST??'127.0.0.1',()=>console.log('Twiggy listening',server.address().port))

