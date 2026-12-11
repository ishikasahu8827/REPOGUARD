import re
from dataclasses import dataclass
from pathlib import Path

from git_files import Revision, committed_env, env_name, env_template_name
from inventory import Inventory, Item, path_order


ONE_MIB = 1024 * 1024
README_PREVIEW_LIMIT = 32 * 1024

README_NAMES = (
    "readme.md",
    "readme",
    "readme.rst",
    "readme.txt",
    "readme.adoc",
    "readme.markdown",
)

LICENSE_NAMES = (
    "license",
    "license.md",
    "license.txt",
    "license.rst",
    "licence",
    "licence.md",
    "licence.txt",
    "licence.rst",
    "copying",
    "copying.md",
    "copying.txt",
)

SETUP_MANIFEST_NAMES = frozenset({
    "package.json",
    "requirements.txt",
    "pyproject.toml",
    "setup.py",
    "setup.cfg",
    "pipfile",
    "poetry.lock",
    "environment.yml",
    "cargo.toml",
    "go.mod",
    "pom.xml",
    "build.gradle",
    "build.gradle.kts",
    "gemfile",
    "composer.json",
    "dockerfile",
    "docker-compose.yml",
    "docker-compose.yaml",
    "compose.yml",
    "compose.yaml",
    "makefile",
})

SETUP_DOC_NAMES = frozenset({
    "install.md",
    "install.txt",
    "install",
    "setup.md",
    "contributing.md",
    "start-here.md",
    "quickstart.md",
})

TEST_DIR_NAMES = frozenset({
    "test",
    "tests",
    "__tests__",
    "spec",
    "specs",
    "e2e",
    "integration_tests",
    "unit_tests",
    "cypress",
    "playwright",
})

TEST_CONFIG_NAMES = frozenset({
    "pytest.ini",
    "conftest.py",
    "tox.ini",
    "jest.config.js",
    "jest.config.ts",
    "jest.config.mjs",
    "jest.config.cjs",
    "vitest.config.js",
    "vitest.config.ts",
    "vitest.config.mjs",
    "playwright.config.ts",
    "playwright.config.js",
    "cypress.config.ts",
    "cypress.config.js",
    ".mocharc.json",
    ".mocharc.js",
    "phpunit.xml",
    "phpunit.xml.dist",
})

SETUP_HEADING_RE = re.compile(
    r"^\s{0,3}#{1,4}\s+(.+)$",
    re.MULTILINE,
)

SETUP_KEYWORDS = (
    "install",
    "setup",
    "set up",
    "getting started",
    "quick start",
    "quickstart",
    "start here",
    "usage",
    "run",
    "running",
    "development",
    "build",
    "requirements",
    "prerequisites",
)

SETUP_COMMAND_HINTS = (
    "pip install",
    "npm install",
    "npm run",
    "pnpm ",
    "yarn ",
    "python ",
    "python3 ",
    "pytest",
    "docker ",
    "cargo ",
    "go run",
    "go test",
    "make ",
    "mvn ",
    "gradle ",
)


@dataclass(frozen=True)
class RootChecks:
    readme: Path | None
    license: Path | None
    gitignore: Path | None

    @property
    def count(self):
        return sum(path is not None for path in (self.readme, self.license, self.gitignore))


@dataclass(frozen=True)
class SizeChecks:
    candidates: int
    largest: int
    on_disk: int
    regular_count: int
    empty: list[Item]
    over_limit: list[Item]


@dataclass(frozen=True)
class EnvChecks:
    revision: Revision
    on_disk_only: list[Path]
    committed_only: list[Path]
    both: list[Path]
    templates: list[Path]


@dataclass(frozen=True)
class TestChecks:
    test_dirs: list[Path]
    test_files: list[Path]
    test_configs: list[Path]

    @property
    def detected(self):
        return bool(self.test_files or self.test_dirs or self.test_configs)


@dataclass(frozen=True)
class SetupChecks:
    readme_has_setup_signals: bool
    readme_setup_headings: list[str]
    readme_has_commands: bool
    nested_readmes: list[Path]
    manifests: list[Path]
    setup_docs: list[Path]


@dataclass(frozen=True)
class PriorityItem:
    priority: str  # "high" | "medium" | "low"
    category: str
    title: str
    why_it_matters: str
    next_step: str
    evidence: list[str]


@dataclass(frozen=True)
class Findings:
    inventory: Inventory
    root_checks: RootChecks
    size_checks: SizeChecks
    env_checks: EnvChecks
    test_checks: TestChecks
    setup_checks: SetupChecks
    priorities: list[PriorityItem]
    established: list[str]
    human_review: list[str]
    overall_status: str  # "healthy" | "attention" | "incomplete"
    overall_headline: str


def root_docs(files):
    root_files = {item.relative.name: item.relative for item in files if item.at_root}
    casefolded = {}
    for name, relative in root_files.items():
        casefolded.setdefault(name.casefold(), relative)

    readme = None
    for name in README_NAMES:
        if name in casefolded:
            readme = casefolded[name]
            break

    license_path = None
    for name in LICENSE_NAMES:
        if name in casefolded:
            license_path = casefolded[name]
            break

    gitignore = casefolded.get(".gitignore")
    return RootChecks(readme, license_path, gitignore)


def size_notes(entries, files):
    # Fix DEVLOG 26 Oct (empty folder max() crash) and DEVLOG 9 Nov
    # (count regular files only, not directories, in size checks).
    largest = max((item.length for item in files), default=0)
    oversized = [item for item in files if item.length > ONE_MIB]
    oversized.sort(key=lambda entry: (-entry.length, path_order(entry.relative)))
    empty = [item for item in files if item.length == 0]
    return SizeChecks(
        candidates=len(files),
        largest=largest,
        on_disk=sum(item.length for item in files),
        regular_count=len(files),
        empty=empty,
        over_limit=oversized,
    )


def env_notes(root, files):
    revision = committed_env(root)
    present = {item.relative for item in files if env_name(item.relative)}
    committed = set(revision.env_paths)
    templates = sorted(
        (item.relative for item in files if env_template_name(item.relative)),
        key=path_order,
    )
    return EnvChecks(
        revision,
        sorted(present - committed, key=path_order),
        sorted(committed - present, key=path_order),
        sorted(committed & present, key=path_order),
        templates,
    )


def is_test_file(relative: Path):
    name = relative.name.casefold()
    parts_lower = [part.casefold() for part in relative.parts[:-1]]

    if name in TEST_CONFIG_NAMES:
        return False

    # Common test naming patterns across Python, JS/TS, Go, Java, C#, Ruby, Rust
    if name.startswith("test_") and name.endswith(".py"):
        return True
    if name.endswith("_test.py") or name.endswith("_test.go") or name.endswith("_test.rs"):
        return True
    if name.endswith("_spec.rb"):
        return True
    if re.search(r"\.(test|spec)\.(ts|tsx|js|jsx|mjs|cjs)$", name):
        return True
    if re.search(r"(test|tests)\.(java|kt|cs|php)$", name):
        return True

    # Source files placed inside a dedicated test folder (excluding __init__.py/fixtures/docs)
    if any(part in TEST_DIR_NAMES for part in parts_lower):
        if name not in {"__init__.py", "conftest.py", "readme.md", ".gitkeep"} and not name.endswith((".md", ".txt", ".json", ".yml", ".yaml")):
            return True

    return False


def test_notes(inventory: Inventory):
    test_dirs = sorted(
        (
            item.relative
            for item in inventory.directories
            if item.relative.name.casefold() in TEST_DIR_NAMES
        ),
        key=path_order,
    )
    test_configs = sorted(
        (
            item.relative
            for item in inventory.files
            if item.relative.name.casefold() in TEST_CONFIG_NAMES
        ),
        key=path_order,
    )
    test_files = sorted(
        (item.relative for item in inventory.files if is_test_file(item.relative)),
        key=path_order,
    )
    return TestChecks(test_dirs=test_dirs, test_files=test_files, test_configs=test_configs)


def inspect_readme_setup(root: Path, readme_rel: Path | None):
    if readme_rel is None:
        return False, [], False

    target = root / readme_rel
    try:
        with open(target, "rb") as handle:
            raw = handle.read(README_PREVIEW_LIMIT)
        text = raw.decode("utf-8", errors="replace")
    except OSError:
        return False, [], False

    matched_headings = []
    for match in SETUP_HEADING_RE.finditer(text):
        heading = match.group(1).strip().strip("#").strip()
        lowered = heading.casefold()
        if any(keyword in lowered for keyword in SETUP_KEYWORDS):
            if heading not in matched_headings:
                matched_headings.append(heading)

    lowered_text = text.casefold()
    has_commands = ("```" in text) or any(hint in lowered_text for hint in SETUP_COMMAND_HINTS)
    has_signals = bool(matched_headings or has_commands)
    return has_signals, matched_headings[:6], has_commands


def setup_notes(root: Path, files: list[Item], root_checks: RootChecks):
    has_signals, headings, has_commands = inspect_readme_setup(root, root_checks.readme)

    nested_readmes = sorted(
        (
            item.relative
            for item in files
            if not item.at_root and item.relative.name.casefold() in README_NAMES
        ),
        key=path_order,
    )
    manifests = sorted(
        (
            item.relative
            for item in files
            if item.relative.name.casefold() in SETUP_MANIFEST_NAMES
        ),
        key=path_order,
    )
    setup_docs = sorted(
        (
            item.relative
            for item in files
            if item.relative.name.casefold() in SETUP_DOC_NAMES
        ),
        key=path_order,
    )
    return SetupChecks(
        readme_has_setup_signals=has_signals,
        readme_setup_headings=headings,
        readme_has_commands=has_commands,
        nested_readmes=nested_readmes,
        manifests=manifests,
        setup_docs=setup_docs,
    )


def format_bytes(size: int) -> str:
    if size >= ONE_MIB:
        return f"{size / ONE_MIB:.2f} MiB ({size:,} bytes)"
    if size >= 1024:
        return f"{size / 1024:.1f} KiB ({size:,} bytes)"
    return f"{size:,} bytes"


def build_priorities(
    inventory: Inventory,
    root_checks: RootChecks,
    size_checks: SizeChecks,
    env_checks: EnvChecks,
    test_checks: TestChecks,
    setup_checks: SetupChecks,
) -> list[PriorityItem]:
    items: list[PriorityItem] = []

    if size_checks.regular_count == 0 and inventory.folders_read <= 1:
        items.append(
            PriorityItem(
                priority="high",
                category="Incomplete folder",
                title="Project folder appears empty",
                why_it_matters="No regular files were found in this directory, so there is no source code or setup guide to review yet.",
                next_step="Confirm the archive extracted properly or ask the author to share the complete project directory.",
                evidence=[f"Folders opened: {inventory.folders_read}", "Regular files found: 0"],
            )
        )
        return items

    committed_envs = env_checks.both + env_checks.committed_only
    if committed_envs:
        items.append(
            PriorityItem(
                priority="high",
                category="Environment secrets",
                title=f"{len(committed_envs)} environment file(s) committed in Git HEAD",
                why_it_matters="Committed .env files often expose API keys, database passwords, or internal tokens in repository history.",
                next_step="Check these paths immediately before sharing the repo. Rotate any real credentials and untrack the file.",
                evidence=[p.as_posix() for p in committed_envs[:10]],
            )
        )

    if env_checks.on_disk_only:
        severity = "high" if root_checks.gitignore is None else "medium"
        why = (
            "Environment files are present on disk and no root .gitignore was found, creating high risk of accidental secret commits."
            if root_checks.gitignore is None
            else "Local environment files exist inside the folder. Verify they are excluded by .gitignore and intended only for local use."
        )
        items.append(
            PriorityItem(
                priority=severity,
                category="Environment files",
                title=f"{len(env_checks.on_disk_only)} local environment file(s) found on disk",
                why_it_matters=why,
                next_step="Verify .gitignore covers .env files and confirm no real secrets were bundled into a shared ZIP.",
                evidence=[p.as_posix() for p in env_checks.on_disk_only[:10]],
            )
        )

    if inventory.problems:
        items.append(
            PriorityItem(
                priority="high",
                category="Scan coverage",
                title=f"{len(inventory.problems)} file or folder read problem(s) occurred",
                why_it_matters="The automated pass could not inspect parts of this directory, so findings may be incomplete.",
                next_step="Inspect the unreadable paths manually or re-run with appropriate read permissions.",
                evidence=[
                    f"{p.relative.as_posix()}: {p.operation} ({p.reason})"
                    for p in inventory.problems[:8]
                ],
            )
        )

    if root_checks.readme is None:
        nested_hint = (
            f" Found nested README(s): {', '.join(p.as_posix() for p in setup_checks.nested_readmes[:3])}."
            if setup_checks.nested_readmes
            else ""
        )
        items.append(
            PriorityItem(
                priority="high",
                category="Documentation",
                title="Root README is missing",
                why_it_matters="Without a top-level README, reviewers have no clear entry point for project purpose or setup steps." + nested_hint,
                next_step="Look for setup docs or dependency manifests below, or ask the author for run instructions.",
                evidence=(
                    [f"Nested README: {p.as_posix()}" for p in setup_checks.nested_readmes[:5]]
                    or [f"Setup manifest: {p.as_posix()}" for p in setup_checks.manifests[:5]]
                    or ["No README file found at repository root"]
                ),
            )
        )
    elif not setup_checks.readme_has_setup_signals:
        items.append(
            PriorityItem(
                priority="medium",
                category="Documentation",
                title=f"{root_checks.readme.as_posix()} may be missing setup instructions",
                why_it_matters="A root README exists, but no common setup headings or runnable install commands were detected in the first 32 KiB.",
                next_step=f"Open {root_checks.readme.as_posix()} first to check whether environment setup and run commands are documented.",
                evidence=[f"Root README: {root_checks.readme.as_posix()}"],
            )
        )

    if size_checks.over_limit:
        items.append(
            PriorityItem(
                priority="medium",
                category="File sizes",
                title=f"{len(size_checks.over_limit)} file(s) exceed the 1 MiB threshold",
                why_it_matters="Oversized files often indicate committed binaries, datasets, media assets, or compiled bundles that bloat clones.",
                next_step="Check whether these files belong in source control or should move to Git LFS, release assets, or .gitignore.",
                evidence=[
                    f"{item.relative.as_posix()} — {format_bytes(item.length)}"
                    for item in size_checks.over_limit[:8]
                ],
            )
        )

    if not test_checks.detected:
        items.append(
            PriorityItem(
                priority="medium",
                category="Testing",
                title="No automated tests detected",
                why_it_matters="No test folders, test-named files, or common test runner configs were found during filename scanning.",
                next_step="Ask the team how changes are verified and inspect core logic carefully during code review.",
                evidence=["Checked for tests/, __tests__/, spec/, test_*.py, *.test.*, *.spec.*, and test configs"],
            )
        )

    if root_checks.gitignore is None:
        items.append(
            PriorityItem(
                priority="medium",
                category="Repository hygiene",
                title="Root .gitignore is missing",
                why_it_matters="Missing ignore rules make it easy for caches, virtual environments, and local secrets to leak into commits.",
                next_step="Check whether build artifacts or local config files were accidentally included in the folder.",
                evidence=["No .gitignore at repository root"],
            )
        )

    if root_checks.license is None:
        items.append(
            PriorityItem(
                priority="low",
                category="Licensing",
                title="Root license file is missing",
                why_it_matters="Without a LICENSE or LICENCE file, reuse rights and open-source distribution terms remain ambiguous.",
                next_step="Confirm intended licensing terms with the repository owner before reusing or publishing.",
                evidence=["Checked root for LICENSE, LICENCE, COPYING (case-insensitive)"],
            )
        )

    if inventory.skipped_links:
        items.append(
            PriorityItem(
                priority="low",
                category="Scan coverage",
                title=f"{len(inventory.skipped_links)} symlink(s) or mapped folder(s) were skipped",
                why_it_matters="Links are skipped for safety so the scanner cannot loop or follow paths outside the project folder, meaning linked exports are not sized or scanned.",
                next_step="Inspect linked targets manually if they point to datasets, exports, or shared modules.",
                evidence=[p.as_posix() for p in inventory.skipped_links[:8]],
            )
        )

    if size_checks.empty:
        items.append(
            PriorityItem(
                priority="low",
                category="File hygiene",
                title=f"{len(size_checks.empty)} empty (0-byte) file(s) found",
                why_it_matters="Zero-byte files may be intentional markers (like __init__.py or .gitkeep) or accidental unfinished placeholders.",
                next_step="Skim the list below to confirm none are broken exports or unfinished source files.",
                evidence=[item.relative.as_posix() for item in size_checks.empty[:8]],
            )
        )

    if not items:
        first_file = root_checks.readme.as_posix() if root_checks.readme else "project root"
        items.append(
            PriorityItem(
                priority="low",
                category="Ready to review",
                title="Core repository checks passed — start with README and tests",
                why_it_matters="Root documentation, license, ignore rules, and test files are present, with no oversized files or exposed .env files detected.",
                next_step=f"Read {first_file} for setup steps, then run the detected test suite before diving into application source code.",
                evidence=[
                    f"README: {root_checks.readme.as_posix()}" if root_checks.readme else "README present",
                    f"Tests detected: {len(test_checks.test_files)} file(s)",
                ],
            )
        )

    return items


def build_boundaries(
    inventory: Inventory,
    root_checks: RootChecks,
    size_checks: SizeChecks,
    env_checks: EnvChecks,
    test_checks: TestChecks,
    setup_checks: SetupChecks,
):
    established = [
        f"Inventoried {size_checks.regular_count:,} regular file(s) across {inventory.folders_read:,} opened folder(s) ({format_bytes(size_checks.on_disk)} total).",
        f"Verified root essentials ({root_checks.count}/3): README {'found (' + root_checks.readme.as_posix() + ')' if root_checks.readme else 'missing'}, License {'found (' + root_checks.license.as_posix() + ')' if root_checks.license else 'missing'}, .gitignore {'found' if root_checks.gitignore else 'missing'}.",
        (
            f"Checked Git HEAD and disk for environment filenames (without reading file contents): {len(env_checks.both) + len(env_checks.committed_only)} committed, {len(env_checks.on_disk_only)} on disk only."
            if env_checks.revision.available
            else f"Checked disk for environment filenames (without reading contents): {len(env_checks.on_disk_only)} found. ({env_checks.revision.note})"
        ),
        (
            f"Detected test artifacts: {len(test_checks.test_files)} test file(s), {len(test_checks.test_dirs)} test folder(s), {len(test_checks.test_configs)} test config(s)."
            if test_checks.detected
            else "Scanned filenames and directories for standard test conventions and found no automated test files."
        ),
        f"Flagged {len(size_checks.over_limit)} file(s) over 1 MiB and {len(size_checks.empty)} empty (0-byte) file(s).",
    ]

    human_review = [
        "Code quality, architecture, security logic, and correctness — this pass inspects structure and metadata, not source code behavior.",
        (
            f"Verify that setup steps in {root_checks.readme.as_posix()} actually succeed on a clean environment."
            if root_checks.readme
            else "Confirm how to install dependencies and run the project, since no top-level README was found."
        ),
        (
            "Run the detected tests and inspect assertions — file presence does not prove tests pass or cover critical paths."
            if test_checks.detected
            else "Confirm with the team whether tests live elsewhere or how correctness is verified."
        ),
        (
            "Inspect flagged .env paths manually (this tool never reads .env contents) to confirm whether real secrets are exposed."
            if (env_checks.both or env_checks.committed_only or env_checks.on_disk_only)
            else "Check source files and commit history for hardcoded secrets outside standard .env filenames."
        ),
    ]

    if inventory.ignored_folders or inventory.skipped_links:
        human_review.append(
            f"Check excluded locations if relevant: {len(inventory.ignored_folders)} ignored folder(s) and {len(inventory.skipped_links)} skipped symlink(s) were intentionally not traversed."
        )
    if root_checks.license:
        human_review.append(
            f"Confirm the license terms inside {root_checks.license.as_posix()} match your organization's compliance requirements."
        )
    if not env_checks.revision.available:
        human_review.append(
            "Git history was unavailable (for example, a plain folder or ZIP upload), so previously committed secrets cannot be checked."
        )

    return established, human_review


def determine_status(
    size_checks: SizeChecks,
    root_checks: RootChecks,
    priorities: list[PriorityItem],
):
    if size_checks.regular_count == 0:
        return "incomplete", "Folder appears empty — no regular files to inspect yet."

    high_count = sum(1 for item in priorities if item.priority == "high")
    medium_count = sum(1 for item in priorities if item.priority == "medium")

    if high_count > 0:
        return (
            "attention",
            f"{high_count} high-priority finding{'s' if high_count != 1 else ''} should be checked before opening the source code.",
        )
    if medium_count > 0:
        return (
            "attention",
            f"Core root files look mostly in place, with {medium_count} medium-priority item{'s' if medium_count != 1 else ''} worth checking first.",
        )
    return (
        "healthy",
        f"Clean first pass — {root_checks.count}/3 root essentials present and no high-risk structure flags found.",
    )


def review(inventory: Inventory) -> Findings:
    files = inventory.files
    r_checks = root_docs(files)
    s_checks = size_notes(inventory.entries, files)
    e_checks = env_notes(inventory.root, files)
    t_checks = test_notes(inventory)
    st_checks = setup_notes(inventory.root, files, r_checks)
    priorities = build_priorities(inventory, r_checks, s_checks, e_checks, t_checks, st_checks)
    established, human_review = build_boundaries(
        inventory, r_checks, s_checks, e_checks, t_checks, st_checks
    )
    overall_status, overall_headline = determine_status(s_checks, r_checks, priorities)

    return Findings(
        inventory=inventory,
        root_checks=r_checks,
        size_checks=s_checks,
        env_checks=e_checks,
        test_checks=t_checks,
        setup_checks=st_checks,
        priorities=priorities,
        established=established,
        human_review=human_review,
        overall_status=overall_status,
        overall_headline=overall_headline,
    )
