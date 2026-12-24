import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest


SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "create_basic_plugin.py"


class PluginCreatorTests(unittest.TestCase):
    def test_marketplace_registration_preserves_edited_manifest(self):
        with TemporaryDirectory() as directory:
            root = Path(directory)
            plugins = root / "plugins"
            marketplace = root / ".agents" / "plugins" / "marketplace.json"
            scaffold = [sys.executable, str(SCRIPT), "my-plugin", "--path", str(plugins)]
            registration = [
                *scaffold,
                "--with-marketplace",
                "--marketplace-path",
                str(marketplace),
            ]
            subprocess.run(scaffold, check=True, capture_output=True, text=True)
            manifest = plugins / "my-plugin" / ".codex-plugin" / "plugin.json"
            payload = json.loads(manifest.read_bytes())
            payload["description"] = "Edited plugin description"
            edited_manifest = (json.dumps(payload, indent=4) + "\n").encode("utf-8")
            manifest.write_bytes(edited_manifest)

            for extra_args, expected_category in (
                ([], "Productivity"),
                (["--force", "--category", "Developer Tools"], "Developer Tools"),
            ):
                with self.subTest(extra_args=extra_args):
                    result = subprocess.run(
                        [*registration, *extra_args], capture_output=True, text=True
                    )
                    self.assertEqual(result.returncode, 0, result.stderr)
                    self.assertEqual(manifest.read_bytes(), edited_manifest)
                    entries = json.loads(marketplace.read_bytes())["plugins"]
                    self.assertEqual(len(entries), 1)
                    self.assertEqual(entries[0]["name"], "my-plugin")
                    self.assertEqual(entries[0]["source"]["path"], "./plugins/my-plugin")
                    self.assertEqual(entries[0]["category"], expected_category)
