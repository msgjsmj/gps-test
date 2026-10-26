"""Serve only the public app files for a temporary mobile HTTPS tunnel."""
import functools
import http.server
from pathlib import Path
import sys
from urllib.parse import unquote, urlsplit


ROOT = Path(__file__).resolve().parent.parent


class PublicApp(http.server.SimpleHTTPRequestHandler):
    def send_head(self):
        path = unquote(urlsplit(self.path).path)
        relative = Path(path.lstrip('/') or 'index.html')
        if any(part.startswith('.') for part in relative.parts):
            self.send_error(404)
            return None
        target = (ROOT / relative).resolve()
        try:
            target.relative_to(ROOT)
        except ValueError:
            self.send_error(404)
            return None
        allowed = relative == Path('index.html')
        if len(relative.parts) > 1:
            extensions = {
                'src': {'.js', '.css'},
                'data': {'.json'},
                'assets': {'.jpg', '.jpeg', '.png', '.svg', '.webp', '.gif', '.woff', '.woff2'},
            }
            allowed = relative.suffix.lower() in extensions.get(relative.parts[0], set())
        if not allowed or not target.is_file():
            self.send_error(404)
            return None
        return super().send_head()

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()


if __name__ == '__main__':
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8011
    handler = functools.partial(PublicApp, directory=str(ROOT))
    print(f'Mobile preview origin: http://127.0.0.1:{port}', flush=True)
    http.server.ThreadingHTTPServer(('127.0.0.1', port), handler).serve_forever()
