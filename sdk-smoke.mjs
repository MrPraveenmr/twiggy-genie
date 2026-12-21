import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import assert from 'node:assert/strict'
const base=process.env.BASE_URL||'http://127.0.0.1:3000'
const {token}=await (await fetch(base+'/api/eval/token',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({diet:'veg',allergens:[],city:'Hyderabad',budget:500})})).json()
const client=new Client({name:'twiggy-smoke',version:'1.0.0'})
await client.connect(new StreamableHTTPClientTransport(new URL(base+'/mcp'),{requestInit:{headers:{Authorization:'Bearer '+token}}}))
try{
 assert.equal((await client.listTools()).tools.length,8)
 const result=await client.callTool({name:'view_cart',arguments:{}})
 assert.equal(result.structuredContent.total,0)
 console.log('SDK connected and validated the empty cart')
}finally{await client.close()}

