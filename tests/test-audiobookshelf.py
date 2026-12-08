"""Run real GJS/libsoup requests against a disposable local ABS protocol fixture."""
import json
import struct
import zlib
import os
from pathlib import Path
import subprocess
import tempfile
from threading import Thread
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


class Handler(BaseHTTPRequestHandler):
    progress = {'ebookLocation': 'epubcfi(/6/2)', 'ebookProgress': .25, 'lastUpdate': 1}
    fail = False
    downloads = 0
    refused_download = False
    book_count = 101
    covers = 0

    def log_message(self, *_args):
        pass

    def respond(self, status, value):
        self.send_response(status)
        self.end_headers()
        self.wfile.write(json.dumps(value).encode())

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers.get('Content-Length', 0))))
        if self.path == '/login':
            assert body == {'username': 'reader', 'password': 'password'}
            return self.respond(200, {'user': {'id': 'reader', 'username': 'reader', 'token': 'test-token'}})
        if self.path == '/test/stats':
            return self.respond(200, {'downloads': Handler.downloads, 'covers': Handler.covers})
        if self.path == '/test/new-book':
            Handler.book_count += 1
        elif self.path == '/test/remote':
            Handler.progress = body
        elif self.path == '/test/fail':
            Handler.fail = True
        elif self.path == '/test/recover':
            Handler.fail = False
            Handler.progress['lastUpdate'] = 0
        self.respond(200, None)

    def do_GET(self):
        assert self.headers.get('Authorization') == 'Bearer test-token'
        if self.path == '/api/libraries':
            return self.respond(200, {'libraries': [
                {'id': 'books', 'name': 'Books', 'mediaType': 'book'},
                {'id': 'podcasts', 'name': 'Podcasts', 'mediaType': 'podcast'},
            ]})
        if self.path.startswith('/api/libraries/books/items'):
            page = 0 if 'page=0' in self.path else 1
            items = [{'id': str(i), 'media': {'ebookFile': {
                'metadata': {'filename': 'test.epub'}}}}
                for i in range(page * 100, 100 if page == 0 else Handler.book_count)]
            if page:
                items.append({'id': 'audio-only', 'media': {}})
            return self.respond(200, {'results': items, 'total': Handler.book_count + 1})
        if '/cover?' in self.path:
            Handler.covers += 1
            if '/missing-cover/' in self.path:
                return self.respond(404, None)
            self.send_response(200)
            self.send_header('Content-Type', 'image/png')
            self.end_headers()
            def chunk(kind, data):
                return (struct.pack('!I', len(data)) + kind + data
                        + struct.pack('!I', zlib.crc32(kind + data)))
            png = (b'\x89PNG\r\n\x1a\n'
                   + chunk(b'IHDR', struct.pack('!IIBBBBB', 1, 1, 8, 6, 0, 0, 0))
                   + chunk(b'IDAT', zlib.compress(b'\x00\xff\x00\x00\xff'))
                   + chunk(b'IEND', b''))
            return self.wfile.write(png)
        if self.path.endswith('/ebook'):
            if '/failing/' in self.path and not Handler.refused_download:
                Handler.refused_download = True
                return self.respond(403, {'error': 'No download permission'})
            Handler.downloads += 1
            self.send_response(200)
            self.end_headers()
            return self.wfile.write(b'ebook contents')
        if self.path.startswith('/api/me/progress/'):
            return self.respond(503 if Handler.fail else 200, Handler.progress)
        self.respond(404, None)

    def do_PATCH(self):
        assert self.headers.get('Authorization') == 'Bearer test-token'
        body = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        assert set(body) == {'ebookLocation', 'ebookProgress'}
        Handler.progress = {**body, 'lastUpdate': 0}
        self.respond(200, None)


if __name__ == '__main__':
    server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
    Thread(target=server.serve_forever, daemon=True).start()
    try:
        with tempfile.TemporaryDirectory(prefix='foliate-abs-test-') as directory:
            env = {**os.environ, 'ABS_TEST_DIRECTORY': directory,
                   'ABS_TEST_SERVER': f'http://127.0.0.1:{server.server_port}'}
            result = subprocess.run(
                ['gjs', '-m', str(Path(__file__).with_name('audiobookshelf-integration.js'))],
                env=env, timeout=30, capture_output=True, text=True)
            print(result.stdout, end='')
            if result.returncode:
                print(result.stderr)
            result.check_returncode()
            assert 'Gjs-CRITICAL' not in result.stderr, result.stderr
            assert 'exceeds AdwBreakpointBin width' not in result.stderr, result.stderr
            assert Handler.downloads == 103, 'only newly discovered books should download'
    finally:
        server.shutdown()
