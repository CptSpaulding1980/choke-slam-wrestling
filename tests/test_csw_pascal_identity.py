"""The masked and unmasked wrestler share one result identity."""
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import pandas as pd

from test_csw_rumble_results import manager, pwi

MASK = 'LePunisseur'
NAME = 'Pascal LePas'
MATCH = f'{MASK} vs. Opponent'


class PascalIdentityTests(unittest.TestCase):
    def test_import_only_canonicalizes_identity_columns(self):
        slots = ''.join(f'<WrestlerInfo><Slot>{i}</Slot><Name>{name}</Name></WrestlerInfo>'
                        for i, name in enumerate((MASK, NAME, 'Opponent'), 1))
        results = [
            (f'{MASK} won', '<int>1</int><int>2</int>', '<int>3</int>'),
            ('Opponent won', '<int>3</int>', '<int>1</int><int>2</int>'),
            ('draw', '', ''),
            (f'{MASK} won', '<int>1</int>', '<int>2</int><int>3</int>'),
        ]
        matches = ''.join(f'<Match><Name>{MATCH}</Name><FinishString>{finish}</FinishString>'
                          f'{slots}<Winners>{wins}</Winners><Losers>{losses}</Losers></Match>'
                          for finish, wins, losses in results)
        xml = f'<Cards><Card><Name>S08E01_Test</Name><Status>Finished</Status><Date>7/31/2026</Date><Matches>{matches}</Matches></Card></Cards>'
        with tempfile.TemporaryDirectory() as tmp:
            source, out = Path(tmp)/'input.xml', Path(tmp)/'export.xlsx'
            source.write_text(xml)
            with patch.object(manager, 'PFAD_XML_SOURCE', str(source)), patch.object(manager, 'PFAD_EXCEL_OUTPUT', str(out)), patch.dict('os.environ', {'CHOKE_SLAM_NEXTCLOUD_EXPORT': ''}):
                self.assertTrue(manager.part1_xml_to_excel())
            self.assertEqual(source.read_text(), xml)
            rows = pd.read_excel(out).fillna('')
        self.assertEqual(rows['Teilnehmer'].tolist(), [f'{NAME}, Opponent'] * 4)
        self.assertEqual(rows['Winner'].tolist(), [NAME, 'Opponent', '', NAME])
        self.assertEqual(rows['Loser'].tolist(), ['Opponent', NAME, '', 'Opponent'])
        self.assertEqual(rows['Draw'].tolist(), ['', '', f'{NAME}, Opponent', ''])
        self.assertEqual(rows['Match'].tolist(), [MATCH] * 4)
        self.assertEqual(rows['Finish'].tolist(), [r[0] for r in results])

    def test_historical_match_link_keeps_mask_name(self):
        self.assertEqual(manager.enhanced_smart_link(MATCH, f'{NAME}, Opponent'),
                         r'[[Wrestler/Pascal LePas\|LePunisseur]] vs. [[Wrestler/Opponent\|Opponent]]')

    def test_standalone_pwi_counts_mixed_records_once(self):
        both = f'{MASK}, {NAME}'
        rows = [(both, 'Opponent', ''), ('Opponent', both, ''), ('', '', both),
                (MASK, f'{NAME}, Opponent', '')]
        frame = pd.DataFrame([{'Winner': w, 'Loser': l, 'Draw': d, 'Championship': '',
                               'Bewertung (Numerisch)': 88} for w, l, d in rows])
        stats, tags = pwi.compute_stats(frame)
        self.assertNotIn(MASK, stats)
        self.assertEqual(tuple(stats[NAME][k] for k in ('wins','losses','draws','match_count','rating_count')), (2,1,1,4,4))
        self.assertEqual(dict(stats[NAME]['opponents']), {'Opponent': 3})
        self.assertEqual(dict(tags), {})
        self.assertEqual(pwi.result_names('Le Punisseur'), ['Le Punisseur'])
