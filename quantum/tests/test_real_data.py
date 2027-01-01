from quantum import real_data

def test_real_sample_runs_with_a_time_split():
    out = real_data.run()
    assert out["kernel"]["train"] + out["kernel"]["test"] == out["matches"]
    assert len(out["qaoa_features"]) >= 1 and 0 <= out["logistic_brier"] <= 1
