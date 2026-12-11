import argparse
import sys
from pathlib import Path

# Run straight from project archives without polluting target folders with bytecode.
sys.dont_write_bytecode = True

from checks import review
from inventory import collect
from render import report_json, report_markdown, report_text


def make_parser():
    parser = argparse.ArgumentParser(
        description="Look over a project folder before you open it.",
        epilog="Example: python3 repocheck/repocheck.py repocheck/samples/good",
    )
    parser.add_argument(
        "folder",
        type=Path,
        help="path to a folder or checked-out repository",
    )
    parser.add_argument(
        "--full",
        action="store_true",
        help="show the complete path lists in the report",
    )
    parser.add_argument(
        "--json",
        action="store_true",
        help="output machine-readable JSON for web or script integration",
    )
    parser.add_argument(
        "--markdown",
        action="store_true",
        help="output a paste-ready Markdown review comment",
    )
    parser.add_argument(
        "--name",
        type=str,
        default=None,
        help="optional display name for the project in report headers",
    )
    return parser


def folder_arg(parser, path):
    try:
        root = path.resolve(strict=True)
    except (OSError, RuntimeError):
        parser.error(f"cannot find folder {path}")
    if not root.is_dir():
        parser.error(f"expected a folder, got {path}")
    return root


def main(argv=None):
    parser = make_parser()
    args = parser.parse_args(argv)
    root = folder_arg(parser, args.folder)
    try:
        inventory = collect(root)
    except OSError as exc:
        print(f"Could not scan {root}: {exc.strerror or type(exc).__name__}", file=sys.stderr)
        return 1

    results = review(inventory)
    try:
        if args.json:
            print(report_json(results, full=args.full, display_name=args.name))
        elif args.markdown:
            print(report_markdown(results, full=args.full, display_name=args.name))
        else:
            print(report_text(results, full=args.full, display_name=args.name))
    except BrokenPipeError:
        return 1

    return 1 if inventory.problems else 0


if __name__ == "__main__":
    sys.exit(main())
