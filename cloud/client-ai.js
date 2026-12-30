const MODEL_NAME = "Xenova/clip-vit-base-patch32";
let clipLibrary, clipText, clipVision;
let aiReady=false;
async function loadClipLibrary(){
 if(!clipLibrary)clipLibrary=import("https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1");
 return clipLibrary;
}
function normalizeVector(data){
 const vector=Array.from(data,Number),norm=Math.hypot(...vector);
 if(vector.length!==512||!Number.isFinite(norm)||norm===0)throw Error("Invalid CLIP embedding.");
 return vector.map(v=>v/norm);
}
async function browserTextVector(text){
 const lib=await loadClipLibrary();
 if(!clipText)clipText=Promise.all([lib.AutoTokenizer.from_pretrained(MODEL_NAME),lib.CLIPTextModelWithProjection.from_pretrained(MODEL_NAME,{device:"wasm",dtype:"q8"})]).catch(error=>{clipText=null;throw error});
 const [tokenizer,model]=await clipText;
 const out=await model(tokenizer(text,{padding:true,truncation:true}));
 return normalizeVector(out.text_embeds.data);
}
async function browserImageVector(photo){
 const lib=await loadClipLibrary();
 if(!clipVision)clipVision=Promise.all([lib.AutoProcessor.from_pretrained(MODEL_NAME),lib.CLIPVisionModelWithProjection.from_pretrained(MODEL_NAME,{device:"wasm",dtype:"q8"})]).catch(error=>{clipVision=null;throw error});
 const [processor,model]=await clipVision;
 const image=await lib.RawImage.read(photo);
 const out=await model(await processor(image));
 return normalizeVector(out.image_embeds.data);
}
function hostedClient(){
 let id=localStorage.getItem("metrofind-hosted-client");
 if(!id){id=crypto.randomUUID();localStorage.setItem("metrofind-hosted-client",id)}
 return id;
}
async function hostedEncode(path,data){
 if(!$("hostedAi")?.checked||!data)return data;
 if(path!=="search"&&path!=="items")return data;
 if(path==="search"&&!data.query&&!data.photo)return data;
 $("aiStatus").textContent="Loading/running CLIP locally in your browser…";
 try{
  if(path==="search")data={...data,queryVector:data.photo?await browserImageVector(data.photo):await browserTextVector(data.query),queryModel:"openai/clip-vit-base-patch32"};
  else data={...data,embedding:{model:"ViT-B-32-quickgelu:openai",text:await browserTextVector(data.title+" "+data.description),image:data.photo?await browserImageVector(data.photo):null}};
  $("aiStatus").textContent="CLIP ready · local browser inference";
  aiReady=true;
 }catch(error){
  $("hostedAi").checked=false;
  $("aiStatus").textContent="CLIP could not load; using the basic matcher.";
 }
 return data;
}
