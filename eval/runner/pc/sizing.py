"""Request sizes, the session plan file, and time estimates. All rates here are estimates."""
import json
import math
import os
import shlex
import struct

from . import client


def image_size(path):
    """(width, height) from a PNG or JPEG header, else None."""
    try:
        with open(path, "rb") as f:
            head = f.read(24)
            if head[:8] == b"\x89PNG\r\n\x1a\n" and head[12:16] == b"IHDR":
                return struct.unpack(">II", head[16:24])
            if head[:2] != b"\xff\xd8":
                return None
            f.seek(2)
            while True:
                marker = f.read(4)
                if len(marker) < 4 or marker[0] != 0xFF:
                    return None
                length = struct.unpack(">H", marker[2:])[0]
                if 0xC0 <= marker[1] <= 0xCF and marker[1] not in (0xC4, 0xC8, 0xCC):
                    height, width = struct.unpack(">HH", f.read(5)[1:5])
                    return width, height
                f.seek(length - 2, 1)
    except (OSError, struct.error):
        return None


def image_tokens(path, default=2600):
    """Qwen3.8 vision: one token per 32x32 pixels (patch 16, merge 2), at most 16384 an image."""
    size = image_size(path)
    if not size:
        return default
    return min(max(1, round(size[0] / 32)) * max(1, round(size[1] / 32)), 16384)


def input_tokens(item, root):
    images = sum(image_tokens(os.path.join(root, p)) for p in item["images"])
    return images + (len(item["prompt"]) + len(json.dumps(item.get("schema") or ""))) // 3 + 100


def request_tokens(item, root, cfg):
    """Input plus the largest possible output, in tokens (a slightly high estimate)."""
    return input_tokens(item, root) + item.get("max_tokens", cfg["max_tokens"])


def expand(items, repeat):
    """Repeat N times with separate ids "id#k": all of round 1, then all of round 2, and so on."""
    if repeat == 1:
        return items
    return [dict(i, id="%s#%d" % (i["id"], k)) for k in range(1, repeat + 1) for i in items]


def manifest_entry(entry, base, default_root):
    unknown = set(entry) - {"manifest", "images_root", "repeat", "minutes"}
    if unknown or not isinstance(entry.get("manifest"), str):
        raise ValueError("a manifest stage needs manifest; unknown keys: %s" % ", ".join(sorted(unknown)))
    repeat, minutes = entry.get("repeat", 1), entry.get("minutes")
    if not isinstance(repeat, int) or repeat < 1:
        raise ValueError("repeat must be a whole number, 1 or more")
    if minutes is not None and not (isinstance(minutes, (int, float)) and minutes > 0):
        raise ValueError("minutes must be a positive number")
    root = entry.get("images_root")
    return {"manifest": os.path.join(base, entry["manifest"]),
            "images_root": os.path.abspath(os.path.join(base, root) if root else default_root),
            "repeat": repeat, "minutes": minutes}


def command_entry(entry, base, limit_s):
    unknown = set(entry) - {"command", "time_limit_s", "then"}
    command = entry.get("command")
    if isinstance(command, str):
        command = shlex.split(command)
    if unknown or not command or not all(isinstance(x, str) for x in command):
        raise ValueError("a command stage needs command (a list of words), and may have time_limit_s and then")
    limit = entry.get("time_limit_s", limit_s)
    if not (isinstance(limit, (int, float)) and 0 < limit <= 900):
        raise ValueError("time_limit_s must be between 0 and 900")
    then = entry.get("then")
    if then is not None and not (isinstance(then, list) and then and all(isinstance(e, dict) for e in then)):
        raise ValueError("then must be a non-empty list of manifest stages")
    return {"command": command, "cwd": base, "time_limit_s": limit, "then": then}


def then_stages(stage, default_root):
    """The manifests a command stage says it will write or rewrite, as manifest stages."""
    return [manifest_entry(e, stage["cwd"], default_root) for e in stage.get("then") or []]


def load_session(path, default_root, limit_s):
    """{"max_images"?, "max_model_len"?, "stages": [manifest or command entries]}, highest priority first."""
    with open(path) as f:
        plan = json.load(f)
    if not isinstance(plan, dict) or not isinstance(plan.get("stages"), list) or not plan["stages"] \
            or set(plan) - {"max_images", "max_model_len", "stages"}:
        raise ValueError('the session plan is {"stages": [...], "max_images"?, "max_model_len"?}')
    for key in ("max_images", "max_model_len"):
        if plan.get(key) is not None and not (isinstance(plan[key], int) and plan[key] > 0):
            raise ValueError("%s must be a positive whole number" % key)
    base = os.path.dirname(os.path.abspath(path))
    stages = [command_entry(e, base, limit_s) if "command" in e else manifest_entry(e, base, default_root)
              for e in plan["stages"]]
    for stage in stages:
        if "command" in stage:
            then_stages(stage, default_root)  # refuse a bad list now, not on the paid machine
    return plan, stages


def load_written(directory, default_root):
    """The stages a local command wrote to <directory>/queue.json. Manifest stages only."""
    with open(os.path.join(directory, "queue.json")) as f:
        entries = json.load(f)
    if not isinstance(entries, list) or not entries or not all(isinstance(e, dict) for e in entries):
        raise ValueError("queue.json must be a non-empty JSON list of manifest stages")
    return [manifest_entry(e, directory, default_root) for e in entries]


def phase_items(phase):
    return expand(client.load_manifest(phase["manifest"]), phase["repeat"])


def describe(phase, cfg):
    """Counts for one manifest, and how many of its requests may run at once on this type."""
    items = phase_items(phase)
    if not items:
        raise ValueError("empty manifest: " + phase["manifest"])
    root = phase["images_root"]
    biggest = max(request_tokens(i, root, cfg) for i in items)
    expected = [min(i.get("max_tokens", cfg["max_tokens"]), cfg["est_out_per_request"]
                    + cfg["est_out_per_image"] * len(i["images"])) for i in items]
    # KV memory in use is what was read plus what has been written, not the max_tokens allowance
    typical = max(input_tokens(i, root) + out for i, out in zip(items, expected))
    return {"requests": len(items), "images": sum(len(i["images"]) for i in items),
            "max_images": max(len(i["images"]) for i in items), "biggest_tokens": biggest,
            "parallel": max(1, min(cfg["concurrency"], int(cfg["kv_tokens"] * 0.8 // typical))),
            "input_tokens": sum(input_tokens(i, root) for i in items),
            "output_tokens": sum(expected)}


def model_len(cfg, biggest):
    """Context length to start the server with: room for the biggest request, rounded up to 4096."""
    return max(cfg["max_model_len"], int(math.ceil(biggest / 4096.0)) * 4096)


def decode_rate(curve, parallel):
    """Total output tokens per second at this many requests, read off a {requests: tokens/s} curve."""
    points = sorted(curve.items())
    if parallel <= points[0][0]:
        return points[0][1] * parallel / points[0][0]
    for (a, x), (b, y) in zip(points, points[1:]):
        if parallel <= b:
            return x + (y - x) * (parallel - a) / (b - a)
    return points[-1][1]  # nothing measured above: assume no further gain


def seconds(counts, profile):
    return (counts["input_tokens"] / profile["est_prefill_tok_s"]
            + counts["output_tokens"] / decode_rate(profile["est_decode"], counts["parallel"]))


# Live mode: what fits, from the model's config.json and file sizes. The overhead is a guess.
WEIGHTS_GIB = 28.7  # Qwen/Qwen3.8-27B-FP8 files
OVERHEAD_GIB = 3.0  # activations, vision encoder, CUDA: a guess
STATE_GIB_PER_REQUEST = 0.07  # recurrent state of the 48 linear-attention layers
KV_BYTES_PER_TOKEN = 16 * 4 * 256 * 2  # 16 full-attention layers x 4 KV heads x 256 x (key, value), 1 byte each


def live_fit(gpu_gib, cfg):
    """Estimated KV room in tokens, and how many conversations of the full context it holds at once."""
    wide = 1 if cfg["live_kv_dtype"].startswith("fp8") else 2
    free = (gpu_gib * cfg["gpu_memory"] - WEIGHTS_GIB - OVERHEAD_GIB
            - cfg["concurrency"] * STATE_GIB_PER_REQUEST)
    tokens = int(max(0, free) * 2 ** 30 // (KV_BYTES_PER_TOKEN * wide))
    return {"kv_tokens": tokens, "full": min(cfg["concurrency"], tokens // cfg["max_model_len"]),
            "each": min(cfg["max_model_len"], tokens // cfg["concurrency"])}
