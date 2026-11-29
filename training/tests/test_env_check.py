import unittest

import torch

from treegrow_ai.env_check import (
    EXPECTED_TORCH_VERSION,
    collect_environment_info,
    run_cpu_smoke_test,
)


class TrainingEnvironmentTests(unittest.TestCase):
    def test_pinned_torch_version(self):
        self.assertEqual(torch.__version__.split("+", maxsplit=1)[0], EXPECTED_TORCH_VERSION)

    def test_cpu_smoke_test(self):
        self.assertEqual(run_cpu_smoke_test(), 6.0)

    def test_environment_report(self):
        report = collect_environment_info()
        self.assertEqual(report["torch_version"], torch.__version__)
        self.assertEqual(report["cpu_smoke_test_result"], 6.0)
        self.assertIn("cuda_available", report)


if __name__ == "__main__":
    unittest.main()
