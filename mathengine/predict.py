"""Traceable prediction report: python -m mathengine.predict LAMBDA_HOME LAMBDA_AWAY [RUNS]"""
import json, math, os, sys, time, urllib.request
from mathengine import core
from quantum import engine

RHO, VERSION = -0.08, "mathengine-1"

def independent(lh, la, rho):
    """Closed forms that share no code with the score matrix."""
    t = lh + la
    under = math.exp(-t) * (1 + t + lh * la * rho)
    odd = (1 - math.exp(-2 * t)) / 2 + 2 * lh * la * rho * math.exp(-t)
    return {"over_0_5": 1 - math.exp(-t) * (1 - lh * la * rho), "over_1_5": 1 - under,
            "under_1_5": under, "odd": odd, "even": 1 - odd}

def predict(lh, la, runs=1_000_000, seed=7):
    matrix, tail = core.score_matrix(lh, la, RHO)
    exact, check = core.markets(matrix), independent(lh, la, RHO)
    start = time.perf_counter()
    mc = core.simulate(matrix, runs, seed)
    seconds = time.perf_counter() - start
    quantum = {e: engine.run(lh, la, e, seed=seed) for e in ("over_1_5", "under_1_5", "odd", "even")}
    report = {
        "analytic_agreement": all(abs(exact[k] - v) < 1e-9 for k, v in check.items()),
        "simulation_agreement": all(abs(mc[k]["p"] - v) <= 5 * mc[k]["se"] + 1e-12 for k, v in check.items()),
        "quantum_agreement": all(q["verification"]["status"] == "VERIFIED" for q in quantum.values()),
    }
    required = report["analytic_agreement"] and report["simulation_agreement"]
    gate = "REJECT" if not required else "PASS" if report["quantum_agreement"] else "CAUTION"
    return {"version": VERSION, "inputs": {"lambda_home": lh, "lambda_away": la, "rho": RHO, "seed": seed},
            "exact": exact, "truncated_mass": tail, "simulation": {"runs": runs, "seconds": round(seconds, 2), **mc},
            "quantum": {e: {"estimate": q["quantum"]["estimate"], "error": q["verification"]["absolute_error"]}
                        for e, q in quantum.items() if "quantum" in q},
            "verification": {**report, "gate": gate}}

def save(fixture_id, report):
    """Stores the report; needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY."""
    key = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
    row = {"fixture_id": fixture_id, "engine_version": report["version"], "inputs": report["inputs"],
           "outputs": report, "gate": report["verification"]["gate"]}
    urllib.request.urlopen(urllib.request.Request(
        f"{os.environ['SUPABASE_URL']}/rest/v1/mathematical_verification_reports", json.dumps(row).encode(),
        {"apikey": key, "Authorization": f"Bearer {key}", "Content-Type": "application/json"}), timeout=30).close()

if __name__ == "__main__":
    lh, la = map(float, sys.argv[1:3])
    report = predict(lh, la, int(sys.argv[3]) if len(sys.argv) > 3 else 1_000_000)
    if len(sys.argv) > 4:  # fixture id
        save(sys.argv[4], report)
    print(json.dumps(report))
