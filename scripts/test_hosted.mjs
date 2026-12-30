import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import worker from "../hosted/worker/index.js";

const database=new DatabaseSync(":memory:");
database.exec(fs.readFileSync(new URL("../cloud/drizzle/0000_schema.sql",import.meta.url),"utf8"));
const db={
 prepare(query){return {bind(...args){
  return {first:async()=>database.prepare(query).get(...args)??null,
   all:async()=>({results:database.prepare(query).all(...args)}),
   run:async()=>({meta:{changes:Number(database.prepare(query).run(...args).changes)}})};
 }}},
 async batch(statements){
  database.exec("BEGIN");try{const values=[];for(const stmt of statements)values.push(await stmt.run());database.exec("COMMIT");return values}
  catch(error){database.exec("ROLLBACK");throw error}
 }
};
const owner=crypto.randomUUID(),staffClient=crypto.randomUUID(),today=new Date().toISOString().slice(0,10);
async function call(path,data,client=owner,token=""){
 const response=await worker.fetch(new Request("https://test.invalid"+path,{method:data===undefined?"GET":"POST",headers:{"X-Metro-Client":client,"Authorization":"Bearer "+token},...(data===undefined?{}:{body:JSON.stringify(data)})}),{DB:db});
 return {status:response.status,value:await response.json()};
}
const initial=(await call("/api/state")).value;
assert.equal(initial.items.length,12);assert.ok(initial.items.find(i=>i.source&&i.photo));
const route={origin:"MG Road",destination:"Mahalakshmi",lost_date:today};
assert.equal((await call("/api/journey",route)).value.path.length,5);
assert.equal((await call("/api/watches",{query:"red umbrella",journey:route})).status,200);
const login=(await call("/api/login",{username:"security.mahalakshmi",password:"Metro123"},staffClient)).value;
assert.equal(login.staff.station,"Mahalakshmi");
const item={title:"Red umbrella",description:"A demo red folding umbrella",line:"Green",station:"Mahalakshmi",category:"Umbrella",found:today};
assert.equal((await call("/api/items",item,staffClient)).status,403);
assert.equal((await call("/api/items",{...item,station:"Majestic"},staffClient,login.token)).status,403);
const registered=await call("/api/items",item,staffClient,login.token);
assert.equal(registered.status,200);
const passenger=(await call("/api/search",{query:"red umbrella",journey:route})).value;
assert.equal(passenger[0].id,registered.value.id);
assert.equal((await call("/api/state")).value.alerts.length,1);
assert.equal((await call("/api/state",undefined,staffClient,login.token)).value.alerts.length,0);
assert.equal((await call("/api/claims",{item_id:registered.value.id,name:"Demo claimant",contact:"demo",proof:"red handle"})).status,200);
assert.equal((await call("/api/state")).value.claims.length,0);
const staffState=(await call("/api/state",undefined,staffClient,login.token)).value;
assert.equal(staffState.claims.length,1);
assert.equal((await call("/api/claims/review",{id:staffState.claims[0].id,decision:"Approved"},staffClient,login.token)).status,200);
assert.equal((await call("/api/state")).value.items.find(i=>i.id===registered.value.id).status,"Claimed");
console.log("PASS: durable database schema, seed photos, route search, login, station access, cross-client item registration, personal alerts, claim review.");
