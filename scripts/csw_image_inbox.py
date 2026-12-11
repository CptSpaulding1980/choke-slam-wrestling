#!/usr/bin/env python3
"""Bring hand-made images (e.g. from ChatGPT) onto the CSW website.

Drop a file into the Nextcloud inbox, named after the wrestler or manager:
    Fire Prowrestling World/CSW-Website/Bilder-Eingang/John Cena.png
This script matches the name against the roster, reads the exact image name
the page expects from the note (e.g. ``John_Cena.png``), squares and scales the
picture to 1024 px PNG, uploads it to the GitHub release ``images`` (replacing
an existing asset of that name) and moves the original to ``erledigt/`` or,
with a reason file, to ``Fehler/``. Pages pick the image up immediately: they
already link to the release asset.

Single file (e.g. from a Telegram attachment):
    csw_image_inbox.py --file /path/pic.png --name "John Cena"
Prints nothing when the inbox is empty, so an hourly Hermes job stays silent.
"""
import argparse
import datetime as dt
import io
import json
import os
import re
import shutil
import subprocess
import sys
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

REPO = "CptSpaulding1980/choke-slam-wrestling"
NEXTCLOUD_FILES = Path(os.environ.get("CSW_NEXTCLOUD_FILES", "/Volumes/SSD_4TB/nextcloud/app/data/hendrik/files"))
INBOX_REL = "Fire Prowrestling World/CSW-Website/Bilder-Eingang"
DEFAULT_INBOX = NEXTCLOUD_FILES / INBOX_REL
TOKEN_FILE = Path(os.environ.get("CSW_TWITCH_CONFIG", Path.home() / ".hermes/profiles/hermes-wrestling/data/twitch_config.json"))
IMAGE_SUFFIXES = {".png", ".jpg", ".jpeg", ".webp"}
SIZE = 1024
ALIASES = {  # spellings people type -> roster name
    "vader": "Big Van Vader", "walter": "Gunther", "bryan danielson": "Daniel Bryan",
    "cactus jack": "Mick Foley", "mankind": "Mick Foley", "dude love": "Mick Foley",
    "philipp brunkovic": "Philipp Brunckovic",
}


def norm(text):
    text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]", "", text.lower())


def roster(repo):
    """{normalized name: (display name, asset file name)} from the notes."""
    people = {}
    for folder in ("Wrestler", "Manager"):
        for note in (repo / "src/site/notes" / folder).glob("*.md"):
            text = note.read_text(encoding="utf-8")
            title = re.search(r'^title:\s*"?(.+?)"?\s*$', text, re.M)
            name = title.group(1).strip().strip("'") if title else note.stem
            asset = re.search(r"releases/download/images/([^\"'\s)]+\.png)", text)
            if asset:
                people.setdefault(norm(name), (name, urllib.parse.unquote(asset.group(1))))
    return people


def resolve(name, people):
    key = norm(ALIASES.get(name.strip().lower(), name))
    if key in people:
        return people[key], []
    import difflib
    suggestions = [people[k][0] for k in difflib.get_close_matches(key, list(people), n=3, cutoff=0.75)]
    return None, suggestions


def prepare(path):
    from PIL import Image, ImageOps
    with Image.open(path) as image:
        image = ImageOps.exif_transpose(image).convert("RGBA")
        w, h = image.size
        side = min(w, h)
        # Portraits: keep the head (top third), landscape: centre.
        top = 0 if h > w else (h - side) // 2
        left = (w - side) // 2
        image = image.crop((left, top, left + side, top + side)).resize((SIZE, SIZE), Image.LANCZOS)
        if image.getextrema()[3][0] == 255:
            image = image.convert("RGB")
        buffer = io.BytesIO()
        image.save(buffer, "PNG", optimize=True)
        return buffer.getvalue()


def token():
    if os.environ.get("GITHUB_TOKEN"):
        return os.environ["GITHUB_TOKEN"]
    return json.loads(TOKEN_FILE.read_text())["github_token"]


def github(method, url, data=None, content_type="application/json"):
    request = urllib.request.Request(url, data=data, method=method, headers={
        "Authorization": f"token {token()}", "Accept": "application/vnd.github+json", "Content-Type": content_type})
    with urllib.request.urlopen(request, timeout=180) as response:
        body = response.read()
        return json.loads(body) if body else {}


def upload(asset_name, payload):
    api = f"https://api.github.com/repos/{REPO}"
    release = github("GET", f"{api}/releases/tags/images")
    for asset in release.get("assets", []):
        if asset["name"] == asset_name:
            github("DELETE", f"{api}/releases/assets/{asset['id']}")
    upload_url = release["upload_url"].split("{")[0] + "?name=" + urllib.parse.quote(asset_name)
    asset = github("POST", upload_url, payload, "image/png")
    if asset.get("size") != len(payload):
        raise RuntimeError("Upload unvollständig")
    return asset["browser_download_url"]


def rescan_nextcloud(inbox):
    try:
        relative = inbox.resolve().relative_to(NEXTCLOUD_FILES)
    except ValueError:
        return
    # Only on the Nextcloud host; a desktop sync client uploads changes itself.
    docker = shutil.which("docker") or ("/usr/local/bin/docker" if Path("/usr/local/bin/docker").exists() else None)
    if not docker:
        return
    subprocess.run([docker, "exec", "-u", "www-data", "nextcloud-app", "php", "occ", "files:scan",
                    f"--path=hendrik/files/{relative}", "--quiet"], capture_output=True, timeout=300)


def process(path, name, people, dry_run, done_dir=None, fail_dir=None):
    stamp = dt.date.today().isoformat()
    match, suggestions = resolve(name, people)
    try:
        if not match:
            hint = f" Meintest du: {', '.join(suggestions)}?" if suggestions else ""
            raise ValueError(f"„{name}“ ist kein Wrestler/Manager der CSW.{hint}")
        display, asset = match
        payload = prepare(path)
        if dry_run:
            return f"✔ {display} → {asset} (Probelauf, {len(payload)//1024} KB)"
        url = upload(asset, payload)
        if done_dir:
            done_dir.mkdir(exist_ok=True)
            shutil.move(str(path), done_dir / f"{stamp} {path.name}")
        return f"✔ {display}: Bild online ({url})"
    except Exception as error:  # report, park the file, keep going
        if fail_dir and not dry_run:
            fail_dir.mkdir(exist_ok=True)
            target = fail_dir / f"{stamp} {path.name}"
            shutil.move(str(path), target)
            target.with_suffix(target.suffix + ".txt").write_text(f"{error}\n", encoding="utf-8")
        return f"✘ {path.name}: {error}"


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--repo", type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument("--inbox", type=Path, default=DEFAULT_INBOX)
    parser.add_argument("--file", type=Path, help="einzelne Datei statt Eingangsordner")
    parser.add_argument("--name", help="Wrestler/Manager für --file")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    people = roster(args.repo)
    if args.file:
        if not args.name:
            parser.error("--file braucht --name")
        print(process(args.file, args.name, people, args.dry_run))
        return 0
    inbox = args.inbox
    if not inbox.exists():
        inbox.mkdir(parents=True, exist_ok=True)
        rescan_nextcloud(inbox)
        return 0
    files = sorted(p for p in inbox.iterdir() if p.is_file() and p.suffix.lower() in IMAGE_SUFFIXES and not p.name.startswith("."))
    if not files:
        return 0
    lines = [process(p, p.stem, people, args.dry_run, inbox / "erledigt", inbox / "Fehler") for p in files]
    if not args.dry_run:
        rescan_nextcloud(inbox)
    print("CSW Bilder-Eingang\n" + "\n".join(lines))
    return 1 if any(line.startswith("✘") for line in lines) else 0


if __name__ == "__main__":
    sys.exit(main())
