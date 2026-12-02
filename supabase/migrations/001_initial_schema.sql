create extension if not exists pgcrypto;

create table if not exists public.profiles (
 user_id uuid primary key references auth.users(id) on delete cascade,
 full_name text,
 salary_min integer not null default 600000,
 salary_max integer not null default 800000,
 preferred_locations text[] not null default array['Mumbai','Remote'],
 target_roles text[] not null default array['Python Backend Developer','Django/DRF Developer','Backend Software Engineer','AI Backend/GenAI Engineer'],
 experience_years numeric,
 approval_required boolean not null default true,
 created_at timestamptz not null default now()
);
create table if not exists public.jobs (
 id uuid primary key default gen_random_uuid(),
 source text not null, source_job_id text not null, title text not null,
 company text, location text, work_mode text, salary text, description text,
 apply_url text, posted_at timestamptz, discovered_at timestamptz not null default now(),
 unique(source,source_job_id)
);
create table if not exists public.saved_jobs (
 user_id uuid not null references auth.users(id) on delete cascade,
 job_id uuid not null references public.jobs(id) on delete cascade,
 created_at timestamptz not null default now(), primary key(user_id,job_id)
);
create table if not exists public.resumes (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 storage_path text not null, original_filename text not null,
 extracted_text text, uploaded_at timestamptz not null default now()
);
create table if not exists public.applications (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 job_id uuid not null references public.jobs(id) on delete cascade,
 status text not null default 'ready_for_review' check(status in ('ready_for_review','approved','submitted','rejected','withdrawn')),
 resume_path text, cover_letter text, answers jsonb not null default '{}'::jsonb,
 final_submission_approved_at timestamptz, submitted_at timestamptz,
 created_at timestamptz not null default now(),
 check(status <> 'submitted' or final_submission_approved_at is not null)
);
create index if not exists applications_job_id_idx on public.applications(job_id);
create index if not exists resumes_user_id_idx on public.resumes(user_id);
create index if not exists saved_jobs_job_id_idx on public.saved_jobs(job_id);

alter table public.profiles enable row level security;
alter table public.jobs enable row level security;
alter table public.saved_jobs enable row level security;
alter table public.resumes enable row level security;
alter table public.applications enable row level security;

create policy profiles_select_own on public.profiles for select to authenticated using(user_id=(select auth.uid()));
create policy profiles_update_own on public.profiles for update to authenticated using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));
create policy jobs_read_authenticated on public.jobs for select to authenticated using(true);
create policy saved_jobs_own on public.saved_jobs for all to authenticated using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));
create policy resumes_own on public.resumes for all to authenticated using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));
create policy applications_own on public.applications for all to authenticated using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
 insert into public.profiles(user_id) values(new.id) on conflict(user_id) do nothing;
 return new;
end; $$;
revoke all on function public.handle_new_user() from public,anon,authenticated;
grant execute on function public.handle_new_user() to service_role;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
for each row execute procedure public.handle_new_user();

-- Storage setup (Dashboard): create a PRIVATE bucket named private-resumes.
-- Then add authenticated INSERT/SELECT/DELETE policies on storage.objects scoped to
-- bucket_id='private-resumes' AND (storage.foldername(name))[1]=(select auth.uid())::text.
