#!/bin/bash
# Called after the nightly build. Stage data only, then check against the
# checked-out baseline. Do not silently include staged work from another run.
set -eu
cd "$(git rev-parse --show-toplevel)"
if ! git diff --cached --quiet; then
  echo 'CSW: Vor dem Daten-Commit liegen bereits vorgemerkte Änderungen vor.' >&2
  exit 1
fi
paths=(src/site/notes src/site/img/charts docs
  data/team-rosters.json data/team-history.json data/video_durations.json
  data/wrestler_profiles.json .last_run)
git add -- "${paths[@]}"
if ! node scripts/csw_publish_guard.js --nightly; then
  git restore --staged -- "${paths[@]}"
  exit 1
fi
