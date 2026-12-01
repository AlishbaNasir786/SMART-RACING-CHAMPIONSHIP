"""Copy the complete user-supplied app and race recordings without editing."""
import hashlib
from pathlib import Path
import shutil

root = Path(__file__).resolve().parents[1]
for name in ['main.mp3', 'race.mp3']:
    source = root / name
    output = root / 'public/audio' / name
    shutil.copyfile(source, output)
    if hashlib.sha256(source.read_bytes()).digest() != hashlib.sha256(output.read_bytes()).digest():
        raise SystemExit(f'Copied {name} does not match the original file.')
    print(f'Copied the complete original audio to {output} ({output.stat().st_size:,} bytes)')
