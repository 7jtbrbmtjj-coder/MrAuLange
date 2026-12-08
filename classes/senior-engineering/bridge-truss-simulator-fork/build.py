from pathlib import Path
import re


ROOT = Path(__file__).resolve().parent
OUTPUT = ROOT / "standalone.html"


def read_asset(relative_path):
    if Path(relative_path).name != relative_path:
        raise ValueError(f"Only local assets are supported: {relative_path}")
    return (ROOT / relative_path).read_text(encoding="utf-8")


html = (ROOT / "index.html").read_text(encoding="utf-8")
counts = {"css": 0, "js": 0}


def inline_stylesheet(match):
    counts["css"] += 1
    css = read_asset(match.group(1))
    return f"<style>\n{css}</style>"


def inline_script(match):
    counts["js"] += 1
    source = read_asset(match.group(1))
    if re.search(r"</script", source, re.IGNORECASE):
        raise ValueError(f"Script contains an unescaped closing tag: {match.group(1)}")
    return f"<script>\n{source}</script>"


html = re.sub(
    r'<link rel="stylesheet" href="([^"]+)"\s*/?>',
    inline_stylesheet,
    html,
)
html = re.sub(
    r'<script src="([^"]+)"></script>',
    inline_script,
    html,
)
if counts != {"css": 3, "js": 10}:
    raise ValueError(f"Expected 3 stylesheets and 10 scripts; inlined {counts}")
if re.search(r'<(?:script|link)\b[^>]*(?:src|href)=', html, re.IGNORECASE):
    raise ValueError("Unbundled script or stylesheet references remain in the output")

OUTPUT.write_text(html, encoding="utf-8")
print(f"Built {OUTPUT.name}")
