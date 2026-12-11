"""Safe ZIP extraction and Repo Health Checker runner for web uploads.

Enforces strict Zip Slip protection, Zip Bomb limits (entry count and total
uncompressed bytes), symlink skipping, and single-folder unwrapping before
invoking the standard MINDX07 inventory, checks, and render pipeline.
"""

import argparse
import json
import os
import stat
import sys
import tempfile
import zipfile
from pathlib import Path, PurePosixPath

sys.dont_write_bytecode = True

from checks import review
from inventory import collect
from render import report_dict


MAX_ENTRIES = 10_000
MAX_TOTAL_UNCOMPRESSED_BYTES = 100 * 1024 * 1024  # 100 MiB
MAX_SINGLE_FILE_BYTES = 30 * 1024 * 1024          # 30 MiB
COPY_CHUNK_SIZE = 64 * 1024


def is_zip_symlink(info: zipfile.ZipInfo) -> bool:
    mode = info.external_attr >> 16
    return stat.S_ISLNK(mode)


def sanitize_member_path(filename: str) -> Path | None:
    normalized = filename.replace("\\", "/")
    posix = PurePosixPath(normalized)

    if posix.is_absolute():
        return None

    clean_parts = []
    for part in posix.parts:
        if part in ("", "."):
            continue
        if part == "..":
            return None
        clean_parts.append(part)

    if not clean_parts:
        return None

    # Ignore macOS Finder metadata folders inside uploaded archives
    if clean_parts[0] == "__MACOSX":
        return None

    return Path(*clean_parts)


def safe_extract_zip(zip_path: Path, dest_dir: Path) -> list[Path]:
    skipped_zip_symlinks: list[Path] = []
    dest_resolved = dest_dir.resolve()
    dest_prefix = os.fspath(dest_resolved) + os.sep

    with zipfile.ZipFile(zip_path, "r") as archive:
        infos = archive.infolist()
        if len(infos) > MAX_ENTRIES:
            raise ValueError(f"ZIP archive has too many entries (limit is {MAX_ENTRIES:,}).")

        total_bytes = 0
        for info in infos:
            rel = sanitize_member_path(info.filename)
            if rel is None:
                # Reject explicit traversal attempts; skip benign __MACOSX metadata
                if ".." in info.filename or info.filename.startswith(("/", "\\")):
                    raise ValueError("ZIP archive contains an unsafe file path.")
                continue

            if is_zip_symlink(info):
                skipped_zip_symlinks.append(rel)
                continue

            target = (dest_resolved / rel).resolve()
            if not (os.fspath(target).startswith(dest_prefix)):
                raise ValueError("ZIP archive entry escapes extraction directory.")

            if info.is_dir():
                target.mkdir(parents=True, exist_ok=True)
                continue

            if info.file_size > MAX_SINGLE_FILE_BYTES:
                raise ValueError("ZIP archive contains a file exceeding the 30 MiB per-file limit.")

            target.parent.mkdir(parents=True, exist_ok=True)
            with archive.open(info, "r") as src, open(target, "wb") as dst:
                written = 0
                while True:
                    chunk = src.read(COPY_CHUNK_SIZE)
                    if not chunk:
                        break
                    written += len(chunk)
                    total_bytes += len(chunk)
                    if written > MAX_SINGLE_FILE_BYTES:
                        raise ValueError("ZIP archive contains a file exceeding the 30 MiB per-file limit.")
                    if total_bytes > MAX_TOTAL_UNCOMPRESSED_BYTES:
                        raise ValueError("ZIP archive exceeds the 100 MiB uncompressed safety limit.")
                    dst.write(chunk)

    return skipped_zip_symlinks


def unwrap_single_root(extract_dir: Path) -> Path:
    children = [child for child in extract_dir.iterdir() if child.name != "__MACOSX"]
    if len(children) == 1 and children[0].is_dir():
        return children[0]
    return extract_dir


def main(argv=None):
    parser = argparse.ArgumentParser(description="Safely extract and analyze a ZIP archive.")
    parser.add_argument("zip_file", type=Path)
    parser.add_argument("--name", type=str, default=None)
    args = parser.parse_args(argv)

    if not args.zip_file.is_file():
        print("ZIP file not found.", file=sys.stderr)
        return 2

    try:
        with tempfile.TemporaryDirectory(prefix="mindx07_zip_") as tmp:
            extract_dir = Path(tmp) / "extracted"
            extract_dir.mkdir(parents=True, exist_ok=True)
            skipped_zip_links = safe_extract_zip(args.zip_file, extract_dir)
            scan_root = unwrap_single_root(extract_dir)
            unwrapped = scan_root != extract_dir

            inventory = collect(scan_root)
            if skipped_zip_links:
                for link_rel in skipped_zip_links:
                    adjusted = link_rel
                    if unwrapped and len(link_rel.parts) > 1 and link_rel.parts[0] == scan_root.name:
                        adjusted = Path(*link_rel.parts[1:])
                    if adjusted not in inventory.skipped_links:
                        inventory.skipped_links.append(adjusted)
                inventory.skipped_links.sort()

            findings = review(inventory)
            display_name = args.name or args.zip_file.stem
            payload = report_dict(findings, full=True, display_name=display_name)
            print(json.dumps(payload, indent=2))
            return 0
    except zipfile.BadZipFile:
        print("Uploaded file is not a valid ZIP archive.", file=sys.stderr)
        return 2
    except ValueError as exc:
        print(str(exc), file=sys.stderr)
        return 2
    except OSError as exc:
        print(f"Could not process ZIP archive: {exc.strerror or type(exc).__name__}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
