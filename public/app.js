const $=id=>document.getElementById(id);
const esc=value=>String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const icon={Bag:"🎒",Electronics:"🎧",Wallet:"👛",Umbrella:"☂️",Bottle:"🧴",Other:"📦"};
let state, mode="text", photo=null, currentView="search", results=[], searchSequence=0, journeyActive=false, journeyPreviewSequence=0;
let staffToken=sessionStorage.getItem("metrofind-staff-token")||"";
const api=async(path,data)=>{
  const headers={"Content-Type":"application/json",...(staffToken?{"Authorization":"Bearer "+staffToken}:{})};
  const res=await fetch("/api/"+path,data===undefined?{headers}:{method:"POST",headers,body:JSON.stringify(data)});
  const body=await res.json(); if(!res.ok)throw Error(body.error); return body;
};
function toast(message){$("toast").textContent=message;$("toast").style.display="block";clearTimeout(toast.timer);toast.timer=setTimeout(()=>$("toast").style.display="none",3400)}
function options(values,placeholder){return '<option value="">'+esc(placeholder)+'</option>'+values.map(v=>'<option value="'+esc(v)+'">'+esc(v)+'</option>').join("")}
function stats(items){return [["▧",items.filter(i=>i.status==="Waiting").length,"Items waiting"],["◎",new Set(items.map(i=>i.station)).size,"Reporting stations"],["✓",items.filter(i=>i.status==="Claimed").length,"Reunited items"]].map(([symbol,num,label])=>'<div class="stat"><span class="stat-icon">'+symbol+'</span><div><strong>'+num+'</strong><small>'+label+'</small></div></div>').join("")}
function card(item){return '<article class="card"><div class="item-image">'+(item.photo?'<img src="'+esc(item.photo)+'" alt="'+esc(item.title)+'">':'<span class="item-emoji">'+(icon[item.category]||icon.Other)+'</span>')+'<span class="badge">'+esc(item.status)+'</span>'+(item.score!=null?'<span class="score">'+Math.round(item.score*100)+(item.journey_match?'% journey fit':'% similarity')+'</span>':'')+'</div><div class="card-body"><h3>'+esc(item.title)+'</h3><p>'+esc(item.description)+'</p>'+sourceNotice(item)+journeyEvidence(item)+'<div class="meta"><i class="line-dot '+esc(item.line)+'"></i>'+esc(item.station)+' · '+esc(item.line)+' Line · '+esc(item.found)+'</div><button class="secondary" data-claim="'+esc(item.id)+'">This might be mine →</button></div></article>'}
function sourceNotice(item){
 if(!item.source)return "";
 const url=String(item.source.url||""), safe=/^https?:\/\//i.test(url);
 return '<div class="source-note">Dataset demo · '+(safe?'<a href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">'+esc(item.source.dataset||"Image source")+'</a>':esc(item.source.dataset||"Image source"))+(item.source.author?' · '+esc(item.source.author):'')+'</div>';
}
function journeyEvidence(item){
 const evidence=item.journey_match;if(!evidence)return "";
 const routeClass=evidence.location==="On your route"?"on-route":evidence.location==="Near your route"?"near-route":"off-route";
 return '<div class="match-evidence"><span class="match-label '+routeClass+'">'+esc(evidence.location)+'</span><span>'+esc(evidence.timing)+'</span>'+(evidence.similarity!==null?'<span>'+Math.round(evidence.similarity*100)+'% item similarity</span>':'')+'</div>';
}
function journeyInput(){
 if(!journeyActive)return null;
 return {origin:$("journeyOrigin").value,destination:$("journeyDestination").value,lost_date:$("journeyDate").value};
}
function validJourney(){
 const journey=journeyInput();
 if(journey&&(!journey.origin||!journey.destination||journey.origin===journey.destination||!journey.lost_date))throw Error("Choose your boarding station, destination and travel date.");
 return journey;
}
function setJourney(active){
 journeyActive=active;
 $("journeyPanel").hidden=!active;
 $("journeyToggle").setAttribute("aria-expanded",String(active));
 $("journeyArrow").textContent=active?"−":"＋";
 if(!active){journeyPreviewSequence++;search()}
 else updateJourneyPreview();
}
async function updateJourneyPreview(){
 const request=++journeyPreviewSequence,journey=journeyInput();
 if(!journey||!journey.origin||!journey.destination||!journey.lost_date){$("journeyPreview").textContent="Choose your starting and ending stations to preview your route.";return}
 try{
  const plan=await api("journey",journey);
  if(request!==journeyPreviewSequence)return;
  $("journeyPreview").innerHTML='<div class="route-summary"><strong>Suggested recovery corridor</strong><span>Demo network · '+plan.path.length+' represented stations</span></div><div class="route-steps">'+plan.path.map((step,i)=>'<div class="route-step"><i class="line-dot '+esc(step.line)+'"></i><span>'+esc(step.station)+(step.transfer?'<small>Change to '+esc(step.line)+' Line</small>':i===0?'<small>Board</small>':i===plan.path.length-1?'<small>Exit</small>':'')+'</span></div>').join("")+'</div><p class="route-nearby"><strong>Nearby recovery stations:</strong> '+esc(plan.nearby.join(" · ")||"None in this demo route")+'.</p>';
 }catch(e){if(request===journeyPreviewSequence)$("journeyPreview").textContent=e.message}
}
function empty(message){return '<div class="empty">'+esc(message)+'</div>'}
function filters(){const days=Number($("dateFilter").value);return {line:$("lineFilter").value,station:$("stationFilter").value,category:$("categoryFilter").value,status:"Waiting",since:days?new Date(Date.now()-days*86400000).toISOString().slice(0,10):""}}
async function search(){
  const request=++searchSequence;
  const q=$("query").value.trim(), hasPhoto=mode==="photo"&&photo;
  try{
    const journey=validJourney();
    const found=await api("search",{query:mode==="text"?q:"",...(hasPhoto?photo:{}),filters:filters(),journey});
    if(request!==searchSequence)return;
    results=found;$("resultsTitle").textContent=journey?"Journey matches":(mode==="text"&&q)||hasPhoto?"Search results":"Recently found";
    $("resultsCount").textContent=results.length+" available "+(results.length===1?"item":"items")+(journey?" · Ordered by journey fit":"");
    $("results").innerHTML=results.map(card).join("")||empty("No matching items yet. Save a search to get alerted when one is found.");
  }catch(e){toast(e.message)}
}
function stationOptions(){const line=$("lineFilter").value;const stations=line?state.stations[line]:[...new Set(Object.values(state.stations).flat())];$("stationFilter").innerHTML=options(stations,"All stations")}
async function refresh(){
 state=await api("state");
 $("engine").textContent="Search engine · "+state.engine;
 $("stats").innerHTML=stats(state.items);
 const staffItems=state.staffItems||[];
 $("staffStats").innerHTML=stats(staffItems);
 document.querySelector('[data-view="staff"]').textContent=state.staff?"Station desk":"Staff login";
 $("staffIdentity").textContent=state.staff?(state.staff.role==="admin"?"Administrator · All stations":"Security officer · "+state.staff.station+" · "+state.staff.line+" Line"):"Staff access required.";
 if(currentView==="staff"&&!state.staff)switchView("search");
 $("alertCount").textContent=state.alerts.filter(a=>!a.seen).length||"";
 $("watches").innerHTML=state.watches.map(w=>'<div class="list-row"><div><strong>'+esc(w.query)+'</strong><p>'+esc(w.line||"All lines")+' · '+esc(w.category||"All categories")+(w.journey?' · '+esc(w.journey.origin)+' → '+esc(w.journey.destination)+' · '+esc(w.journey.lost_date):'')+'</p></div><button class="secondary" data-remove="'+esc(w.id)+'">Remove</button></div>').join("")||empty("No saved searches yet.");
 $("alerts").innerHTML=state.alerts.map(a=>'<div class="list-row"><div><strong>'+esc(a.title)+' · '+Math.round(a.score*100)+'% match</strong><p>'+esc(a.station)+' · Watch: '+esc(a.query)+'</p></div><span class="tag">'+(a.seen?"Seen":"New match")+'</span></div>').join("")||empty("Matches will appear here as items are registered.");
 $("claims").innerHTML=state.claims.map(c=>'<div class="list-row"><div><strong>'+esc(c.title)+' · '+esc(c.name)+'</strong><p>'+esc(c.contact)+'</p><p>Ownership proof: '+esc(c.proof)+'</p></div>'+(c.status==="Pending"?'<div class="actions"><button class="primary" data-review="'+esc(c.id)+'" data-decision="Approved">Approve</button><button class="secondary" data-review="'+esc(c.id)+'" data-decision="Rejected">Reject</button></div>':'<span class="tag">'+esc(c.status)+'</span>')+'</div>').join("")||empty("No ownership requests.");
 $("inventory").innerHTML=staffItems.map(i=>'<div class="list-row"><div><strong>'+esc(i.title)+'</strong><p>'+esc(i.id)+' · '+esc(i.station)+' · '+esc(i.found)+'</p></div><span class="tag">'+esc(i.status)+'</span></div>').join("")||empty("No registered items.");
}
function switchView(view){if(view==="staff"&&!state.staff){loginModal();return}currentView=view;for(const v of ["search","watches","staff"]){$(v+"View").hidden=v!==view;document.querySelector('[data-view="'+v+'"]').classList.toggle("active",v===view)}if(view==="watches"){api("alerts/read",{}).then(refresh)}}
function setMode(next){mode=next;$("textTab").classList.toggle("selected",next==="text");$("photoTab").classList.toggle("selected",next==="photo");$("textInput").classList.toggle("hidden",next!=="text");$("photoInput").classList.toggle("hidden",next!=="photo")}
function modal(title,content){$("modalContent").innerHTML='<div class="modal-head"><h2>'+esc(title)+'</h2><button class="close" aria-label="Close">×</button></div>'+content;$("modal").showModal();$("modalContent").querySelector(".close").onclick=()=>$("modal").close()}
function formData(form){return Object.fromEntries(new FormData(form))}
function bindForm(action){const form=$("modalContent").querySelector("form");form.onsubmit=async e=>{e.preventDefault();const button=form.querySelector('[type="submit"]');button.disabled=true;try{await action(formData(form),form);$("modal").close();await refresh();await search()}catch(err){form.querySelector(".error").textContent=err.message}finally{button.disabled=false}}}
function loginModal(){
 modal("Metro staff login",'<p>Sign in with your assigned account to register recovered items and review claims.</p><form class="form"><label>Staff ID<input name="username" required autocomplete="username" placeholder="e.g. security"></label><label>Password<input name="password" type="password" required autocomplete="current-password"></label><div class="demo-accounts"><strong>Click a demo account to sign in instantly</strong><button type="button" class="demo-choice" data-username="security" data-password="Metro123"><span>Security · MG Road</span><small>security</small></button><button type="button" class="demo-choice" data-username="security.green" data-password="Metro123"><span>Security · Majestic</span><small>security.green</small></button><button type="button" class="demo-choice" data-username="security.mahalakshmi" data-password="Metro123"><span>Security · Mahalakshmi</span><small>security.mahalakshmi</small></button><button type="button" class="demo-choice" data-username="admin" data-password="Admin123"><span>Network administrator</span><small>admin</small></button></div><div class="error"></div><button type="submit" class="primary">Sign in</button></form>');
 const form=$("modalContent").querySelector("form");
 form.querySelectorAll(".demo-choice").forEach(button=>button.onclick=()=>{
  form.elements.username.value=button.dataset.username;
  form.elements.password.value=button.dataset.password;
  form.querySelector(".error").textContent="";
  form.querySelectorAll(".demo-choice").forEach(choice=>choice.classList.toggle("chosen",choice===button));
  form.requestSubmit();
 });
 bindForm(async data=>{const session=await api("login",{...data,username:data.username.trim().replace(/\s*\.\s*/g,".")});staffToken=session.token;sessionStorage.setItem("metrofind-staff-token",staffToken);await refresh();switchView("staff");toast("Signed in successfully.")});
}
$("signOut").onclick=async()=>{try{await api("logout",{});staffToken="";sessionStorage.removeItem("metrofind-staff-token");switchView("search");await refresh();toast("Signed out.")}catch(e){toast(e.message)}};
function watchModal(){let journey;try{journey=validJourney()}catch(e){toast(e.message);return}modal("Save a watch",'<p>We’ll alert you here when a new item matches your description.</p><form class="form"><label>Description<input name="query" required maxlength="250" value="'+esc($("query").value)+'"></label><label>Metro line<select name="line">'+options(Object.keys(state.stations),"All lines")+'</select></label><label>Category<select name="category">'+options(state.categories,"All categories")+'</select></label>'+(journey?'<label class="watch-route"><input type="checkbox" name="useJourney" checked> Restrict matches to '+esc(journey.origin)+' → '+esc(journey.destination)+' and nearby stations</label>':'')+'<div class="error"></div><button type="submit" class="primary">Save watch</button></form>');bindForm(async data=>{await api("watches",{...data,journey:data.useJourney?journey:null});toast("Watch saved.")})}
function claimModal(id){const i=results.find(r=>r.id===id);if(!i)return;modal("Claim "+i.title,'<p>Provide a detail only the owner would know. Station staff will review your request.</p><form class="form"><label>Your name<input name="name" required maxlength="100"></label><label>Contact email or phone<input name="contact" required maxlength="150"></label><label>Private ownership detail<textarea name="proof" required maxlength="500" placeholder="A unique mark, contents or an identifying feature"></textarea></label><div class="error"></div><button type="submit" class="primary">Submit ownership request</button></form>');bindForm(async data=>{await api("claims",{...data,item_id:id});toast("Claim submitted for review.")})}
async function encodePhoto(file){
 const image=await createImageBitmap(file),canvas=document.createElement("canvas"),size=Math.min(1,640/Math.max(image.width,image.height));canvas.width=Math.max(1,Math.round(image.width*size));canvas.height=Math.max(1,Math.round(image.height*size));let ctx=canvas.getContext("2d");ctx.drawImage(image,0,0,canvas.width,canvas.height);const photo=canvas.toDataURL("image/jpeg",.78);image.close();const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data,visual=Array(64).fill(0);for(let i=0;i<pixels.length;i+=4){const bin=(pixels[i]>>6)*16+(pixels[i+1]>>6)*4+(pixels[i+2]>>6);visual[bin]++}return {photo,visual:visual.map(v=>v/(pixels.length/4))};
}
function itemModal(){if(!state.staff){loginModal();return}modal("Register a found item",'<p>Record the item and station. Avoid including personal documents or faces in photos.</p><form class="form"><label>Item name<input name="title" required maxlength="100"></label><label>Description<textarea name="description" required maxlength="500"></textarea></label><div class="form-grid"><label>Category<select name="category" required>'+options(state.categories,"Choose category")+'</select></label><label>Date found<input name="found" type="date" required value="'+new Date().toISOString().slice(0,10)+'"></label></div><div class="form-grid"><label>Line<select name="line" required id="regLine">'+options(Object.keys(state.stations),"Choose line")+'</select></label><label>Station<select name="station" required id="regStation">'+options([],"Choose station")+'</select></label></div><label>Photo (optional)<input type="file" id="regPhoto" accept="image/*"></label><div class="error"></div><button type="submit" class="primary">Register item</button></form>');$("regLine").onchange=()=>{$("regStation").innerHTML=options(state.stations[$("regLine").value]||[],"Choose station")};
 if(state.staff.role==="security"){
  $("regLine").value=state.staff.line;$("regLine").onchange();$("regStation").value=state.staff.station;
  $("regLine").disabled=$("regStation").disabled=true;
 }
 bindForm(async data=>{const file=$("regPhoto").files[0];const assigned=state.staff.role==="security"?{line:state.staff.line,station:state.staff.station}:{};await api("items",{...data,...assigned,...(file?await encodePhoto(file):{})});toast("Item registered and available in passenger search.")})}
document.addEventListener("click",async e=>{const button=e.target.closest("button");if(!button)return;const d=button.dataset;try{if(d.view)switchView(d.view);if(d.claim)claimModal(d.claim);if(d.remove){await api("watches/remove",{id:d.remove});await refresh();toast("Watch removed.")}if(d.review){await api("claims/review",{id:d.review,decision:d.decision});await refresh();await search();toast("Claim "+d.decision.toLowerCase()+".")}if(button.classList.contains("suggestion")){setMode("text");$("query").value=button.textContent;search()}}catch(err){toast(err.message)}});
$("journeyToggle").onclick=()=>setJourney(!journeyActive);
 for(const id of ["journeyOrigin","journeyDestination","journeyDate"])$(id).onchange=updateJourneyPreview;
 $("searchForm").onsubmit=e=>{e.preventDefault();if(mode==="photo"&&!photo){toast("Choose an item photo first.");return}search()};
$("textTab").onclick=()=>setMode("text");$("photoTab").onclick=()=>setMode("photo");
$("searchPhoto").onchange=async()=>{try{const file=$("searchPhoto").files[0];photo=file?await encodePhoto(file):null;$("searchPhotoName").textContent=file?file.name:""}catch(e){photo=null;toast("Could not read that image.")}};
$("saveWatch").onclick=$("newWatch").onclick=watchModal;$("addItem").onclick=itemModal;
$("lineFilter").onchange=()=>{stationOptions();search()};for(const id of ["stationFilter","categoryFilter","dateFilter"])$(id).onchange=search;
$("clear").onclick=()=>{$("query").value="";$("searchPhoto").value="";$("searchPhotoName").textContent="";photo=null;setMode("text");setJourney(false);$("journeyOrigin").value=$("journeyDestination").value="";$("lineFilter").value="";stationOptions();$("categoryFilter").value=$("dateFilter").value="";search()};
(async()=>{try{await refresh();const allStations=[...new Set(Object.values(state.stations).flat())].sort();
 $("journeyOrigin").innerHTML=options(allStations,"Choose boarding station");
 $("journeyDestination").innerHTML=options(allStations,"Choose exit station");
 $("journeyDate").value=$("journeyDate").max=new Date().toISOString().slice(0,10);
 $("lineFilter").innerHTML=options(Object.keys(state.stations),"All metro lines");stationOptions();$("categoryFilter").innerHTML=options(state.categories,"All categories");await search();setInterval(()=>refresh().catch(()=>{}),30000)}catch(e){toast("Connection failed. Start the local server.")}})();
