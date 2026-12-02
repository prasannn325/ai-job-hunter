import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const reply=(v:unknown,s=200)=>new Response(JSON.stringify(v),{status:s,headers:{...cors,"Content-Type":"application/json"}});
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return reply({error:"POST required"},405);
 const url=Deno.env.get("SUPABASE_URL")!, anon=Deno.env.get("SUPABASE_ANON_KEY")!, key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
 const userClient=createClient(url,anon,{global:{headers:{Authorization:req.headers.get("Authorization")||""}}});
 const {data:{user},error:ae}=await userClient.auth.getUser();if(ae||!user)return reply({error:"Unauthorized"},401);
 const {job_id}=await req.json();if(!job_id)return reply({error:"job_id required"},400);
 const admin=createClient(url,key);
 const [{data:job},{data:resume}]=await Promise.all([
  admin.from("jobs").select("*").eq("id",job_id).maybeSingle(),
  admin.from("resumes").select("extracted_text,storage_path").eq("user_id",user.id).order("uploaded_at",{ascending:false}).limit(1).maybeSingle()
 ]);
 if(!job)return reply({error:"Job not found"},404);
 const text=(resume?.extracted_text||"")+" "+(job.description||"");
 const skills=["Python","Django","FastAPI","REST API","PostgreSQL","MySQL","Redis","Docker","AWS","Kafka","LangChain","RAG"];
 const matched=skills.filter(s=>text.toLowerCase().includes(s.toLowerCase()));
 const cover="Dear Hiring Team,\n\nI am interested in the "+job.title+" opportunity at "+(job.company||"your organization")+". My background in Python backend development and API-driven automation aligns with this opportunity.\n\nMy relevant skills include "+(matched.slice(0,6).join(", ")||"backend development and software engineering")+". I would welcome the opportunity to discuss my fit for the role.\n\nRegards";
 const {data:application,error}=await admin.from("applications").insert({user_id:user.id,job_id,status:"ready_for_review",resume_path:resume?.storage_path||null,cover_letter:cover,answers:{matched_skills:matched,note:"Rule-based draft. Review and edit before use."}}).select().single();
 if(error)return reply({error:error.message},500);
 return reply({application,matched_skills:matched,requires_human_approval:true});
});
