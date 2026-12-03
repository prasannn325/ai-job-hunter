import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const reply=(v:unknown,s=200)=>new Response(JSON.stringify(v),{status:s,headers:{...cors,"Content-Type":"application/json"}});
const SKILLS=["Python","Django","Django REST Framework","DRF","FastAPI","Flask","JavaScript","TypeScript","Node.js","React","PostgreSQL","MySQL","MongoDB","Redis","Kafka","Celery","SQLAlchemy","Docker","Kubernetes","AWS","Linux","Selenium","Playwright","Pandas","NumPy","TensorFlow","PyTorch","OpenCV","Machine Learning","Deep Learning","NLP","RAG","LangChain","LlamaIndex","LangGraph","Hugging Face","Generative AI","LLM","Flet","Grafana","OCR"];
function extractSkills(s:string){return SKILLS.filter(x=>new RegExp("(^|[^a-z0-9+#])"+x.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")+"($|[^a-z0-9+#])","i").test(s));}
function fallbackDraft(job:any,resume:string,profile:any,skills:string[]){
 const jd=String(job.description||"");const combined=job.title+" "+jd;const lower=combined.toLowerCase();
 const jdSkills=extractSkills(combined);const evidence=skills.filter(s=>lower.includes(s.toLowerCase()));
 const gaps=jdSkills.filter(s=>!skills.includes(s));
 const summary="TARGETED PROFILE FOR "+job.title+": Resume-evidenced skills relevant to JD: "+(evidence.join(", ")||"No exact keyword match identified")+". Requirements not evidenced in resume: "+(gaps.join(", ")||"None identified by keyword scan")+". Original resume content remains unchanged.";
 const cover="Dear Hiring Team,\n\nI am interested in the "+job.title+" opportunity at "+(job.company||"your organization")+". The role's focus on "+(jdSkills.slice(0,6).join(", ")||job.title)+" relates to my background"+(evidence.length?" in "+evidence.join(", "):" in software development")+". I would welcome the opportunity to discuss the relevant experience and projects described in my resume.\n\nRegards";
 const answers=[
  {question:"Why are you interested in this role?",answer:"The role's responsibilities around "+(jdSkills.slice(0,5).join(", ")||job.title)+" align with the areas I want to contribute to. I am particularly interested in applying my evidenced experience to the team's product and engineering challenges."},
  {question:"Describe your relevant experience.",answer:"My verified employment history and project details are in the attached resume. Relevant skills evidenced in it include "+(evidence.join(", ")||"the technologies and experience listed in my resume")+". Please review the original resume for exact dates and responsibilities."},
  {question:"Which JD skills have you used?",answer:evidence.join(", ")||"Please review my resume; no exact JD skill match was detected automatically."}
 ];
 return {cover_letter:cover,resume_profile_summary:summary,screening_answers:answers,jd_requirements:jdSkills,evidenced_skills:evidence,unverified_requirements:gaps,model_used:"rule_based_fallback"};
}
async function aiDraft(job:any,resume:string,profile:any,skills:string[]){
 const key=Deno.env.get("OPENAI_API_KEY");if(!key)return fallbackDraft(job,resume,profile,skills);
 const schema={type:"object",additionalProperties:false,properties:{
  cover_letter:{type:"string"},resume_profile_summary:{type:"string"},
  screening_answers:{type:"array",items:{type:"object",additionalProperties:false,properties:{question:{type:"string"},answer:{type:"string"},needs_confirmation:{type:"boolean"}},required:["question","answer","needs_confirmation"]}},
  jd_requirements:{type:"array",items:{type:"string"}},evidenced_skills:{type:"array",items:{type:"string"}},
  unverified_requirements:{type:"array",items:{type:"string"}}
 },required:["cover_letter","resume_profile_summary","screening_answers","jd_requirements","evidenced_skills","unverified_requirements"]};
 const input={job:{title:job.title,company:job.company,location:job.location,description:String(job.description||"").slice(0,18000)},resume:resume.slice(0,14000),career_profile:profile,resume_detected_skills:skills};
 const response=await fetch("https://api.openai.com/v1/responses",{method:"POST",headers:{"Authorization":"Bearer "+key,"Content-Type":"application/json"},body:JSON.stringify({
  model:"gpt-5.4-mini",store:false,max_output_tokens:1600,
  instructions:"You are a truthful job-application assistant. Analyse the job description first. Use the resume and career profile only as evidence. Tailor answers to the JD, not generic resume keywords. Never invent employers, dates, years, degrees, tools, achievements, metrics, notice period, work authorization or salary. If a field is not evidenced, explicitly say it needs user confirmation; do not fill it with a guess. Partial match is acceptable: highlight transferable evidenced skills and clearly label gaps. Screening answers are suggested answers, not actual portal questions unless explicitly present in the supplied JD. Do not claim the candidate meets requirements that are not evidenced. Keep cover letter concise and specific.",
  input:JSON.stringify(input),
  text:{format:{type:"json_schema",name:"job_application_pack",strict:true,schema}}
 })});
 if(!response.ok)throw new Error("OpenAI request failed: "+response.status+" "+(await response.text()).slice(0,250));
 const payload=await response.json();
 const output=(payload.output||[]).flatMap((x:any)=>x.content||[]).find((x:any)=>x.type==="output_text")?.text;
 if(!output)throw new Error("AI returned no structured application content");
 return {...JSON.parse(output),model_used:"gpt-5.4-mini"};
}
async function mapLimit<T,R>(items:T[],limit:number,fn:(item:T)=>Promise<R>):Promise<R[]>{
 const out:R[]=[];let i=0;const workers=Array.from({length:Math.min(limit,items.length)},async()=>{while(true){const n=i++;if(n>=items.length)return;out[n]=await fn(items[n]);}});await Promise.all(workers);return out;
}
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return reply({error:"POST required"},405);
 const url=Deno.env.get("SUPABASE_URL")!,anon=Deno.env.get("SUPABASE_ANON_KEY")!,key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
 const userClient=createClient(url,anon,{global:{headers:{Authorization:req.headers.get("Authorization")||""}}});
 const {data:{user},error:authError}=await userClient.auth.getUser();if(authError||!user)return reply({error:"Unauthorized"},401);
 const body=await req.json().catch(()=>({}));const ids=Array.isArray(body.job_ids)?[...new Set(body.job_ids.filter((x:unknown)=>typeof x==="string"))]:[];
 if(!ids.length)return reply({error:"Select at least one job."},400);if(ids.length>25)return reply({error:"Maximum batch size is 25."},400);
 const admin=createClient(url,key);
 const [{data:jobs,error:je},{data:resume,error:re},{data:profile,error:pe}]=await Promise.all([
  admin.from("jobs").select("*").in("id",ids),
  admin.from("resumes").select("extracted_text,storage_path,original_filename").eq("user_id",user.id).order("uploaded_at",{ascending:false}).limit(1).maybeSingle(),
  admin.from("profiles").select("career_profile,experience_years,preferred_locations").eq("user_id",user.id).maybeSingle()
 ]);
 if(je||re||pe)return reply({error:je?.message||re?.message||pe?.message},500);
 if(!resume?.extracted_text?.trim())return reply({error:"Upload a readable resume first."},400);
 if(!jobs?.length)return reply({error:"Selected jobs were not found."},404);
 const {data:existing,error:ee}=await admin.from("applications").select("job_id").eq("user_id",user.id).in("job_id",jobs.map((j:any)=>j.id));if(ee)return reply({error:ee.message},500);
 const already=new Set((existing||[]).map((x:any)=>x.job_id));
 const profileData={...(profile?.career_profile||{}),experience_years:profile?.career_profile?.experience_years??profile?.experience_years,preferred_locations:profile?.career_profile?.preferred_locations??profile?.preferred_locations};
 const skills=extractSkills(resume.extracted_text);
 const todo=jobs.filter((j:any)=>!already.has(j.id));
 const localDrafts=new Map((Array.isArray(body.local_drafts)?body.local_drafts:[])
  .filter((x:any)=>x&&typeof x.job_id==="string"&&x.draft&&typeof x.draft==="object")
  .map((x:any)=>[x.job_id,x.draft]));
 const generated=await mapLimit(todo,3,async(job:any)=>{
  const local=localDrafts.get(job.id);
  if(local){
   const required=["cover_letter","resume_profile_summary","screening_answers","jd_requirements","evidenced_skills","unverified_requirements"];
   const valid=required.every((key)=>key in local);
   if(!valid)return {job,draft:fallbackDraft(job,resume.extracted_text,profileData,skills),error:"Local AI draft was incomplete"};
   return {job,draft:{...local,model_used:String(local.model_used||"local_ollama")},error:null};
  }
  try{return {job,draft:await aiDraft(job,resume.extracted_text,profileData,skills),error:null};}
  catch(e){return {job,draft:fallbackDraft(job,resume.extracted_text,profileData,skills),error:e instanceof Error?e.message:"AI generation failed"};}
 });
 const rows=generated.map(({job,draft,error})=>({user_id:user.id,job_id:job.id,status:"ready_for_review",resume_path:resume.storage_path,cover_letter:draft.cover_letter,answers:{
  ...draft,tailored_resume_text:"TARGETED PROFILE SUMMARY\n"+draft.resume_profile_summary+"\n\nORIGINAL RESUME (preserved unchanged)\n"+resume.extracted_text,
  original_resume_filename:resume.original_filename,workflow:"jd_first_assist",
  ai_generation_error:error,
  submission_policy:"Draft only. User must review and submit; no portal submission is performed."
 }}));
 let created:any[]=[];if(rows.length){const {data,error}=await admin.from("applications").insert(rows).select("id,job_id,status,cover_letter,answers,created_at");if(error)return reply({error:error.message},500);created=data||[];}
 return reply({created,created_count:created.length,skipped_existing:already.size,requested_count:ids.length,ai_enabled:generated.some((x:any)=>String(x.draft?.model_used||"").includes("qwen")||String(x.draft?.model_used||"").includes("ollama")),model:generated.map((x:any)=>x.draft?.model_used).filter(Boolean).join(", "),requires_human_submission:true,note:"JD-first drafts prepared. Screening answers are suggestions until verified against the actual application form. No external application was submitted."});
});