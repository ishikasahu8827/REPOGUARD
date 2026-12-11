import json
from pathlib import Path

from checks import Findings, format_bytes


DETAIL_LIMIT = 10


def display(path):
    text = path.as_posix()
    return "".join(
        char if char.isprintable() else ascii(char)[1:-1]
        for char in text
    )


def row(title, value):
    return f"  {title:<24} {value}"


def group(title, items, formatter, full):
    if not items:
        return [row(title, "none")]

    lines = [row(title, f"{len(items):,}")]
    visible = items if full else items[:DETAIL_LIMIT]
    for item in visible:
        lines.append(f"    {formatter(item)}")
    remaining = len(items) - len(visible)
    if remaining:
        lines.append(f"    ... and {remaining:,} more (use --full)")
    return lines


def document(path):
    if path is None:
        return "missing"
    return f"found ({display(path)})"


def priority_rows(findings: Findings):
    lines = ["Inspect first"]
    for idx, item in enumerate(findings.priorities, start=1):
        lines.append(f"  {idx}. [{item.priority.upper()}] {item.title}")
        lines.append(f"     Why:  {item.why_it_matters}")
        lines.append(f"     Next: {item.next_step}")
        if item.evidence:
            lines.append(f"     Evidence: {', '.join(item.evidence[:4])}")
    return lines


def basic_rows(checks):
    return [
        "Root files",
        row("README", document(checks.readme)),
        row("License", document(checks.license)),
        row(".gitignore", document(checks.gitignore)),
    ]


def setup_rows(setup, full):
    lines = [
        "Setup & entry points",
        row("README setup signals", "detected" if setup.readme_has_setup_signals else "not detected"),
    ]
    if setup.readme_setup_headings:
        lines.append(row("Setup headings", ", ".join(setup.readme_setup_headings[:4])))
    lines.extend(group("Dependency manifests", setup.manifests, display, full))
    lines.extend(group("Setup docs", setup.setup_docs, display, full))
    lines.extend(group("Nested READMEs", setup.nested_readmes, display, full))
    return lines


def test_rows(tests, full):
    lines = [
        "Automated tests",
        row("Status", "detected" if tests.detected else "none detected"),
    ]
    lines.extend(group("Test folders", tests.test_dirs, display, full))
    lines.extend(group("Test files", tests.test_files, display, full))
    lines.extend(group("Test configs", tests.test_configs, display, full))
    return lines


def file_details(item):
    return f"{display(item.relative)} ({item.length:,} bytes)"


def sizes_rows(checks, full):
    lines = [
        "File sizes",
        row("Regular files checked", f"{checks.candidates:,}"),
        row("Largest file", f"{checks.largest:,} bytes"),
        row("Regular file bytes", f"{checks.on_disk:,}"),
    ]
    lines.extend(group("Over 1 MiB", checks.over_limit, file_details, full))
    lines.extend(
        group(
            "Empty files",
            checks.empty,
            lambda item: display(item.relative),
            full,
        )
    )
    return lines


def env_rows(env, full):
    lines = ["Environment files"]
    if env.revision.available:
        lines.extend(group("Committed and on disk", env.both, display, full))
        lines.extend(group("Committed; absent locally", env.committed_only, display, full))
        lines.extend(group("On disk only", env.on_disk_only, display, full))
    else:
        lines.append(f"  {env.revision.note}")
        lines.extend(group(".env on disk", env.on_disk_only, display, full))
    lines.extend(group("Env templates", env.templates, display, full))
    return lines


def problem_notes(problem):
    return f"{display(problem.relative)}: {problem.operation} ({problem.reason})"


def coverage_rows(inventory, full):
    lines = [
        "Scan coverage",
        row("Folders opened", f"{inventory.folders_read:,}"),
        row("Max folder depth", f"{inventory.max_depth_seen:,}"),
    ]
    rows = (
        ("Skipped folders", inventory.ignored_folders, display),
        ("Skipped links", inventory.skipped_links, display),
        ("Skipped special entries", inventory.skipped_special, display),
        ("Read problems", inventory.problems, problem_notes),
    )
    for title, items, formatter in rows:
        lines.extend(group(title, items, formatter, full))
    return lines


def human_review_rows(findings: Findings):
    lines = ["What still requires human review"]
    for note in findings.human_review:
        lines.append(f"  - {note}")
    return lines


def summary(findings: Findings):
    basics = findings.root_checks
    sizes = findings.size_checks
    env = findings.env_checks
    tests = findings.test_checks
    committed = len(env.revision.env_paths)
    versions = f"{committed:,} committed .env" if env.revision.available else "HEAD unavailable"
    test_label = f"{len(tests.test_files):,} test file(s)" if tests.detected else "no tests detected"
    return (
        f"Summary: {basics.count}/3 root files, {test_label}, "
        f"{len(sizes.over_limit):,} oversized, {len(sizes.empty):,} empty, "
        f"{versions}, {len(findings.inventory.problems):,} read problems"
    )


def report_text(findings: Findings, full=False, display_name: str | None = None):
    root = findings.inventory.root
    name = display_name or (display(Path(root.name)) if root.name else display(root))
    title = f"Repo health for {name}"
    sections = [
        [title, summary(findings)],
        priority_rows(findings),
        basic_rows(findings.root_checks),
        setup_rows(findings.setup_checks, full),
        test_rows(findings.test_checks, full),
        sizes_rows(findings.size_checks, full),
        env_rows(findings.env_checks, full),
        coverage_rows(findings.inventory, full),
        human_review_rows(findings),
    ]
    return "\n\n".join("\n".join(section) for section in sections)


def report_markdown(findings: Findings, full=False, display_name: str | None = None):
    root = findings.inventory.root
    name = display_name or (display(Path(root.name)) if root.name else display(root))
    basics = findings.root_checks
    sizes = findings.size_checks
    tests = findings.test_checks
    env = findings.env_checks

    lines = [
        f"## MINDX07 Repo Health Review — `{name}`",
        "",
        f"**Overview:** {findings.overall_headline}",
        f"**Quick stats:** {basics.count}/3 root essentials · {sizes.regular_count:,} files ({format_bytes(sizes.on_disk)}) · "
        f"{'Tests detected (' + str(len(tests.test_files)) + ' files)' if tests.detected else 'No tests detected'} · "
        f"{len(sizes.over_limit)} oversized (>1 MiB)",
        "",
        "### Inspect First",
    ]

    for idx, item in enumerate(findings.priorities, start=1):
        lines.append(f"{idx}. **[{item.priority.upper()}] {item.title}** — {item.next_step}")
        if item.evidence:
            evidence_preview = ", ".join(f"`{ev}`" for ev in item.evidence[:4])
            lines.append(f"   - *Evidence:* {evidence_preview}")

    lines.extend([
        "",
        "### Core Checklist",
        f"- **README:** {document(basics.readme)}",
        f"- **License:** {document(basics.license)}",
        f"- **.gitignore:** {document(basics.gitignore)}",
        f"- **Tests:** {'Found ' + str(len(tests.test_files)) + ' file(s)' if tests.detected else 'None detected'}",
        f"- **Environment files:** "
        + (
            f"{len(env.both) + len(env.committed_only)} committed in HEAD, {len(env.on_disk_only)} on disk only"
            if env.revision.available
            else f"{len(env.on_disk_only)} on disk (Git history unavailable)"
        ),
        "",
        "### Still Requires Human Review",
    ])
    for note in findings.human_review:
        lines.append(f"- [ ] {note}")

    lines.extend([
        "",
        "_Generated by MINDX07 Repo Health Checker (filename and metadata inspection only; `.env` contents are never read)._",
    ])
    return "\n".join(lines)


def report_dict(findings: Findings, full=True, display_name: str | None = None):
    root = findings.inventory.root
    name = display_name or (display(Path(root.name)) if root.name else display(root))
    inv = findings.inventory
    rc = findings.root_checks
    sc = findings.size_checks
    ec = findings.env_checks
    tc = findings.test_checks
    stc = findings.setup_checks

    return {
        "projectName": name,
        "status": findings.overall_status,
        "headline": findings.overall_headline,
        "summaryLine": summary(findings),
        "priorities": [
            {
                "priority": p.priority,
                "category": p.category,
                "title": p.title,
                "whyItMatters": p.why_it_matters,
                "nextStep": p.next_step,
                "evidence": p.evidence,
            }
            for p in findings.priorities
        ],
        "rootChecks": {
            "count": rc.count,
            "total": 3,
            "readme": display(rc.readme) if rc.readme else None,
            "license": display(rc.license) if rc.license else None,
            "gitignore": display(rc.gitignore) if rc.gitignore else None,
        },
        "setupChecks": {
            "readmeHasSetupSignals": stc.readme_has_setup_signals,
            "readmeSetupHeadings": stc.readme_setup_headings,
            "readmeHasCommands": stc.readme_has_commands,
            "nestedReadmes": [display(p) for p in stc.nested_readmes],
            "manifests": [display(p) for p in stc.manifests],
            "setupDocs": [display(p) for p in stc.setup_docs],
        },
        "testChecks": {
            "detected": tc.detected,
            "testDirs": [display(p) for p in tc.test_dirs],
            "testFiles": [display(p) for p in tc.test_files],
            "testConfigs": [display(p) for p in tc.test_configs],
        },
        "sizeChecks": {
            "candidates": sc.candidates,
            "regularCount": sc.regular_count,
            "largestBytes": sc.largest,
            "totalBytes": sc.on_disk,
            "overLimit": [
                {"path": display(item.relative), "bytes": item.length}
                for item in sc.over_limit
            ],
            "emptyFiles": [display(item.relative) for item in sc.empty],
        },
        "envChecks": {
            "gitAvailable": ec.revision.available,
            "gitNote": ec.revision.note,
            "committedAndOnDisk": [display(p) for p in ec.both],
            "committedOnly": [display(p) for p in ec.committed_only],
            "onDiskOnly": [display(p) for p in ec.on_disk_only],
            "templates": [display(p) for p in ec.templates],
        },
        "coverage": {
            "foldersRead": inv.folders_read,
            "maxDepthSeen": inv.max_depth_seen,
            "ignoredFolders": [display(p) for p in inv.ignored_folders],
            "skippedLinks": [display(p) for p in inv.skipped_links],
            "skippedSpecial": [display(p) for p in inv.skipped_special],
            "problems": [
                {
                    "path": display(prob.relative),
                    "operation": prob.operation,
                    "reason": prob.reason,
                }
                for prob in inv.problems
            ],
        },
        "established": findings.established,
        "humanReview": findings.human_review,
        "exports": {
            "cliText": report_text(findings, full=full, display_name=name),
            "markdown": report_markdown(findings, full=full, display_name=name),
        },
    }


def report_json(findings: Findings, full=True, display_name: str | None = None):
    return json.dumps(report_dict(findings, full=full, display_name=display_name), indent=2)
