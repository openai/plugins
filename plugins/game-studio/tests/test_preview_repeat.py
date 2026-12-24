from pathlib import Path
from tempfile import TemporaryDirectory
import subprocess
import sys
import unittest

from PIL import Image

SCRIPT = Path(__file__).resolve().parents[1] / "scripts/render_sprite_preview_sheet.py"


class SpritePreviewRepeat(unittest.TestCase):
    def test_existing_sheet_is_not_reloaded_as_a_frame(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            Image.new("RGB", (4, 4), (20, 40, 80)).save(root / "frame1.png")
            output = root / "preview.png"
            command = [
                sys.executable, str(SCRIPT), "--frames-dir", str(root),
                "--out", str(output), "--columns", "2",
            ]
            subprocess.run(command, capture_output=True, check=True)
            first = output.read_bytes()
            subprocess.run(command, capture_output=True, check=True)
            self.assertEqual(output.read_bytes(), first)
