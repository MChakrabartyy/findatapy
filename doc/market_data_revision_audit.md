# Market-data revision audit

This is an addition to [Cuemacro's findatapy](https://github.com/cuemacro/findatapy)
in Manisha Chakraborty's fork. The original market-data library and its
copyright notices remain credited to the upstream authors.

## Why compare dataset versions?

A historical price correction can change a research calculation even when
the code stays the same. This feature compares two datasets and reports
the inputs that changed. It does not evaluate a trading strategy or prove
that a backtest is free from look-ahead bias.

## What was added

- `compare_data_versions`: compare DataFrames by row and column labels.
- `audit_arcticdb_versions`: read two explicit ArcticDB versions or snapshots
  and record the actual version numbers used.
- A report containing corrected cells, added and removed rows, schema
  additions/removals, and summary counts.
- A synthetic-data demo that exports CSV files and a JSON summary.
- Regression tests for missing values, duplicate labels, reordering,
  large integer precision, MultiIndex data, and version selection.

## Quick start without a database

Run these commands from the repository root in an environment with Python
3.10+ and pandas/numpy installed:

```bash
python -m findatapy_examples.arcticdb_revision_audit --dataframes-only
```

This mode exercises the comparison and exports. It does not exercise the
ArcticDB integration. The synthetic example contains one corrected value,
one added row and one removed row. It also compares the average price
over the same overlapping dates in both versions. Using an identical date
window isolates the effect of the correction from the added/removed rows.

## Demo with real ArcticDB storage

On a platform/Python version supported by ArcticDB 5.1.0:

```bash
python -m pip install -r requirements-revision-audit.txt
python -m findatapy_examples.arcticdb_revision_audit
```

The example writes two versions to a temporary local LMDB database and
compares those explicit version numbers. It uses invented data, requires
no API keys, and does not connect to an existing user database.

Both modes create `revision_audit_output/` with `changed_values.csv`,
`added_rows.csv`, `removed_rows.csv`, and `summary.json`. Rerunning the
example overwrites these four report files. Use `--output-dir` to choose
another directory.

## Use an existing library

```python
from findatapy.market import audit_arcticdb_versions

# library is an already-open ArcticDB Library.
report = audit_arcticdb_versions(library, "prices", 3, 7)
print(report.summary)
print(report.changes)
```

Two missing values compare equal. Dtype-only changes with equal values
are not reported. Duplicate row/column labels are rejected. Added/removed
columns and rows are structural changes rather than cell corrections.
The comparison loads both selected datasets into memory; this is not a
streaming comparison for datasets larger than available RAM.

## Tests

```bash
python -m unittest discover -s tests -p 'test_revisionaudit.py' -v
```

The LMDB integration test runs when ArcticDB is installed and is otherwise
explicitly skipped. A skipped integration test is not a verified database
round trip.

## Licensing

The new code follows the repository's Apache 2.0 license. Preserve the
upstream `LICENCE` file and copyright notices when redistributing it.

ArcticDB is a separately licensed optional dependency. The example pins
exactly 5.1.0: the publisher lists that release's Apache 2.0 conversion
date as November 15, 2026. Later releases have their own conversion dates
and may still have Business Source License restrictions. See the
[publisher's licensing schedule](https://github.com/man-group/ArcticDB#license).
This pin also means newer ArcticDB features and fixes are not included.
