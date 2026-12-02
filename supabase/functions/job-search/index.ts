import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const reply=(v:unknown,s=200)=>new Response(JSON.stringify(v),{status:s,headers:{...cors,"Content-Type":"application/json"}});
const words=(s:string)=>(s.toLowerCase().match(/[a-z0-9+#.]+/g)||[]).filter(x=>x.length>2&&!["the","and","for","with","from","you","are","our","job"].includes(x));
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return reply({error:"POST required"},405);
 const url=Deno.env.get("SUPABASE_URL")!, anon=Deno.env.get("SUPABASE_ANON_KEY")!, key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
 const auth=req.headers.get("Authorization")||"";
 const userClient=createClient(url,anon,{global:{headers:{Authorization:auth}}});
 const {data:{user},error:ae}=await userClient.auth.getUser();
 if(ae||!user)return reply({error:"Unauthorized"},401);
 const body=await req.json(), query=String(body.query||"Python Backend Developer Django FastAPI"), location=String(body.location||"Mumbai Remote"), resume=String(body.resumeText||"");
 const [a,r]=await Promise.all([
  fetch("https://www.arbeitnow.com/api/job-board-api").then(x=>x.ok?x.json():{data:[]}).catch(()=>({data:[]})),
  fetch("https://remotive.com/api/remote-jobs?search="+encodeURIComponent(query)).then(x=>x.ok?x.json():{jobs:[]}).catch(()=>({jobs:[]}))
 ]);
 const candidates=[
  ...(a.data||[]).map((j:any)=>({source:"arbeitnow",source_job_id:String(j.slug||j.url),title:j.title,company:j.company_name,location:j.location,work_mode:j.remote?"Remote":"On-site",description:j.description,apply_url:j.url,posted_at:j.created_at})),
  ...(r.jobs||[]).map((j:any)=>({source:"remotive",source_job_id:String(j.id),title:j.title,company:j.company_name,location:j.candidate_required_location,work_mode:"Remote",description:j.description,apply_url:j.url,posted_at:j.publication_date}))
 ];
 const q=words(query), rw=words(resume).slice(0,150), loc=location.toLowerCase();
 const ranked=candidates.map((j:any)=>{
  const h=[j.title,j.company,j.location,j.description].join(" ").toLowerCase();
  const score=q.filter(w=>h.includes(w)).length*4+Math.min(rw.filter(w=>h.includes(w)).length,8)+((loc.includes("remote")&&(j.work_mode==="Remote"||/remote/i.test(j.location||"")))||(loc.includes("mumbai")&&/mumbai|india/i.test(j.location||""))?5:0);
  return {...j,score};
 }).filter((j:any)=>j.score>0).sort((x:any,y:any)=>y.score-x.score).slice(0,50);
 if(ranked.length){const {error}=await createClient(url,key).from("jobs").upsert(ranked.map((j:any)=>({...j,salary:null})),{onConflict:"source,source_job_id"});if(error)return reply({error:error.message},500);}
 return reply({jobs:ranked,count:ranked.length,note:"Keyword-based matching; salary is often undisclosed and is not a strict filter."});
});
