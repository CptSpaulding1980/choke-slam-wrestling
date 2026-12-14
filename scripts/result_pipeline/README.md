# CSW result pipeline — verified installed source snapshots

These two scripts are the single production source. Since 2026-12-10 the
nightly `chokeslam_cron.sh` runs them directly from this repo on `origin/main`.
The files with the same names under
`/Users/homeserver/.hermes/profiles/hermes-wrestling/scripts/` are only
forwarders to these files; never edit or re-install copies there.

`data/team-rosters.json` is the current verified sheet cache. `data/team-history.json`
is the cumulative membership archive, keyed by season and the stable team key.
Only validated live sheet updates extend it. Never rebuild it from the current
roster or from a series of cached drafts: the S08 Dean Malenko pick was revoked
in favour of Kevin Nash. Historical corrections are deliberate manual commits.
Season 1 comes from the original lineups and match cards. Seasons 2–7 use the
Roster Overview reconciled with event sheets, including Philipp's Path of God
in season 6. Season 8 also includes confirmed roster changes.

Generate chart data in `src/site/img/charts` before building. Run
`node scripts/csw_publish_guard.js --nightly` after staging a data refresh,
before committing. This checks changes against HEAD, including archive losses.
GitHub Pages independently verifies the build and compares automated results
commits with their parent before deployment.

For `RoyalRumble=true` the saved slots are the full roster only when they match
the official result: the WinnerString wrestler holds a slot and `N other
wrestlers` equals the remaining slots (29 historical battle royals/rumbles, e.g.
11 slots + "10 other wrestlers"). Then every entrant counts, the winner wins and
all others lose. Otherwise (rotating 8-slot Rumbles S05E02 men's, S07E08,
S08E04) saved MotW slots are not an authoritative result roster:
extra participants are added by a separate mod before the match. WinnerString
is the real winner. LoserString such as `29 other wrestlers` contains no names,
so it creates neither named losses nor phantom participants/draws. Named losers
are retained. PWI counts a known winner even if losers are anonymous.

Normal matches retain structural member resolution: WinnerString/LoserString
can contain **team labels**, not individual wrestler names. A real-export
differential verified all 1,267 non-Rumble rows unchanged; all 32 Rumble rows
were corrected without modifying the XML.

`LePunisseur` is the recorded mask name of `Pascal LePas`. The XML import
and standalone PWI fold only these exact names into Pascal LePas in result
fields, once per match (a winner credit takes precedence if both slots appear
on opposite sides). Match/finish text retains the billed name; historical
links and the old profile URL lead to the combined profile. This is results
identity only, not a change to the roster, team sheet or PWI eligibility.

Tests against versioned snapshots:

```
/usr/bin/python3 -m unittest discover -s tests -p test_csw_rumble_results.py -v
/usr/bin/python3 -m unittest discover -s tests -p test_csw_pascal_identity.py -v
```
