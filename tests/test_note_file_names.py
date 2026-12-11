"""Note file names must be unique case-insensitively (Linux builds are case-sensitive)."""
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class NoteFileNameTests(unittest.TestCase):
    def test_no_case_only_duplicates(self):
        files = subprocess.run(['git', 'ls-files', 'src/site/notes'], cwd=ROOT, capture_output=True, text=True).stdout.split('\n')
        seen = {}
        clashes = [(seen.setdefault(f.lower(), f), f) for f in files if f and seen.get(f.lower(), f) != f]
        self.assertEqual(clashes, [])


if __name__ == '__main__':
    unittest.main()
