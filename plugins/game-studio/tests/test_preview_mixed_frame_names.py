from pathlib import Path
from tempfile import TemporaryDirectory
import subprocess
import sys
import unittest

from PIL import Image

SCRIPT = Path(__file__).resolve().parents[1] / "scripts/render_sprite_preview_sheet.py"


class PreviewFrameNames(unittest.TestCase):
    def test_mixed_names_sort_and_keep_numeric_order(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            frames = root / "frames"
            frames.mkdir()
            expected = [(255, 0, 0), (0, 255, 0), (0, 0, 255), (200, 200, 200)]
            for name, color in zip(("1.png", "frame.png", "frame2.png", "frame10.png"), expected):
                Image.new("RGB", (1, 1), color).save(frames / name)
            output = root / "sheet.png"
            subprocess.run(
                [sys.executable, str(SCRIPT), "--frames-dir", str(frames),
                 "--out", str(output), "--gap", "0"],
                check=True,
                capture_output=True,
            )
            with Image.open(output) as sheet:
                self.assertEqual(list(sheet.convert("RGB").getdata()), expected)
