# Copyright 2026 Manisha Chakraborty
# Licensed under the Apache License, Version 2.0.
# See the repository LICENCE file for the full license text.

"""Compare financial datasets and explicitly selected ArcticDB versions.

This module has no dependency on a market-data provider. ArcticDB is needed
only by callers that open an ArcticDB library; comparing DataFrames needs
only pandas and numpy.
"""

from dataclasses import dataclass, replace
from typing import Any, Optional

import numpy as np
import pandas as pd


@dataclass
class RevisionAudit:
    """Cell corrections and structural differences between two datasets.

    ``changes`` contains corrections on shared rows and columns. Added and
    removed rows are returned separately, including rows containing only
    missing values. Column additions/removals are also recorded separately.
    Input order is preserved and the input DataFrames are never modified.
    """

    changes: pd.DataFrame
    rows_added: pd.DataFrame
    rows_removed: pd.DataFrame
    columns_added: list
    columns_removed: list
    symbol: Optional[str] = None
    before_version: Any = None
    after_version: Any = None

    @property
    def summary(self):
        """Return counts suitable for a JSON report or a research log."""
        return {
            "changed_cells": len(self.changes),
            "changed_rows": self.changes["index"].nunique(),
            "rows_added": len(self.rows_added),
            "rows_removed": len(self.rows_removed),
            "columns_added": len(self.columns_added),
            "columns_removed": len(self.columns_removed),
        }


def compare_data_versions(before, after):
    """Audit two pandas DataFrames without downloading or changing data.

    Rows and columns are matched by label, not position. Two missing values
    are treated as equal; a change to or from a missing value is reported.
    Values are compared exactly: a dtype-only change such as int to float
    is not reported if the values remain equal. Duplicate row or column
    labels are rejected because they make matching ambiguous.

    The returned ``changes`` frame has columns ``index``, ``column``,
    ``before`` and ``after``. MultiIndex labels remain tuples. Structural
    additions and removals are available on the returned RevisionAudit.
    """
    for name, frame in (("before", before), ("after", after)):
        if not isinstance(frame, pd.DataFrame):
            raise TypeError("{} must be a pandas DataFrame".format(name))
        if not frame.index.is_unique:
            raise ValueError("{} has duplicate row labels".format(name))
        if not frame.columns.is_unique:
            raise ValueError("{} has duplicate column labels".format(name))

    common_rows = before.index[before.index.isin(after.index)]
    common_columns = before.columns[before.columns.isin(after.columns)]

    # Object dtype preserves large integer values and permits comparisons
    # across differing categorical dtypes without altering either input.
    old_values = before.loc[common_rows, common_columns].astype(object)
    new_values = after.loc[common_rows, common_columns].astype(object)
    new_values.index = old_values.index
    new_values.columns = old_values.columns
    equal = old_values.eq(new_values).fillna(False)
    equal |= old_values.isna() & new_values.isna()
    row_positions, col_positions = np.nonzero(~equal.to_numpy(dtype=bool))

    records = [
        {
            "index": common_rows[row],
            "column": common_columns[col],
            "before": old_values.iat[row, col],
            "after": new_values.iat[row, col],
        }
        for row, col in zip(row_positions, col_positions)
    ]
    # Preserve exact scalars in the report, even when a column contains a
    # mixture of integers, floating-point numbers and missing values.
    changes = pd.DataFrame(
        records, columns=["index", "column", "before", "after"], dtype=object
    )
    return RevisionAudit(
        changes=changes,
        rows_added=after.loc[~after.index.isin(before.index)].copy(deep=True),
        rows_removed=before.loc[~before.index.isin(after.index)].copy(deep=True),
        columns_added=after.columns[~after.columns.isin(before.columns)].tolist(),
        columns_removed=before.columns[~before.columns.isin(after.columns)].tolist(),
    )


def audit_arcticdb_versions(library, symbol, before_version, after_version):
    """Read two explicit ArcticDB versions/snapshots and compare their data.

    ``library`` is an already-open ArcticDB Library. Version selectors are
    passed to ``Library.read(..., as_of=...)`` and may be version numbers,
    supported timestamps or snapshot names. ``None`` is rejected so two
    implicit reads of a changing latest version cannot look reproducible.
    The returned report records the actual versions read from ArcticDB.

    This function performs reads only. Errors such as a missing or pruned
    version propagate to the caller rather than producing an empty audit.
    """
    if before_version is None or after_version is None:
        raise ValueError("Both version selectors must be explicit, not None")

    before_item = library.read(symbol, as_of=before_version)
    after_item = library.read(symbol, as_of=after_version)
    audit = compare_data_versions(before_item.data, after_item.data)
    return replace(
        audit,
        symbol=symbol,
        before_version=before_item.version,
        after_version=after_item.version,
    )
