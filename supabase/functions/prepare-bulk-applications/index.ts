import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { ...cors, "Content-Type": "application/json" } });

const SKILLS = [
  "Python", "Django", "Django REST Framework", "DRF", "FastAPI", "Flask",
  "JavaScript", "TypeScript", "Node.js", "React", "PostgreSQL", "MySQL",
  "MongoDB", "Redis", "Kafka", "Celery", "SQLAlchemy", "Docker", "Kubernetes",
  "AWS", "Linux", "Selenium", "Playwright", "Pandas", "NumPy", "TensorFlow",
  "PyTorch", "OpenCV", "Machine Learning", "Deep Learning", "NLP", "RAG",
  "LangChain", "LlamaIndex", "LangGraph", "Hugging Face", "Generative AI",
  "LLM", "Flet", "Grafana", "OCR",
];

function presentSkills(resume: string): string[] {
  const lower = resume.toLowerCase();
  return SKILLS.filter((skill) => {
    const escaped = skill.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp("(^|[^a-z0-9+#])" + escaped + "($|[^a-z0-9+#])", "i").test(lower);
  });
}

function makeCoverLetter(job: any, skills: string[]) {
  const relevant = skills.filter((skill) =>
    (String(job.title) + " " + String(job.description || "")).toLowerCase().includes(skill.toLowerCase())
  ).slice(0, 7);
  const evidence = relevant.length ? relevant.join(", ") : skills.slice(0, 5).join(", ");
  return "Dear Hiring Team,\n\nI am applying for the " + job.title + " role at " +
    (job.company || "your organization") + ". My experience in software development and backend automation, " +
    "along with the technologies evidenced in my resume" + (evidence ? " (" + evidence + ")" : "") +
    ", is relevant to this opportunity.\n\nI would welcome the opportunity to discuss how my demonstrated skills and project experience could contribute to your team. " +
    "I have kept this draft grounded in the information available in my resume; please review and personalize it before sending.\n\nRegards";
}

function makeTailoredResume(resume: string, job: any, skills: string[]) {
  const relevant = skills.filter((skill) =>
    (String(job.title) + " " + String(job.description || "")).toLowerCase().includes(skill.toLowerCase())
  );
  const focus = relevant.length ? relevant : skills.slice(0, 8);
  const summary = "TARGETED PROFILE — " + job.title + " at " + (job.company || "the hiring organization") +
    "\nResume-evidenced technologies relevant to this role: " + (focus.join(", ") || "See original experience and project details below.") +
    "\nThis targeted header is generated from the uploaded resume; all original resume content follows unchanged. Verify formatting and accuracy before using.\n\n";
  return summary + resume;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "POST required" }, 405);

  const url = Deno.env.get("SUPABASE_URL")!;
  const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const userClient = createClient(url, anon, { global: { headers: { Authorization: req.headers.get("Authorization") || "" } } });
  const { data: { user }, error: authError } = await userClient.auth.getUser();
  if (authError || !user) return reply({ error: "Unauthorized" }, 401);

  const body = await req.json().catch(() => ({}));
  const ids = Array.isArray(body.job_ids) ? [...new Set(body.job_ids.filter((id: unknown) => typeof id === "string"))] : [];
  if (!ids.length) return reply({ error: "Select at least one job." }, 400);
  if (ids.length > 25) return reply({ error: "A batch can contain at most 25 jobs." }, 400);

  const admin = createClient(url, serviceKey);
  const [{ data: jobs, error: jobsError }, { data: resume, error: resumeError }] = await Promise.all([
    admin.from("jobs").select("*").in("id", ids),
    admin.from("resumes").select("extracted_text,storage_path,original_filename").eq("user_id", user.id).order("uploaded_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  if (jobsError) return reply({ error: jobsError.message }, 500);
  if (resumeError) return reply({ error: resumeError.message }, 500);
  if (!resume?.extracted_text?.trim()) return reply({ error: "Upload a readable resume before preparing applications." }, 400);
  if (!jobs?.length) return reply({ error: "No selected jobs were found." }, 404);

  const { data: existing, error: existingError } = await admin.from("applications")
    .select("job_id,status").eq("user_id", user.id).in("job_id", jobs.map((j: any) => j.id));
  if (existingError) return reply({ error: existingError.message }, 500);
  const already = new Set((existing || []).map((a: any) => a.job_id));
  const skills = presentSkills(resume.extracted_text);
  const rows = jobs.filter((job: any) => !already.has(job.id)).map((job: any) => {
    const matched = skills.filter((skill) =>
      (String(job.title) + " " + String(job.description || "")).toLowerCase().includes(skill.toLowerCase())
    );
    return {
      user_id: user.id,
      job_id: job.id,
      status: "ready_for_review",
      resume_path: resume.storage_path,
      cover_letter: makeCoverLetter(job, skills),
      answers: {
        matched_skills: matched,
        tailored_resume_text: makeTailoredResume(resume.extracted_text, job, skills),
        original_resume_filename: resume.original_filename,
        workflow: "bulk_assist",
        submission_policy: "Human must review and submit manually. No external form is submitted by this function.",
      },
    };
  });

  let created: any[] = [];
  if (rows.length) {
    const { data, error } = await admin.from("applications").insert(rows).select("id,job_id,status,cover_letter,answers,created_at");
    if (error) return reply({ error: error.message }, 500);
    created = data || [];
  }
  return reply({
    created,
    created_count: created.length,
    skipped_existing: already.size,
    requested_count: ids.length,
    requires_human_submission: true,
    note: "Drafts are prepared only. No application was submitted to any employer or job portal.",
  });
});
