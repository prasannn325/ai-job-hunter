import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const reply=(v:unknown,s=200)=>new Response(JSON.stringify(v),{status:s,headers:{...cors,"Content-Type":"application/json"}});
const SKILLS=["Python","Django","Django REST Framework","DRF","FastAPI","Flask","JavaScript","TypeScript","Node.js","React","PostgreSQL","MySQL","MongoDB","Redis","Kafka","Celery","SQLAlchemy","Docker","Kubernetes","AWS","Linux","Selenium","Playwright","Pandas","NumPy","TensorFlow","PyTorch","OpenCV","Machine Learning","Deep Learning","NLP","RAG","LangChain","LlamaIndex","LangGraph","Hugging Face","Generative AI","LLM","Flet","Grafana","OCR"];
const norm=(s:string)=>s.toLowerCase();
function extractSkills(s:string){return SKILLS.filter(x=>new RegExp("(^|[^a-z0-9+#])"+x.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")+"($|[^a-z0-9+#])","i").test(s));}
function makeAnswers(job:any,resume:string,profile:any,skills:string[]){
 const jd=String(job.description||""); const combined=job.title+" "+jd; const lower=norm(combined);
 const jdSkills=extractSkills(combined); const evidence=skills.filter(s=>lower.includes(norm(s)));
 const gaps=jdSkills.filter(s=>!skills.includes(s));
 const exp=profile.experience_years ?? profile.experience ?? "Not provided";
 const projects=profile.projects||"";
 const summary=profile.professional_summary||"";
 const location=profile.preferred_locations||["Mumbai","Remote"];
 const answers={
  why_suitable:"My background includes "+(evidence.join(", ")||"software development and backend engineering")+". The role's focus on "+(jdSkills.slice(0,6).join(", ")||job.title)+" aligns with the experience and projects described in my profile. I can discuss specific examples during the interview.",
  relevant_experience:"My recorded experience: "+exp+" years. Relevant details: "+(summary||projects||"Please refer to my attached resume for verified employment and project details."),
  relevant_skills:evidence,
  jd_requirements:jdSkills,
  skills_to_confirm:gaps,
  notice_period:profile.notice_period||"Please confirm",
  expected_salary:profile.expected_salary||"Negotiable; discuss based on role and overall compensation",
  preferred_location:location,
  work_authorization:profile.work_authorization||"Please confirm",
  screening_answers_need_review:true
 };
 const tailored="TARGETED PROFILE FOR "+job.title+" — "+(job.company||"Employer")+
  "\nJD requirements evidenced in uploaded resume: "+(evidence.join(", ")||"No exact keyword match; review transferable experience below.")+
  "\nJD requirements not explicitly evidenced (do not claim without confirmation): "+(gaps.join(", ")||"None identified by keyword scan")+
  "\n\nORIGINAL RESUME (preserved verbatim)\n"+resume;
 const cover="Dear Hiring Team,\n\nI am interested in the "+job.title+" opportunity at "+(job.company||"your organization")+". The role's requirements around "+(jdSkills.slice(0,6).join(", ")||job.title)+" are relevant to my background"+(evidence.length?" in "+evidence.join(", "):" in software development")+". I would welcome the opportunity to discuss the projects and experience in my resume that relate to your team's needs.\n\nRegards";
 return {answers,tailored,cover,jdSkills,evidence};
}
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return reply({error:"POST required"},405);
 const url=Deno.env.get("SUPABASE_URL")!,anon=Deno.env.get("SUPABASE_ANON_KEY")!,key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
 const userClient=createClient(url,anon,{global:{headers:{Authorization:req.headers.get("Authorization")||""}}});
 const {data:{user},error:authError}=await userClient.auth.getUser();if(authError||!user)return reply({error:"Unauthorized"},401);
 const body=await req.json().catch(()=>({}));
 const ids=Array.isArray(body.job_ids)?[...new Set(body.job_ids.filter((x:unknown)=>typeof x==="string"))]:[];
 if(!ids.length)return reply({error:"Select at least one job."},400);
 if(ids.length>25)return reply({error:"Maximum batch size is 25."},400);
 const admin=createClient(url,key);
 const [{data:jobs,error:je},{data:resume,error:re},{data:profile,error:pe}]=await Promise.all([
  admin.from("jobs").select("*").in("id",ids),
  admin.from("resumes").select("extracted_text,storage_path,original_filename").eq("user_id",user.id).order("uploaded_at",{ascending:false}).limit(1).maybeSingle(),
  admin.from("profiles").select("career_profile,experience_years,preferred_locations").eq("user_id",user.id).maybeSingle()
 ]);
 if(je||re||pe)return reply({error:je?.message||re?.message||pe?.message},500);
 if(!resume?.extracted_text?.trim())return reply({error:"Upload a readable resume first."},400);
 if(!jobs?.length)return reply({error:"Selected jobs were not found."},404);
 const {data:existing,error:ee}=await admin.from("applications").select("job_id").eq("user_id",user.id).in("job_id",jobs.map((j:any)=>j.id));
 if(ee)return reply({error:ee.message},500);
 const already=new Set((existing||[]).map((x:any)=>x.job_id));
 const profileData={...(profile?.career_profile||{}),experience_years:profile?.career_profile?.experience_years??profile?.experience_years,preferred_locations:profile?.career_profile?.preferred_locations??profile?.preferred_locations};
 const skills=extractSkills(resume.extracted_text);
 const rows=jobs.filter((j:any)=>!already.has(j.id)).map((job:any)=>{
  const d=makeAnswers(job,resume.extracted_text,profileData,skills);
  return {user_id:user.id,job_id:job.id,status:"ready_for_review",resume_path:resume.storage_path,cover_letter:d.cover,answers:{...d.answers,tailored_resume_text:d.tailored,original_resume_filename:resume.original_filename,workflow:"jd_first_assist",jd_analysis:{required_skills:d.jdSkills,evidenced_skills:d.evidence},submission_policy:"Draft only. User must review and submit; no portal submission is performed."}};
 });
 let created:any[]=[];
 if(rows.length){const {data,error}=await admin.from("applications").insert(rows).select("id,job_id,status,cover_letter,answers,created_at");if(error)return reply({error:error.message},500);created=data||[];}
 return reply({created,created_count:created.length,skipped_existing:already.size,requested_count:ids.length,requires_human_submission:true,note:"JD-first drafts prepared. Review all screening answers; no external application was submitted."});
});