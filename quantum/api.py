"""HTTP service that runs experiments for the website. The service role key stays on this server."""
import json, os, re, threading, urllib.request
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from quantum import record

app = FastAPI()
app.add_middleware(
    CORSMiddleware, allow_origins=os.environ.get("ALLOWED_ORIGIN", "*").split(","),
    allow_methods=["POST"], allow_headers=["content-type"],
)
busy = threading.Lock()  # one run at a time, so repeat clicks cannot create duplicates

class Run(BaseModel):
    fixture_id: str

def read(path):
    key = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
    request = urllib.request.Request(
        f"{os.environ['SUPABASE_URL']}/rest/v1/{path}", headers={"apikey": key, "Authorization": f"Bearer {key}"}
    )
    with urllib.request.urlopen(request, timeout=30) as response:
        return json.load(response)

@app.get("/")
def root():
    return {"service": "quantum-engine", "health": "/health", "run": "POST /run"}

@app.get("/health")
def health():
    return {"ok": True}

@app.post("/run")
def run(body: Run):
    """The caller names a fixture only; expected goals always come from the database."""
    fid = body.fixture_id
    if not re.fullmatch(r"[0-9a-f-]{36}", fid):
        raise HTTPException(400, "invalid fixture id")
    with busy:
        if read(f"quantum_experiments?select=id&configuration->>fixture_id=eq.{fid}&limit=1"):
            return {"saved": 0, "reused": True}
        found = read(
            "fixtures?select=kickoff_at,is_demo,home:teams!home_team_id(name),away:teams!away_team_id(name)"
            f"&id=eq.{fid}"
        )
        if not found or found[0]["is_demo"]:
            raise HTTPException(404, "unknown fixture")
        f = found[0]
        p = read(
            f"match_predictions?select=lambda_home,lambda_away&fixture_id=eq.{fid}&is_backtest=eq.false"
            f"&as_of=lt.{f['kickoff_at'].replace('+', '%2B')}&order=calculated_at.desc&limit=1"
        )
        if not p:
            raise HTTPException(404, "no prediction for this fixture")
        data = record.rows(fid, f"{f['home']['name']} v {f['away']['name']}", p[0]["lambda_home"], p[0]["lambda_away"])
        record.save(data)
    return {"saved": len(data), "reused": False}
