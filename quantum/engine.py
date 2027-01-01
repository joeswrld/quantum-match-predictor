"""Amplitude estimation of Over/Under 1.5 goals. Research only: ideal or noisy SIMULATOR, never hardware.

Assumptions: Dixon-Coles adjusted Poisson scores; total goals of 7 or more share one basis state.
"""
import math, time
import numpy as np
from qiskit import QuantumCircuit, transpile
from qiskit.circuit.library import StatePreparation
from qiskit.quantum_info import Statevector
from qiskit_aer import AerSimulator
from qiskit_aer.noise import NoiseModel, depolarizing_error
from qiskit_aer.primitives import SamplerV2
from qiskit_algorithms import EstimationProblem, IterativeAmplitudeEstimation
from qiskit.transpiler import generate_preset_pass_manager

BASIS = ["rz", "sx", "x", "cx"]

def total_goals(lambda_home, lambda_away, rho=-0.08, bins=8):
    if not all(math.isfinite(v) and 0 <= v <= 10 for v in (lambda_home, lambda_away)):
        raise ValueError("expected goals must be between 0 and 10")
    lh, la = lambda_home, lambda_away
    rho = min(max(rho, -1 / lh if lh else -1, -1 / la if la else -1), 1 / (lh * la) if lh * la else 1, 1)
    tau = {(0, 0): 1 - lh * la * rho, (0, 1): 1 + lh * rho, (1, 0): 1 + la * rho, (1, 1): 1 - rho}
    pmf = lambda k, m: math.exp(-m) * m**k / math.factorial(k)
    p = np.zeros(bins)
    for h in range(40):
        for a in range(40):
            # the two tail states keep parity: 6 holds even totals from 6, 7 holds odd totals from 7
            t = h + a
            p[t if t < bins else bins - 2 + t % 2] += pmf(h, lh) * pmf(a, la) * tau.get((h, a), 1)
    return p / p.sum()

def validate(probs):
    p = np.asarray(probs, float)
    if p.shape != (8,) or not np.isfinite(p).all() or (p < 0).any() or abs(p.sum() - 1) > 1e-9:
        raise ValueError("need 8 non-negative probabilities that add to 1")
    return p

def circuit(probs, event):
    """State preparation on qubits 0-2, then an oracle marking qubit 3 when the event happens."""
    qc = QuantumCircuit(4)
    qc.append(StatePreparation(np.sqrt(validate(probs))), [0, 1, 2])
    # under 1.5 means total 0 or 1, i.e. bits 1 and 2 are both 0
    if event in ("odd", "even"):  # parity of the total is qubit 0
        qc.cx(0, 3)
        if event == "even":
            qc.x(3)
        return qc
    if event not in ("over_1_5", "under_1_5"):
        raise ValueError(f"unsupported event {event}")
    qc.x([1, 2]); qc.ccx(1, 2, 3); qc.x([1, 2])
    if event == "over_1_5":
        qc.x(3)
    return qc

def exact(probs, event):
    if event in ("odd", "even"):
        return float(validate(probs)[event == "odd"::2].sum())
    under = float(validate(probs)[:2].sum())
    return under if event == "under_1_5" else 1 - under

def monte_carlo(probs, event, samples, seed):
    return float(np.random.default_rng(seed).binomial(samples, min(1, max(0, exact(probs, event)))) / samples)

def estimate(probs, event, epsilon=0.01, alpha=0.05, shots=1000, seed=7, noise=0.0):
    options = {"seed_simulator": seed}
    if noise:
        model = NoiseModel()
        model.add_all_qubit_quantum_error(depolarizing_error(noise, 2), ["cx"])
        model.add_all_qubit_quantum_error(depolarizing_error(noise / 10, 1), ["sx", "x"])
        options["noise_model"] = model
    qc = circuit(probs, event)
    iae = IterativeAmplitudeEstimation(
        epsilon, alpha,
        sampler=SamplerV2(default_shots=shots, seed=seed, options={"backend_options": options}),
        transpiler=generate_preset_pass_manager(1, AerSimulator(), basis_gates=BASIS, seed_transpiler=seed),
    )
    start = time.perf_counter()
    r = iae.estimate(EstimationProblem(state_preparation=qc, objective_qubits=[3]))
    flat = transpile(qc, basis_gates=BASIS, seed_transpiler=seed)
    return {
        "estimate": float(r.estimation),
        "interval": [float(x) for x in r.confidence_interval],
        "oracle_queries": int(r.num_oracle_queries),
        "grover_powers": [int(k) for k in r.powers],
        "qubits": 4,
        "state_prep_depth": flat.depth(),
        "execution_ms": round((time.perf_counter() - start) * 1000),
        "backend": "aer_simulator",
        "is_hardware": False,
    }

def verify(probs, event, result, tolerance=0.01, noise=0.0):
    """Recomputes everything from the input probabilities without trusting the estimator."""
    p = validate(probs)
    state = Statevector(circuit(p, event))
    joint = state.probabilities()  # index bit 3 is the objective qubit
    marginal = joint[:8] + joint[8:]
    wanted = {"under_1_5": lambda t: t < 2, "over_1_5": lambda t: t >= 2,
              "odd": lambda t: t % 2 == 1, "even": lambda t: t % 2 == 0}[event]
    truth = math.fsum(p[t] for t in range(8) if wanted(t))
    lo, hi = result["interval"]
    error = abs(result["estimate"] - truth)
    checks = {
        "state_preparation": bool(np.allclose(marginal, p, atol=1e-9)),
        "oracle": abs(float(state.probabilities([3])[1]) - truth) < 1e-9,
        "in_range": 0 <= lo <= result["estimate"] <= hi <= 1,
        "interval_contains_exact": lo - 1e-9 <= truth <= hi + 1e-9,
        "error_within_tolerance": error <= tolerance,
    }
    return {
        "exact": truth, "absolute_error": error,
        "relative_error": error / truth if truth else None,
        "checks": checks, "noisy": noise > 0,
        "status": "VERIFIED" if all(checks.values()) else "FAILED",
    }

def run(lambda_home, lambda_away, event="over_1_5", seed=7, noise=0.0, samples=10000):
    """Never raises: a failure is reported so the classical engine carries on."""
    try:
        p = total_goals(lambda_home, lambda_away)
        result = estimate(p, event, seed=seed, noise=noise)
        return {
            "algorithm": "iterative_amplitude_estimation", "event": event,
            "config": {"lambda_home": lambda_home, "lambda_away": lambda_away, "seed": seed, "noise": noise},
            "quantum": result, "classical_mc": monte_carlo(p, event, samples, seed),
            "mc_samples": samples, "verification": verify(p, event, result, noise=noise),
        }
    except Exception as e:  # reported, not hidden
        return {"event": event, "verification": {"status": "ERROR"}, "error": f"{type(e).__name__}: {e}"}

if __name__ == "__main__":
    import json, sys
    h, a = map(float, sys.argv[1:3])
    print(json.dumps([run(h, a, e) for e in ("over_1_5", "under_1_5")], indent=2))
