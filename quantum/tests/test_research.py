import numpy as np
from quantum import research as r

def test_qaoa_finds_the_best_subset():
    costs = r.qubo_costs(np.array([0.9, 0.8, 0.1, 0.05]), np.zeros((4, 4)), k=2)
    out = r.qaoa(costs)
    assert out["optimum"] == 0b0011 and out["choice"] == out["optimum"]

def test_kernel_is_valid_and_split_by_time():
    x = np.random.default_rng(1).uniform(size=(20, 3))
    k = r.quantum_kernel(x, x)
    assert np.allclose(np.diag(k), 1) and np.allclose(k, k.T) and np.linalg.eigvalsh(k).min() > -1e-9
    out = r.compare(x, x[:, 0] > 0.5)
    assert (out["train"], out["test"]) == (14, 6)
