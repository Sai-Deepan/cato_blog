"""Synchronize reviewed Google Drive certificates into Hugo's public inputs."""

import argparse
from datetime import date, datetime
import hashlib
from io import BytesIO
import json
import os
from pathlib import Path
import re
import shutil
import sys
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit

import pymupdf
from PIL import Image, ImageOps
from google.oauth2 import service_account
from googleapiclient.discovery import build
from googleapiclient.http import MediaIoBaseDownload

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = Path("data/credentials.json")
ASSETS = Path("static/certificates")
PRIVATE = ROOT / ".certificates-private"
SCOPE = "https://www.googleapis.com/auth/drive.readonly"
FOLDER = "application/vnd.google-apps.folder"
MIME_TYPES = {"application/pdf", "image/png", "image/jpeg", "image/webp"}
EXTENSIONS = {".pdf", ".png", ".jpg", ".jpeg", ".webp"}
IDENTIFIER = re.compile(r"[A-Za-z0-9_-]{1,200}")
CHECKSUM = re.compile(r"(?:sha256:[a-f0-9]{64}|md5:[a-f0-9]{32})")
ORG_NAMES = {"GOOGLE": "Google", "NVIDIA": "NVIDIA", "IITM": "IIT Madras",
             "IIT MADRAS": "IIT Madras", "AMAZON": "Amazon Web Services",
             "AWS": "Amazon Web Services", "AMAZON/AWS": "Amazon Web Services",
             "AMAZON WEB SERVICES": "Amazon Web Services"}
CATEGORY_FOLDERS = {"HACKATHON", "HACKATHONS", "COURSE", "COURSES", "OUTREACH",
                    "WORKSHOP", "WORKSHOPS", "EVENT", "EVENTS", "WORKSHOPS EVENTS",
                    "WORKSHOPS AND EVENTS", "CERTIFICATIONS", "LICENSES", "CERTIFICATES"}
EDITABLE = {"title", "issuer", "category", "kind", "issued", "credential_id", "url", "featured"}
OUTPUT_FIELDS = EDITABLE | {"id", "source_folder", "image", "approved", "width", "height",
                            "source_modified", "source_checksum"}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def write_json(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")


def connect():
    credentials = service_account.Credentials.from_service_account_info(
        json.loads(os.environ["GOOGLE_SERVICE_ACCOUNT_JSON"]), scopes=[SCOPE]
    )
    return build("drive", "v3", credentials=credentials, cache_discovery=False)


def discover(files, root):
    require(IDENTIFIER.fullmatch(root), "Invalid configured folder ID")
    metadata = files.get(fileId=root, fields="mimeType,trashed,driveId",
                         supportsAllDrives=True).execute(num_retries=4)
    require(metadata["mimeType"] == FOLDER and not metadata.get("trashed"), "Invalid root folder")
    corpus = {"corpora": "user"}
    if metadata.get("driveId"):
        corpus = {"corpora": "drive", "driveId": metadata["driveId"]}
    pending = [(root, ())]
    visited = set()
    found = {}
    while pending:
        folder_id, parents = pending.pop()
        if folder_id in visited:
            continue
        require(IDENTIFIER.fullmatch(folder_id), "Invalid Drive folder ID")
        visited.add(folder_id)
        token = None
        seen_tokens = set()
        while True:
            page = files.list(
                q=f"'{folder_id}' in parents and trashed = false", spaces="drive",
                supportsAllDrives=True, includeItemsFromAllDrives=True,
                pageSize=100, pageToken=token, **corpus,
                fields="nextPageToken,incompleteSearch,files(id,name,mimeType,modifiedTime,sha256Checksum,md5Checksum)",
            ).execute(num_retries=4)
            require(not page.get("incompleteSearch"), "Google Drive returned an incomplete listing")
            for item in page.get("files", []):
                mime = item["mimeType"]
                if mime == FOLDER:
                    pending.append((item["id"], parents + (item["name"],)))
                elif mime in MIME_TYPES or (
                    mime == "application/octet-stream" and Path(item["name"]).suffix.lower() in EXTENSIONS
                ):
                    found[item["id"]] = (item, parents)
            token = page.get("nextPageToken")
            if not token:
                break
            require(token not in seen_tokens, "Google Drive repeated a page token")
            seen_tokens.add(token)
    return found


def issuer_from(parents):
    for folder in parents:
        key = folder.strip().upper()
        category = re.sub(r"[^A-Z]+", " ", key).strip()
        if key and category not in CATEGORY_FOLDERS:
            return ORG_NAMES.get(key, folder.strip())
    return None


def candidate(item, parents):
    title = re.sub(r"[\s_]+", " ", item["name"].rsplit(".", 1)[0]).strip()
    checksum = f'sha256:{item["sha256Checksum"]}' if item.get("sha256Checksum") else f'md5:{item.get("md5Checksum", "")}'
    require(CHECKSUM.fullmatch(checksum), "A supported file has no usable Drive checksum")
    # Bind approval to the contents and to the names that may enter public metadata.
    approval_data = json.dumps([item["id"], item["name"], parents, checksum], ensure_ascii=False)
    return {
        "id": item["id"], "title": title or item["name"], "issuer": issuer_from(parents),
        "category": None, "kind": None, "issued": None, "credential_id": None, "url": None,
        "featured": False, "source_folder": "/".join(parents) or ".",
        "source_modified": item["modifiedTime"], "source_checksum": checksum,
        "approval_token": hashlib.sha256(approval_data.encode("utf-8")).hexdigest(),
    }


def load_overrides():
    raw = os.environ.get("CERTIFICATE_OVERRIDES_JSON")
    overrides = json.loads(raw) if raw is not None else read_json(PRIVATE / "overrides.json")
    require(isinstance(overrides, dict), "Invalid overrides")
    for file_id, override in overrides.items():
        require(IDENTIFIER.fullmatch(file_id) and isinstance(override, dict), "Invalid override")
        require(override.keys() <= EDITABLE | {"approved", "approval_token"}, "Unknown override field")
        require(type(override.get("approved", False)) is bool, "Invalid approval value")
        if override.get("approved"):
            require(isinstance(override.get("approval_token"), str) and
                    re.fullmatch(r"[a-f0-9]{64}", override["approval_token"]), "Missing or invalid approval token")
    return overrides


def download(files, file_id, checksum):
    with BytesIO() as buffer:
        request = files.get_media(fileId=file_id, supportsAllDrives=True)
        downloader = MediaIoBaseDownload(buffer, request)
        done = False
        while not done:
            _, done = downloader.next_chunk(num_retries=4)
        contents = buffer.getvalue()
    algorithm, expected = checksum.split(":")
    require(hashlib.new(algorithm, contents, usedforsecurity=False).hexdigest() == expected,
            "Drive file changed during synchronization or download is corrupt")
    return contents


def render_image(contents, destination):
    if contents.startswith(b"%PDF-"):
        with pymupdf.open(stream=contents, filetype="pdf") as pdf:
            page = pdf[0]
            scale = 2000 / max(page.rect.width, page.rect.height)
            pixmap = page.get_pixmap(matrix=pymupdf.Matrix(scale, scale), colorspace=pymupdf.csRGB)
            image = Image.frombytes("RGB", (pixmap.width, pixmap.height), pixmap.samples)
    else:
        with Image.open(BytesIO(contents), formats=["PNG", "JPEG", "WEBP"]) as source:
            corrected = ImageOps.exif_transpose(source)
            image = corrected.convert("RGBA" if "A" in corrected.getbands() or "transparency" in corrected.info else "RGB")
    with image:
        image.thumbnail((2000, 2000), Image.Resampling.LANCZOS)
        # WebP gets only pixels, with no source EXIF, XMP or embedded thumbnails.
        image.save(destination, "WEBP", quality=90, method=6)
        return image.size


def validate_metadata(item):
    require(item.keys() == OUTPUT_FIELDS and item["approved"] is True, "Invalid public metadata fields")
    require(type(item["featured"]) is bool and item["kind"] in (None, "certification", "license"),
            "Invalid featured status or credential type")
    for field in ("title", "issuer", "category", "issued", "credential_id", "url", "source_folder"):
        value = item[field]
        require(value is None or (isinstance(value, str) and value.strip()), "Invalid metadata value")
    require(item["title"] and item["source_folder"], "Missing title or source folder")
    if item["issued"]:
        require(date.fromisoformat(item["issued"]).isoformat() == item["issued"], "Invalid issue date")
    if item["url"]:
        require(not re.search(r"[\s\\\x00-\x1f\x7f]", item["url"]), "Invalid verification URL")
        url = urlsplit(item["url"])
        host = (url.hostname or "").lower().rstrip(".")
        require(url.scheme == "https" and "." in host and not url.username and url.password is None
                and not (host == "googleusercontent.com" or host.endswith(".googleusercontent.com")
                         or host in {"drive.google.com", "docs.google.com", "drive.usercontent.google.com",
                                     "drive.googleusercontent.com", "goo.gl", "g.co"}),
                "Verification URL must use HTTPS and a non-Drive host")
    require(datetime.fromisoformat(item["source_modified"]).tzinfo is not None, "Invalid Drive timestamp")
    require(CHECKSUM.fullmatch(item["source_checksum"]), "Invalid source checksum")


def image_dimensions(path):
    with Image.open(path, formats=["WEBP"]) as image:
        require(not getattr(image, "is_animated", False), "Expected a single certificate image")
        require(not any(image.info.get(key) for key in ("exif", "xmp")), "Unexpected image metadata")
        require(0 < max(image.size) <= 2000, "Invalid image dimensions")
        image.load()
        return image.size


def validate(root):
    manifest = read_json(root / MANIFEST)
    require(isinstance(manifest, dict) and manifest.keys() == {"items"} and isinstance(manifest["items"], list),
            "Invalid manifest")
    expected = set()
    for item in manifest["items"]:
        validate_metadata(item)
        file_id = item["id"]
        require(IDENTIFIER.fullmatch(file_id), "Invalid file ID")
        name = f"{file_id}.webp"
        require(name not in expected and item["image"] == f"/certificates/{name}", "Invalid or duplicate image path")
        expected.add(name)
        dimensions = (item["width"], item["height"])
        require(all(type(value) is int for value in dimensions)
                and image_dimensions(root / ASSETS / name) == dimensions, "Image dimensions do not match")
    assets = root / ASSETS
    actual = {path.name for path in assets.iterdir()} if assets.exists() else set()
    require(actual == expected, "Certificate directory contains missing or unexpected files")


def install_snapshot(root, stage):
    # Rename on the same filesystem. Restore the previous snapshot if installation fails.
    with TemporaryDirectory(dir=stage) as backup_name:
        backup = Path(backup_name)
        saved = []
        installed = []
        try:
            for relative in (ASSETS, MANIFEST):
                target = root / relative
                staged = stage / relative
                if relative == MANIFEST and target.exists() and target.read_bytes() == staged.read_bytes():
                    continue
                previous = backup / relative.name
                if target.exists():
                    target.rename(previous)
                    saved.append((previous, target))
                if relative == ASSETS and not any(staged.iterdir()):
                    continue
                staged.rename(target)
                installed.append((target, staged))
        except OSError:
            for target, staged in reversed(installed):
                target.rename(staged)
            for previous, target in reversed(saved):
                previous.rename(target)
            raise


def synchronize(root, files, candidates, overrides):
    old = {item["id"]: item for item in read_json(root / MANIFEST)["items"]}
    with TemporaryDirectory(prefix=".certificate-sync-", dir=root) as stage_name:
        stage = Path(stage_name)
        (stage / ASSETS).mkdir(parents=True)
        items = []
        for source in candidates:
            file_id = source["id"]
            require(IDENTIFIER.fullmatch(file_id), "Invalid file ID")
            override = overrides.get(file_id, {})
            if override.get("approved") is not True or override["approval_token"] != source["approval_token"]:
                continue
            item = {key: value for key, value in source.items() if key != "approval_token"}
            item.update({key: override[key] for key in EDITABLE & override.keys()})
            name = f"{file_id}.webp"
            item.update(approved=True, image=f"/certificates/{name}", width=0, height=0)
            validate_metadata(item)
            existing = root / ASSETS / name
            destination = stage / ASSETS / name
            if old.get(file_id, {}).get("source_checksum") == item["source_checksum"] and existing.is_file():
                try:
                    width, height = image_dimensions(existing)
                except (OSError, ValueError):
                    width, height = render_image(download(files, file_id, item["source_checksum"]), destination)
                else:
                    shutil.copyfile(existing, destination)
            else:
                width, height = render_image(download(files, file_id, item["source_checksum"]), destination)
            item.update(width=width, height=height)
            items.append(item)
        items.sort(key=lambda item: (item["title"].casefold(), item["id"]))
        write_json(stage / MANIFEST, {"items": items})
        validate(stage)
        install_snapshot(root, stage)
    return len(items)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("sync", "inventory", "validate"), nargs="?", default="sync")
    args = parser.parse_args()
    phase = "validation"
    try:
        if args.mode == "validate":
            validate(ROOT)
        else:
            if args.mode == "sync":
                phase = "loading private overrides"
                overrides = load_overrides()
            phase = "Google Drive authentication and folder discovery"
            with connect() as drive:
                files = drive.files()
                discovered = discover(files, os.environ["GOOGLE_DRIVE_FOLDER_ID"])
                candidates = [candidate(*discovered[key]) for key in sorted(discovered)]
                if args.mode == "inventory":
                    phase = "writing private inventory"
                    write_json(PRIVATE / "inventory.json", {"items": candidates})
                    print(f"Wrote private inventory for {len(candidates)} certificate(s).")
                else:
                    phase = "certificate processing and snapshot validation"
                    count = synchronize(ROOT, files, candidates, overrides)
                    print(f"Validated public snapshot with {count} approved certificate(s).")
    except Exception as error:
        # Third-party exceptions can include credentials, request URLs, and private filenames.
        print(f"Certificate operation failed during {phase} ({type(error).__name__}).", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
