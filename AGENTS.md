# Hinweise für Agenten (Hermes, Claude, …)

Stand 10.12.2026. Gilt für alle automatischen Läufe und Agenten in diesem Repo.

## Arbeitsteilung

| Bereich | Zuständig | Dateien |
|---|---|---|
| Daten (Ergebnisse, Statistiken, Notes, Poster, Profile, Videos, Bilder) | Hermes / nächtlicher Lauf | `src/site/notes/**`, `data/**`, `Choke_Slam_export.xlsx`, Release-Assets |
| Design und Seiteneinstellungen | Claude (Lead, von Hendrik eingesetzt) | `src/helpers/csw*.js`, `src/site/styles/**`, `src/site/scripts/**`, `src/site/_includes/**`, `.eleventy.js`, `.github/workflows/**` |
| Pipeline-Code | gemeinsam, nur über `origin/main` | `scripts/**`, `tests/**` |

- Daten werden bei jedem Lauf überschrieben – gewollt.
- Ausnahme: `data/team-history.json` ist ein fortlaufendes Archiv. Nur ergänzen, nicht aus dem aktuellen Kader ersetzen. Korrekturen nur gezielt auf Hendriks Wunsch. `data/team-rosters.json` bleibt der aktuelle Stand.
- Datenläufe dürfen nur Notes, Daten, generierte Charts (`src/site/img/charts/`), Export und Build-Ausgabe veröffentlichen. Nach dem Build und Staging `node scripts/csw_publish_guard.js --nightly` ausführen. Kein `git add .`.
- Design entsteht zur Renderzeit (`enhanceContent` in `src/helpers/cswDesign.js`). Darum bleibt es bei neuen Daten erhalten, solange die Generatoren ihr Format beibehalten.
- Design-Dateien nur auf ausdrücklichen Wunsch von Hendrik ändern und das im Commit vermerken.

## Formatverträge der Generatoren

Die Design-Helfer erkennen generierte Inhalte an diesen Merkmalen. Nicht umbenennen:

- `Wrestler.md`: erste Tabelle mit den Spalten `Wrestler | Matches | Wins | Losses | Draws | Win % | Ø Rating`, Namen als Wikilinks.
- Wrestler-Notes: Profiltabelle mit `<img … width="280">` und `Height/Weight/Finisher`.
- Team-Notes: `<a href="…/wrestler/<slug>/" class="team-member-card">` im Block `AUTO TEAM ROSTER`.
- Event-Notes: Abschnitt `## Matches`, Poster als `<img … width="300">`.
- Championship-Notes: Abschnitt `## Title History` mit HTML-Tabelle.

## Regeln

- Vor jedem Push `git pull --rebase` auf `origin/main`; nie ältere lokale Kopien zurückschreiben.
- `npm test` muss grün sein.
- Keine eingebetteten `<style>`-Blöcke und keine „CSW / …“-Kicker in generierten Notes.
