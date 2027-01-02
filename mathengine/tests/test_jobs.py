import pytest
from mathengine import core, standard_ae, workers
from quantum import engine

M = core.score_matrix(1.4, 1.1, -0.08)[0]

def test_resumed_job_equals_uninterrupted_job(tmp_path):
    a = str(tmp_path / "a.json")
    part = workers.run(M, 300_000, a, batch=100_000, stop_after=1)
    assert part["completed"] == 100_000 and not part["finished"]
    resumed = workers.run(M, 300_000, a, batch=100_000)
    straight = workers.run(M, 300_000, str(tmp_path / "b.json"), batch=100_000)
    assert resumed["finished"] and resumed["p"] == straight["p"]
    with pytest.raises(ValueError):
        workers.run(M, 400_000, a)

def test_standard_amplitude_estimation():
    p = engine.total_goals(1.4, 1.1)
    assert standard_ae.estimate(p, "over_1_5")["estimate"] == pytest.approx(engine.exact(p, "over_1_5"), abs=0.02)

def test_noise_pushes_the_estimate_away_from_the_truth():
    clean, noisy = (engine.run(1.4, 1.1, noise=n)["verification"] for n in (0.0, 0.05))
    assert noisy["absolute_error"] > clean["absolute_error"] and noisy["status"] == "FAILED"
