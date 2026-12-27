import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path += [str(ROOT / "backend"), str(ROOT / "engine" / "tests")]
