"""Runs experiments and saves them to quantum_experiments.

python -m quantum.record FIXTURE_ID "Home v Away" LAMBDA_HOME LAMBDA_AWAY
Saves when SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are set, otherwise prints the rows.
"""
import json, os, sys, urllib.request
from datetime import datetime, timezone
from quantum import engine

def rows(fixture_id, name, lambda_home, lambda_away):
    out = []
    for event in ("over_1_5", "under_1_5", "odd", "even"):
        r = engine.run(lambda_home, lambda_away, event)
        q, v = r.get("quantum", {}), r["verification"]
        out.append({
            "name": f"{name}: {event.replace('_1_5', ' 1.5')}",
            "algorithm": "iterative_amplitude_estimation",
            "backend": "aer_simulator",
            "qubit_count": q.get("qubits"),
            "shot_count": 1000,
            "status": "failed" if "error" in r else "completed",
            "configuration": {**r.get("config", {}), "fixture_id": fixture_id, "event": event, "epsilon": 0.01, "alpha": 0.05},
            "result_summary": r,
            "completed_at": datetime.now(timezone.utc).isoformat(),
            "data_source": "qiskit_aer_simulator",
        })
    return out

def save(data):
    url, key = os.environ["SUPABASE_URL"], os.environ["SUPABASE_SERVICE_ROLE_KEY"]
    request = urllib.request.Request(
        f"{url}/rest/v1/quantum_experiments", json.dumps(data).encode(),
        {"apikey": key, "Authorization": f"Bearer {key}", "Content-Type": "application/json"},
    )
    urllib.request.urlopen(request, timeout=30).close()

if __name__ == "__main__":
    fixture_id, name, home, away = sys.argv[1:5]
    data = rows(fixture_id, name, float(home), float(away))
    if os.environ.get("SUPABASE_SERVICE_ROLE_KEY"):
        save(data)
        print(f"saved {len(data)} experiments")
    else:
        print(json.dumps(data, indent=2))
