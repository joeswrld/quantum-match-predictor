import math
from fractions import Fraction
import numpy as np, pytest
from mathengine import core, predict

@pytest.mark.parametrize("lh,la", [(0, 0), (0.05, 0.02), (1.4, 1.1), (6, 5)])
def test_matrix_matches_closed_forms(lh, la):
    m, tail = core.score_matrix(lh, la, -0.02, max_goals=40)
    got = core.markets(m)
    assert m.sum() == pytest.approx(1) and tail < 1e-9
    for k, v in predict.independent(lh, la, -0.02).items():
        assert got[k] == pytest.approx(v, abs=1e-9)

def test_poisson_against_exact_arithmetic():
    series = sum(Fraction(1, math.factorial(i)) for i in range(40))  # e, computed exactly
    assert core.poisson_pmf(3, 1.0) == pytest.approx(float(1 / series / 6), rel=1e-12)

def test_invalid_inputs_are_refused():
    for bad in [(-1, 1), (float("nan"), 1)]:
        with pytest.raises(ValueError):
            core.score_matrix(*bad)
    with pytest.raises(ValueError):
        core.score_matrix(9, 9, max_goals=10)
    with pytest.raises(ValueError):
        core.scenario_mix([(0.5, 1, 1)])

def test_features_and_missing_data():
    assert core.mean([2, None, 4]) == 3 and core.mean([None]) is None
    assert core.weighted_form([1, 0], [0, 0]) == 0.5
    assert core.expected_goals(1.5, core.strength(2, 1), core.strength(1, 2)) == 1.5
    assert core.player_contribution({"xg": None}, {"xg": 1}) is None

def test_regression_and_rho_recover_known_values():
    rng = np.random.default_rng(1)
    x = rng.normal(size=(20000, 1))
    b = core.fit_poisson_regression(x, rng.poisson(np.exp(0.2 + 0.3 * x[:, 0])))
    assert b == pytest.approx([0.2, 0.3], abs=0.03)
    m, _ = core.score_matrix(1.4, 1.1, -0.1)
    draw = rng.choice(m.size, 200000, p=m.ravel())
    h, a = np.unravel_index(draw, m.shape)
    assert core.fit_rho(h, a, 1.4, 1.1) == pytest.approx(-0.1, abs=0.02)

def test_bayes_calibration_scenarios_and_scores():
    assert core.gamma_poisson([2, 2], 1, 1)["mean"] == pytest.approx(5 / 3)
    iso = core.isotonic([0.1, 0.2, 0.3, 0.4], [1, 0, 1, 1])
    assert iso(0.15) == 0.5 and iso(0.4) == 1
    p = np.repeat([0.2, 0.8], 500)
    y = np.r_[np.arange(500) < 100, np.arange(500) < 400].astype(float)
    assert core.platt(p, y)(0.8) == pytest.approx(0.8, abs=0.01)
    assert core.evaluate(p, y)["ece"] == pytest.approx(0, abs=1e-9)
    mix = core.scenario_mix([(0.5, 1, 1), (0.5, 2, 1)])
    parts = [core.markets(core.score_matrix(h, 1)[0])["odd"] for h in (1, 2)]
    assert mix["odd"] == pytest.approx(sum(parts) / 2)

def test_mlae():
    assert core.mlae(0.72)["estimate"] == pytest.approx(0.72, abs=0.005)

def test_full_report_passes():
    assert predict.predict(1.4, 1.1, 200_000)["verification"]["gate"] == "PASS"
