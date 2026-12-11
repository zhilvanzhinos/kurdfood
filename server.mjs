import http from 'node:http'
import {DatabaseSync} from 'node:sqlite'
import {randomUUID,timingSafeEqual} from 'node:crypto'
import {readFileSync} from 'node:fs'
const key=process.env.ADMIN_KEY
if(!key||key.length<24) throw Error('Set ADMIN_KEY (24+ characters)')
const db=new DatabaseSync(process.env.DB_PATH||'food.db')
db.exec(`PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS records(kind TEXT,id TEXT,data TEXT,PRIMARY KEY(kind,id));
CREATE TABLE IF NOT EXISTS history(seq INTEGER PRIMARY KEY, at TEXT DEFAULT CURRENT_TIMESTAMP, actor TEXT,kind TEXT,id TEXT,previous TEXT,current TEXT);
CREATE TRIGGER IF NOT EXISTS immutable BEFORE UPDATE ON history BEGIN SELECT RAISE(ABORT,'immutable'); END;
CREATE TRIGGER IF NOT EXISTS permanent BEFORE DELETE ON history BEGIN SELECT RAISE(ABORT,'immutable'); END;`)
const list=k=>db.prepare('SELECT data FROM records WHERE kind=? ORDER BY rowid DESC').all(k).map(r=>JSON.parse(r.data))
const get=(k,id)=>JSON.parse(db.prepare('SELECT data FROM records WHERE kind=? AND id=?').get(k,id)?.data||'null')
function save(kind,obj,actor){
 const old=get(kind,obj.id),data=JSON.stringify(obj)
 if(JSON.stringify(old)===data)return
 db.exec('BEGIN IMMEDIATE')
 try{
 db.prepare('INSERT OR REPLACE INTO records VALUES (?,?,?)').run(kind,obj.id,data)
 db.prepare('INSERT INTO history(actor,kind,id,previous,current) VALUES(?,?,?,?,?)').run(actor,kind,obj.id,JSON.stringify(old),data)
 db.exec('COMMIT')
 }catch(e){db.exec('ROLLBACK');throw e}
}
const version='0.1.0'
save('release',{id:version,notes:'سفارش نقدی، مدیریت منو و قرارداد، ثبت تغییرات'},'system')
function check(ok){if(!ok)throw Error('invalid')}
function str(v,max=100){check(typeof v==='string'&&v.trim()&&v.length<=max);return v.trim()}
function amount(n,max=1e9){check(Number.isSafeInteger(n)&&n>=0&&n<=max);return n}
function api(path,b){
 if(path==='/menu')return list('shop').filter(s=>s.open).map(({id,name,items,delivery})=>({id,name,items,delivery}))
 if(path==='/track'){const o=get('order',str(b.id));check(o);return {status:o.status,total:o.total}}
 if(path==='/buy'){
 const s=get('shop',str(b.shop));check(s?.open&&Array.isArray(b.qty)&&b.qty.length===s.items.length)
 const items=s.items.map((x,i)=>({...x,qty:amount(b.qty[i],30)})).filter(x=>x.qty)
 const subtotal=items.reduce((a,x)=>a+x.price*x.qty,0)
 check(subtotal>0&&subtotal+s.delivery===b.total&&/^09[0-9]{9}$/.test(b.phone)&&typeof b.phone==='string')
 const id=randomUUID(),at=new Date().toISOString()
 const commission=s.mode==='percent'&&at>=s.freeUntil?Math.round(subtotal*s.rate/100):0
 save('order',{id,at,shop:s.name,shopId:s.id,items,subtotal,total:b.total,commission,address:str(b.address,400),phone:b.phone,status:'جدید'},'customer:'+id)
 return {id}
 }
 const a=Buffer.from(String(b.key||'')),k=Buffer.from(key)
 if(a.length!==k.length||!timingSafeEqual(a,k))return null
 if(path==='/admin')return {shops:list('shop'),orders:list('order'),version,releases:list('release')}
 if(path==='/history')return db.prepare('SELECT * FROM history WHERE seq<? ORDER BY seq DESC LIMIT 50').all(b.before||Number.MAX_SAFE_INTEGER)
 if(path==='/shop'){
 const old=b.id?get('shop',str(b.id)):null
 check(!b.id||old);check(['fixed','percent'].includes(b.mode)&&Array.isArray(b.items)&&b.items.length&&b.items.length<=100)
 const d=new Date(),day=d.getUTCDate()
 d.setUTCMonth(d.getUTCMonth()+1,1)
 d.setUTCDate(Math.min(day,new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate()))
 save('shop',{id:old?.id||randomUUID(),name:str(b.name),open:b.open===true,delivery:amount(b.delivery),mode:b.mode,rate:amount(b.rate,100),fee:amount(b.fee),freeUntil:old?.freeUntil||d.toISOString(),items:b.items.map(x=>({name:str(x.name),price:amount(x.price)||str(null)}))},'admin')
 return true
 }
 if(path==='/status'){
 const o=get('order',str(b.id));check(o&&({'جدید':['تأیید','لغو'],'تأیید':['ارسال','لغو'],'ارسال':['تحویل','لغو']})[o.status]?.includes(b.status))
 save('order',{...o,status:b.status},'admin');return true
 }
 check(false)
}
const html=readFileSync('index.html')
http.createServer(async(req,res)=>{
 res.setHeader('Cache-Control','no-store')
 res.setHeader('X-Content-Type-Options','nosniff')
 res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-ancestors 'none'")
 if(req.method==='GET'&&req.url==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');return res.end(html)}
 res.setHeader('Content-Type','application/json')
 try{
 check(req.method==='POST'&&req.headers['content-type']==='application/json')
 let raw='';req.setEncoding('utf8')
 for await(const part of req){raw+=part;check(raw.length<64000)}
 const result=api(req.url,JSON.parse(raw))
 if(result===null)res.statusCode=403
 res.end(JSON.stringify(result))
 }catch(e){res.statusCode=e.message==='invalid'||e instanceof SyntaxError?400:500;res.end('null')}
}).listen(3000)


