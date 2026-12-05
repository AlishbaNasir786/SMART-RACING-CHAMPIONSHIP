"""Reproduce repository verification, HTTP checks, studies and final PDF."""
import json
import argparse
import os
from pathlib import Path
import subprocess
import sys
from datetime import datetime, timezone


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--reuse-browser', action='store_true', help='Reuse a successful browser record only if runtime source has not changed since it was recorded.')
    options = parser.parse_args()
    root = Path(__file__).resolve().parents[2]
    output = root / 'experiments/results'
    output.mkdir(parents=True, exist_ok=True)
    npm = 'npm.cmd' if os.name == 'nt' else 'npm'
    checks = {}
    steps = [
        ('typecheck', [npm, 'run', 'typecheck']),
        ('lint', [npm, 'run', 'lint']),
        ('test', [npm, 'test', '--', '--maxWorkers=2', '--reporter=json', '--outputFile=experiments/results/verification.json']),
        ('python', [sys.executable, '-m', 'python.racing.verify']),
        ('lab-http', [npm, 'run', 'python:lab-check']),
        ('race-http', [npm, 'run', 'python:race-check']),
        ('assets', [npm, 'run', 'assets:check']),
        ('build', [npm, 'run', 'build']),
        ('experiments', [sys.executable, '-m', 'python.racing.experiments']),
        ('browser', ['node', 'experiments/browser-check.mjs']),
        ('report', [sys.executable, '-m', 'python.racing.report']),
        ('preflight', [npm, 'run', 'submission:check']),
    ]
    for name, command in steps:
        print(f'Checking {name}...', flush=True)
        code = 0
        if name == 'browser' and options.reuse_browser:
            record_path = output / 'final-check-2026-12-05/browser.json'
            record = json.loads(record_path.read_text())
            sources = [p for p in (root / 'src').rglob('*') if p.is_file() and p.name != 'bootstrap.json']
            sources += [p for p in (root / 'python/racing').glob('*.py') if p.stem not in ('final_check', 'report', 'verify', 'assets', 'experiments')]
            if record.get('failure') or record.get('errors') or len(record.get('checks', [])) < 10 or any(p.stat().st_mtime > record_path.stat().st_mtime for p in sources):
                raise SystemExit('Browser evidence failed or runtime source changed. Run the browser check again.')
            print('Reusing successful browser evidence for unchanged runtime source.', flush=True)
        else:
            with (output / f'final-{name}.log').open('w', encoding='utf-8') as log:
                code = subprocess.run(command, cwd=root, stdout=log, stderr=subprocess.STDOUT).returncode
        checks[name] = code == 0
        checks['generatedAt'] = datetime.now(timezone.utc).isoformat()
        (output / 'checks.json').write_text(json.dumps(checks, indent=2))
        if code:
            print(f'{name} failed; see experiments/results/final-{name}.log', flush=True)
            return code
    print('All repository checks passed. Evidence: experiments/results/checks.json')
    return 0


if __name__ == '__main__':
    sys.exit(main())
