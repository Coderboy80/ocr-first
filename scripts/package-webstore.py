import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile


def main():
    root = Path(__file__).resolve().parents[1]
    extension = root / "extension"
    manifest = json.loads((extension / "manifest.json").read_text(encoding="utf-8"))
    output = root / "dist" / f"ocr-first-{manifest['version']}.zip"
    output.parent.mkdir(exist_ok=True)

    with ZipFile(output, "w", ZIP_DEFLATED) as archive:
        for path in sorted(extension.rglob("*")):
            relative = path.relative_to(extension)
            if path.is_file() and not any(part.startswith(".") for part in relative.parts):
                archive.write(path, relative.as_posix())

    print(output)


if __name__ == "__main__":
    main()
