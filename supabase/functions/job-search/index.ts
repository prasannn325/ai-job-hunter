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
  if (typeof value === "number" || (typeof value === "string" && /^\d{9,13}(?:\.\d+)?$/.test(value.trim()))) {
    const numeric = Number(value);
    const milliseconds = numeric < 1e12 ? numeric * 1000 : numeric;
    const date = new Date(milliseconds);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function firstString(job: any, keys: string[]): string {
  for (const key of keys) {
    const value = job?.[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number") return String(value);
  }
  return "";
}

function normalizeApifyJob(job: any, source: string): any | null {
  const title = firstString(job, ["title", "jobTitle", "position", "role"]);
  const company = firstString(job, ["company", "companyName", "company_name", "employer"]);
  const location = firstString(job, ["location", "locations", "jobLocation", "city"]);
  const description = firstString(job, ["description", "jobDescription", "job_description", "snippet"]);
  const applyUrl = firstString(job, ["url", "jobUrl", "job_url", "link", "applyUrl", "apply_url"]);
  const id = firstString(job, ["jobId", "job_id", "id", "jobKey", "jobKeyId"]) || applyUrl;
  if (!title || !applyUrl || !id) return null;
  const posted = job.postedAt ?? job.posted_at ?? job.postedDate ?? job.datePosted ??
    job.date ?? job.createdAt ?? job.created_at ?? job.publicationDate ?? null;
  const workMode = firstString(job, ["workMode", "work_mode", "workplaceType", "workplace_type"]);
  return {
    source, source_job_id: String(id), title, company: company || "Not listed",
    location: Array.isArray(location) ? location.join(", ") : String(location || "India"),
    work_mode: workMode || (/remote/i.test(String(location)) ? "Remote" : "Not specified"),
    description, apply_url: applyUrl, posted_at: normalizeTimestamp(posted),
  };
}

async function runApifyActor(token: string, actorId: string, input: unknown, capUsd = 0.33): Promise<any[]> {
  const params = new URLSearchParams({
    maxTotalChargeUsd: capUsd.toFixed(2),
    maxItems: "10",
    timeout: "120",
    format: "json",
    clean: "true",
  });
  const response = await fetch(`https://api.apify.com/v2/acts/${actorId}/run-sync-get-dataset-items?${params}`, {
    method: "POST",
    headers: { "Authorization": `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(input),
    signal: AbortSignal.timeout(125_000),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`Apify ${actorId} failed (${response.status}): ${detail.slice(0, 240)}`);
  }
  const data = await response.json();
  return Array.isArray(data) ? data : Array.isArray(data?.items) ? data.items : [];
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
  const searchTerms = resumeSkills.slice(0, 4);
  const apifyToken = Deno.env.get("APIFY_API_TOKEN");
  if (!apifyToken) {
    return reply({ error: "Apify is not configured yet. Add APIFY_API_TOKEN to Supabase Edge Function secrets, then retry." }, 503);
  }

  const searchKeyword = searchTerms.join(" ");
  const searchLocation = /mumbai/i.test(location) ? "Mumbai, Maharashtra, India" : location;
  // Two capped runs only: Naukri $0.50 + LinkedIn/Indeed combined $0.50.
  // The API enforces maxTotalChargeUsd per run, so the sum cannot exceed $1.00.
  const apifySources = [
    {
      source: "naukri",
      actor: "data-for-agents~naukri-jobs-scraper",
      input: { keywords: searchTerms, locations: [searchLocation], maxJobs: 10 },
      cap: 0.50,
    },
    {
      source: "linkedin_indeed",
      actor: "agenttoolworks~linkedin-indeed-jobs-scraper",
      input: { keywords: searchKeyword, location: searchLocation, country: "IN", boards: ["linkedin", "indeed"], maxResultsPerBoard: 10, includeDescription: false, indeedDescriptions: false, datePosted: "week" },
      cap: 0.50,
    },
  ];
  const apifyResults = await Promise.all(apifySources.map(async (source) => {
    try {
      const rows = await runApifyActor(apifyToken, source.actor, source.input, source.cap);
      return { source: source.source, jobs: rows.map((job) => {
        const detected = firstString(job, ["provider", "source", "platform", "jobBoard", "site"]).toLowerCase();
        const portal = source.source === "naukri" ? "naukri" :
          /indeed/.test(detected) ? "indeed" : /linkedin/.test(detected) ? "linkedin" : "linkedin_indeed";
        return normalizeApifyJob(job, portal);
      }).filter(Boolean), error: null };
    } catch (error) {
      return { source: source.source, jobs: [], error: error instanceof Error ? error.message : "Actor failed" };
    }
  }));
  const candidates = apifyResults.flatMap((result) => result.jobs);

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
    note: "Indian portal listings fetched through Apify from Naukri, LinkedIn and Indeed India. Search terms came only from technologies detected in your resume.",
    sources: apifyResults.map(({source, jobs, error}) => ({source, count: jobs.length, error})),
  });
});
