import hashlib
import importlib.util
from io import BytesIO, StringIO
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from googleapiclient.discovery import build
from googleapiclient.http import HttpMockSequence
from PIL import Image
import pymupdf

spec = importlib.util.spec_from_file_location("sync_certificates", Path(__file__).with_name("sync-certificates.py"))
sync = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sync)


def source(contents, file_id="A", name="Cloud_Course.png", parents=("COURSES", "GOOGLE")):
    return sync.candidate({
        "id": file_id, "name": name, "sha256Checksum": hashlib.sha256(contents).hexdigest(),
        "modifiedTime": "2025-02-03T12:00:00Z",
    }, parents)


def approval(record, **metadata):
    return {"approved": True, "approval_token": record["approval_token"], **metadata}


def transport(*responses):
    http = HttpMockSequence([
        ({"status": str(status), "content-type": "application/json"}, json.dumps(payload).encode())
        for status, payload in responses
    ])
    return build("drive", "v3", http=http).files()


def make_image(color, fmt="PNG", exif=None):
    with BytesIO() as buffer, Image.new("RGB", (2400, 1200), color) as image:
        image.save(buffer, fmt, **({"exif": exif} if exif else {}))
        return buffer.getvalue()


class CertificatesTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        (self.root / "static").mkdir()
        sync.write_json(self.root / sync.MANIFEST, {"items": []})

    def test_service_account_credentials_and_scope(self):
        key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        pem = key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                                serialization.NoEncryption()).decode()
        info = {"client_email": "test@example.invalid", "private_key": pem,
                "token_uri": "https://oauth2.googleapis.com/token", "type": "service_account"}
        with patch.dict(os.environ, {"GOOGLE_SERVICE_ACCOUNT_JSON": json.dumps(info)}), patch.object(sync, "build") as api:
            sync.connect()
        self.assertEqual(api.call_args.args, ("drive", "v3"))
        credentials = api.call_args.kwargs["credentials"]
        self.assertEqual(credentials.service_account_email, info["client_email"])
        self.assertEqual(credentials.scopes, [sync.SCOPE])

    def test_recursive_listing_pagination_and_retries(self):
        files = transport(
            (200, {"mimeType": sync.FOLDER, "driveId": "shared"}),
            (503, {"error": {"message": "unavailable"}}),
            (200, {"files": [{"id": "folder", "name": "IITM", "mimeType": sync.FOLDER}], "nextPageToken": "continued"}),
            (200, {"files": [{"id": "shortcut", "name": "outside.pdf", "mimeType": "application/vnd.google-apps.shortcut"}]}),
            (200, {"files": [{"id": "A", "name": "Example.pdf", "mimeType": "application/pdf"}]}),
        )
        with patch("googleapiclient.http.time.sleep") as backoff:
            found = sync.discover(files, "root")
        self.assertEqual(list(found), ["A"])
        self.assertEqual(found["A"][1], ("IITM",))
        backoff.assert_called_once()

    def test_discovery_failure_leaves_snapshot_and_redacts_errors(self):
        before = (self.root / sync.MANIFEST).read_bytes()
        files = transport((200, {"mimeType": sync.FOLDER}), (200, {"incompleteSearch": True}))
        with self.assertRaises(ValueError):
            sync.discover(files, "root")
        with patch.object(sync, "ROOT", self.root), patch.object(sys, "argv", ["sync", "inventory"]), \
             patch.object(sync, "connect", side_effect=RuntimeError("private-key-example")), patch("sys.stderr", new_callable=StringIO) as error:
            self.assertEqual(sync.main(), 1)
        self.assertNotIn("private-key-example", error.getvalue())
        self.assertEqual((self.root / sync.MANIFEST).read_bytes(), before)

    def test_pdf_first_page_and_high_resolution(self):
        with pymupdf.open() as pdf:
            first = pdf.new_page(width=600, height=400)
            first.insert_text((40, 40), "First page")
            pdf.new_page(width=400, height=600)
            contents = pdf.tobytes()
        path = self.root / "pdf.webp"
        self.assertEqual(sync.render_image(contents, path), (2000, 1334))
        self.assertEqual(sync.image_dimensions(path), (2000, 1334))

    def test_image_formats_resize_orientation_and_strip_metadata(self):
        exif = Image.Exif()
        exif[274] = 6
        for fmt in ("PNG", "JPEG", "WEBP"):
            with self.subTest(fmt=fmt):
                path = self.root / f"{fmt}.webp"
                self.assertEqual(sync.render_image(make_image("blue", fmt, exif), path), (1000, 2000))
                self.assertEqual(sync.image_dimensions(path), (1000, 2000))

    def test_manifest_approval_incremental_updates_revocation_and_deletion(self):
        blue = make_image("blue")
        first = source(blue)
        second = source(blue, "B", parents=("WORKSHOPS/EVENTS",))
        self.assertEqual(first["issuer"], "Google")
        self.assertEqual(first["title"], "Cloud Course")
        self.assertIsNone(second["issuer"])
        for field in ("kind", "issued", "credential_id", "url"):
            self.assertIsNone(first[field])
        self.assertEqual(sync.issuer_from(("OUTREACH", "IITM")), "IIT Madras")
        self.assertEqual(sync.issuer_from(("AWS", "HACKATHONS")), "Amazon Web Services")
        self.assertEqual(sync.issuer_from(("NVIDIA",)), "NVIDIA")
        with patch.object(sync, "download", return_value=blue) as download:
            self.assertEqual(sync.synchronize(self.root, None, [first, second], {}), 0)
            download.assert_not_called()
            overrides = {"A": approval(first, featured=True, kind="certification")}
            self.assertEqual(sync.synchronize(self.root, None, [first, second], overrides), 1)
            download.assert_called_once()
            public = sync.read_json(self.root / sync.MANIFEST)["items"][0]
            self.assertNotIn("approval_token", public)
            self.assertTrue(public["approved"])
            self.assertEqual(public["source_folder"], "COURSES/GOOGLE")
            self.assertEqual(public["image"], "/certificates/A.webp")

            overrides["A"]["title"] = "Reviewed title"
            sync.synchronize(self.root, None, [first], overrides)
            download.assert_called_once()
            self.assertEqual(sync.read_json(self.root / sync.MANIFEST)["items"][0]["title"], "Reviewed title")

            updated = source(make_image("green"))
            self.assertEqual(sync.synchronize(self.root, None, [updated], overrides), 0)
            self.assertFalse((self.root / sync.ASSETS / "A.webp").exists())
            download.assert_called_once()
            overrides["A"] = approval(updated)
            download.return_value = make_image("green")
            self.assertEqual(sync.synchronize(self.root, None, [updated], overrides), 1)
            self.assertEqual(download.call_count, 2)
            self.assertEqual(sync.synchronize(self.root, None, [], overrides), 0)
            sync.validate(self.root)

    def test_failed_download_and_private_link_preserve_current_public_snapshot(self):
        data = make_image("yellow")
        first, second = source(data), source(data, "B")
        with patch.object(sync, "download", return_value=data):
            sync.synchronize(self.root, None, [first], {"A": approval(first)})
        manifest = (self.root / sync.MANIFEST).read_bytes()
        image = (self.root / sync.ASSETS / "A.webp").read_bytes()
        with patch.object(sync, "download", side_effect=OSError("remote error")):
            with self.assertRaises(OSError):
                sync.synchronize(self.root, None, [second], {"B": approval(second)})
        with self.assertRaises(ValueError):
            sync.synchronize(self.root, None, [first], {"A": approval(first, url="https://drive.google.com/file/d/example")})
        self.assertEqual((self.root / sync.MANIFEST).read_bytes(), manifest)
        self.assertEqual((self.root / sync.ASSETS / "A.webp").read_bytes(), image)
        sync.validate(self.root)

    def test_download_checks_source_hash_and_requests_retries(self):
        data = b"example image"
        http = HttpMockSequence([({"status": "503"}, b"error"), ({"status": "200"}, data)])
        files = build("drive", "v3", http=http).files()
        with patch("googleapiclient.http.time.sleep") as backoff:
            self.assertEqual(sync.download(files, "A", source(data)["source_checksum"]), data)
        backoff.assert_called_once()
        files = build("drive", "v3", http=HttpMockSequence([({"status": "200"}, data)])).files()
        with self.assertRaises(ValueError):
            sync.download(files, "A", source(b"different data")["source_checksum"])


if __name__ == "__main__":
    unittest.main()
