import numpy as np, pytest
from qiskit.quantum_info import Statevector
from quantum import engine as q

EVENTS = ["over_1_5", "under_1_5"]

@pytest.mark.parametrize("total", range(8))
def test_parity_oracles(total):
    for event, wanted in (("odd", total % 2), ("even", 1 - total % 2)):
        marked = Statevector(q.circuit(np.eye(8)[total], event)).probabilities([3])[1]
        assert marked == pytest.approx(wanted)

@pytest.mark.parametrize("event", ["odd", "even"])
def test_parity_estimate(event):
    p = q.total_goals(2.1, 1.3)
    assert q.verify(p, event, q.estimate(p, event))["status"] == "VERIFIED"

@pytest.mark.parametrize("total", range(8))
def test_oracle_on_every_basis_state(total):
    p = np.eye(8)[total]
    for event in EVENTS:
        marked = Statevector(q.circuit(p, event)).probabilities([3])[1]
        assert marked == pytest.approx(float((total >= 2) == (event == "over_1_5")))

@pytest.mark.parametrize("p", [[.25, .25, .5, 0, 0, 0, 0, 0], [.1, .2, .3, .2, .1, .05, .03, .02], [.125] * 8])
@pytest.mark.parametrize("event", EVENTS)
def test_known_distributions(p, event):
    r = q.estimate(p, event)
    assert q.verify(p, event, r)["status"] == "VERIFIED"

def test_over_and_under_add_to_one():
    p = q.total_goals(1.4, 1.1)
    assert q.exact(p, EVENTS[0]) + q.exact(p, EVENTS[1]) == pytest.approx(1)

def test_monte_carlo_close_to_exact():
    p = q.total_goals(1.4, 1.1)
    assert abs(q.monte_carlo(p, "over_1_5", 100_000, 1) - q.exact(p, "over_1_5")) < 0.006

def test_reproducible():
    a, b = (q.run(1.4, 1.1)["quantum"] for _ in range(2))
    assert (a["estimate"], a["interval"]) == (b["estimate"], b["interval"])

def test_wrong_estimate_fails_verification():
    p = q.total_goals(1.4, 1.1)
    bad = {"estimate": 0.2, "interval": [0.19, 0.21]}
    assert q.verify(p, "over_1_5", bad)["status"] == "FAILED"

def test_noise_is_not_passed_silently():
    r = q.run(1.4, 1.1, noise=0.05)
    assert r["verification"]["status"] == "FAILED"

def test_bad_input_returns_error():
    assert q.run(float("nan"), 1)["verification"]["status"] == "ERROR"
