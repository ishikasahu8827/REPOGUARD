import io
import json
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path

REPOCHECK_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPOCHECK_DIR))

from checks import ONE_MIB, review
from inventory import collect
from render import report_dict, report_markdown, report_text
import repocheck
import safe_zip


class RepoCheckTests(unittest.TestCase):
    def test_empty_folder_does_not_crash(self):
        # Regression test for DEVLOG 26 Oct (max() on empty sequence)
        with tempfile.TemporaryDirectory() as tmp:
            inv = collect(Path(tmp))
            findings = review(inv)
            self.assertEqual(findings.size_checks.candidates, 0)
            self.assertEqual(findings.size_checks.largest, 0)
            self.assertEqual(findings.overall_status, "incomplete")
            self.assertTrue(findings.priorities)
            text = report_text(findings)
            self.assertIn("Inspect first", text)

    def test_lowercase_licence_detected(self):
        # Regression test for DEVLOG 6 Nov (lowercase British spelling 'licence')
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "README.md").write_text("# Demo\n\n## Install\n```sh\npip install .\n```\n", encoding="utf-8")
            (root / "licence").write_text("MIT", encoding="utf-8")
            (root / ".gitignore").write_text(".venv/\n", encoding="utf-8")

            findings = review(collect(root))
            self.assertEqual(findings.root_checks.license, Path("licence"))
            self.assertEqual(findings.root_checks.count, 3)

    def test_size_check_counts_regular_files_only(self):
        # Regression test for DEVLOG 9 Nov (directories should not inflate checked file count)
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "src").mkdir()
            (root / "src" / "main.py").write_text("print('hi')\n", encoding="utf-8")

            findings = review(collect(root))
            self.assertEqual(findings.size_checks.regular_count, 1)
            self.assertEqual(findings.size_checks.candidates, 1)

    def test_test_detection_and_env_templates(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "README.md").write_text("# App\n\n## Quick Start\n`python app.py`\n", encoding="utf-8")
            (root / ".env.example").write_text("PORT=3000\n", encoding="utf-8")
            (root / "tests").mkdir()
            (root / "tests" / "test_app.py").write_text("def test_ok(): assert True\n", encoding="utf-8")

            findings = review(collect(root))
            self.assertTrue(findings.test_checks.detected)
            self.assertEqual(findings.test_checks.test_files, [Path("tests/test_app.py")])
            self.assertEqual(findings.env_checks.on_disk_only, [])
            self.assertEqual(findings.env_checks.templates, [Path(".env.example")])
            self.assertTrue(findings.setup_checks.readme_has_setup_signals)

    def test_oversized_file_flagged(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            big = root / "export.bin"
            big.write_bytes(b"0" * (ONE_MIB + 1024))

            findings = review(collect(root))
            self.assertEqual(len(findings.size_checks.over_limit), 1)
            self.assertEqual(findings.size_checks.over_limit[0].relative, Path("export.bin"))

    def test_cli_json_and_markdown_modes(self):
        good = REPOCHECK_DIR / "samples" / "good"
        buf = io.StringIO()
        old_stdout = sys.stdout
        try:
            sys.stdout = buf
            code = repocheck.main([str(good), "--json"])
        finally:
            sys.stdout = old_stdout
        self.assertEqual(code, 0)
        parsed = json.loads(buf.getvalue())
        self.assertEqual(parsed["rootChecks"]["count"], 3)
        self.assertTrue(parsed["testChecks"]["detected"])

        md = report_markdown(review(collect(good)))
        self.assertIn("### Inspect First", md)
        self.assertIn("### Still Requires Human Review", md)

    def test_safe_zip_blocks_path_traversal(self):
        with tempfile.TemporaryDirectory() as tmp:
            zip_path = Path(tmp) / "evil.zip"
            out_dir = Path(tmp) / "out"
            out_dir.mkdir()
            with zipfile.ZipFile(zip_path, "w") as zf:
                zf.writestr("../../escape.txt", "nope")

            with self.assertRaises(ValueError):
                safe_zip.safe_extract_zip(zip_path, out_dir)


if __name__ == "__main__":
    unittest.main()
