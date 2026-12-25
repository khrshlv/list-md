// One Node process owns the SQLite file. Only the GitHub Pages editor has browser access.
import {createServer} from 'node:http'
import {readFileSync,mkdirSync,chownSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {exchange} from './sync.mjs'

const read = path => readFileSync(new URL(path,import.meta.url))
const host = process.env.HOST || '127.0.0.1'
const port = Number(process.env.PORT ?? 3000)
const folder = resolve(process.env.DATA_DIR || 'data')
if(process.env.LIST_REQUIRE_VOLUME==='1' || process.env.RAILWAY_PROJECT_ID){
  if(process.env.RAILWAY_VOLUME_MOUNT_PATH!=='/data'||folder!=='/data'){
    throw new Error('Attach a persistent Railway volume at /data, then deploy again. No temporary database was created.')
  }
}
mkdirSync(folder,{recursive:true,mode:0o700})
// A Railway volume may arrive owned by root. Drop privileges before opening the database or listening.
if(process.getuid?.()===0 && process.env.LIST_CONTAINER==='1' && folder==='/data'){
  chownSync(folder,1000,1000)
  process.setgroups([])
  process.setgid(1000)
  process.setuid(1000)
}
const sql = new DatabaseSync(join(folder,'list.sqlite'))
sql.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;')
if(!sql.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='sheets'").get()) {
  sql.exec('BEGIN IMMEDIATE;\n'+read('schema.sql').toString()+'\nCOMMIT;')
}
sql.exec('DELETE FROM peers')
setInterval(()=>sql.prepare('DELETE FROM peers WHERE seen<?').run(Date.now()-60000),60000).unref()

// Keep writes and version checks in the same transaction.
const queries=new Map()
const db={
 prepare(q){
   if(!queries.has(q))queries.set(q,sql.prepare(q))
   const statement=queries.get(q)
   return {bind(...values){
     return {run:()=>q.startsWith('SELECT')
       ? {results:statement.all(...values)}
       : {meta:statement.run(...values)}}
   }}
 },
 batch(jobs){
   sql.exec('BEGIN IMMEDIATE')
   try{const rows=jobs.map(j=>j.run());sql.exec('COMMIT');return rows}
   catch(e){sql.exec('ROLLBACK');throw e}
 }
}
const origin = new URL(process.env.EDITOR_ORIGIN || 'https://khrshlv.github.io').origin
const maxBody=1450000
const maxCreates=Number(process.env.CREATES_PER_MINUTE||20)
let windowStart=Date.now(),created=0
const server=createServer({requestTimeout:30000,headersTimeout:12000},async(req,res)=>{
 res.setHeader('X-Content-Type-Options','nosniff')
 res.setHeader('Referrer-Policy','no-referrer')
 res.setHeader('X-Frame-Options','DENY')
 res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src data: 'self'; connect-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'")
 res.setHeader('Cache-Control','no-store')
 const fail=code=>{res.writeHead(code);res.end()}
 try{
   const path=req.url.split('?')[0]
   if(req.method==='GET'||req.method==='HEAD'){
     if(path==='/healthz'){sql.prepare('SELECT 1').get();res.end('ok');return}
     return fail(404)
   }
   if(path!=='/api/sync'||!['POST','OPTIONS'].includes(req.method))return fail(404)
   res.setHeader('Vary','Origin')
   if(req.headers.origin!==origin)return fail(403)
   res.setHeader('Access-Control-Allow-Origin',origin)
   if(req.method==='OPTIONS'){
     if(req.headers['access-control-request-method']!=='POST')return fail(403)
     res.setHeader('Access-Control-Allow-Methods','POST')
     res.setHeader('Access-Control-Allow-Headers','Content-Type, Cache-Control, Pragma')
     res.setHeader('Access-Control-Max-Age','86400')
     res.writeHead(204)
     res.end()
     return
   }
   if(Number(req.headers['content-length'])>maxBody)return fail(413)
   if(req.headers['content-type']?.split(';')[0]!=='application/json')return fail(415)
   const chunks=[];let n=0
   for await (const chunk of req){
     n+=chunk.length
     if(n>maxBody)return fail(413)
     chunks.push(chunk)
   }
   let data
   try{data=JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{return fail(400)}
   if(data?.action==='create'){
     if(Date.now()-windowStart>=60000){windowStart=Date.now();created=0}
     if(++created>maxCreates)return fail(429)
   }
   const result=await exchange({headers:new Headers(req.headers),json:async()=>data},db)
   res.writeHead(result.status,Object.fromEntries(result.headers))
   res.end(Buffer.from(await result.arrayBuffer()))
 }catch(e){console.error('Request error',e.code||e.name);if(!res.headersSent)fail(500);else res.end()}
})
server.listen(port,host,()=>console.log('List HTTP http://'+host+':'+server.address().port))
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>{
 server.close(()=>{sql.close();process.exit(0)})
})
