# AI Job Hunter

Mobile-first job-search assistant for backend and AI engineering roles.

## Features
- Supabase email/password authentication
- Private PDF/TXT resume upload with browser-side PDF text extraction
- Job discovery from public Arbeitnow and Remotive feeds
- Heuristic keyword/resume matching with location scoring
- Save jobs and prepare application drafts for review
- External portal shortcuts (LinkedIn, Naukri, Indeed, Wellfound, Foundit, Glassdoor, Cutshort, Instahyre, Hirist)
- PWA manifest for Android home-screen installation

## Stack
Static HTML/CSS/JS frontend · Supabase Auth/Postgres/Storage/Edge Functions · Vercel hosting.

## Setup
1. Run `supabase/migrations/001_initial_schema.sql` in the Supabase SQL editor.
2. Create a **private** Storage bucket named `private-resumes`, max 10 MB, PDF and TXT MIME types.
3. Copy `frontend/config.example.js` to `frontend/config.js`; set the Supabase URL and publishable key.
4. Deploy `job-search` and `prepare-application` Edge Functions with JWT verification enabled.
5. Deploy the contents of `frontend/` to Vercel.

Never put a service-role key in frontend code or commit it. The functions use Supabase's server-side environment secrets.

## Initial target profile
₹6–8 LPA · Mumbai and Remote · Python Backend, Django/DRF, Backend Software Engineer, AI Backend/GenAI Engineer.

## Limitations
Search ranking is keyword-based, not an embedding/LLM ranker. Salary data is often missing and is not a guaranteed strict filter. Portal shortcuts hand off to external sites; protected portals are not scraped and applications are never submitted automatically. Drafts require human review and approval.
