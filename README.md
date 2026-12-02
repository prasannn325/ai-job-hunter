# AI Job Hunter

Mobile-first job-search assistant for backend and AI engineering roles.

- Supabase email/password sign-up and login
- Google OAuth sign-in / first-time sign-up (enable Google provider in Supabase Auth)
- Private PDF/TXT resume upload
- Public job discovery from Arbeitnow and Remotive
- Keyword/resume relevance scoring
- Flexible package preference: negotiable by default; salary is not a hard filter
- Save jobs and prepare application drafts for human review
- Portal shortcuts; no protected-site scraping or automatic external submissions

## Deploy
The frontend is in `frontend/`. The Supabase schema and Edge Functions are in `supabase/`.
Use `frontend/config.js` for the Supabase project URL and browser-safe publishable key. It contains no service-role secret.
Run the SQL migration, create the private `private-resumes` bucket with user-folder policies, deploy both Edge Functions with JWT verification, and host the frontend on Vercel.

## Google OAuth setup
In Supabase Dashboard → Authentication → Providers → Google, enable Google and add the Google OAuth Client ID and Client Secret from Google Cloud Console. Add the deployed site URL and its `https://<project-ref>.supabase.co/auth/v1/callback` callback URL to the Google OAuth client. Add the deployed site URL to Supabase Auth URL Configuration → Redirect URLs. Google OAuth cannot complete until these provider credentials and URLs are configured.

## Security
RLS is enabled on user-owned tables. Resume storage must remain private. Never expose a service-role key. Application drafts do not submit applications.
