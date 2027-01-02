"""Football probability mathematics. Missing inputs give None, never zero."""
import math
import numpy as np
from scipy.optimize import minimize, minimize_scalar
from scipy.special import gammaln

# ---- data features ----
def mean(values):
    v = [x for x in values if x is not None]
    return sum(v) / len(v) if v else None

def weighted_form(performance, days_ago, gamma=0.01):
    w = np.exp(-gamma * np.asarray(days_ago, float))
    return float(np.dot(w, performance) / w.sum())

def strength(team_average, league_average):
    """Attack (goals for): above 1 is better. Defence (goals against): above 1 is WORSE."""
    return None if team_average is None or not league_average else team_average / league_average

def player_contribution(stats, betas):
    if any(stats.get(k) is None for k in betas):
        return None
    return sum(b * stats[k] for k, b in betas.items())

def expected_goals(league_average, attack, opponent_defence):
    return league_average * attack * opponent_defence

def fit_poisson_regression(x, goals, ridge=1.0):
    """log(lambda) = b0 + b.x with an L2 penalty on the slopes."""
    z = np.column_stack([np.ones(len(x)), x])
    loss = lambda b: np.sum(np.exp(z @ b) - goals * (z @ b)) + 0.5 * ridge * np.sum(b[1:] ** 2)
    grad = lambda b: z.T @ (np.exp(z @ b) - goals) + ridge * np.r_[0, b[1:]]
    return minimize(loss, np.zeros(z.shape[1]), jac=grad, method="BFGS").x

# ---- scorelines ----
def poisson_pmf(k, lam):
    k = np.asarray(k)
    if lam == 0:
        return (k == 0).astype(float)
    return np.exp(k * math.log(lam) - lam - gammaln(k + 1))  # log space avoids overflow

def score_matrix(lh, la, rho=0.0, max_goals=30, tolerance=1e-9):
    """Returns the normalised matrix and the probability mass lost to truncation."""
    if not all(math.isfinite(v) and v >= 0 for v in (lh, la)):
        raise ValueError("expected goals must be finite and not negative")
    k = np.arange(max_goals + 1)
    m = np.outer(poisson_pmf(k, lh), poisson_pmf(k, la))
    tail = max(0.0, 1 - float(m.sum()))
    if tail > tolerance:
        raise ValueError(f"truncation loses {tail:.2e}: raise max_goals")
    tau = np.array([[1 - lh * la * rho, 1 + lh * rho], [1 + la * rho, 1 - rho]])
    if (tau < 0).any():
        raise ValueError("rho makes a probability negative")
    m[:2, :2] *= tau
    return m / m.sum(), tail

def markets(m):
    h, a = np.indices(m.shape)
    g = h + a
    totals = np.bincount(g.ravel(), m.ravel())
    n = np.arange(len(totals))
    e = float(n @ totals)
    return {
        "over_0_5": float(m[g >= 1].sum()), "over_1_5": float(m[g >= 2].sum()),
        "under_1_5": float(m[g <= 1].sum()), "odd": float(m[g % 2 == 1].sum()),
        "even": float(m[g % 2 == 0].sum()), "expected_total": e,
        "variance_total": float((n - e) ** 2 @ totals),
        "most_likely": [int(i) for i in np.unravel_index(m.argmax(), m.shape)],
    }

def fit_rho(home_goals, away_goals, lh, la):
    """Maximum likelihood estimate of the Dixon-Coles rho."""
    h, a = np.asarray(home_goals), np.asarray(away_goals)
    def negative(rho):
        tau = np.ones(len(h))
        for (i, j), t in {(0, 0): 1 - lh * la * rho, (0, 1): 1 + lh * rho,
                          (1, 0): 1 + la * rho, (1, 1): 1 - rho + 0 * lh}.items():
            tau = np.where((h == i) & (a == j), t, tau)
        return np.inf if (tau <= 0).any() else -np.log(tau).sum()
    return float(minimize_scalar(negative, bounds=(-0.2, 0.2), method="bounded").x)

# ---- simulation ----
def wilson(successes, n, z=1.96):
    p, d = successes / n, 1 + z * z / n
    centre = (p + z * z / (2 * n)) / d
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return [centre - half, centre + half]

def simulate(m, runs, seed=7, batch=5_000_000):
    """Draws every scoreline individually from the matrix, in batches."""
    h, a = np.indices(m.shape)
    g = (h + a).ravel()
    cdf = np.cumsum(m.ravel())
    cdf[-1] = 1.0
    rng = np.random.default_rng(seed)
    counts, done = np.zeros(g.max() + 1, dtype=np.int64), 0
    while done < runs:
        size = min(batch, runs - done)
        counts += np.bincount(g[np.searchsorted(cdf, rng.random(size), side="right")], minlength=len(counts))
        done += size
    n = np.arange(len(counts))
    hits = {"over_0_5": counts[1:].sum(), "over_1_5": counts[2:].sum(), "under_1_5": counts[:2].sum(),
            "odd": counts[n % 2 == 1].sum(), "even": counts[n % 2 == 0].sum()}
    return {k: {"p": int(c) / runs, "ci95": wilson(int(c), runs), "se": math.sqrt(c / runs * (1 - c / runs) / runs)}
            for k, c in hits.items()}

# ---- Bayesian, calibration, scenarios, evaluation ----
def gamma_poisson(goals, prior_shape=1.35, prior_rate=1.0):
    """Posterior of a scoring rate; the prior pulls small samples towards the league."""
    shape, rate = prior_shape + sum(goals), prior_rate + len(goals)
    return {"mean": shape / rate, "shape": shape, "rate": rate}

def platt(p, y):
    x = np.log(np.clip(p, 1e-9, 1 - 1e-9) / (1 - np.clip(p, 1e-9, 1 - 1e-9)))
    loss = lambda w: np.sum(np.logaddexp(0, w[0] + w[1] * x) - y * (w[0] + w[1] * x))
    w = minimize(loss, [0.0, 1.0], method="BFGS").x
    return lambda q: 1 / (1 + np.exp(-(w[0] + w[1] * np.log(q / (1 - q)))))

def isotonic(p, y):
    """Pool adjacent violators."""
    blocks = []
    for x, v in sorted(zip(p, y)):
        blocks.append([float(v), 1, x])
        while len(blocks) > 1 and blocks[-2][0] / blocks[-2][1] >= blocks[-1][0] / blocks[-1][1]:
            s, n, top = blocks.pop()
            blocks[-1] = [blocks[-1][0] + s, blocks[-1][1] + n, top]
    return lambda q: next((s / n for s, n, top in blocks if q <= top), blocks[-1][0] / blocks[-1][1])

def scenario_mix(scenarios, rho=0.0):
    """scenarios: (weight, lambda_home, lambda_away). Weights must add to 1."""
    if abs(sum(w for w, _, _ in scenarios) - 1) > 1e-9 or any(w < 0 for w, _, _ in scenarios):
        raise ValueError("scenario weights must be non-negative and add to 1")
    return markets(sum(w * score_matrix(h, a, rho)[0] for w, h, a in scenarios))

def evaluate(p, y, bins=10):
    p, y = np.asarray(p, float), np.asarray(y, float)
    q = np.clip(p, 1e-12, 1 - 1e-12)
    which = np.minimum((p * bins).astype(int), bins - 1)
    return {
        "brier": float(np.mean((p - y) ** 2)), "log_loss": float(-np.mean(y * np.log(q) + (1 - y) * np.log(1 - q))),
        "mae": float(np.mean(np.abs(p - y))), "rmse": float(np.sqrt(np.mean((p - y) ** 2))),
        "ece": float(sum(np.mean(which == b) * abs(y[which == b].mean() - p[which == b].mean()) for b in set(which))),
    }

# ---- maximum likelihood amplitude estimation ----
def mlae(probability, powers=(0, 1, 2, 4, 8, 16), shots=1000, seed=7):
    """Samples the ideal Grover statistics sin^2((2k+1)theta); no circuit or noise."""
    rng = np.random.default_rng(seed)
    theta = math.asin(math.sqrt(probability))
    hits = [rng.binomial(shots, math.sin((2 * k + 1) * theta) ** 2) for k in powers]
    grid = np.linspace(1e-6, math.pi / 2 - 1e-6, 200_001)
    ll = sum(h * np.log(np.sin((2 * k + 1) * grid) ** 2 + 1e-300)
             + (shots - h) * np.log(np.cos((2 * k + 1) * grid) ** 2 + 1e-300) for k, h in zip(powers, hits))
    return {"estimate": float(math.sin(grid[ll.argmax()]) ** 2), "oracle_queries": shots * sum(powers)}
