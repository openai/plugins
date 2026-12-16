from pathlib import Path
from tempfile import TemporaryDirectory
import json
import subprocess
import sys
import unittest

SCRIPT = Path(__file__).resolve().parents[1] / "scripts/user_context_preflight.py"


class ContextPreflightEncodingError(unittest.TestCase):
    def test_non_utf8_context_returns_structured_status(self):
        with TemporaryDirectory() as temp:
            context = Path(temp) / "user-context.md"
            original = b"# Product URLs\r\nlegacy cp1252 note \xe9\r\n"
            context.write_bytes(original)
            result = subprocess.check_output(
                [sys.executable, str(SCRIPT), "--state-dir", temp],
                text=True,
            )
            summary = json.loads(result)["user_context"]
            self.assertEqual(summary["status"], "invalid_encoding")
            self.assertTrue(summary["exists"])
            self.assertEqual(summary["entries"], [])
            self.assertEqual(context.read_bytes(), original)
