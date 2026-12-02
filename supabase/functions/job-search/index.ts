import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { ...cors, "Content-Type": "application/json" } });

// This is a vocabulary only: a skill is used only when it is actually present in the resume.
const SKILL_TERMS = [
  "Python", "Django", "Django REST Framework", "DRF", "FastAPI", "Flask",
  "JavaScript", "TypeScript", "Node.js", "React", "Angular", "Vue.js",
  "Java", "C++", "C#", ".NET", "PHP", "Go", "Ruby",
  "REST API", "GraphQL", "Microservices",
  "PostgreSQL", "MySQL", "MongoDB", "SQLite", "Redis", "Kafka",
  "Celery", "RabbitMQ", "SQLAlchemy", "Elasticsearch",
  "Docker", "Kubernetes", "AWS", "Azure", "GCP", "Linux", "Nginx",
  "Git", "GitHub", "Jenkins", "Terraform",
  "Selenium", "Playwright", "BeautifulSoup",
  "Pandas", "NumPy", "TensorFlow", "PyTorch", "Keras", "OpenCV",
  "Machine Learning", "Deep Learning", "NLP", "RAG", "LangChain",
  "LlamaIndex", "LangGraph", "Hugging Face", "Generative AI", "LLM",
  "Flet", "Grafana", "Tesseract OCR", "OCR",
];

function extractResumeSkills(resume: string): string[] {
  const text = resume.toLowerCase();
  return [...new Set(SKILL_TERMS.filter((skill) => {
    const term = skill.toLowerCase();
    // Avoid matching short names inside unrelated words.
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(^|[^a-z0-9+#])${escaped}($|[^a-z0-9+#])`, "i").test(text);
  }))];
}

function normalizeTimestamp(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  // Some job feeds return Unix seconds (e.g. 1796218257), while others return ISO strings.
  if (typeof value === "number" || (typeof value === "string" && /^\\d{9,10}(?:\\.\\d+)?$/.test(value.trim()))) {
    const numeric = Number(value);
    const milliseconds = numeric < 1e12 ? numeric * 1000 : numeric;
    const date = new Date(milliseconds);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function ageInDays(dateValue: string | null | undefined): number | null {
  if (!dateValue) return null;
  const date = new Date(dateValue);
  if (Number.isNaN(date.getTime())) return null;
  return Math.max(0, Math.floor((Date.now() - date.getTime()) / 86400000));
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "POST required" }, 405);

  const url = Deno.env.get("SUPABASE_URL")!;
  const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const authorization = req.headers.get("Authorization") || "";
  const userClient = createClient(url, anon, { global: { headers: { Authorization: authorization } } });
  const { data: { user }, error: authError } = await userClient.auth.getUser();
  if (authError || !user) return reply({ error: "Unauthorized" }, 401);

  const body = await req.json().catch(() => ({}));
  let resume = String(body.resumeText || body.resume_text || "").trim();

  // After refresh, reuse the user's most recently uploaded resume.
  if (!resume) {
    const admin = createClient(url, serviceKey);
    const { data } = await admin.from("resumes")
      .select("extracted_text")
      .eq("user_id", user.id)
      .order("uploaded_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    resume = String(data?.extracted_text || "");
  }

  if (!resume.trim()) {
    return reply({ error: "Upload your resume first. Job search uses only skills found in that resume." }, 400);
  }

  const resumeSkills = extractResumeSkills(resume);
  if (!resumeSkills.length) {
    return reply({ error: "I couldn't identify technical skills in this resume. Please check that the Skills section is readable in the uploaded PDF." }, 400);
  }

  const location = String(body.location || "Mumbai Remote");
  const locationText = location.toLowerCase();
  // Use only resume-derived technologies as search terms; do not use the editable role/query field.
  const searchTerms = resumeSkills.slice(0, 6);
  const remotiveSearches = await Promise.all(searchTerms.slice(0, 4).map(async (skill) => {
    const response = await fetch("https://remotive.com/api/remote-jobs?search=" + encodeURIComponent(skill))
      .catch(() => null);
    if (!response?.ok) return [];
    const payload = await response.json().catch(() => ({}));
    return payload.jobs || [];
  }));
  const arbeitnowResponse = await fetch("https://www.arbeitnow.com/api/job-board-api")
    .catch(() => null);
  const arbeitnowPayload = arbeitnowResponse?.ok
    ? await arbeitnowResponse.json().catch(() => ({ data: [] }))
    : { data: [] };

  const candidates = [
    ...(arbeitnowPayload.data || []).map((job: any) => ({
      source: "arbeitnow",
      source_job_id: String(job.slug || job.url),
      title: job.title,
      company: job.company_name,
      location: job.location,
      work_mode: job.remote ? "Remote" : "On-site",
      description: job.description,
      apply_url: job.url,
      posted_at: normalizeTimestamp(job.created_at),
    })),
    ...remotiveSearches.flat().map((job: any) => ({
      source: "remotive",
      source_job_id: String(job.id),
      title: job.title,
      company: job.company_name,
      location: job.candidate_required_location,
      work_mode: "Remote",
      description: job.description,
      apply_url: job.url,
      posted_at: normalizeTimestamp(job.publication_date),
    })),
  ];

  const unique = new Map<string, any>();
  for (const job of candidates) {
    const key = job.source + ":" + job.source_job_id;
    if (job.title && job.apply_url && !unique.has(key)) unique.set(key, job);
  }

  const ranked = [...unique.values()].map((job: any) => {
    const searchable = [job.title, job.description, job.company].join(" ").toLowerCase();
    const matchedSkills = resumeSkills.filter((skill) => searchable.includes(skill.toLowerCase()));
    const locationTextForJob = String(job.location || "").toLowerCase();
    const locationMatch =
      locationText.includes("remote") && (job.work_mode === "Remote" || /remote|worldwide|anywhere|india|asia|global/i.test(locationTextForJob)) ||
      locationText.includes("mumbai") && /mumbai|maharashtra|india/i.test(locationTextForJob);
    // Soft ranking only: no rigid title, score, date, or salary rejection.
    const score = Math.min(100, matchedSkills.length * 16 + (locationMatch ? 8 : 0));
    return {
      ...job,
      matched_skills: matchedSkills,
      match_score: score,
      age_days: ageInDays(job.posted_at),
      salary: null,
    };
  })
    .filter((job: any) => job.matched_skills.length > 0)
    .sort((a: any, b: any) => b.match_score - a.match_score)
    .slice(0, 60);

  if (ranked.length) {
    const admin = createClient(url, serviceKey);
    // Persist only columns that exist in public.jobs. Match metadata is response-only.
    const rowsToPersist = ranked.map((job: any) => ({
      source: job.source,
      source_job_id: job.source_job_id,
      title: job.title,
      company: job.company,
      location: job.location,
      work_mode: job.work_mode,
      description: job.description,
      apply_url: job.apply_url,
      posted_at: job.posted_at,
    }));
    const { error } = await admin.from("jobs").upsert(rowsToPersist, { onConflict: "source,source_job_id" });
    if (error) return reply({ error: error.message }, 500);
  }

  return reply({
    jobs: ranked,
    count: ranked.length,
    skills_used: resumeSkills,
    note: "Search terms came only from technologies detected in your resume. Matching is intentionally flexible; roles are ranked by skill overlap, not rejected by strict title or score rules.",
  });
});
