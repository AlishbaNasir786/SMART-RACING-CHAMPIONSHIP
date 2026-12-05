"""Run every backend test and retain a machine-readable final verification record."""
import json
from pathlib import Path
import sys
import unittest
from datetime import datetime,timezone

suite=unittest.defaultTestLoader.discover('python/tests')
result=unittest.TextTestRunner(verbosity=2).run(suite)
directory=Path('experiments/results');directory.mkdir(exist_ok=True,parents=True)
(directory/'python-verification.json').write_text(json.dumps(dict(generatedAt=datetime.now(timezone.utc).isoformat(),testsRun=result.testsRun,failures=len(result.failures),errors=len(result.errors),skipped=len(result.skipped),success=result.wasSuccessful()),indent=2))
sys.exit(0 if result.wasSuccessful() else 1)
