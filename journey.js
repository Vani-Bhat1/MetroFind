const STATIONS={Purple:["Whitefield","Baiyappanahalli","MG Road","Cubbon Park","Majestic","Vijayanagar"],Green:["Nagasandra","Mahalakshmi","Rajajinagar","Majestic","Lalbagh","Jayanagar","RV Road","Silk Institute"],Yellow:["RV Road","Jayadeva Hospital","BTM Layout","Bommasandra"]};

function journeyPlan(journey){
 if(!journey)return null;
 const {origin,destination,lost_date}=journey;
 const neighbors={};
 for(const [line,stations] of Object.entries(STATIONS)){
  for(const station of stations)neighbors[station]??={};
  for(let i=1;i<stations.length;i++){
   neighbors[stations[i-1]][stations[i]]=line;
   neighbors[stations[i]][stations[i-1]]=line;
  }
 }
 if(!neighbors[origin]||!neighbors[destination]||origin===destination)throw Error("Choose two different stations for your journey.");
 if(!/^\d{4}-\d{2}-\d{2}$/.test(lost_date)||Number.isNaN(Date.parse(lost_date))||new Date(lost_date).toISOString().slice(0,10)!==lost_date||lost_date>new Date().toISOString().slice(0,10))throw Error("Choose a valid journey date that is not in the future.");
 const queue=[origin],parent=new Map([[origin,null]]);
 for(let i=0;i<queue.length;i++){
  const station=queue[i];if(station===destination)break;
  for(const next of Object.keys(neighbors[station]))if(!parent.has(next)){parent.set(next,station);queue.push(next)}
 }
 if(!parent.has(destination))throw Error("No connected route is available.");
 const stations=[];for(let station=destination;station!==null;station=parent.get(station))stations.push(station);
 stations.reverse();
 const legs=stations.slice(1).map((station,i)=>neighbors[stations[i]][station]);
 const path=stations.map((station,i)=>({station,line:legs[Math.min(i,legs.length-1)],transfer:i>0&&i<legs.length&&legs[i-1]!==legs[i]}));
 const nearby=[...new Set(stations.flatMap(station=>Object.keys(neighbors[station])).filter(station=>!stations.includes(station)))].sort();
 return {origin,destination,lost_date,path,nearby};
}
function journeyMatch(item,plan,similarity,hasQuery){
 const days=Math.round((Date.parse(item.found)-Date.parse(plan.lost_date))/86400000);
 if(!Number.isFinite(days)||days<0)return null;
 const onRoute=plan.path.some(step=>step.station===item.station),nearby=plan.nearby.includes(item.station);
 const location=onRoute?1:nearby?.55:0;
 if(!location&&(!hasQuery||similarity<.65))return null;
 if(hasQuery&&similarity<=0)return null;
 const timing=days===0?1:days===1?.7:days<=3?.4:.15;
 const score=hasQuery?.65*Math.max(0,Math.min(similarity,1))+.25*location+.1*timing:.8*location+.2*timing;
 return {score:Math.round(score*1000)/1000,similarity:hasQuery?Math.round(similarity*1000)/1000:null,location:onRoute?"On your route":nearby?"Near your route":"Outside your route",timing:days===0?"Found on travel date":"Found "+days+" day"+(days===1?"":"s")+" after travel"};
}
