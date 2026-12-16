from pathlib import Path
from tempfile import TemporaryDirectory
import subprocess
import sys
import unittest

from PIL import Image

SCRIPT = Path(__file__).resolve().parents[1] / "scripts/normalize_sprite_strip.py"


class StripSlotCount(unittest.TestCase):
    def test_rejects_more_frames_than_horizontal_pixels(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            strip = root / "strip.png"
            Image.new("RGBA", (2, 1), (255, 10, 20, 255)).save(strip)
            output = root / "out"
            result = subprocess.run(
                [sys.executable, str(SCRIPT), "--input", str(strip),
                 "--out-dir", str(output), "--frames", "3"],
                capture_output=True,
                text=True,
            )
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("3 frames do not fit in a 2-pixel-wide strip", result.stderr)
            self.assertFalse(output.exists())
