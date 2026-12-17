from pathlib import Path
from tempfile import TemporaryDirectory
import subprocess
import sys
import unittest

from PIL import Image

SCRIPT = Path(__file__).resolve().parents[1] / "scripts/normalize_sprite_strip.py"


class SpriteThreshold(unittest.TestCase):
    def test_rejects_alpha_thresholds_outside_the_channel_range(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            strip = root / "strip.png"
            Image.new("RGBA", (1, 1), (0, 0, 0, 0)).save(strip)
            output = root / "frames"
            for value in (-1, 256):
                with self.subTest(value=value):
                    result = subprocess.run(
                        [sys.executable, str(SCRIPT), "--input", str(strip),
                         "--out-dir", str(output), "--frames", "1", "--alpha-threshold", str(value)],
                        capture_output=True,
                        text=True,
                    )
                    self.assertNotEqual(result.returncode, 0)
                    self.assertIn("--alpha-threshold must be between 0 and 255", result.stderr)
                    self.assertFalse(output.exists())
