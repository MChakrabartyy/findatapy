# Copyright 2026 Manisha Chakraborty
# Licensed under the Apache License, Version 2.0.

"""Regression tests for revisions that can change financial research inputs."""

import importlib.util
import contextlib
import io
import json
from pathlib import Path
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import Mock

import numpy as np
import pandas as pd
from pandas.testing import assert_frame_equal

from findatapy.market import audit_arcticdb_versions, compare_data_versions


class RevisionAuditTests(unittest.TestCase):
    def setUp(self):
        self.dates = pd.bdate_range("2024-01-02", periods=3, name="date")
        self.original = pd.DataFrame(
            {"AAPL.close": [100.0, 101.0, 102.0], "AAPL.volume": [10, 20, 30]},
            index=self.dates,
        )

    def test_reports_price_correction_with_exact_old_and_new_values(self):
        corrected = self.original.copy()
        corrected.loc[self.dates[1], "AAPL.close"] = 111.0
        report = compare_data_versions(self.original, corrected)
        self.assertEqual(report.summary["changed_cells"], 1)
        self.assertEqual(report.changes.iloc[0].to_dict(), {
            "index": self.dates[1], "column": "AAPL.close",
            "before": 101.0, "after": 111.0,
        })
        # The correction actually changes a research calculation.
        self.assertNotEqual(self.original["AAPL.close"].mean(),
                            corrected["AAPL.close"].mean())

    def test_row_and_column_reordering_does_not_create_revisions(self):
        reordered = self.original.iloc[::-1, ::-1]
        self.assertEqual(compare_data_versions(self.original, reordered).summary, {
            "changed_cells": 0, "changed_rows": 0, "rows_added": 0,
            "rows_removed": 0, "columns_added": 0, "columns_removed": 0,
        })

    def test_reports_missing_to_present_and_present_to_missing(self):
        before = pd.DataFrame({"close": pd.array([pd.NA, 100, pd.NA], dtype="Float64")})
        after = pd.DataFrame({"close": pd.array([99, pd.NA, pd.NA], dtype="Float64")})
        report = compare_data_versions(before, after)
        self.assertEqual(report.changes["index"].tolist(), [0, 1])
        self.assertTrue(pd.isna(report.changes.iloc[0]["before"]))
        self.assertEqual(report.changes.iloc[0]["after"], 99)
        self.assertTrue(pd.isna(report.changes.iloc[1]["after"]))

    def test_structural_changes_include_rows_containing_only_missing_values(self):
        before = pd.DataFrame({"close": [np.nan, 100.0]}, index=["removed", "shared"])
        after = pd.DataFrame({"close": [100.0, np.nan]}, index=["shared", "added"])
        report = compare_data_versions(before, after)
        self.assertEqual(report.rows_removed.index.tolist(), ["removed"])
        self.assertEqual(report.rows_added.index.tolist(), ["added"])
        self.assertTrue(report.changes.empty)

    def test_column_additions_and_removals_are_separate_from_corrections(self):
        after = self.original.drop(columns="AAPL.volume").assign(source="corrected")
        report = compare_data_versions(self.original, after)
        self.assertEqual(report.columns_added, ["source"])
        self.assertEqual(report.columns_removed, ["AAPL.volume"])
        self.assertTrue(report.changes.empty)

    def test_large_integer_revisions_do_not_lose_precision(self):
        value = 2 ** 60
        before = pd.DataFrame({"volume": [value], "price": [1.5]})
        after = pd.DataFrame({"volume": [value + 1], "price": [1.5]})
        report = compare_data_versions(before, after)
        self.assertEqual(report.summary["changed_cells"], 1)
        self.assertEqual(report.changes.iloc[0]["before"], value)
        self.assertEqual(report.changes.iloc[0]["after"], value + 1)

    def test_mixed_type_labels_are_matched_without_sorting(self):
        before = pd.DataFrame({"close": [10, 20]}, index=["first", 7])
        after = pd.DataFrame({"close": [21, 10]}, index=[7, "first"])
        report = compare_data_versions(before, after)
        self.assertEqual(report.changes["index"].tolist(), [7])

    def test_multiindex_identifies_the_correct_instrument(self):
        index = pd.MultiIndex.from_tuples(
            [(self.dates[0], "AAPL"), (self.dates[0], "MSFT")],
            names=["date", "symbol"],
        )
        before = pd.DataFrame({"close": [100, 200]}, index=index)
        after = before.copy()
        after.iloc[1, 0] = 201
        report = compare_data_versions(before, after)
        self.assertEqual(report.changes.iloc[0]["index"], (self.dates[0], "MSFT"))

    def test_categorical_metadata_with_new_categories_can_be_compared(self):
        before = pd.DataFrame({"source": pd.Categorical(["old"])})
        after = pd.DataFrame({"source": pd.Categorical(["new"])})
        self.assertEqual(compare_data_versions(before, after).summary["changed_cells"], 1)

    def test_dtype_only_change_is_not_a_value_revision(self):
        before = pd.DataFrame({"volume": [100, 200]})
        after = before.astype(float)
        self.assertTrue(compare_data_versions(before, after).changes.empty)

    def test_duplicate_row_or_column_labels_are_rejected(self):
        cases = [pd.DataFrame({"close": [1, 2]}, index=[0, 0]),
                 pd.DataFrame([[1, 2]], columns=["close", "close"])]
        for frame in cases:
            for before, after in [(frame, self.original), (self.original, frame)]:
                with self.subTest(columns=frame.columns.tolist()):
                    with self.assertRaisesRegex(ValueError, "duplicate"):
                        compare_data_versions(before, after)

    def test_non_dataframes_are_rejected(self):
        for before, after in [(None, self.original), (self.original, [1, 2])]:
            with self.assertRaises(TypeError):
                compare_data_versions(before, after)

    def test_empty_inputs_and_input_immutability(self):
        original_copy = self.original.copy(deep=True)
        corrected = self.original.copy()
        corrected.iloc[0, 0] = 999
        corrected_copy = corrected.copy(deep=True)
        report = compare_data_versions(self.original, corrected)
        report.rows_added["extra"] = 1
        assert_frame_equal(self.original, original_copy)
        assert_frame_equal(corrected, corrected_copy)
        empty = compare_data_versions(pd.DataFrame(), pd.DataFrame())
        self.assertEqual(sum(empty.summary.values()), 0)

    def test_explicit_version_reads_record_actual_arcticdb_versions(self):
        library = Mock()
        library.read.side_effect = [
            SimpleNamespace(data=self.original, version=4),
            SimpleNamespace(data=self.original.copy(), version=7),
        ]
        report = audit_arcticdb_versions(library, "prices", "research_snapshot", 7)
        self.assertEqual(library.read.call_args_list[0].kwargs, {"as_of": "research_snapshot"})
        self.assertEqual(library.read.call_args_list[1].kwargs, {"as_of": 7})
        self.assertEqual((report.symbol, report.before_version, report.after_version),
                         ("prices", 4, 7))
        self.assertEqual(library.method_calls[0].args, ("prices",))

    def test_implicit_latest_versions_are_rejected_before_reading(self):
        library = Mock()
        for before, after in [(None, 1), (0, None)]:
            with self.assertRaisesRegex(ValueError, "explicit"):
                audit_arcticdb_versions(library, "prices", before, after)
        library.read.assert_not_called()

    def test_missing_version_errors_are_not_silently_hidden(self):
        library = Mock()
        library.read.side_effect = KeyError("version was pruned")
        with self.assertRaises(KeyError):
            audit_arcticdb_versions(library, "prices", 0, 1)

    def test_synthetic_demo_exports_changes_and_compares_the_same_date_window(self):
        from findatapy_examples.arcticdb_revision_audit import run_demo

        with tempfile.TemporaryDirectory() as directory:
            with contextlib.redirect_stdout(io.StringIO()):
                run_demo(directory, dataframes_only=True)
            summary = json.loads((Path(directory) / "summary.json").read_text())
            self.assertEqual(summary["mode"], "dataframes_only")
            self.assertEqual((summary["changed_cells"], summary["rows_added"],
                              summary["rows_removed"]), (1, 1, 1))
            self.assertEqual(summary["before_shared_window_mean"], 102.0)
            self.assertAlmostEqual(summary["after_shared_window_mean"], 102.0 + 1.25 / 3)
            changes = pd.read_csv(Path(directory) / "changed_values.csv")
            self.assertEqual(changes.iloc[0]["column"], "EXAMPLE.close")
            self.assertEqual(changes.iloc[0]["before"], 102.0)
            self.assertEqual(changes.iloc[0]["after"], 103.25)
            self.assertEqual(len(pd.read_csv(Path(directory) / "added_rows.csv")), 1)
            self.assertEqual(len(pd.read_csv(Path(directory) / "removed_rows.csv")), 1)

    @unittest.skipUnless(importlib.util.find_spec("arcticdb"), "ArcticDB is not installed")
    def test_real_arcticdb_lmdb_round_trip(self):
        from arcticdb import Arctic

        with tempfile.TemporaryDirectory() as directory:
            arctic = Arctic("lmdb://" + directory + "/audit")
            library = arctic.get_library("revision_test", create_if_missing=True)
            first = library.write("prices", self.original)
            corrected = self.original.copy()
            corrected.iloc[1, 0] = 111.0
            second = library.write("prices", corrected)
            report = audit_arcticdb_versions(library, "prices", first.version, second.version)
            self.assertEqual(report.summary["changed_cells"], 1)
            # ArcticDB does not persist a DatetimeIndex freq, so compare values and labels only.
            assert_frame_equal(
                library.read("prices", as_of=first.version).data, self.original, check_freq=False
            )
            del library, arctic


if __name__ == "__main__":
    unittest.main()
