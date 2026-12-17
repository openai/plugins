from contextlib import redirect_stdout
from importlib.util import module_from_spec, spec_from_file_location
from io import StringIO
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
import unittest

SCRIPT = Path(__file__).resolve().parents[1] / "scripts/init_user_context.py"


class ContextInitialize(unittest.TestCase):
    def test_saving_context_between_initialization_steps_preserves_it(self):
        spec = spec_from_file_location("initialize_context", SCRIPT)
        module = module_from_spec(spec)
        spec.loader.exec_module(module)
        with TemporaryDirectory() as temp:
            context = Path(temp) / "user-context.md"
            read = Path.read_text

            def read_with_concurrent_save(path, *args, **kwargs):
                if path == module.TEMPLATE_PATH:
                    context.write_text("My saved notes\n", encoding="utf-8")
                return read(path, *args, **kwargs)

            with patch("sys.argv", [str(SCRIPT), "--state-dir", temp]), patch.object(
                Path, "read_text", read_with_concurrent_save
            ), redirect_stdout(StringIO()):
                self.assertEqual(module.main(), 0)

            self.assertEqual(context.read_text(encoding="utf-8"), "My saved notes\n")
