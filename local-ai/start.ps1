$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot
if (-not (Test-Path ".venv")) { py -3 -m venv .venv }
& ".\.venv\Scripts\python.exe" -m pip install -r requirements.txt
Write-Host "Starting AI Job Hunter local bridge on 127.0.0.1:8787 ..."
& ".\.venv\Scripts\python.exe" -m uvicorn app:app --host 127.0.0.1 --port 8787
