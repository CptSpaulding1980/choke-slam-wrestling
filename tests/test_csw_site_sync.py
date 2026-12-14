import importlib.util
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from openpyxl import Workbook
from openpyxl.styles import PatternFill


MODULE_PATH = Path(__file__).parents[1] / "scripts" / "csw_site_sync.py"
SPEC = importlib.util.spec_from_file_location("csw_site_sync", MODULE_PATH)
site_sync = importlib.util.module_from_spec(SPEC)
sys.modules[SPEC.name] = site_sync
SPEC.loader.exec_module(site_sync)


class TeamSheetTests(unittest.TestCase):
    def test_extracts_only_manager_colours_and_resolves_names(self):
        workbook = Workbook()
        sheet = workbook.active
        sheet.title = "Choke Slam Wrestling S8"
        colours = {
            "Pascal": "FFFF9900",
            "Phillipp": "FFEAD1DC",
            "Hendrik": "FF61D836",
            "Doppelt": "FFCFE2F3",
        }
        for row, (manager, colour) in enumerate(colours.items(), 4):
            sheet.cell(row, 9).fill = PatternFill("solid", fgColor=colour)
            sheet.cell(row, 10).value = manager
        entries = [
            (4, 2, "Kazuchika Okada 1)", "Pascal"),
            (5, 2, "Mankind", "Phillipp"),
            (6, 2, "Steve Austin", "Hendrik"),
            (7, 2, "Ignored Duplicate", "Doppelt"),
        ]
        for row, column, name, manager in entries:
            sheet.cell(row, column).value = name
            sheet.cell(row, column).fill = PatternFill("solid", fgColor=colours[manager])

        result = site_sync.extract_team_rosters(
            workbook,
            available_names={"Kazuchika Okada", "Mick Foley", "Steve Austin"},
        )

        self.assertEqual(result.tab_name, "Choke Slam Wrestling S8")
        self.assertEqual(result.colour_to_manager["#FF9900"], "Pascal")
        self.assertEqual(result.colour_to_manager["#EAD1DC"], "Phillipp")
        self.assertEqual(result.colour_to_manager["#61D836"], "Hendrik")
        self.assertEqual(
            result.teams,
            {
                "Saint Rebel Radicalz": ["Kazuchika Okada"],
                "Militanter Mummenschanz": ["Mick Foley"],
                "Sweet 'n Sour Elite": ["Steve Austin"],
            },
        )

    def test_double_rank_suffix_strips_to_canonical_name(self):
        workbook = Workbook()
        sheet = workbook.active
        sheet.title = "Choke Slam Wrestling S8"
        for row, (manager, colour) in enumerate(
            (("Pascal", "FFFF9900"), ("Phillipp", "FFEAD1DC"), ("Hendrik", "FF61D836")),
            4,
        ):
            sheet.cell(row, 9).fill = PatternFill("solid", fgColor=colour)
            sheet.cell(row, 10).value = manager
        entries = [
            ("B4", "Masahiro Chono 3) 4)", "FFFF9900"),
            ("B5", "Mick Foley", "FFEAD1DC"),
            ("B6", "Steve Austin", "FF61D836"),
        ]
        for coordinate, name, colour in entries:
            sheet[coordinate] = name
            sheet[coordinate].fill = PatternFill("solid", fgColor=colour)

        result = site_sync.extract_team_rosters(
            workbook, available_names={"Masahiro Chono", "Mick Foley", "Steve Austin"}
        )

        self.assertEqual(result.teams["Saint Rebel Radicalz"], ["Masahiro Chono"])

    def test_vader_alias_requires_existing_big_van_vader(self):
        workbook = Workbook()
        sheet = workbook.active
        sheet.title = "Choke Slam Wrestling S8"
        for row, (manager, colour, name) in enumerate(
            (
                ("Pascal", "FFFF9900", "Vader"),
                ("Phillipp", "FFEAD1DC", "Mick Foley"),
                ("Hendrik", "FF61D836", "Steve Austin"),
            ),
            4,
        ):
            sheet.cell(row, 9).fill = PatternFill("solid", fgColor=colour)
            sheet.cell(row, 10).value = manager
            sheet.cell(row, 2).value = name
            sheet.cell(row, 2).fill = PatternFill("solid", fgColor=colour)

        for alias in ("Vader", "VADER", "vader"):
            with self.subTest(alias=alias):
                sheet["B4"] = alias
                result = site_sync.extract_team_rosters(
                    workbook, available_names={"Big Van Vader", "Mick Foley", "Steve Austin"}
                )
                self.assertEqual(result.teams["Saint Rebel Radicalz"], ["Big Van Vader"])
                with self.assertRaisesRegex(ValueError, f"Unresolved team wrestler names: B4: {alias}"):
                    site_sync.extract_team_rosters(
                        workbook, available_names={"Mick Foley", "Steve Austin"}
                    )

    def test_unresolved_wrestler_is_an_error(self):
        workbook = Workbook()
        sheet = workbook.active
        sheet.title = "Choke Slam Wrestling S8"
        for row, (manager, colour) in enumerate(
            (("Pascal", "FFFF9900"), ("Phillipp", "FFEAD1DC"), ("Hendrik", "FF61D836")),
            4,
        ):
            sheet.cell(row, 9).fill = PatternFill("solid", fgColor=colour)
            sheet.cell(row, 10).value = manager
        sheet["B4"] = "Unknown Wrestler"
        sheet["B4"].fill = PatternFill("solid", fgColor="FFFF9900")

        with self.assertRaisesRegex(ValueError, "Unknown Wrestler"):
            site_sync.extract_team_rosters(workbook, available_names={"Known Wrestler"})

    def test_invalid_live_workbook_does_not_fall_back_to_stale_cache(self):
        workbook = Workbook()
        sheet = workbook.worksheets[0]
        sheet.title = "Wrong sheet"
        with tempfile.TemporaryDirectory() as directory:
            repo = Path(directory)
            (repo / "src/site/notes/Wrestler").mkdir(parents=True)
            with patch.object(
                site_sync,
                "fetch_team_workbook",
                return_value=(workbook, {"name": "invalid.xlsx"}),
            ), patch.object(site_sync, "_load_team_cache") as cache_loader:
                with self.assertRaisesRegex(ValueError, "Required worksheet"):
                    site_sync.sync_all(repo, Path("credentials.json"), "custom-sheet-id")
            cache_loader.assert_not_called()

    def test_team_cache_records_requested_sheet_id(self):
        result = site_sync.TeamSheetResult(
            "Choke Slam Wrestling S8",
            {"#FF9900": "Pascal"},
            {"Saint Rebel Radicalz": ["Alice"]},
        )
        with tempfile.TemporaryDirectory() as directory:
            repo = Path(directory)
            site_sync._write_team_cache(repo, result, {}, "custom-sheet-id")
            payload = json.loads((repo / "data/team-rosters.json").read_text(encoding="utf-8"))
        self.assertEqual(payload["sheet_id"], "custom-sheet-id")

    def test_history_survives_transfers_returns_and_season_changes(self):
        first, second = list(site_sync.TEAM_CONFIG)[:2]
        with tempfile.TemporaryDirectory() as directory:
            repo = Path(directory)
            path = repo / site_sync.HISTORY_RELATIVE_PATH

            def sync(season, left, right):
                result = site_sync.TeamSheetResult(
                    f"Choke Slam Wrestling S{season}", {}, {first: [left], second: [right]}
                )
                site_sync._write_team_cache(repo, result, {}, "sheet")
                return json.loads(path.read_text())

            sync(8, "Alice", "Bob")
            # Replacing a generated cache must not lose the old roster.
            (repo / site_sync.CACHE_RELATIVE_PATH).unlink()
            history = sync(8, "Bob", "Alice")
            self.assertEqual(history["S08"][first], ["Alice", "Bob"])
            self.assertEqual(history["S08"][second], ["Alice", "Bob"])
            history = sync(9, "Alice", "Bob")
            self.assertEqual(history["S09"][first], ["Alice"])
            self.assertEqual(history, sync(9, "Alice", "Bob"))
            page = site_sync.team_history_html(first, ["Alice"], history, {})
            table = page.split("</details>")[1]
            self.assertNotIn("Alice", table)
            self.assertIn("<td>Bob</td><td>S08</td>", table)
            self.assertIn("Alice", page)

    def test_withdrawn_draft_cannot_return_from_an_older_sheet(self):
        team = "Militanter Mummenschanz"
        with tempfile.TemporaryDirectory() as directory:
            repo = Path(directory)

            def save(name, date):
                result = site_sync.TeamSheetResult("Choke Slam Wrestling S8", {}, {team: [name]})
                return site_sync._write_team_cache(repo, result, {"modifiedTime": date}, "s8")

            self.assertTrue(save("Kevin Nash", "2026-12-01T16:02:06.826Z"))
            self.assertFalse(save("Dean Malenko", "2026-11-23T22:21:41.943Z"))
            self.assertEqual(site_sync._load_team_cache(repo).teams[team], ["Kevin Nash"])
            archive = repo / site_sync.HISTORY_RELATIVE_PATH
            self.assertEqual(json.loads(archive.read_text())["S08"][team], ["Kevin Nash"])
            archive.unlink()
            with self.assertRaisesRegex(RuntimeError, "history missing"):
                save("Alice", "2026-12-02T00:00:00Z")

    def test_historical_ring_names_do_not_duplicate_an_active_member(self):
        team = "Militanter Mummenschanz"
        history = {"S02": {team: ["Diesel", "Big Van Vader"]}, "S08": {team: ["Kevin Nash"]}}
        profiles = {"Big Van Vader": {"permalink": "/wrestler/big-van-vader/"}}
        page = site_sync.team_history_html(team, ["Kevin Nash"], history, profiles)
        table = page.split("</details>")[1]
        self.assertIn("Diesel", page)
        self.assertNotIn("Diesel", table)
        self.assertNotIn("Kevin Nash", table)
        self.assertIn('href="/choke-slam-wrestling/wrestler/big-van-vader/"', table)


class EventRedirectTests(unittest.TestCase):
    def test_valid_redirect_is_not_counted_as_second_event(self):
        with tempfile.TemporaryDirectory() as temp:
            repo = Path(temp)
            target = repo / 'docs/events/canonical/index.html'
            target.parent.mkdir(parents=True)
            target.write_text('<article class="note-content"><div class="event-profile"></div></article>')
            old = repo / 'docs/events/old-date/index.html'
            old.parent.mkdir(parents=True)
            old.write_text('<html data-csw-event-redirect="/events/canonical/"><link rel="canonical" href="/choke-slam-wrestling/events/canonical/"><meta http-equiv="refresh" content="0; url=/choke-slam-wrestling/events/canonical/"></html>')
            result = site_sync.validate_built_event_layout(repo)
            self.assertEqual(list(result.missing), [])
            self.assertEqual(result.checked, 1)
            old.write_text(old.read_text().replace('/events/canonical/', '/events/missing/'))
            self.assertTrue(site_sync.validate_built_event_layout(repo).missing)


class GeneratedContentTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.repo = Path(self.temp_dir.name)
        (self.repo / "src/site/notes/Championships").mkdir(parents=True)
        (self.repo / "src/site/notes/Wrestler").mkdir(parents=True)
        (self.repo / "src/site/notes/Events").mkdir(parents=True)
        (self.repo / "src/site/notes/Teams").mkdir(parents=True)

    def tearDown(self):
        self.temp_dir.cleanup()

    def _write_wrestler(self, name):
        slug = name.lower().replace(" ", "-")
        (self.repo / f"src/site/notes/Wrestler/{name}.md").write_text(
            f"---\ntitle: {name}\npermalink: /wrestler/{slug}/\n---\n\n"
            f"# {name}\n\n<table><tr><td>Profile</td></tr></table>\n\n"
            "## Karriere-Statistiken\n",
            encoding="utf-8",
        )

    def test_team_logos_survive_regeneration_without_changing_members(self):
        self._write_wrestler("Alice")
        teams = {team: ["Alice"] for team in site_sync.TEAM_CONFIG}
        result = site_sync.TeamSheetResult("fixture", {}, teams)
        self.assertEqual(site_sync.update_team_pages(self.repo, result), 3)
        for team, config in site_sync.TEAM_CONFIG.items():
            page = self.repo / "src/site/notes/Teams" / f"{team}.md"
            first = page.read_text(encoding="utf-8")
            self.assertIn(f'src="{config["logo"]}"', first)
            self.assertIn("/wrestler/alice/", first)
            self.assertNotIn(config["legacy_logo"], first)
            site_sync.update_team_pages(self.repo, result)
            self.assertEqual(page.read_text(encoding="utf-8"), first)

    def test_legacy_overview_logos_are_replaced_idempotently(self):
        page = self.repo / "src/site/notes/Home.md"
        legacy_base = "https://github.com/CptSpaulding1980/choke-slam-wrestling/releases/download/images/"
        page.write_text("\n".join(
            f'<img src="{legacy_base}{config["legacy_logo"]}">'
            for config in site_sync.TEAM_CONFIG.values()
        ) + "\nSaint Rebel Radicalz\n", encoding="utf-8")
        self.assertEqual(site_sync.update_team_logo_references(self.repo), 1)
        for config in site_sync.TEAM_CONFIG.values():
            self.assertIn(config["logo"], page.read_text(encoding="utf-8"))
        self.assertIn("Saint Rebel Radicalz", page.read_text(encoding="utf-8"))
        self.assertEqual(site_sync.update_team_logo_references(self.repo), 0)

    def test_champion_panels_support_multiple_titles_and_non_champion(self):
        for name in ("Alice", "Bob", "Carol"):
            self._write_wrestler(name)
        championships = self.repo / "src/site/notes/Championships"
        championships.joinpath("world.md").write_text(
            "---\ntitle: World Championship\npermalink: /championships/world/\n---\n\n"
            "## 👑 Aktuelle Champions (Singles)\n**[[Wrestler/Alice\\|Alice]]**\n",
            encoding="utf-8",
        )
        championships.joinpath("trios.md").write_text(
            "---\ntitle: Trios Championship\npermalink: /championships/trios/\n---\n\n"
            "## 👑 Aktuelle Champions (Trios)\n"
            "**[[Wrestler/Alice\\|Alice]] & [[Wrestler/Bob\\|Bob]]**\n",
            encoding="utf-8",
        )

        count = site_sync.update_champion_panels(self.repo)

        self.assertEqual(count, 3)
        alice = championships.parents[0].joinpath("Wrestler/Alice.md").read_text(encoding="utf-8")
        bob = championships.parents[0].joinpath("Wrestler/Bob.md").read_text(encoding="utf-8")
        carol = championships.parents[0].joinpath("Wrestler/Carol.md").read_text(encoding="utf-8")
        self.assertIn("champion-status", alice)
        self.assertIn("World Championship", alice)
        self.assertIn("Trios Championship", alice)
        self.assertIn("/championships/world/", alice)
        self.assertIn("champion-status", bob)
        self.assertNotIn("champion-status", carol)

    def test_champion_panels_use_canonical_target_not_display_alias(self):
        self._write_wrestler("Alice")
        self.repo.joinpath("src/site/notes/Championships/world.md").write_text(
            "---\ntitle: World Championship\npermalink: /championships/world/\n---\n\n"
            "## 👑 Aktuelle Champions (Singles)\n**[[Wrestler/Alice\\|The Ace]]**\n",
            encoding="utf-8",
        )

        site_sync.update_champion_panels(self.repo)

        alice = self.repo.joinpath("src/site/notes/Wrestler/Alice.md").read_text(encoding="utf-8")
        self.assertIn("World Championship", alice)

    def test_highlights_discovers_all_season_eight_event_videos(self):
        highlights = self.repo / "src/site/notes/videos.md"
        highlights.write_text(
            "---\npermalink: /videos/\n---\n\n"
            '<div class="hl-filter"><button onclick="filter(\'all\')">All</button></div>\n'
            '<div class="hl-season" data-season="s07"></div>\n',
            encoding="utf-8",
        )
        event = self.repo / "src/site/notes/Events/2026-09-14 - S08E02_All In.md"
        event.write_text(
            "---\ntitle: S08E02_All In\ndate: '2026-09-14'\n"
            "permalink: /events/2026-09-14-s08e02-all-in/\n---\n\n"
            '<source src="https://example.test/part-1_full_event.mp4" type="video/mp4">\n'
            '<source src="https://example.test/part-2_full_event.mp4" type="video/mp4">\n',
            encoding="utf-8",
        )

        count = site_sync.update_season_eight_highlights(self.repo)
        rendered = highlights.read_text(encoding="utf-8")

        self.assertEqual(count, 2)
        self.assertIn("Season 8", rendered)
        self.assertIn("part-1_full_event.mp4", rendered)
        self.assertIn("part-2_full_event.mp4", rendered)
        self.assertIn("/events/2026-09-14-s08e02-all-in/", rendered)

    def test_season_eight_episodes_descend_numerically_without_reversing_parts(self):
        highlights = self.repo / "src/site/notes/videos.md"
        prefix = '<div class="hl-filter"><button onclick="filter(\'all\')">All</button></div>\n'
        older = '<div class="hl-season" data-season="s07">Older seasons unchanged</div>\n'
        highlights.write_text(prefix + older, encoding="utf-8")
        expected = []
        # Filename/date order deliberately disagrees with numeric episode order.
        for filename, code in (("a", "E02"), ("b", "E10"), ("c", "E01"), ("d", "E9")):
            sources = [f'https://example.test/{code}-{part}_full_event.mp4' for part in (1, 2)]
            (self.repo / f"src/site/notes/Events/{filename}.md").write_text(
                f"---\ntitle: S08{code}_Show\ndate: '2026-01-01'\n"
                f"permalink: /events/{code}/\nimage: https://example.test/{code}.png\n---\n"
                + "\n".join(f'<source src="{url}" type="video/mp4">' for url in sources),
                encoding="utf-8",
            )
        (self.repo / "src/site/notes/Events/old.md").write_text(
            '---\ntitle: S07E99_Old\n---\n<source src="https://example.test/old.mp4">',
            encoding="utf-8",
        )
        for code in ("E10", "E9", "E02", "E01"):
            for part in (1, 2):
                expected.append({
                    "title": f"S08{code}_Show", "date": "2026-01-01",
                    "permalink": f"/events/{code}/", "poster": f"https://example.test/{code}.png",
                    "url": f"https://example.test/{code}-{part}_full_event.mp4",
                    "type": "full", "part": part,
                })
        self.assertEqual(site_sync._season_eight_videos(self.repo), expected)
        self.assertEqual(site_sync.update_season_eight_highlights(self.repo), 8)
        first = highlights.read_text(encoding="utf-8")
        self.assertEqual(first.split(site_sync.HIGHLIGHTS_START)[0], prefix.replace(
            '</button>', '</button>\n  <button onclick="filter(\'s08\')">Season 8</button>', 1))
        self.assertEqual(first.split(site_sync.HIGHLIGHTS_END)[1], "\n\n" + older)
        positions = [first.index(video["url"]) for video in expected]
        self.assertEqual(positions, sorted(positions))
        for video in expected:
            self.assertIn(f'{video["title"].replace("_", " — ", 1)} · Teil {video["part"]}', first)
        site_sync.update_season_eight_highlights(self.repo)
        self.assertEqual(highlights.read_text(encoding="utf-8"), first)

    def test_explicit_clip_title_and_role_do_not_turn_one_full_event_into_two_parts(self):
        highlights = self.repo / "src/site/notes/videos.md"
        highlights.write_text(site_sync.HIGHLIGHTS_START + '\n' + site_sync.HIGHLIGHTS_END
                              + '\n<button onclick="filter(\'s08\')">Season 8</button>')
        (self.repo / "src/site/notes/Events/fixture.md").write_text(
            '---\ntitle: S08E01_Example\npermalink: /events/example/\n---\n'
            '<video data-csw-video-role="clip" data-csw-video-title="Moment &amp; Finale">'
            '<source src="https://example.test/clip_full_event.mp4"></video>\n'
            '<video data-csw-video-role="full">'
            '<source src="https://example.test/complete.mp4"></video>\n')
        self.assertEqual(site_sync.update_season_eight_highlights(self.repo), 2)
        text = highlights.read_text()
        self.assertIn('data-type="clip"', text)
        self.assertIn('>Moment &amp; Finale</div>', text)
        self.assertIn('data-type="full"', text)
        self.assertIn('>S08E01 — Example</div>', text)
        self.assertNotIn('Teil ', text)
        # One Season 8 shelf: full events first, highlights after them.
        self.assertEqual(text.count('<section class="hl-season"'), 1)
        self.assertLess(text.index('complete.mp4'), text.index('clip_full_event.mp4'))

    def test_event_link_validator_handles_escaped_pipes_and_special_names(self):
        event = self.repo / "src/site/notes/Events/2024-01-01 - Show: Don't_Stop!.md"
        event.write_text(
            "---\npermalink: /events/2024-01-01-show-dont-stop/\n---\n",
            encoding="utf-8",
        )
        championship = self.repo / "src/site/notes/Championships/world.md"
        championship.write_text(
            "<table><tr><td>[[Events/2024-01-01 - Show: Don't_Stop!\\|Event]]</td></tr></table>",
            encoding="utf-8",
        )

        result = site_sync.validate_source_event_links(self.repo)

        self.assertEqual(result.checked, 1)
        self.assertEqual(result.missing, [])

    def test_event_media_survives_legacy_regeneration(self):
        event = self.repo / "src/site/notes/Events/2026-09-14 - S08E02_All In.md"
        event.write_text(
            "---\ntitle: S08E02_All In\n---\n\nHeader\n\n"
            '<img src="event_poster.png">\n<video><source src="part_full_event.mp4"></video>\n\n'
            "## Matches\nOld matches\n",
            encoding="utf-8",
        )
        snapshot = site_sync.capture_event_media(self.repo)
        event.write_text(
            "---\ntitle: S08E02_All In\n---\n\nRegenerated header\n\n"
            "## Matches\nNew matches\n",
            encoding="utf-8",
        )

        restored = site_sync.restore_event_media(self.repo, snapshot)
        text = event.read_text(encoding="utf-8")

        self.assertEqual(restored, 1)
        self.assertIn("event_poster.png", text)
        self.assertIn("part_full_event.mp4", text)
        self.assertIn("New matches", text)

    def test_event_header_is_not_duplicated_by_repeated_refreshes(self):
        event = self.repo / "src/site/notes/Events/2026-09-14 - S08E02_All In.md"
        logo = '<img src="https://example.test/ChokeSlam.png" width="40" style="vertical-align:bottom;">'
        header = f"{logo}**S08E02_All In**\n\n**Date:** 2026-09-14\n**Venue:** Arena - City\n\n"
        regenerated = f"---\ntitle: S08E02_All In\n---\n\n{header}## Matches\nNew matches\n"
        event.write_text(
            f"---\ntitle: S08E02_All In\n---\n\n{header}"
            '<img src="S08E02_poster_v2.png" width="300">\n\n<video><source src="full_event.mp4"></video>\n\n'
            "## Matches\nOld matches\n",
            encoding="utf-8",
        )
        for _ in range(3):  # three nightly runs: capture, manager rewrite, restore
            snapshot = site_sync.capture_event_media(self.repo)
            event.write_text(regenerated, encoding="utf-8")
            site_sync.restore_event_media(self.repo, snapshot)
        text = event.read_text(encoding="utf-8")

        self.assertEqual(text.count("**Date:**"), 1)
        self.assertEqual(text.count("_poster_v2.png"), 1)
        self.assertEqual(text.count("full_event.mp4"), 1)
        self.assertLess(text.index("**Date:**"), text.index("_poster_v2.png"))

    def test_existing_duplicate_headers_are_collapsed(self):
        logo = '<img src="ChokeSlam.png" width="40">'
        header = f"{logo}**Show**\n\n**Date:** 2026-01-01\n**Venue:** A - B\n\n"
        text = site_sync.dedupe_event_header(f"---\n---\n\n{header}{header}{header}<img src=\"x_poster.png\">\n\n## Matches\n")
        self.assertEqual(text.count("**Date:**"), 1)
        self.assertIn("x_poster.png", text)

    def _index_with_events(self, names):
        notes = self.repo / "src/site/notes"
        for name in names:
            slug = name.lower().replace(" ", "-")
            (notes / "Events" / f"{name}.md").write_text(f"---\npermalink: /events/{slug}/\n---\n", encoding="utf-8")
        listed = [f"| [[Events/{name}\\|{name}]] |" for name in names]
        (notes / "Events.md").write_text("\n".join(listed), encoding="utf-8")

    def test_prune_removes_unlisted_event_and_its_built_page(self):
        names = [f"2026-01-{day:02d} - S08E{day:02d}_Show" for day in range(1, 22)]
        self._index_with_events(names)
        notes = self.repo / "src/site/notes"
        (notes / "Events/2025-12-01 - S08E01_Show.md").write_text("---\npermalink: /events/old-show/\n---\n", encoding="utf-8")
        built = self.repo / "docs/events/old-show"
        built.mkdir(parents=True)
        (built / "index.html").write_text("old", encoding="utf-8")
        # Case-only differences are the same page, never an orphan.
        (notes / "Events" / f"{names[0]}.md").rename(notes / "Events" / f"{names[0].upper()}.md")

        removed = site_sync.prune_orphan_notes(self.repo)

        self.assertEqual(removed, ["Events/2025-12-01 - S08E01_Show"])
        self.assertFalse(built.exists())
        self.assertTrue((notes / "Events" / f"{names[0].upper()}.md").exists())

    def test_prune_keeps_notes_still_linked_and_refuses_mass_deletion(self):
        names = [f"2026-01-{day:02d} - S08E{day:02d}_Show" for day in range(1, 22)]
        self._index_with_events(names)
        notes = self.repo / "src/site/notes"
        (notes / "Events/2025-12-01 - Kept.md").write_text("---\npermalink: /events/kept/\n---\n", encoding="utf-8")
        (notes / "videos.md").write_text('<a href="/choke-slam-wrestling/events/kept/">x</a>', encoding="utf-8")
        self.assertEqual(site_sync.prune_orphan_notes(self.repo), [])
        for day in range(1, 5):
            (notes / f"Events/2025-11-0{day} - Stale.md").write_text("---\n---\n", encoding="utf-8")
        with self.assertRaisesRegex(RuntimeError, "Refusing to prune"):
            site_sync.prune_orphan_notes(self.repo, limit=3)
        self.assertTrue((notes / "Events/2025-11-01 - Stale.md").exists())

    def test_explicit_preserve_orphans_keeps_unlisted_notes_and_built_pages(self):
        names = [f"2026-01-{day:02d} - S08E{day:02d}_Show" for day in range(1, 22)]
        self._index_with_events(names)
        notes = self.repo / "src/site/notes"
        orphan = notes / "Events/2025-12-01 - Kept.md"
        orphan.write_text("---\npermalink: /events/kept/\n---\n", encoding="utf-8")
        page = self.repo / "docs/events/kept/index.html"
        page.parent.mkdir(parents=True)
        page.write_text("preserved", encoding="utf-8")
        self.assertEqual(site_sync.prune_orphan_notes(self.repo, preserve=True), [])
        self.assertTrue(orphan.exists())
        self.assertEqual(page.read_text(), "preserved")

    def test_preserve_orphans_cli_is_explicit(self):
        with patch.object(site_sync, "sync_all") as sync:
            self.assertEqual(site_sync.main(["sync", "--repo", str(self.repo), "--preserve-orphans"]), 0)
        self.assertTrue(sync.call_args.kwargs["preserve_orphans"])

    def test_event_media_rejects_snapshot_path_traversal(self):
        with self.assertRaisesRegex(ValueError, "Unsafe event snapshot filename"):
            site_sync.restore_event_media(self.repo, {"../../outside.md": "<video></video>"})

    def test_built_team_validator_compares_cache_to_rendered_cards(self):
        members = {
            "Militanter Mummenschanz": ["Alice"],
            "Saint Rebel Radicalz": ["Bob"],
            "Sweet 'n Sour Elite": ["Carol"],
        }
        for name in ("Alice", "Bob", "Carol"):
            self._write_wrestler(name)
        cache = self.repo / "data/team-rosters.json"
        cache.parent.mkdir(parents=True)
        cache.write_text(
            json.dumps(
                {
                    "tab_name": "Choke Slam Wrestling S8",
                    "colour_to_manager": {},
                    "teams": members,
                }
            ),
            encoding="utf-8",
        )
        for team, names in members.items():
            config = site_sync.TEAM_CONFIG[team]
            page = self.repo / "docs/teams" / config["slug"] / "index.html"
            page.parent.mkdir(parents=True)
            name = names[0]
            slug = name.lower()
            page.write_text(
                f'<a class="team-member-card" href="/choke-slam-wrestling/wrestler/{slug}/">'
                f"<span>{name}</span></a>",
                encoding="utf-8",
            )

        result = site_sync.validate_built_team_pages(self.repo)

        self.assertEqual(result.checked, 3)
        self.assertEqual(result.missing, [])


if __name__ == "__main__":
    unittest.main()
