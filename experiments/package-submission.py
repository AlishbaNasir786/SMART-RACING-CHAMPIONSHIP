"""Package the assignment, including ignored raw evidence and the built game.
Use --verify-install for a clean npm installation/build in a temporary extraction.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = (ROOT / 'submission').resolve()
args = argparse.ArgumentParser()
args.add_argument('--verify-install', action='store_true')
options = args.parse_args()
metadata = json.loads((ROOT / 'docs/submission.json').read_text())
ids, section = metadata['registrationNumbers'], metadata['section']
if len(ids) != 2 or any(not re.fullmatch(r'\d{2}[A-Z]-\d{4}', value) for value in ids) or not re.fullmatch(r'[A-Za-z0-9-]{1,20}', section):
    raise SystemExit('Invalid submission identity.')
checks = json.loads((ROOT / 'experiments/results/checks.json').read_text())
if not all(checks.get(key) is True for key in ['typecheck', 'lint', 'test', 'build']):
    raise SystemExit('Required checks have not passed.')
if not (ROOT / 'docs/report/technical-report.pdf').read_bytes().startswith(b'%PDF-'):
    raise SystemExit('Technical report PDF is missing.')
for number in range(1, 6):
    bundle = json.loads((ROOT / f'experiments/results/experiment-{number}.json').read_text())
    if any(not check['passed'] for check in bundle['checks']):
        raise SystemExit(f'Experiment {number} has failed certificates.')
OUTPUT.mkdir(exist_ok=True)
if not OUTPUT.is_relative_to(ROOT.resolve()):
    raise SystemExit('Submission output must stay inside the workspace.')
archive_path = OUTPUT / ('_'.join(ids) + '_' + section + '.zip')
excluded_dirs = {'node_modules', '.git', '.npm-cache', 'coverage', 'submission', '__pycache__', '.agents', '.codex', '.aws', '.vscode'}
files = []
for directory, dirs, names in os.walk(ROOT):
    dirs[:] = sorted(name for name in dirs if name not in excluded_dirs)
    for name in sorted(names):
        path = Path(directory) / name
        if name.endswith(('.log', '.tsbuildinfo', '.local', '.pyc')) or name.startswith('.env') or path.is_symlink():
            continue
        files.append(path)
manifest = {str(path.relative_to(ROOT)).replace('\\', '/'): hashlib.sha256(path.read_bytes()).hexdigest() for path in files}
with zipfile.ZipFile(archive_path, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=6) as archive:
    for path in files:
        archive.write(path, str(path.relative_to(ROOT)).replace('\\', '/'))
    archive.writestr('submission-manifest.json', json.dumps({'files': manifest, 'checks': checks}, indent=2))
with zipfile.ZipFile(archive_path) as archive:
    if archive.testzip() is not None:
        raise SystemExit('ZIP integrity verification failed.')
    for name, digest in manifest.items():
        if hashlib.sha256(archive.read(name)).hexdigest() != digest:
            raise SystemExit(f'ZIP content mismatch: {name}')
    if options.verify_install:
        with tempfile.TemporaryDirectory(prefix='clean-install-', dir=OUTPUT) as temporary:
            target = Path(temporary).resolve()
            # Verify the final absolute cleanup target before TemporaryDirectory can remove it.
            if not target.is_relative_to(OUTPUT):
                raise SystemExit('Temporary extraction escaped submission directory.')
            for item in archive.infolist():
                if not (target / item.filename).resolve().is_relative_to(target):
                    raise SystemExit('Unsafe ZIP path.')
            archive.extractall(target)
            npm = 'npm.cmd' if os.name == 'nt' else 'npm'
            subprocess.run([npm, 'ci', '--prefer-offline', '--no-audit', '--no-fund'], cwd=target, check=True)
            subprocess.run([npm, 'run', 'build'], cwd=target, check=True)
            html = (target / 'dist/index.html').read_text()
            for asset in re.findall(r'(?:src|href)="(/assets/[^"]+)"', html):
                if not (target / 'dist' / asset.lstrip('/')).is_file():
                    raise SystemExit(f'Built page references a missing asset: {asset}')
            def built_files(directory):
                return {str(path.relative_to(directory)).replace('\\', '/'): hashlib.sha256(path.read_bytes()).hexdigest()
                        for path in directory.rglob('*') if path.is_file()}
            if built_files(target / 'dist') != built_files(ROOT / 'dist'):
                raise SystemExit('Clean build differs from the packaged production build.')
            print('Clean extraction: npm ci, build, asset references and byte-identical production output passed.')
print(f'Created and verified {archive_path} ({len(files)} files, {archive_path.stat().st_size:,} bytes).')
