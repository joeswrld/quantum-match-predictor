"""Canonical (phase estimation) amplitude estimation on the Aer simulator."""
from qiskit.transpiler import generate_preset_pass_manager
from qiskit_aer import AerSimulator
from qiskit_aer.primitives import SamplerV2
from qiskit_algorithms import AmplitudeEstimation, EstimationProblem
from quantum import engine

def estimate(probs, event, eval_qubits=5, shots=2000, seed=7):
    ae = AmplitudeEstimation(
        eval_qubits,
        sampler=SamplerV2(default_shots=shots, seed=seed, options={"backend_options": {"seed_simulator": seed}}),
        transpiler=generate_preset_pass_manager(1, AerSimulator(), basis_gates=engine.BASIS, seed_transpiler=seed),
    )
    r = ae.estimate(EstimationProblem(engine.circuit(probs, event), objective_qubits=[3]))
    return {"estimate": float(r.mle), "grid_estimate": float(r.estimation), "queries": int(r.num_oracle_queries)}
