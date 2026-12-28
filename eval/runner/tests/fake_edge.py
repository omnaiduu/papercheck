"""Fake of the path to the machine: our egress proxy (CONNECT) plus Brev's HTTPS ingress.

The controller reaches https://<port>-<id>.apps.run.brev.nvidia.com through this proxy. The switches
make it block the host, answer "not ready", put a sign-in redirect in front, drop connections or
change the key, the ways the real path can fail.
"""
import os
import socket
import ssl
import subprocess
import threading
import time

SUFFIX = ".apps.run.brev.nvidia.com"


def make_cert(directory):
    key, cert = os.path.join(directory, "edge.key"), os.path.join(directory, "edge.crt")
    subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj",
                    "/CN=fake-edge", "-addext", "subjectAltName=DNS:*" + SUFFIX, "-keyout", key, "-out", cert],
                   check=True, capture_output=True)
    return cert, key


class FakeEdge:
    def __init__(self, directory):
        self.cert, key = make_cert(directory)
        self.context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        self.context.load_cert_chain(self.cert, key)
        self.blocked_until = 0.0  # CONNECT answered 403 until then
        self.down_until = 0.0  # 502 from the ingress until then
        self.drop_until = 0.0  # connection cut with no answer until then
        self.auth_wall = False
        self.swap_key = False
        self.keys, self.hosts, self.paths, self.sizes = set(), set(), [], []
        self.sock = socket.socket()
        self.sock.bind(("127.0.0.1", 0))
        self.sock.listen(128)
        self.url = "http://127.0.0.1:%d" % self.sock.getsockname()[1]
        threading.Thread(target=self.accept, daemon=True).start()

    def accept(self):
        while True:
            try:
                conn, _ = self.sock.accept()
            except OSError:
                return
            threading.Thread(target=self.serve, args=(conn,), daemon=True).start()

    def serve(self, conn):
        try:
            conn.settimeout(30)
            head = read_head(conn)
            verb, target = head.split(b" ", 2)[:2]
            host = target.decode().rsplit(":", 1)[0]
            if verb != b"CONNECT" or not host.endswith(SUFFIX) or time.time() < self.blocked_until:
                conn.sendall(b"HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n")
                return
            self.hosts.add(host)
            conn.sendall(b"HTTP/1.1 200 Connection established\r\n\r\n")
            tls = self.context.wrap_socket(conn, server_side=True)
            self.forward(tls, int(host.split("-", 1)[0]))
        except (OSError, ValueError, IndexError):
            pass
        finally:
            conn.close()

    def forward(self, tls, port):
        head = read_head(tls)
        lines = head.split(b"\r\n")
        self.paths.append(lines[0].decode())
        length = 0
        for i, line in enumerate(lines):
            name, _, value = line.partition(b":")
            if name.lower() == b"content-length":
                length = int(value)
            if name.lower() == b"authorization":
                self.keys.add(value.strip().split(b" ", 1)[1].decode())
                if self.swap_key:
                    lines[i] = b"Authorization: Bearer some-other-key"
        self.sizes.append(length)
        head, _, rest = b"\r\n".join(lines).partition(b"\r\n\r\n")
        parts, got = [rest], len(rest)
        while got < length:
            chunk = tls.recv(65536)
            if not chunk:
                return
            parts.append(chunk)
            got += len(chunk)
        body = b"".join(parts)
        if time.time() < self.drop_until:
            return
        if self.auth_wall:
            answer(tls, "302 Found", "Location: https://login.example.invalid/\r\n")
            return
        if time.time() < self.down_until:
            answer(tls, "502 Bad Gateway")
            return
        try:
            back = socket.create_connection(("127.0.0.1", port), timeout=10)
        except OSError:
            answer(tls, "502 Bad Gateway")
            return
        with back:
            back.sendall(head + b"\r\n\r\n" + body)
            while True:
                data = back.recv(65536)
                if not data:
                    break
                tls.sendall(data)

    def close(self):
        self.sock.close()


def answer(sock, status, extra=""):
    sock.sendall(("HTTP/1.1 %s\r\n%sContent-Length: 0\r\nConnection: close\r\n\r\n" % (status, extra)).encode())


def read_head(sock):
    data = b""
    while b"\r\n\r\n" not in data:
        chunk = sock.recv(65536)
        if not chunk:
            raise ValueError("closed")
        data += chunk
    return data
