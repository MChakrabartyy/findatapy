# Bad prints manufacture mean reversion

*Manisha Chakraborty · December 2026 · research note on the findatapy revision audit*

## Question

Market data gets corrected after it is first published. If a backtest runs on the first print, can a few wrong closing prices make a strategy with no real edge look profitable, and can a version audit find the cause?

## Setup

- **Prices with no edge.** 1,000 simulated stocks per scenario, each a driftless random walk over 504 trading days (two years) with 1.5% daily volatility. No strategy can truly make money on this data.
- **Two versions of the same data.** The *corrected* version is the true price path. The *first print* misprints a share of closing prices by 2% to 8% in a random direction. I test five error rates: 0%, 0.1%, 0.25%, 0.5% and 1% of closes.
- **Two strategies.** A 1-day reversal (bet against yesterday's move) and a 20-day momentum rule (follow the last 20 days). Each is backtested on both versions, using only data available the day before each trade.
- **The audit.** `compare_data_versions` from findatapy compares the two versions and returns every corrected cell.

Everything uses one fixed seed (106) and runs in about 40 seconds: `python research/bad_prints/study.py`.

## Results

**1-day reversal**, mean annualized Sharpe over 1,000 simulations (standard error about 0.02):

| Misprinted closes | Bad prints per series | Sharpe, first print | Sharpe, corrected | Share with Sharpe > 1, first print | Share with Sharpe > 1, corrected |
|---|---|---|---|---|---|
| 0% | 0.0 | 0.01 | 0.01 | 7.7% | 7.7% |
| 0.1% | 0.5 | 0.02 | −0.03 | 8.0% | 7.1% |
| 0.25% | 1.3 | 0.14 | 0.00 | 10.9% | 8.6% |
| 0.5% | 2.4 | 0.24 | 0.00 | 13.4% | 6.6% |
| 1% | 5.0 | 0.48 | 0.02 | 22.3% | 7.9% |

**20-day momentum** moves the other way. At a 1% error rate its mean Sharpe falls from about 0.00 on corrected data to −0.27 on the first print.

![Sharpe vs error rate](sharpe_vs_error_rate.png)

## What this means

1. **A few bad prints create a fake edge.** With five wrong closes in two years, a reversal strategy on pure noise averages a Sharpe of 0.48, and 22% of the runs clear a Sharpe of 1. On the corrected data, those runs fall back to the ~8% you'd get from luck alone.
2. **The mechanism is simple.** A wrong close creates a large fake move, and the next correct close creates a large fake move back. A reversal strategy is paid for both. This is the same pattern a real mean-reversion signal would show, which is why it is easy to believe.
3. **Bad prints can also make a strategy look worse than it is.** Momentum loses Sharpe on the first print, so the same errors could lead a researcher to drop an idea that deserved a closer look.
4. **The audit makes it cheap to check.** The audit returns the exact corrected cells. In the scenarios with errors, the bad prints plus the two trading days after each one cover about 1.8% of the days, and every bit of the gap between the two backtests sits inside those windows. A researcher can inspect those few days instead of the whole series.

## Limitations

- The prices are simulated. The error rates and sizes are assumptions, not measurements from a real vendor. A next step is to run the audit on real archived vintages, such as ALFRED's dated releases, to measure how often real data is revised.
- Real data has other problems this study leaves out: bid-ask bounce, stale prices, survivorship bias and corporate actions. Bid-ask bounce in particular also creates fake mean reversion.
- Two simple strategies only. Signals that use more history would likely be less sensitive to a single bad print, and signals that use highs, lows or volume could be more sensitive.

## Files

- `study.py`: the full experiment
- `summary.json`: aggregated results
- `results.csv`: every simulation (created when you run the study)
- `sharpe_vs_error_rate.png`: the chart above
