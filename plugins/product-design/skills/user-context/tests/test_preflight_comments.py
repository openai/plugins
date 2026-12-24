from pathlib import Path
from tempfile import TemporaryDirectory
import json
import subprocess
import sys
import unittest

SCRIPT = Path(__file__).resolve().parents[1] / "scripts/user_context_preflight.py"


class ContextPreflightComments(unittest.TestCase):
    def test_commented_notes_and_sections_do_not_become_context(self):
        with TemporaryDirectory() as temp:
            context = Path(temp) / "user-context.md"
            context.write_text(
                "# Product URLs\n\n## Saved Links And Context\n\n"
                "[Staging](https://example.com)\n"
                "<!-- draft block\n"
                "# Draft references\n"
                "## Saved Links And Context\n"
                "https://example.invalid\n"
                "-->\n"
                "- Useful Context: Preview the current product.\n",
                encoding="utf-8",
            )
            result = subprocess.check_output(
                [sys.executable, str(SCRIPT), "--state-dir", temp],
                text=True,
            )
            self.assertEqual(json.loads(result)["user_context"]["entries"], [{
                "category": "Product URLs",
                "name": "Staging",
                "url": "https://example.com",
                "useful_context": "Preview the current product",
            }])
