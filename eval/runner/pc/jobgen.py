"""Build the startup script from job.sh.tmpl and the settings."""
import base64
import gzip
import os
import shlex

HERE = os.path.dirname(os.path.abspath(__file__))


def _pack(name):
    with open(os.path.join(HERE, name), "rb") as f:
        return base64.encodebytes(gzip.compress(f.read(), mtime=0)).decode().rstrip()


def vllm_flags(cfg):
    flags = ["--max-model-len", str(cfg["max_model_len"]),
            "--max-num-seqs", str(cfg["concurrency"]),
            "--gpu-memory-utilization", str(cfg["gpu_memory"]),
            "--limit-mm-per-prompt", '{"image":%d,"video":0}' % cfg["max_images"],
            "--reasoning-parser", "qwen3"]
    if cfg.get("live"):
        flags += ["--enable-auto-tool-choice", "--tool-call-parser", "qwen3_coder",
                  # without this a response_format would stop the model from calling tools (vLLM 0.35)
                  "--tool-strict-level", "function",
                  "--default-chat-template-kwargs", '{"enable_thinking": false}',
                  "--enable-prefix-caching", "--kv-cache-dtype", cfg["live_kv_dtype"]]
    return flags


def render_direct(cfg, key_sha256):
    """The script holds only the key's hash, so Brev's stored copy of it opens nothing."""
    values = {
        "PC_RUN_ID": cfg["run_id"], "PC_ATTEMPT": cfg["attempt"], "PC_KEY_SHA256": key_sha256,
        "PC_DOCKER_ENV": cfg.get("docker_env", ""), "PC_LIVE": 1 if cfg.get("live") else 0,
        "PC_IMAGE": cfg["image"], "PC_MODEL": cfg["model"], "PC_PORT": cfg["port"],
        "PC_VLLM_PORT": cfg["vllm_port"],
        "PC_VLLM_FLAGS_B64": base64.b64encode(("\n".join(vllm_flags(cfg)) + "\n").encode()).decode(),
        "PC_HARD_LIMIT": int(cfg["job_limit_s"]), "PC_GATEWAY_LIFE": int(cfg["job_limit_s"] + 1800),
        "PC_MIN_DISK_GB": cfg["min_disk_gb"], "PC_PULL_LIMIT": cfg["pull_limit_s"],
        "PC_HEALTH_LIMIT": cfg["health_limit_s"], "PC_HEALTH_POLL": cfg["health_poll_s"],
        "PC_CONCURRENCY": cfg["concurrency"], "PC_REQUEST_TIMEOUT": cfg["request_timeout_s"],
    }
    return _fill("job_direct.sh.tmpl", cfg, values).replace("#@GATEWAY@", _pack("gateway.py"))


def _fill(template, cfg, values):
    if cfg.get("work_base"):
        values["PC_WORK_BASE"] = cfg["work_base"]
    config = "\n".join("%s=%s" % (k, shlex.quote(str(v))) for k, v in values.items())
    with open(os.path.join(HERE, "..", template)) as f:
        return f.read().replace("#@CONFIG@", config)


def render(cfg, token=""):
    values = {
        "PC_RUN_ID": cfg["run_id"], "PC_ATTEMPT": cfg["attempt"], "PC_TRANSPORT": cfg["transport"],
        "PC_HF_TOKEN": token, "PC_HF_ENDPOINT": cfg.get("hf_endpoint", ""),
        "PC_DOCKER_ENV": cfg.get("docker_env", ""),
        "PC_IMAGE": cfg["image"], "PC_MODEL": cfg["model"], "PC_PORT": cfg["port"],
        "PC_VLLM_FLAGS_B64": base64.b64encode(("\n".join(vllm_flags(cfg)) + "\n").encode()).decode(),
        "PC_HARD_LIMIT": int(cfg["job_limit_s"]), "PC_BEAT_EVERY": cfg["beat_every_s"],
        "PC_MIN_DISK_GB": cfg["min_disk_gb"], "PC_PULL_LIMIT": cfg["pull_limit_s"],
        "PC_HEALTH_LIMIT": cfg["health_limit_s"], "PC_SMOKE_N": cfg["smoke_n"],
        "PC_CONCURRENCY": cfg["concurrency"], "PC_REQUEST_TIMEOUT": cfg["request_timeout_s"],
        "PC_MAX_TOKENS": cfg["max_tokens"], "PC_REQUEST_RETRIES": cfg["request_retries"],
        "PC_RETRY_WAIT": cfg["retry_wait_s"], "PC_FINAL_TRIES": cfg["final_tries"],
    }
    return (_fill("job.sh.tmpl", cfg, values)
            .replace("#@TRANSPORT@", _pack("transport.py"))
            .replace("#@AGENT@", _pack("agent.py")))
