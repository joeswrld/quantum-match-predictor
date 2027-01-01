"""QAOA feature selection, quantum kernel and logistic baseline on a real backtest sample.

The sample is every 14th finished poisson-v2 backtest match, in kickoff order. Run: python -m quantum.real_data
"""
from pathlib import Path
import numpy as np
from scipy.optimize import minimize
from quantum import research

NAMES = ["lambda_home", "lambda_away", "total", "difference", "completeness"]

def load():
    d = np.loadtxt(Path(__file__).parent / "data/backtest_sample.csv", delimiter=",", skiprows=1)
    h, a, c = d[:, 0] / 100, d[:, 1] / 100, d[:, 2] / 100
    return np.column_stack([h, a, h + a, h - a, c]), d[:, 3]

def brier(p, y):
    return float(np.mean((p - y) ** 2))

def logistic(x_train, y_train, x_test):
    mean, sd = x_train.mean(0), x_train.std(0) + 1e-12
    design = lambda x: np.column_stack([np.ones(len(x)), (x - mean) / sd])
    z = design(x_train)
    loss = lambda w: np.sum(np.logaddexp(0, z @ w) - y_train * (z @ w)) + 0.5 * np.sum(w[1:] ** 2)
    return 1 / (1 + np.exp(-design(x_test) @ minimize(loss, np.zeros(z.shape[1]), method="BFGS").x))

def run():
    x, y = load()
    cut = int(len(x) * 0.7)
    corr = np.nan_to_num(np.abs(np.corrcoef(np.column_stack([x[:cut], y[:cut]]).T)))  # training rows only
    costs = research.qubo_costs(corr[-1, :-1], 0.3 * corr[:-1, :-1], k=2)
    q = research.qaoa(costs)
    chosen = [i for i in range(len(NAMES)) if q["choice"] >> i & 1]
    return {
        "matches": len(x),
        "qaoa_features": [NAMES[i] for i in chosen],
        "qaoa_found_optimum": q["choice"] == q["optimum"],
        "p_optimum": round(q["p_optimum"], 3),
        "kernel": research.compare(x[:, chosen], y),
        "base_rate_accuracy": float(np.mean((y[:cut].mean() >= 0.5) == y[cut:])),
        "base_rate_brier": brier(y[:cut].mean(), y[cut:]),
        "logistic_brier": brier(logistic(x[:cut], y[:cut], x[cut:]), y[cut:]),
    }

if __name__ == "__main__":
    print(run())
