# Copyright 2026 Manisha Chakraborty
# Licensed under the Apache License, Version 2.0.

"""Do uncorrected bad prints make a worthless strategy look profitable?

Monte Carlo study on synthetic prices. True prices are a driftless random
walk, so no strategy has a real edge. A "first print" version contains a few
wrong closing prices that a later version corrects. We backtest the same
strategies on both versions, then use findatapy's revision audit to find the
corrected cells and measure how much of the fake profit sits next to them.

Run from the repository root:  python research/bad_prints/study.py
"""

import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from findatapy.market import compare_data_versions  # noqa: E402

OUT = Path(__file__).parent
DAYS = 504            # two years of trading days
VOL = 0.015           # 1.5% daily volatility
SIMS = 1000
ERROR_RATES = [0.0, 0.001, 0.0025, 0.005, 0.01]  # share of closes misprinted
ERROR_SIZE = (0.02, 0.08)                         # 2% to 8% off the true close
SEED = 106


def make_versions(rng, rate):
    """Return (first_print, corrected) closing-price DataFrames."""
    dates = pd.bdate_range("2025-01-02", periods=DAYS, name="date")
    true = 100 * np.exp(np.cumsum(rng.normal(0, VOL, DAYS)))
    bad = rng.random(DAYS) < rate
    bad[0] = False
    size = rng.uniform(*ERROR_SIZE, DAYS) * rng.choice([-1, 1], DAYS)
    first = np.where(bad, true * (1 + size), true)
    corrected = pd.DataFrame({"close": np.round(true, 4)}, index=dates)
    first_print = pd.DataFrame({"close": np.round(first, 4)}, index=dates)
    return first_print, corrected


def daily_pnl(close, strategy):
    r = close["close"].pct_change()
    if strategy == "reversal":      # bet against yesterday's move
        pos = -np.sign(r)
    else:                           # 20-day momentum
        pos = np.sign(close["close"].pct_change(20))
    return (pos.shift(1) * r).fillna(0.0)


def sharpe(pnl):
    sd = pnl.std()
    return 0.0 if sd == 0 else float(np.sqrt(252) * pnl.mean() / sd)


def run():
    rng = np.random.default_rng(SEED)
    rows, attribution = [], []
    for rate in ERROR_RATES:
        for sim in range(SIMS):
            first, fixed = make_versions(rng, rate)
            audit = compare_data_versions(first, fixed)
            flagged = pd.DatetimeIndex(audit.changes["index"]) if len(audit.changes) else pd.DatetimeIndex([])
            for strat in ("reversal", "momentum"):
                p1, p2 = daily_pnl(first, strat), daily_pnl(fixed, strat)
                rows.append({"rate": rate, "sim": sim, "strategy": strat,
                             "bad_prints": len(flagged),
                             "sharpe_first": sharpe(p1), "sharpe_fixed": sharpe(p2)})
                if strat == "reversal" and len(flagged):
                    pos = first.index.get_indexer(flagged)
                    near = np.unique(np.clip(np.concatenate([pos, pos + 1, pos + 2]), 0, DAYS - 1))
                    gap = (p1 - p2).sum()
                    gap_near = (p1 - p2).iloc[near].sum()
                    attribution.append({"rate": rate, "gap": gap, "gap_near": gap_near,
                                        "days_near": len(near)})
    df = pd.DataFrame(rows)
    att = pd.DataFrame(attribution)
    df.to_csv(OUT / "results.csv", index=False)

    summary = (df.groupby(["strategy", "rate"])
                 .agg(bad_prints=("bad_prints", "mean"),
                      sharpe_first=("sharpe_first", "mean"),
                      sharpe_fixed=("sharpe_fixed", "mean"),
                      pass_first=("sharpe_first", lambda s: (s > 1).mean()),
                      pass_fixed=("sharpe_fixed", lambda s: (s > 1).mean()))
                 .round(3).reset_index())
    share = float(att["gap_near"].sum() / att["gap"].sum())
    share_days = float(att["days_near"].sum() / (len(att) * DAYS))
    out = {"sims_per_rate": SIMS, "days": DAYS, "seed": SEED,
           "summary": summary.to_dict(orient="records"),
           "share_of_fake_pnl_within_2_days_of_flagged_cells": round(share, 4),
           "share_of_days_those_windows_cover": round(share_days, 4)}
    (OUT / "summary.json").write_text(json.dumps(out, indent=2))
    print(summary.to_string(index=False))
    print("fake PnL within 2 days of a flagged cell: {:.1%} (on {:.1%} of days)".format(share, share_days))
    plot(df)


def plot(df):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    rev = df[df.strategy == "reversal"]
    m = rev.groupby("rate")[["sharpe_first", "sharpe_fixed"]].mean()
    x = [f"{r:.2%}" for r in m.index]
    fig, ax = plt.subplots(figsize=(6.4, 3.2), dpi=200)
    ax.plot(x, m["sharpe_first"], marker="o", color="#c2410c", label="First print (uncorrected)")
    ax.plot(x, m["sharpe_fixed"], marker="o", color="#1a4fd6", label="Corrected data")
    ax.axhline(0, color="#888", lw=0.8)
    ax.set_xlabel("Share of closing prices misprinted")
    ax.set_ylabel("Mean annualized Sharpe")
    ax.set_title("1-day reversal on a random walk (no real edge)", fontsize=10)
    ax.legend(frameon=False, fontsize=8)
    for s in ("top", "right"):
        ax.spines[s].set_visible(False)
    fig.tight_layout()
    fig.savefig(OUT / "sharpe_vs_error_rate.png")


if __name__ == "__main__":
    run()
