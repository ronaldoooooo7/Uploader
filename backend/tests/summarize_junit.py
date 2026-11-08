"""Short, readable summary of one or more JUnit XML files (written to test_results/summary.txt).

Usage: python tests/summarize_junit.py backend.xml [frontend.xml ...]
A missing file is reported as a failure.
"""

import sys
import xml.etree.ElementTree as ET
from pathlib import Path

KEYS = ("tests", "failures", "errors", "skipped")


def summarize(path):
    root = ET.parse(path).getroot()
    suites = [root] if root.tag == "testsuite" else list(root.iter("testsuite"))
    totals = dict.fromkeys(KEYS, 0)
    problems = []
    for suite in suites:
        for case in suite.iter("testcase"):
            totals["tests"] += 1
            if case.find("skipped") is not None:
                totals["skipped"] += 1
            for kind, key in (("failure", "failures"), ("error", "errors")):
                node = case.find(kind)
                if node is not None:
                    totals[key] += 1
                    message = (node.get("message") or "").splitlines()[0][:200] if node.get("message") else ""
                    problems.append(f"{kind.upper():7} {case.get('classname')}::{case.get('name')}  {message}")
    return totals, problems


def main(paths):
    failed = False
    for path in paths:
        name = Path(path).parent.name if Path(path).parent.name == "frontend" else "backend"
        if not Path(path).exists():
            print(f"[{name}] MISSING {path}")
            failed = True
            continue
        totals, problems = summarize(path)
        passed = totals["tests"] - totals["failures"] - totals["errors"] - totals["skipped"]
        print(
            f"[{name}] tests={totals['tests']} passed={passed} failed={totals['failures']} "
            f"errors={totals['errors']} skipped={totals['skipped']}"
        )
        for line in problems:
            print(f"[{name}] {line}")
        failed = failed or bool(problems)
    print("RESULT:", "FAIL" if failed else "PASS")


if __name__ == "__main__":
    main(sys.argv[1:])
