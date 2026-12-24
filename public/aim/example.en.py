#!/usr/bin/env python3
"""Infantry 1v1: example of a local auto-aim program. Standard library only, runs on Python 3.8+:

    python3 example.py

Then in the game open Setup > Use your own auto-aim, pick Local program and click Connect.
You only need to edit Aimer, not the WebSocket code below. Radians, meters and seconds.
"""
import base64
import hashlib
import json
import math
import socket
import struct
import threading

HOST, PORT = "127.0.0.1", 9600


def wrap(a):
    return math.atan2(math.sin(a), math.cos(a))


class Aimer:
    """Created anew each round. info is the opening info. step runs once per frame and returns a command, or an empty dict without a target."""

    def __init__(self, info):
        self.R, self.W, self.v = info["robot"], info["physics"], info["muzzle"]
        self.need = info["rules"]["minHitSpeed"] + 0.6  # perpendicular speed needed for damage, plus a margin
        self.tr = None  # track state: t, x, y, vx, vy, yaw, w, n

    def track(self, f):
        """Alpha-beta filter: estimates speed and spin from noisy positions"""
        o = self.tr
        dt = f["t"] - o["t"] if o else 0
        if not o or dt > 0.3 or math.hypot(f["x"] - o["x"], f["y"] - o["y"]) > 0.8:
            self.tr = dict(t=f["t"], x=f["x"], y=f["y"], vx=0, vy=0, yaw=f["yaw"], w=0, n=1)
            return
        if dt <= 0:
            return
        x, y, yaw = o["x"] + o["vx"] * dt, o["y"] + o["vy"] * dt, o["yaw"] + o["w"] * dt
        ex, ey, ea = f["x"] - x, f["y"] - y, wrap(f["yaw"] - yaw)
        a, b = max(0.45, 1 / (o["n"] + 1)), 0.5 if o["n"] < 6 else 0.12
        self.tr = dict(t=f["t"], n=o["n"] + 1, x=x + a * ex, y=y + a * ey, yaw=yaw + a * ea,
                       vx=o["vx"] + b * ex / dt, vy=o["vy"] + b * ey / dt, w=o["w"] + b * ea / dt)

    def step(self, s):
        for f in s["frames"]:
            self.track(f)
        tr, me, R, W, v = self.tr, s["me"], self.R, self.W, self.v
        if not tr or tr["n"] < 5 or s["t"] - tr["t"] > 0.3:
            return {}
        time = math.hypot(tr["x"] - me["x"], tr["y"] - me["y"]) / v
        for _ in range(4):  # flight time and impact point depend on each other, so iterate
            T = s["t"] - tr["t"] + s["delay"] + time  # detection delay + command delay + flight time
            cx, cy, body = tr["x"] + tr["vx"] * T, tr["y"] + tr["vy"] * T, tr["yaw"] + tr["w"] * T
            back = math.atan2(me["y"] - cy, me["x"] - cx)
            plate = body + round(wrap(back - body) / (math.pi / 2)) * (math.pi / 2)  # the plate facing me most
            px = cx + R["armorR"] * math.cos(plate) - me["vx"] * time
            py = cy + R["armorR"] * math.sin(plate) - me["vy"] * time
            dist, h = math.hypot(px - me["x"], py - me["y"]), R["armorZ"] - R["pivotZ"]
            L = math.hypot(dist, h)
            time = (math.exp(W["drag"] * (L - R["muzzle"][0])) - 1) / (W["drag"] * v)  # flight time with air drag
            yaw = math.atan2(py - me["y"], px - me["x"])
            pitch = math.atan2(h + 0.5 * W["gravity"] * time * time, dist) - math.asin(R["muzzle"][2] / L)
            face = math.cos(wrap(plate - yaw - math.pi))
            # speed perpendicular to the plate on impact; too steep an angle does no damage
            hit = v * math.exp(-W["drag"] * (L - R["muzzle"][0])) * (
                math.cos(pitch) * face * math.cos(R["armorTilt"]) - math.sin(pitch) * math.sin(R["armorTilt"]))
        ok = (abs(wrap(yaw - me["gimbalYaw"])) < R["armorW"] * 0.4 * face / dist
              and abs(pitch - me["gimbalPitch"]) < R["armorH"] * 0.4 / dist)
        return {"yaw": yaw, "pitch": pitch, "fire": hit > self.need and ok}


# ---------------------------------------------------------------- WebSocket code below, no need to edit
def read(f, n):
    data = f.read(n)
    if len(data) < n:
        raise ConnectionError
    return data


def receive(f, conn):
    """Receive one text message. Returns None when the peer closes"""
    whole = b""
    while True:
        a, b = read(f, 2)
        n = b & 127
        if n == 126:
            n = struct.unpack(">H", read(f, 2))[0]
        elif n == 127:
            n = struct.unpack(">Q", read(f, 8))[0]
        mask, data = read(f, 4), read(f, n)
        data = bytes(c ^ mask[i & 3] for i, c in enumerate(data))
        op = a & 15
        if op == 8:
            return None
        if op == 9:
            conn.sendall(bytes([0x8A, len(data)]) + data)
        elif op in (0, 1, 2):
            whole += data
            if a & 128:
                return whole.decode()


def send(conn, obj):
    data = json.dumps(obj).encode()
    head = bytes([0x81, len(data)]) if len(data) < 126 else bytes([0x81, 126]) + struct.pack(">H", len(data))
    conn.sendall(head + data)


def serve(conn):
    aimer = None
    with conn, conn.makefile("rb") as f:
        try:
            conn.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
            headers = {}
            for line in iter(lambda: f.readline(4096).decode("latin-1").strip(), ""):
                k, _, v = line.partition(":")
                headers[k.lower()] = v.strip()
            if "sec-websocket-key" not in headers:
                return
            key = headers["sec-websocket-key"] + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
            accept = base64.b64encode(hashlib.sha1(key.encode()).digest()).decode()
            conn.sendall(("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                          "Sec-WebSocket-Accept: %s\r\n\r\n" % accept).encode())
            print("Game connected")
            while True:
                text = receive(f, conn)
                if text is None:
                    break
                m = json.loads(text)
                if m["type"] == "hello":  # sent once at the start of each round
                    aimer = Aimer(m)
                elif m["type"] == "state" and aimer:
                    send(conn, aimer.step(m))
        except (ConnectionError, OSError):
            pass
    print("Game disconnected")


if __name__ == "__main__":
    with socket.create_server((HOST, PORT)) as srv:
        print("Waiting for the game at ws://%s:%d - press Ctrl+C to quit" % (HOST, PORT))
        try:
            while True:
                threading.Thread(target=serve, args=(srv.accept()[0],), daemon=True).start()
        except KeyboardInterrupt:
            pass
