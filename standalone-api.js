let staffToken=sessionStorage.getItem("metrofind-staff-token")||"";
const CATEGORIES=["Bag","Electronics","Wallet","Umbrella","Bottle","Other"];
const key="metrofind-offline-v1";
const uid=()=>crypto.randomUUID?crypto.randomUUID():Date.now().toString(36)+Math.random().toString(36).slice(2);
const stamp=()=>new Date().toISOString();
function seed(){
 const samples=[
 ["Black backpack","Black laptop bag with a red keychain and two zip compartments.","Bag","Purple","MG Road"],
 ["Wireless earbuds","White wireless earphones inside a small charging case.","Electronics","Green","Majestic"],
 ["Navy umbrella","Dark blue folding umbrella with a curved black handle.","Umbrella","Purple","Cubbon Park"],
 ["Brown leather wallet","Brown bifold wallet with a stitched edge.","Wallet","Green","Jayanagar"],
 ["Steel water bottle","Silver insulated bottle with a black screw cap.","Bottle","Yellow","BTM Layout"],
 ["Grey laptop sleeve","Grey padded laptop case with a front pocket.","Bag","Purple","Whitefield"]];
 return {engine:"Standalone offline demo",stations:STATIONS,categories:CATEGORIES,items:samples.map(([title,description,category,line,station],i)=>({id:"MF-"+(101+i),title,description,category,line,station,found:stamp().slice(0,10),status:"Waiting"})),watches:[],alerts:[],claims:[]};
}
function load(){
 let value;
 try{value=JSON.parse(localStorage.getItem(key))||seed()}catch{value=seed()}
 const existing=new Set(value.items.map(i=>i.id));
 for(const record of (typeof DATASET_DEMO==="undefined"?[]:DATASET_DEMO)){
  if(existing.has(record.id))continue;
  const {embedding,...item}=record;
  value.items.push({...item,found:stamp().slice(0,10),status:"Waiting"});
 }
 return {...value,stations:STATIONS,categories:CATEGORIES};
}
function save(value){localStorage.setItem(key,JSON.stringify(value))}
function words(text){const aliases={backpack:"bag",rucksack:"bag",earphones:"earbuds",earphone:"earbuds",mobile:"phone",purse:"wallet",navy:"blue",grey:"gray",flask:"bottle",keyring:"keychain"};return new Set((String(text).toLowerCase().match(/[a-z0-9]+/g)||[]).filter(w=>!["a","an","the","my","with","and","in","of","i","lost","looking","for","on","at","is"].includes(w)).map(w=>aliases[w]||w))}
function match(query,visual,item){const q=words(query),t=words(item.title+" "+item.description+" "+item.category);let a=q.size?[...q].filter(w=>t.has(w)).length/q.size:0;let b=0;if(visual&&item.visual){const dot=visual.reduce((s,v,i)=>s+v*item.visual[i],0),norm=Math.sqrt(visual.reduce((s,v)=>s+v*v,0)*item.visual.reduce((s,v)=>s+v*v,0));b=norm?dot/norm:0}return Math.max(a,b)}
function filtered(item,f){return ["line","station","category","status"].every(k=>!f[k]||item[k]===f[k])&&(!f.since||item.found>=f.since)}
const accounts={
 security:{role:"security",line:"Purple",station:"MG Road",password:"Metro123"},
 "security.green":{role:"security",line:"Green",station:"Majestic",password:"Metro123"},
 "security.mahalakshmi":{role:"security",line:"Green",station:"Mahalakshmi",password:"Metro123"},
 admin:{role:"admin",password:"Admin123"}
};
function localStaff(){try{return JSON.parse(sessionStorage.getItem("metrofind-demo-staff")||"null")}catch{return null}}
function allowed(staff,item){return !!staff&&(staff.role==="admin"||(staff.line===item.line&&staff.station===item.station))}
const api=async(path,data)=>{
 const db=load();
 const staff=localStaff();
 if(path==="login"){
  const username=String(data.username).trim().toLowerCase().replace(/\s*\.\s*/g,"."),account=accounts[username];
  if(!account||account.password!==data.password)throw Error("Invalid staff ID or password.");
  const {password,...profile}=account;profile.username=username;
  sessionStorage.setItem("metrofind-demo-staff",JSON.stringify(profile));
  return {token:uid(),staff:profile};
 }
 if(path==="logout"){sessionStorage.removeItem("metrofind-demo-staff");return {ok:true}}
 if(path==="state"){const staffItems=db.items.filter(i=>allowed(staff,i));return {...db,staff,staffItems,claims:db.claims.filter(c=>staffItems.some(i=>i.id===c.item_id))}}
 if(path==="journey")return journeyPlan(data);
 if(path==="search"){
  const q=data.query||"",visual=data.visual,plan=journeyPlan(data.journey),hasQuery=!!(q||visual);
  return db.items.filter(i=>filtered(i,data.filters||{})).flatMap(i=>{
   const similarity=hasQuery?match(q,visual,i):null;
   if(plan){
    const evidence=journeyMatch(i,plan,similarity||0,hasQuery);
    return evidence?[{...i,score:evidence.score,journey_match:evidence}]:[];
   }
   return similarity===null||similarity>0?[{...i,score:similarity}]:[];
  }).sort((a,b)=>(b.score||0)-(a.score||0));
 }
 if(path==="items"){
  if(!staff)throw Error("Staff login required.");
  if(!allowed(staff,data))throw Error("You can only register items at your assigned station.");
  if(!STATIONS[data.line]?.includes(data.station)||!CATEGORIES.includes(data.category))throw Error("Choose a valid station and category.");
  if(data.found>stamp().slice(0,10))throw Error("Found date cannot be in the future.");
  if(data.photo&&db.items.some(i=>i.photo===data.photo&&i.status==="Waiting"))throw Error("This photo is already registered.");
  const item={...data,id:"MF-"+uid().slice(0,8).toUpperCase(),status:"Waiting",created:stamp()};
  db.items.unshift(item);
  for(const watch of db.watches){
   let score=match(watch.query,null,item);
   if(watch.journey){
    const evidence=journeyMatch(item,journeyPlan(watch.journey),score,true);
    if(!evidence||evidence.location==="Outside your route"||score<.45)continue;
    score=evidence.score;
   }
   if(filtered(item,watch)&&score>=.45)db.alerts.unshift({id:uid(),item_id:item.id,title:item.title,station:item.station,query:watch.query,score,seen:0,created:stamp()})}
  save(db);return item;
 }
 if(path==="watches"){if(data.journey)journeyPlan(data.journey);db.watches.unshift({...data,id:uid(),created:stamp()})}
 else if(path==="watches/remove")db.watches=db.watches.filter(w=>w.id!==data.id);
 else if(path==="alerts/read")db.alerts.forEach(a=>a.seen=1);
 else if(path==="claims"){const item=db.items.find(i=>i.id===data.item_id&&i.status==="Waiting");if(!item)throw Error("Item no longer available.");db.claims.unshift({...data,id:uid(),title:item.title,status:"Pending",created:stamp()})}
 else if(path==="claims/review"){const claim=db.claims.find(c=>c.id===data.id&&c.status==="Pending");if(!claim)throw Error("Claim is no longer pending.");if(!allowed(staff,db.items.find(i=>i.id===claim.item_id)||{}))throw Error("You do not have access to this claim.");if(data.decision==="Approved"){const item=db.items.find(i=>i.id===claim.item_id&&i.status==="Waiting");if(!item)throw Error("Item already claimed.");item.status="Claimed";db.claims.filter(c=>c.item_id===item.id&&c.id!==claim.id&&c.status==="Pending").forEach(c=>c.status="Rejected")}claim.status=data.decision}
 else throw Error("Unsupported action.");
 save(db);return {ok:true};
};
