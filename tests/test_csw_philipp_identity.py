"""One public results identity across the historical MotW spellings."""
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import xml.etree.ElementTree as ET

import pandas as pd

from test_csw_rumble_results import manager, pwi

OLD = 'Philipp Brunkovic'
NAME = 'Philipp Brunckovic'


class PhilippIdentityTests(unittest.TestCase):
    def test_import_combines_alias_slots_but_preserves_finish(self):
        root = ET.fromstring(f'''<Cards><Card><Name>S08E01_Test</Name><Status>Finished</Status><Date>11/23/2026</Date><Matches><Match><Name>Test</Name><FinishString>{OLD} won.</FinishString><WrestlerInfo><Slot>1</Slot><Name>{OLD}</Name><ID>10917</ID></WrestlerInfo><WrestlerInfo><Slot>2</Slot><Name>{NAME}</Name><ID>11284</ID></WrestlerInfo><WrestlerInfo><Slot>3</Slot><Name>Opponent A</Name></WrestlerInfo><Winners><int>1</int><int>2</int></Winners><Losers><int>3</int></Losers></Match></Matches></Card></Cards>''')
        with tempfile.TemporaryDirectory() as tmp:
            source, out = Path(tmp)/'input.xml', Path(tmp)/'export.xlsx'
            source.write_bytes(ET.tostring(root))
            with patch.object(manager, 'PFAD_XML_SOURCE', str(source)), patch.object(manager, 'PFAD_EXCEL_OUTPUT', str(out)), patch('shutil.copy2'):
                self.assertTrue(manager.part1_xml_to_excel())
            row = pd.read_excel(out).iloc[0]
            self.assertEqual(row['Winner'], NAME)
            self.assertEqual(row['Teilnehmer'], NAME + ', Opponent A')
            self.assertEqual(row['Finish'], OLD + ' won')
            self.assertEqual(source.read_bytes(), ET.tostring(root))

    def test_pwi_counts_mixed_spelling_only_once(self):
        frame = pd.DataFrame([{'Winner': f'{OLD}, {NAME}', 'Loser': 'Opponent A', 'Draw': '', 'Championship': '', 'Bewertung (Numerisch)': 88}])
        stats, tags = pwi.compute_stats(frame)
        self.assertNotIn(OLD, stats)
        self.assertEqual(stats[NAME]['wins'], 1)
        self.assertEqual(stats[NAME]['match_count'], 1)
        self.assertEqual(dict(tags), {})
