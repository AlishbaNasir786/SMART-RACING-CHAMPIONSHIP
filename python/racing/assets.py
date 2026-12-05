"""Generate UI bootstrap data and public track exports from authoritative inputs."""
import argparse
import json
from pathlib import Path
from .application import application, ROOT

def main():
    parser=argparse.ArgumentParser();parser.add_argument('--check',action='store_true');options=parser.parse_args()
    for source in (ROOT/'src/data/tracks').glob('*.json'):
        destination=ROOT/'public/tracks'/source.name
        if options.check:
            if not destination.exists() or json.loads(source.read_text())!=json.loads(destination.read_text()):raise SystemExit(f'Stale public track: {source.name}')
        else:destination.write_bytes(source.read_bytes())
    if not options.check:
        (ROOT/'src/data/bootstrap.json').write_text(json.dumps(application.execute({'action':'bootstrap'}),indent=2))
    print('Canonical track exports verified.' if options.check else 'Python UI bootstrap and canonical track exports generated.')

if __name__=='__main__':main()
