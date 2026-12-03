# AI Job Hunter — Local Ollama AI (Windows)

This local helper runs the JD-first application drafting model on your own laptop. No OpenAI API key is used. The browser sends selected job descriptions, your resume text and your career profile to this local service; it returns drafts which are saved to Supabase only after your authenticated app submits them.

## Recommended model for a 20 GB RAM / Intel UHD laptop

Use `qwen2.5:3b` (about 1.9 GB quantized download). It is a practical starting point for CPU-first inference and structured JSON. Generation for 25 jobs will be sequential and can take time. Avoid running a 7B+ model initially.

## 1. Install Ollama

Download and install Ollama for Windows: https://ollama.com/download/windows

Open PowerShell and run:

```powershell
ollama pull qwen2.5:3b
ollama run qwen2.5:3b
```

Wait for the model to download and verify it answers. Type `/bye` to exit the interactive session. Ollama normally stays running in the background and serves its local API on `http://127.0.0.1:11434`.

## 2. Start the local bridge

Install Python 3.11 or newer. Extract/clone this repository, open PowerShell in `local-ai`, then run:

```powershell
Set-ExecutionPolicy -Scope Process Bypass
.\start.ps1
```

The bridge listens only on `127.0.0.1:8787`; it is not exposed to your LAN or public internet. CORS is restricted to the production AI Job Hunter origin.

Check status in your browser: http://127.0.0.1:8787/health

## 3. Use in AI Job Hunter

Open https://ai-job-hunter-prashanpandey36-4877.vercel.app, sign in, upload your resume, save your career profile, and test the Ollama connection in the Local AI panel. Then select up to 25 jobs and choose Prepare selected applications. The local model drafts each application sequentially.

## Privacy and safety

- Resume text and selected job descriptions are sent from your browser to your own laptop's local bridge and then to Ollama running locally.
- The local bridge does not upload your resume or job data to an AI cloud provider.
- Application drafts are stored in your authenticated Supabase account after generation.
- The bridge binds only to loopback (127.0.0.1). Do not change it to 0.0.0.0 or expose port 8787 publicly.
- AI answers are drafts. Review every answer, especially years of experience, salary, notice period and work authorization. No portal submission is performed.
- Keep the local bridge running while generating. Laptop sleep/shutdown pauses local AI.
