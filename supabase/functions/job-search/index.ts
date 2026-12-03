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
  const loc = job.location;
  const location = typeof loc === "object" && loc !== null
    ? firstString(loc, ["raw", "city", "name"])
    : firstString(job, ["location", "locations", "jobLocation", "city"]);
  const description = firstString(job, ["descriptionText", "description", "jobDescription", "job_description", "snippet"]);
  const applyUrl = firstString(job, ["apply_url", "applyUrl", "jobUrl", "job_url", "url", "link"]);
  const id = firstString(job, ["jobKey", "jobId", "job_id", "id", "jobKeyId"]) || applyUrl;
  if (!title || !applyUrl || !id) return null;
  const posted = job.datePublished ?? job.dateOnIndeed ?? job.postedAt ?? job.posted_at ??
    job.postedDate ?? job.datePosted ?? job.date ?? job.createdAt ?? job.created_at ?? null;
  const remote = loc?.isRemote === true || job.isRemote === true;
  const workMode = firstString(job, ["workMode", "work_mode", "workplaceType", "workplace_type"]) ||
    (remote ? "Remote" : /hybrid/i.test(description) ? "Hybrid" : "On-site");
  const salary = job.salary || {};\n  const experience = firstString(job, ["experience", "experienceText", "experience_range", "experienceRange"]);\n  const expMin = Number(job.experience_min ?? job.minExperience ?? job.min_experience ?? job.experienceMin);\n  const expMax = Number(job.experience_max ?? job.maxExperience ?? job.max_experience ?? job.experienceMax);\n  const jobSkills = Array.isArray(job.skills) ? job.skills.filter((x: unknown) => typeof x === "string") : [];
  return {
    source, source_job_id: String(id), title, company: company || "Not listed",
    location: location || "India", work_mode: workMode, description, apply_url: applyUrl,
    posted_at: normalizeTimestamp(posted),
    salary_min: Number(salary.salaryMin ?? job.salaryMin ?? job.salary_min) || null,
    salary_max: Number(salary.salaryMax ?? job.salaryMax ?? job.salary_max) || null,
    salary_text: firstString(salary, ["salaryText"]) || firstString(job, ["salary", "salaryText"]),
    salary_currency: firstString(salary, ["salaryCurrency"]) || "INR",
    salary_type: firstString(salary, ["salaryType"]) || "YEAR",\n    experience_min: Number.isFinite(expMin) ? expMin : null, experience_max: Number.isFinite(expMax) ? expMax : null,\n    experience_text: experience, job_skills: jobSkills,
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
  // Search multiple role families, not only exact resume keywords. Resume skills are additional discovery terms.
  const requestedRoles = String(body.query || "Python Developer, AI Developer, Full Stack Developer, GenAI Developer")
    .split(/[,;\\n]+/).map((x) => x.trim()).filter(Boolean).slice(0, 8);
  const roleTerms = requestedRoles.length ? requestedRoles : ["Python Developer", "AI Developer", "Full Stack Developer", "GenAI Developer"];
  const searchTerms = [...new Set([...roleTerms, ...resumeSkills.slice(0, 4)])].slice(0, 12);
  const apifyToken = Deno.env.get("APIFY_API_TOKEN");
  if (!apifyToken) {
    return reply({ error: "Apify is not configured yet. Add APIFY_API_TOKEN to Supabase Edge Function secrets, then retry." }, 503);
  }

  const selectedPortals = Array.isArray(body.portals)
    ? body.portals.filter((p: string) => ["naukri", "indeed"].includes(p))
    : ["naukri", "indeed"];
  if (!selectedPortals.length) return reply({ error: "Select at least one supported job portal: Naukri or Indeed India." }, 400);
  const filters = body.filters || {};
  const postedWithin = ["1", "3", "7", "14"].includes(String(filters.postedWithin)) ? String(filters.postedWithin) : "";
  const searchKeyword = searchTerms.join(" ");
  const searchLocation = /mumbai/i.test(location) ? "Mumbai" : location;
  // Each selected portal receives its own hard $0.50 run cap; total actor spend <= $1.
  const apifySources = [
    ...(selectedPortals.includes("naukri") ? [{
      source: "naukri",
      actor: "data-for-agents~naukri-jobs-scraper",
      input: { keywords: searchTerms, locations: [searchLocation], maxJobs: 60, postedWithin: postedWithin ? postedWithin+"d" : "any", workMode: filters.workMode === "remote" ? "remote" : filters.workMode === "hybrid" ? "hybrid" : filters.workMode === "onsite" ? "office" : "any", sortBy: "date", includeDescriptions: true },
      cap: 0.50,
    }] : []),
    ...(selectedPortals.includes("indeed") ? [{
      source: "indeed",
      actor: "unfenced-group~indeed-in-scraper",
      input: { query: roleTerms.join(" OR "), location: searchLocation, sort: "date", fromDays: postedWithin, maxItems: 60 },
      cap: 0.50,
    }] : []),
  ];
  const apifyResults = await Promise.all(apifySources.map(async (source) => {
    try {
      const rows = await runApifyActor(apifyToken, source.actor, source.input, source.cap);
      return { source: source.source, jobs: rows.map((job) => normalizeApifyJob(job, source.source)).filter(Boolean), error: null };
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

  const minSalary = Number(filters.minSalaryLpa) > 0 ? Number(filters.minSalaryLpa) * 100000 : null;
  const maxSalary = Number(filters.maxSalaryLpa) > 0 ? Number(filters.maxSalaryLpa) * 100000 : null;
  const workModeFilter = String(filters.workMode || "any").toLowerCase();
  const ranked = [...unique.values()].map((job: any) => {
    const searchable = [job.title, job.description, job.company].join(" ").toLowerCase();
    const matchedSkills = resumeSkills.filter((skill) => searchable.includes(skill.toLowerCase()));
    const locationTextForJob = String(job.location || "").toLowerCase();
    const locationMatch =
      locationText.includes("remote") && (job.work_mode === "Remote" || /remote|worldwide|anywhere|india|asia|global/i.test(locationTextForJob)) ||
      locationText.includes("mumbai") && /mumbai|maharashtra|india/i.test(locationTextForJob);
    const score = Math.min(100, matchedSkills.length * 16 + (locationMatch ? 8 : 0));
    const age = ageInDays(job.posted_at);
    return { ...job, matched_skills: matchedSkills, match_score: score, age_days: age };
  })
    .map((job: any) => {
      const title = String(job.title || "").toLowerCase();
      const roles = roleTerms.map((r) => r.toLowerCase());
      const titleMatch = roles.some((r) => title.includes(r) || r.split(/\\s+/).some((part) => part.length > 3 && title.includes(part)));
      const familyMatch = /python|django|backend|full.?stack|software engineer|machine learning|\bai\b|gen.?ai|llm|data engineer|ml engineer|automation/i.test(title);
      const skillMatch = job.matched_skills.length > 0 || (job.job_skills || []).some((s: string) => resumeSkills.some((r) => r.toLowerCase() === s.toLowerCase()));
      const expText = String(job.experience_text || "");
      const expMatch = expText.match(/(\\d+)\\s*(?:-|to)\\s*(\\d+)\\s*(?:years?|yrs?)/i);
      const minExp = job.experience_min ?? (expMatch ? Number(expMatch[1]) : null);
      const maxExp = job.experience_max ?? (expMatch ? Number(expMatch[2]) : null);
      // Broad early-career range: retain unknown experience and jobs starting at 0-3 years; do not reject on maximum years alone.
      const experienceEligible = minExp === null || minExp <= 3;
      const roleEligible = titleMatch || familyMatch || skillMatch;
      const score = Math.min(100, job.match_score + (titleMatch ? 30 : 0) + (familyMatch ? 12 : 0) + (experienceEligible ? 8 : 0));
      return { ...job, experience_min: minExp, experience_max: maxExp, match_score: score,
        relevance_reason: titleMatch ? "Title matches a target role" : skillMatch ? "Relevant resume skills found" : "Related software/AI role",
        experience_eligible: experienceEligible, role_eligible: roleEligible };
    })
    .filter((job: any) => job.role_eligible && job.experience_eligible)
    .filter((job: any) => !postedWithin || job.age_days === null || job.age_days <= Number(postedWithin))
    .filter((job: any) => workModeFilter === "any" ||
      (workModeFilter === "remote" && /remote/i.test(job.work_mode)) ||
      (workModeFilter === "hybrid" && /hybrid/i.test(job.work_mode)) ||
      (workModeFilter === "onsite" && /on.?site|office/i.test(job.work_mode)))
    .filter((job: any) => {
      const known = job.salary_min !== null || job.salary_max !== null;
      if (!known) return true;
      if (minSalary !== null && job.salary_max !== null && job.salary_max < minSalary) return false;
      if (maxSalary !== null && job.salary_min !== null && job.salary_min > maxSalary) return false;
      return true;
    })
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
    const { data: persisted, error } = await admin.from("jobs")
      .upsert(rowsToPersist, { onConflict: "source,source_job_id" })
      .select("id,source,source_job_id");
    if (error) return reply({ error: error.message }, 500);
    const ids = new Map((persisted || []).map((row: any) => [row.source + ":" + row.source_job_id, row.id]));
    for (const job of ranked) job.id = ids.get(job.source + ":" + job.source_job_id) || null;
  }

  return reply({
    jobs: ranked,
    count: ranked.length,
    skills_used: resumeSkills,
    note: "Search results are limited to your selected portals. LinkedIn is not queried. Salary is only filtered when the listing discloses a salary.",
    filters_applied: { portals: selectedPortals, workMode: workModeFilter, postedWithin: postedWithin || "any", minSalaryLpa: filters.minSalaryLpa || null, maxSalaryLpa: filters.maxSalaryLpa || null },
    sources: apifyResults.map(({source, jobs, error}) => ({source, count: jobs.length, error})),
  });
});
