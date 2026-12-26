"""Verify the actual files in the synthetic Files provider after both XCTest suites."""

import re
import sys
from pathlib import Path


def verify(folder: Path):
    assert (folder / "Parity fixture.txt").is_file(), "Simulator fixture folder is missing"
    reports = [path.read_text(encoding="utf-8") for path in folder.glob("*.md")]
    assert any("# 운동 기록 리포트" in report and "## 일별 식단 요약 v1" in report for report in reports), (
        "Save to Files did not produce the expected UTF-8 health report"
    )
    projections = [path.read_text(encoding="utf-8") for path in folder.glob("**/*.md")]
    project = next((body for body in projections if re.search(r"^# Project [a-z0-9]+$", body, re.M)), None)
    assert project and "Milestone " in project, "The selected Vault lacks the projected project and its milestone"
    assert any(re.search(r"^# Stream [a-z0-9]+$", body, re.M) for body in projections), (
        "The selected Vault lacks the projected workstream"
    )
    print("Verified the saved health report and the project and workstream Markdown in the Files provider.")


if __name__ == "__main__":
    verify(Path(sys.argv[1]))
