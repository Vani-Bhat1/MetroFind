const ACCOUNTS = {
 security:{role:"security",line:"Purple",station:"MG Road",password:"Metro123"},
 "security.green":{role:"security",line:"Green",station:"Majestic",password:"Metro123"},
 "security.mahalakshmi":{role:"security",line:"Green",station:"Mahalakshmi",password:"Metro123"},
 admin:{role:"admin",password:"Admin123"},
};
const CATEGORIES=["Bag","Electronics","Wallet","Umbrella","Bottle","Other"];
const SEED=[
 ["Black backpack","Black laptop bag with a red keychain and two zip compartments.","Bag","Purple","MG Road"],
 ["Wireless earbuds","White wireless earphones inside a small charging case.","Electronics","Green","Majestic"],
 ["Navy umbrella","Dark blue folding umbrella with a curved black handle.","Umbrella","Purple","Cubbon Park"],
 ["Brown leather wallet","Brown bifold wallet with a stitched edge.","Wallet","Green","Jayanagar"],
 ["Steel water bottle","Silver insulated bottle with a black screw cap.","Bottle","Yellow","BTM Layout"],
 ["Grey laptop sleeve","Grey padded laptop case with a front pocket.","Bag","Purple","Whitefield"]
];
const stamp=()=>new Date().toISOString();
const uid=()=>crypto.randomUUID();
const decode=value=>value?JSON.parse(value):null;
const sql=(db,query,...args)=>db.prepare(query).bind(...args);
const first=async(db,query,...args)=>sql(db,query,...args).first();
const all=async(db,query,...args)=>(await sql(db,query,...args).all()).results;
const json=(value,status=200)=>Response.json(value,{status,headers:{"Cache-Control":"no-store"}});
function required(obj,key,max=500){const v=String(obj[key]??"").trim();if(!v||v.length>max)throw Error("Enter a valid "+key+".");return v}
function allowed(staff,item){return !!staff&&(staff.role==="admin"||(staff.line===item.line&&staff.station===item.station))}
function vectorValid(v,n){return Array.isArray(v)&&v.length===n&&v.every(x=>typeof x==="number"&&Number.isFinite(x))}
function cosine(a,b){if(!a||!b||a.length!==b.length)return 0;let dot=0,aa=0,bb=0;for(let i=0;i<a.length;i++){dot+=a[i]*b[i];aa+=a[i]**2;bb+=b[i]**2}return aa&&bb?dot/Math.sqrt(aa*bb):0}
function words(text){const aliases={backpack:"bag",rucksack:"bag",earphones:"earbuds",earphone:"earbuds",smartphone:"phone",mobile:"phone",purse:"wallet",navy:"blue",grey:"gray",flask:"bottle",keyring:"keychain"};return new Set((String(text).toLowerCase().match(/[a-z0-9]+/g)||[]).filter(w=>!["a","an","the","my","with","and","in","of","i","lost","looking","for","on","at","is"].includes(w)).map(w=>aliases[w]||w))}
function lexical(query,item){const q=words(query),t=words(item.title+" "+item.description+" "+item.category);return q.size?[...q].filter(w=>t.has(w)).length/q.size:0}
function basicScore(query,visual,item){return Math.max(lexical(query,item),cosine(visual,decode(item.visual)))}
function contentScore(data,item){
 const query=data.query||"",base=basicScore(query,data.visual,item);
 const embedding=decode(item.embedding);
 if(!vectorValid(data.queryVector,512)||!embedding||data.queryModel!=="openai/clip-vit-base-patch32")return base;
 if(data.photo)return embedding.image?Math.max(0,cosine(data.queryVector,embedding.image)):base;
 const textScore=cosine(data.queryVector,embedding.text),imageScore=cosine(data.queryVector,embedding.image);
 const clip=Math.max(textScore,Math.min(1,imageScore*1.45));
 return Math.max(clip,base,clip*.65+base*.35);
}
function filtered(item,f){return ["line","station","category","status"].every(k=>!f[k]||item[k]===f[k])&&(!f.since||item.found>=f.since)}
function publicItem(item){const {id,title,description,category,line,station,found,status,source}=item;return {id,title,description,category,line,station,found,status,photo:item.photo?"/api/photo/"+encodeURIComponent(id):null,source:decode(source)}}
async function digest(value){const out=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value));return [...new Uint8Array(out)].map(b=>b.toString(16).padStart(2,"0")).join("")}
function guest(request){const id=request.headers.get("X-Metro-Client")||"";if(!/^[a-f0-9-]{36}$/i.test(id))throw Error("Browser session not available. Refresh the page.");return id}
function token(request){return (request.headers.get("Authorization")||"").replace(/^Bearer /,"")}
async function staffFor(db,request){const value=token(request);if(!value)return null;const row=await first(db,"SELECT username FROM staff_sessions WHERE token_hash=? AND expires>?",await digest(value),Date.now());if(!row||!ACCOUNTS[row.username])return null;const {password,...profile}=ACCOUNTS[row.username];return {...profile,username:row.username}}
async function seed(db){
 if(await first(db,"SELECT value FROM settings WHERE key='seeded-v2'"))return;
 const date=stamp().slice(0,10),created=stamp();
 const statements=SEED.map(([title,description,category,line,station],i)=>sql(db,"INSERT OR IGNORE INTO items(id,title,description,category,line,station,found,status,created) VALUES(?,?,?,?,?,?,?,'Waiting',?)","MF-"+(101+i),title,description,category,line,station,date,created));
 for(const item of DATASET_DEMO)statements.push(sql(db,"INSERT OR IGNORE INTO items(id,title,description,category,line,station,found,photo,visual,embedding,source,status,created) VALUES(?,?,?,?,?,?,?,?,?,?,?,'Waiting',?)",item.id,item.title,item.description,item.category,item.line,item.station,date,item.photo,JSON.stringify(item.visual),JSON.stringify(item.embedding),JSON.stringify(item.source),created));
 statements.push(sql(db,"INSERT OR IGNORE INTO settings(key,value) VALUES('seeded-v2','yes')"));
 await db.batch(statements);
}
async function search(db,data){
 const plan=journeyPlan(data.journey),hasQuery=!!(data.query||data.photo||data.visual);
 const items=await all(db,"SELECT * FROM items ORDER BY created DESC LIMIT 120");
 return items.filter(item=>filtered(item,data.filters||{})).flatMap(item=>{
  const similarity=hasQuery?contentScore(data,item):null;
  if(hasQuery&&similarity<=0)return [];
  const evidence=plan?journeyMatch(item,plan,similarity||0,hasQuery):null;
  if(plan&&!evidence)return [];
  return [{...publicItem(item),score:evidence?evidence.score:similarity,...(evidence?{journey_match:evidence}:{})}];
 }).sort((a,b)=>(b.score||0)-(a.score||0)).slice(0,100);
}
async function addItem(db,data,staff,owner){
 const title=required(data,"title",100),description=required(data,"description",500),category=required(data,"category",60),line=required(data,"line",30),station=required(data,"station",60),found=required(data,"found",10);
 if(!CATEGORIES.includes(category)||!STATIONS[line]?.includes(station)||!/^\d{4}-\d{2}-\d{2}$/.test(found)||Number.isNaN(Date.parse(found))||found>stamp().slice(0,10))throw Error("Choose a valid category, station and date.");
 if(!allowed(staff,{line,station}))return json({error:"Staff access required for this station."},403);
 if((await first(db,"SELECT COUNT(*) AS count FROM items")).count>=120||(await first(db,"SELECT COUNT(*) AS count FROM items WHERE creator=?",owner)).count>=10)throw Error("This public demo has reached its record limit.");
 const photo=data.photo||null;
 if(photo&&(typeof photo!=="string"||!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(photo)||photo.length>320000))throw Error("Choose a smaller JPEG image.");
 if(data.visual&&!vectorValid(data.visual,64))throw Error("Invalid image features.");
 const validEmbedding=data.embedding?.model==="ViT-B-32-quickgelu:openai"&&vectorValid(data.embedding.text,512)&&(!data.embedding.image||vectorValid(data.embedding.image,512))?data.embedding:null;
 if(photo&&await first(db,"SELECT id FROM items WHERE photo=? AND status='Waiting'",photo))throw Error("This photograph is already registered.");
 const item={id:"MF-"+uid().slice(0,8).toUpperCase(),title,description,category,line,station,found,photo,visual:data.visual?JSON.stringify(data.visual):null,embedding:validEmbedding?JSON.stringify(validEmbedding):null,status:"Waiting",source:null,created:stamp(),creator:owner};
 await sql(db,"INSERT INTO items(id,title,description,category,line,station,found,photo,visual,embedding,status,created,creator) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",item.id,title,description,category,line,station,found,photo,item.visual,item.embedding,item.status,item.created,owner).run();
 const watches=await all(db,"SELECT * FROM watches WHERE active=1 LIMIT 500");
 const alerts=[];
 for(const watch of watches){
  if(!filtered(item,watch))continue;
  let score=lexical(watch.query,item);
  if(score<.45)continue;
  if(watch.journey){const evidence=journeyMatch(item,journeyPlan(decode(watch.journey)),score,true);if(!evidence||evidence.location==="Outside your route")continue;score=evidence.score}
  alerts.push(sql(db,"INSERT OR IGNORE INTO alerts(id,owner,watch_id,item_id,title,station,query,score,created) VALUES(?,?,?,?,?,?,?,?,?)",uid(),watch.owner,watch.id,item.id,title,station,watch.query,score,stamp()));
 }
 if(alerts.length)await db.batch(alerts.slice(0,100));
 return json(publicItem(item));
}
async function handle(request,env){
 const url=new URL(request.url),path=url.pathname,db=env.DB;
 if(path==="/"||path==="/styles.css"||path==="/app.js"){
  const file=path==="/"?"index.html":path.slice(1);
  return new Response(ASSETS[file],{headers:{"Content-Type":file.endsWith(".html")?"text/html; charset=utf-8":file.endsWith(".css")?"text/css; charset=utf-8":"text/javascript; charset=utf-8"}});
 }
 if(path==="/api/health")return json({ready:!!db,engine:"Browser CLIP (optional) + shared D1",status:"public portfolio demo"});
 if(!path.startsWith("/api/"))return json({error:"Not found"},404);
 if(!db)return json({error:"Shared database is unavailable."},503);
 await seed(db);
 if(path.startsWith("/api/photo/")&&request.method==="GET"){
  const row=await first(db,"SELECT photo FROM items WHERE id=?",decodeURIComponent(path.split("/").pop()));
  if(!row?.photo)return new Response("Not found",{status:404});
  return new Response(Uint8Array.from(atob(row.photo.split(",")[1]),c=>c.charCodeAt(0)),{headers:{"Content-Type":"image/jpeg","Cache-Control":"public,max-age=3600"}});
 }
 const owner=guest(request),staff=await staffFor(db,request);
 if(path==="/api/state"&&request.method==="GET"){
  const rows=await all(db,"SELECT * FROM items ORDER BY created DESC LIMIT 120"),items=rows.map(publicItem),staffItems=rows.filter(i=>allowed(staff,i)).map(publicItem),staffIds=new Set(staffItems.map(i=>i.id));
  const claims=staff?(await all(db,"SELECT c.*,i.title FROM claims c JOIN items i ON c.item_id=i.id ORDER BY c.created DESC LIMIT 500")).filter(c=>staffIds.has(c.item_id)):[];
  const watches=(await all(db,"SELECT * FROM watches WHERE owner=? AND active=1 ORDER BY created DESC",owner)).map(w=>({...w,journey:decode(w.journey)}));
  const alerts=await all(db,"SELECT * FROM alerts WHERE owner=? ORDER BY created DESC",owner);
  return json({engine:"Shared D1 · optional browser CLIP",stations:STATIONS,categories:CATEGORIES,items,staff,staffItems,claims,watches,alerts});
 }
 if(request.method!=="POST")return json({error:"Not found"},404);
 if(Number(request.headers.get("Content-Length")||0)>500000)return json({error:"Request too large."},413);
 const raw=await request.text();if(raw.length>500000)return json({error:"Request too large."},413);
 const data=JSON.parse(raw||"{}");
 if(path==="/api/journey")return json(journeyPlan(data));
 if(path==="/api/search")return json(await search(db,data));
 if(path==="/api/login"){
  const username=String(data.username||"").trim().toLowerCase().replace(/\s*\.\s*/g,"."),account=ACCOUNTS[username];
  if(!account||account.password!==data.password)return json({error:"Invalid staff ID or password."},401);
  const value=uid()+uid(),hash=await digest(value);await db.batch([sql(db,"DELETE FROM staff_sessions WHERE expires<=?",Date.now()),sql(db,"INSERT INTO staff_sessions(token_hash,username,expires) VALUES(?,?,?)",hash,username,Date.now()+8*3600000)]);
  const {password,...profile}=account;return json({token:value,staff:{...profile,username}});
 }
 if(path==="/api/logout"){if(token(request))await sql(db,"DELETE FROM staff_sessions WHERE token_hash=?",await digest(token(request))).run();return json({ok:true})}
 if(path==="/api/items")return addItem(db,data,staff,owner);
 if(path==="/api/watches"){
  const query=required(data,"query",250),line=data.line||"",category=data.category||"";
  if(line&&!STATIONS[line]||category&&!CATEGORIES.includes(category))throw Error("Invalid watch filters.");
  if((await first(db,"SELECT COUNT(*) AS count FROM watches WHERE owner=? AND active=1",owner)).count>=10)throw Error("A maximum of ten demo watches is allowed.");
  const journey=data.journey?journeyPlan(data.journey):null;
  await sql(db,"INSERT INTO watches(id,owner,query,line,category,journey,created) VALUES(?,?,?,?,?,?,?)",uid(),owner,query,line,category,journey?JSON.stringify({origin:journey.origin,destination:journey.destination,lost_date:journey.lost_date}):null,stamp()).run();
  return json({ok:true});
 }
 if(path==="/api/watches/remove"){await sql(db,"UPDATE watches SET active=0 WHERE id=? AND owner=?",String(data.id),owner).run();return json({ok:true})}
 if(path==="/api/alerts/read"){await sql(db,"UPDATE alerts SET seen=1 WHERE owner=?",owner).run();return json({ok:true})}
 if(path==="/api/claims"){
  if((await first(db,"SELECT COUNT(*) AS count FROM claims WHERE owner=?",owner)).count>=10)throw Error("A maximum of ten demo claims is allowed.");
  const item=await first(db,"SELECT id FROM items WHERE id=? AND status='Waiting'",String(data.item_id));if(!item)throw Error("Item unavailable.");
  await sql(db,"INSERT INTO claims(id,owner,item_id,name,contact,proof,created) VALUES(?,?,?,?,?,?,?)",uid(),owner,item.id,required(data,"name",100),required(data,"contact",150),required(data,"proof",500),stamp()).run();return json({ok:true});
 }
 if(path==="/api/claims/review"){
  const claim=await first(db,"SELECT c.*,i.line,i.station FROM claims c JOIN items i ON i.id=c.item_id WHERE c.id=? AND c.status='Pending'",String(data.id));
  if(!claim||!allowed(staff,claim))return json({error:"Staff access required."},403);
  if(!["Approved","Rejected"].includes(data.decision))throw Error("Invalid decision.");
  if(data.decision==="Approved"){
   const update=await db.batch([
    sql(db,"UPDATE items SET status='Claimed' WHERE id=? AND status='Waiting' AND EXISTS(SELECT 1 FROM claims WHERE id=? AND status='Pending')",claim.item_id,claim.id),
    sql(db,"UPDATE claims SET status='Approved' WHERE id=? AND status='Pending' AND changes()=1",claim.id),
    sql(db,"UPDATE claims SET status='Rejected' WHERE item_id=? AND id!=? AND status='Pending' AND EXISTS(SELECT 1 FROM claims WHERE id=? AND status='Approved')",claim.item_id,claim.id,claim.id)
   ]);
   if(!update[0].meta.changes)throw Error("Item is already claimed.");
  }else await sql(db,"UPDATE claims SET status='Rejected' WHERE id=? AND status='Pending'",claim.id).run();
  return json({ok:true});
 }
 return json({error:"Not found"},404);
}
export default {async fetch(request,env){
 try{return await handle(request,env)}
 catch(error){return json({error:error.message||"Request failed."},400)}
}};
