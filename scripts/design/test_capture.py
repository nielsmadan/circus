from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import struct
from tempfile import TemporaryDirectory
from threading import Thread
import unittest
from unittest.mock import patch
import zlib

from capture import INBOX_IMAGES, SELECTED_ROWS, baseline_images, copy_baseline, local_ready

SELECTED = SELECTED_ROWS['synthetic']


def png_pixel(red):
    def chunk(kind, data):
        payload = kind + data
        return struct.pack('>I', len(data)) + payload + struct.pack('>I', zlib.crc32(payload))

    header = struct.pack('>IIBBBBB', 1, 1, 8, 6, 0, 0, 0)
    pixel = zlib.compress(bytes([0, red, 0, 0, 255]))
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', header) + chunk(b'IDAT', pixel) + chunk(b'IEND', b'')


class ComparisonTest(unittest.TestCase):
    def setUp(self):
        root = self.enter_temporary_directory()
        self.before = root / 'before'
        self.before.mkdir()
        self.output = root / 'output'
        self.output.mkdir()
        self.manifest = self.before / 'manifest.json'
        self.images = [self.before / name for name in INBOX_IMAGES]
        self.payloads = {name: png_pixel(index * 60) for index, name in enumerate(INBOX_IMAGES)}
        for image in self.images:
            image.write_bytes(self.payloads[image.name])
        self.write_manifest()

    def enter_temporary_directory(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        return Path(directory.name)

    def write_manifest(self, selected_id=SELECTED):
        self.manifest.write_text(json.dumps({'scenes': [
            {'image': image, 'selected_id': selected_id} for image in INBOX_IMAGES
        ]}))

    def test_accepts_the_original_manifest_shape_and_copies_four_images(self):
        self.manifest.write_text(json.dumps([
            {'image': f'baseline/{image}', 'selected': [SELECTED]} for image in INBOX_IMAGES
        ]))
        with baseline_images(self.before, SELECTED) as images:
            images[INBOX_IMAGES[0]].read(2)
            copy_baseline(self.output, images)
        contents = {image.name: image.read_bytes() for image in (self.output / 'baseline').iterdir()}
        self.assertEqual(contents, self.payloads)

    def test_requires_the_requested_session_in_each_capture(self):
        self.write_manifest(SELECTED_ROWS['visual'])
        with self.assertRaisesRegex(ValueError, 'must identify session'):
            with baseline_images(self.before, SELECTED):
                self.fail('accepted images for a different session')
        self.write_manifest()
        manifest = json.loads(self.manifest.read_text())
        manifest['scenes'][-1]['selected_id'] = SELECTED_ROWS['visual']
        self.manifest.write_text(json.dumps(manifest))
        with self.assertRaisesRegex(ValueError, INBOX_IMAGES[-1]):
            with baseline_images(self.before, SELECTED):
                self.fail('accepted a mismatched final scene')
        self.write_manifest()
        with baseline_images(self.before, SELECTED) as images:
            self.assertEqual(tuple(images), INBOX_IMAGES)

    def test_rejects_missing_and_invalid_images(self):
        image = self.images[-1]
        image.unlink()
        with self.assertRaisesRegex(FileNotFoundError, image.name):
            with baseline_images(self.before, SELECTED):
                self.fail('accepted a missing image')
        image.write_bytes(b'plain text')
        with self.assertRaisesRegex(ValueError, 'must be a PNG'):
            with baseline_images(self.before, SELECTED):
                self.fail('accepted a non-PNG image')

    def test_rejects_symlink_entries(self):
        for file in (self.manifest, self.images[0]):
            with self.subTest(file=file.name):
                outside = self.output / file.name
                file.rename(outside)
                file.symlink_to(outside)
                with self.assertRaisesRegex(OSError, file.name):
                    with baseline_images(self.before, SELECTED):
                        self.fail('followed a symlink outside the baseline')
                file.unlink()
                outside.rename(file)

    def test_rejects_a_fifo_as_an_image(self):
        image = self.images[0]
        image.unlink()
        os.mkfifo(image)
        with self.assertRaisesRegex(ValueError, 'must be a regular file'):
            with baseline_images(self.before, SELECTED):
                self.fail('accepted a FIFO')


class ReadinessTest(unittest.TestCase):
    def test_accepts_only_a_direct_ok_response_even_in_a_proxied_shell(self):
        statuses = iter([302, 200])

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                status = next(statuses)
                self.send_response_only(status)
                if status == 302:
                    self.send_header('Location', '/')
                self.end_headers()

        with ThreadingHTTPServer(('127.0.0.1', 0), Handler) as server:
            thread = Thread(target=server.serve_forever)
            thread.start()
            try:
                with patch.dict(os.environ, {
                    'HTTP_PROXY': 'http://127.0.0.1:1', 'NO_PROXY': '', 'no_proxy': '',
                }):
                    self.assertFalse(local_ready(server.server_port))
                    self.assertTrue(local_ready(server.server_port))
            finally:
                server.shutdown()
                thread.join()
