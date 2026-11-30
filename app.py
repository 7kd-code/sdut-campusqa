from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit, unquote
import argparse
import json
import mimetypes
import socket
import threading
import webbrowser

from engine import DOCS, KB, SERVICES, SUGGEST, answer

PUBLIC = Path(__file__).resolve().parent / "public"


class Handler(BaseHTTPRequestHandler):
    def send_bytes(self, body, media, status=200):
        self.send_response(status)
        self.send_header("Content-Type", media)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Cache-Control", "no-store" if media.startswith("application/json") else "no-cache")
        self.end_headers()
        self.wfile.write(body)

    def send_json(self, payload, status=200):
        self.send_bytes(json.dumps(payload, ensure_ascii=False).encode(), "application/json; charset=utf-8", status)

    def do_GET(self):
        path = unquote(urlsplit(self.path).path)
        if path == "/api/catalog":
            self.send_json({**KB,"entries":DOCS,"services":SERVICES,"suggested":SUGGEST})
            return
        location = (PUBLIC / (path.strip("/") or "index.html")).resolve()
        if not location.is_relative_to(PUBLIC) or not location.is_file():
            self.send_error(HTTPStatus.NOT_FOUND)
            return
        media = mimetypes.guess_type(str(location))[0] or "application/octet-stream"
        if location.suffix in {".js",".css",".html"}:
            media = {".js":"text/javascript",".css":"text/css",".html":"text/html"}[location.suffix]+"; charset=utf-8"
        self.send_bytes(location.read_bytes(), media)

    def do_POST(self):
        if self.path != "/api/ask":
            self.send_error(HTTPStatus.NOT_FOUND)
            return
        try:
            n = int(self.headers.get("Content-Length",0))
            if not 0 < n <= 16384: raise ValueError
            data = json.loads(self.rfile.read(n))
            if not isinstance(data,dict): raise ValueError
            q, ctx = data.get("question"), data.get("context",[])
            if not isinstance(q,str) or not 1 <= len(q.strip()) <= 600: raise ValueError
            if not isinstance(ctx,list) or len(ctx)>8 or not all(isinstance(i,str) for i in ctx): raise ValueError
        except (ValueError,TypeError):
            self.send_json({"error":"请输入 1 至 600 字的问题。"},400)
            return
        self.send_json(answer(q.strip(),ctx))

    def log_message(self, fmt, *args):
        pass


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="山东理工大学校务通")
    parser.add_argument("--port",type=int,default=8765)
    parser.add_argument("--open",action="store_true")
    parser.add_argument("--lan", action="store_true", help="通过当前局域网地址分享")
    args = parser.parse_args()
    host = "127.0.0.1"
    if args.lan:
        # UDP connect asks the OS for the outbound interface without sending a packet.
        try:
            with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as probe:
                probe.connect(("192.0.2.1", 9))
                host = probe.getsockname()[0]
        except OSError:
            parser.exit(1, "未找到可用的局域网地址，请先连接 Wi-Fi 或有线网络。\n")
    with ThreadingHTTPServer((host,args.port), Handler) as server:
        address = f"http://{host}:{server.server_port}"
        print(f"校务通已启动 {address}",flush=True)
        if args.lan:
            print("请将上面的网址发给同一局域网的朋友。使用期间保持此窗口打开。",flush=True)
        if args.open: threading.Timer(.4,webbrowser.open,args=(address,)).start()
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass

