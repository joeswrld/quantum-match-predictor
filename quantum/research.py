"""QAOA feature selection and a quantum kernel. Research prototypes on an exact statevector simulator."""
import itertools
import numpy as np
from qiskit.circuit.library import qaoa_ansatz, zz_feature_map
from qiskit.quantum_info import SparsePauliOp, Statevector
from scipy.optimize import minimize

def qubo_costs(relevance, redundancy, k, penalty=2.0):
    """Cost of every subset (bit i = feature i): reward relevance, punish overlap and a wrong size."""
    n = len(relevance)
    bits = (np.arange(2**n)[:, None] >> np.arange(n)) & 1
    pairs = np.einsum("bi,ij,bj->b", bits, np.triu(redundancy, 1), bits)
    return -bits @ relevance + pairs + penalty * (bits.sum(1) - k) ** 2

def qaoa(costs, reps=2, seed=7):
    n = int(np.log2(len(costs)))
    # diagonal cost Hamiltonian as Pauli Z strings; the ansatz supplies the X mixer
    terms = []
    for mask in range(2**n):
        signs = np.array([(-1) ** bin(mask & b).count("1") for b in range(2**n)])
        c = float(signs @ costs) / 2**n
        if abs(c) > 1e-12:
            terms.append(("".join("Z" if mask >> i & 1 else "I" for i in reversed(range(n))), c))
    circuit = qaoa_ansatz(SparsePauliOp.from_list(terms), reps=reps)
    probs = lambda x: Statevector(circuit.assign_parameters(x)).probabilities()
    rng = np.random.default_rng(seed)
    best = min((minimize(lambda x: float(probs(x) @ costs), rng.uniform(0, 1, circuit.num_parameters), method="COBYLA")
                for _ in range(3)), key=lambda r: r.fun)
    p = probs(best.x)
    # result extraction as on a device: measure, then keep the cheapest subset seen
    seen = rng.choice(len(p), size=100, p=p / p.sum())
    pick = min(seen, key=lambda b: costs[b])
    return {"choice": int(pick), "optimum": int(costs.argmin()), "p_optimum": float(p[costs.argmin()])}

def quantum_kernel(a, b):
    fmap = zz_feature_map(a.shape[1], reps=2)
    states = lambda x: np.array([Statevector(fmap.assign_parameters(row)).data for row in x])
    return np.abs(states(a) @ states(b).conj().T) ** 2

def compare(features, outcomes, train_share=0.7, ridge=1.0):
    """Rows must be in date order: train on the earlier ones, test on the later ones."""
    x, y = np.asarray(features, float), np.asarray(outcomes, float)
    cut = int(len(x) * train_share)
    lo, span = x[:cut].min(0), np.ptp(x[:cut], axis=0) + 1e-12  # scaling learnt from training rows only
    x = (x - lo) / span
    def score(k_train, k_test):
        weights = np.linalg.solve(k_train + ridge * np.eye(cut), y[:cut] - y[:cut].mean())
        return float(np.mean((k_test @ weights + y[:cut].mean() >= 0.5) == y[cut:]))
    linear = lambda u: u @ x[:cut].T + 1
    return {
        "quantum_accuracy": score(quantum_kernel(x[:cut], x[:cut]), quantum_kernel(x[cut:], x[:cut])),
        "classical_accuracy": score(linear(x[:cut]), linear(x[cut:])),
        "train": cut, "test": len(x) - cut,
    }
