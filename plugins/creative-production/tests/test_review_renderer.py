import importlib.util
from pathlib import Path

from PIL import Image

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "review_renderer.py"
spec = importlib.util.spec_from_file_location("review_renderer", SCRIPT)
review_renderer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(review_renderer)


def test_partial_previews_keep_every_shot_in_the_board_and_sheet(tmp_path):
    for name, color in (
        ("01-sun.png", "yellow"),
        ("01-sun-web.png", "red"),
        ("02-sea.png", "blue"),
        ("03-leaf-web.png", "green"),
    ):
        Image.new("RGB", (20, 20), color).save(tmp_path / name)

    options = {"showCaptions": False, "contactSheetColumns": 1, "contactSheetThumb": 20}
    html = review_renderer.build_review_html(tmp_path, [], options).read_text(encoding="utf-8")
    assert html.count("<figure") == 3
    assert 'href="01-sun.png"><img src="01-sun-web.png"' in html
    assert 'href="02-sea.png"><img src="02-sea.png"' in html
    assert 'href="03-leaf-web.png"><img src="03-leaf-web.png"' in html

    with Image.open(review_renderer.build_contact_sheet(tmp_path, [], options)) as sheet:
        assert [sheet.getpixel((34, y)) for y in (34, 66, 98)] == [
            (255, 0, 0), (0, 0, 255), (0, 128, 0)
        ]


def test_preview_keeps_explicit_manifest_target(tmp_path):
    (tmp_path / "01-sun-web.png").touch()
    manifest = [{"output": "01-sun.png", "href": "originals/sun.png", "title": "Sunny"}]
    board = review_renderer.build_review_html(tmp_path, manifest, {"showControls": True})
    html = board.read_text(encoding="utf-8")
    assert 'href="originals/sun.png"><img src="01-sun-web.png"' in html


def test_previews_created_before_originals_still_win(tmp_path):
    for name in ("02-leaf-web.png", "02-leaf.png", "01-sun.png", "unrelated.png"):
        (tmp_path / name).touch()
    assert [path.name for path in review_renderer.image_files(tmp_path)] == [
        "01-sun.png", "02-leaf-web.png"
    ]
