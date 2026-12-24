#!/usr/bin/env python3
import os
from http.server import SimpleHTTPRequestHandler
from socketserver import ThreadingMixIn, UnixStreamServer

PREFIX = os.environ.get("GATEWAY_PREFIX", "/app/HelloFnos")
WWW_DIR = os.environ["WWW_DIR"]
SOCKET_PATH = os.environ["SOCKET_PATH"]


class Handler(SimpleHTTPRequestHandler):
    def translate_path(self, path):
        path = path.split("?", 1)[0].split("#", 1)[0]
        if path.startswith(PREFIX):
            path = path[len(PREFIX):] or "/"
        if path.endswith("/"):
            path += "index.html"
        rel = os.path.normpath(path.lstrip("/"))
        if rel.startswith(".."):
            rel = "index.html"
        return os.path.join(WWW_DIR, rel)


class Server(ThreadingMixIn, UnixStreamServer):
    daemon_threads = True


if os.path.exists(SOCKET_PATH):
    os.unlink(SOCKET_PATH)

with Server(SOCKET_PATH, Handler) as httpd:
    os.chmod(SOCKET_PATH, 0o666)
    httpd.serve_forever()
