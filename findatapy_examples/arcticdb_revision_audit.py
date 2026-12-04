# Copyright 2026 Manisha Chakraborty
# Licensed under the Apache License, Version 2.0.

"""Run a reproducible market-data revision audit with synthetic prices.

Run from the repository root:
    python -m findatapy_examples.arcticdb_revision_audit --dataframes-only
    python -m findatapy_examples.arcticdb_revision_audit
"""

import argparse
import json
from pathlib import Path
import tempfile

import pandas as pd

from findatapy.market import audit_arcticdb_versions, compare_data_versions


def make_sample_data():
    """Create invented prices, one correction, one removal and one addition."""
    dates = pd.bdate_range("2024-01-02", periods=4, name="date")
    before = pd.DataFrame(
        {"EXAMPLE.close": [100.0, 101.0, 102.0, 103.0],
         "EXAMPLE.volume": [1000, 1100, 1200, 1300]},
        index=dates,
    )
    after = before.iloc[1:].copy()
    after.loc[dates[2], "EXAMPLE.close"] = 103.25
    added = pd.DataFrame(
        {"EXAMPLE.close": [104.0], "EXAMPLE.volume": [1400]},
        index=pd.DatetimeIndex(["2024-01-08"], name="date"),
    )
    return before, pd.concat([after, added])


def run_demo(output_dir, dataframes_only=False):
    before, after = make_sample_data()
    if dataframes_only:
        audit = compare_data_versions(before, after)
        mode = "dataframes_only"
    else:
        try:
            from arcticdb import Arctic
        except ImportError as exc:
            raise SystemExit(
                "ArcticDB is required for the database demo. Install "
                "requirements-revision-audit.txt, or pass --dataframes-only. "
                "Original import error: {}".format(exc)
            ) from exc
        # Only this temporary demo database is written. The example does not
        # connect to a user's existing database or a market-data provider.
        with tempfile.TemporaryDirectory() as directory:
            arctic = Arctic("lmdb://" + directory + "/revision_demo")
            library = arctic.get_library("demo", create_if_missing=True)
            first = library.write("synthetic_prices", before)
            second = library.write("synthetic_prices", after)
            audit = audit_arcticdb_versions(
                library, "synthetic_prices", first.version, second.version
            )
            del library, arctic
        mode = "arcticdb"

    output = Path(output_dir)
    output.mkdir(parents=True, exist_ok=True)
    audit.changes.to_csv(output / "changed_values.csv", index=False)
    audit.rows_added.to_csv(output / "added_rows.csv")
    audit.rows_removed.to_csv(output / "removed_rows.csv")
    shared_dates = before.index[before.index.isin(after.index)]
    summary = {
        "mode": mode,
        "data_source": "synthetic example; no real securities or market data",
        "symbol": audit.symbol,
        "before_version": audit.before_version,
        "after_version": audit.after_version,
        **audit.summary,
        "before_shared_window_mean": float(before.loc[shared_dates, "EXAMPLE.close"].mean()),
        "after_shared_window_mean": float(after.loc[shared_dates, "EXAMPLE.close"].mean()),
    }
    (output / "summary.json").write_text(json.dumps(summary, indent=2) + "\n")
    print(json.dumps(summary, indent=2))
    print("\nReports written to {}".format(output.resolve()))
    return audit


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output-dir", default="revision_audit_output")
    parser.add_argument(
        "--dataframes-only", action="store_true",
        help="Test the comparison and report export without installing ArcticDB",
    )
    args = parser.parse_args()
    run_demo(args.output_dir, dataframes_only=args.dataframes_only)


if __name__ == "__main__":
    main()
