from pathlib import Path
from tempfile import TemporaryDirectory
import json
import subprocess
import sys
import unittest

SCRIPT = Path(__file__).resolve().parents[1] / "scripts/user_context_preflight.py"


class ContextPreflightEncoding(unittest.TestCase):
    def test_bom_preserves_first_saved_category(self):
        with TemporaryDirectory() as temp:
            context = Path(temp) / "user-context.md"
            context.write_text(
                "# Product URLs\n\n## Saved Links And Context\n\n"
                "[Staging](https://example.com)\n\n"
                "# Figma Sources\n\n## Saved Links And Context\n\nstatus: not provided\n",
                encoding="utf-8-sig",
            )
            result = subprocess.check_output(
                [sys.executable, str(SCRIPT), "--state-dir", temp],
                text=True,
            )
            summary = json.loads(result)["user_context"]
            self.assertEqual(summary["entries"], [
                {"category": "Product URLs", "name": "Staging", "url": "https://example.com"},
            ])
            self.assertEqual(summary["unresolved_categories"], ["Figma Sources"])
