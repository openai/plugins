import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from PIL import Image

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "normalize_sprite_strip.py"


class NormalizeSpriteStripTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.anchor = self.root / "anchor.png"
        self.out = self.root / "frames"

    def normalize(self, strip, *options):
        source = self.root / "strip.png"
        strip.save(source)
        return subprocess.run(
            [
                sys.executable, SCRIPT, "--input", source, "--out-dir", self.out,
                "--frames", "4", "--frame-size", "64", *options,
            ],
            capture_output=True,
            text=True,
        )

    def check_empty_strip(self, alpha):
        Image.new("RGBA", (64, 64), "red").save(self.anchor)
        strip = Image.new("RGBA", (32, 8), (255, 0, 0, alpha))
        anchor = ("--anchor", self.anchor)
        for options in ((), anchor, (*anchor, "--lock-frame1")):
            with self.subTest(options=options):
                result = self.normalize(strip, *options)
                self.assertEqual(result.returncode, 1)
                self.assertEqual(
                    result.stderr.strip(),
                    "No sprite content was detected in the provided strip.",
                )

    def test_transparent_strip_does_not_create_output(self):
        self.check_empty_strip(alpha=0)
        self.assertFalse(self.out.exists())

    def test_below_threshold_strip_preserves_existing_output(self):
        self.out.mkdir()
        first = self.out / "01.png"
        first.write_bytes(b"existing")
        self.check_empty_strip(alpha=7)
        self.assertEqual(first.read_bytes(), b"existing")
        self.assertEqual(list(self.out.iterdir()), [first])

    def test_mixed_strip_uses_anchor_scale_and_locks_first_frame(self):
        strip = Image.new("RGBA", (32, 8))
        strip.paste("blue", (8, 0, 12, 8))
        anchor = Image.new("RGBA", (64, 64))
        anchor.paste("red", (0, 0, 16, 32))
        anchor.save(self.anchor)
        result = self.normalize(strip, "--anchor", self.anchor, "--lock-frame1")
        self.assertEqual(result.returncode, 0, result.stderr)
        with Image.open(self.out / "01.png") as first:
            self.assertEqual(first.size, anchor.size)
            self.assertEqual(first.tobytes(), anchor.tobytes())
        with Image.open(self.out / "02.png") as second:
            self.assertEqual(second.getbbox(), (28, 48, 36, 64))
        for name in ("03.png", "04.png"):
            with Image.open(self.out / name) as blank:
                self.assertIsNone(blank.getbbox())


if __name__ == "__main__":
    unittest.main()
