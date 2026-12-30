"""Serves the test model on Modal, as eval/runner does on Brev: same model, server version and flags. SPENDS MONEY while it runs.

  export PC_API_KEY=<any long random text>     the address is public, so every request needs this key
  modal run eval/modal/serve.py::download      once: puts the model on a volume, without a GPU
  modal serve eval/modal/serve.py              prints the address; add /v1. Ctrl-C ends it and the cost

One machine at most. It stops by itself two minutes after the last request, and after 30 minutes in any case.
"""
import os
import subprocess

import modal

MODEL = "Qwen/Qwen3.8-27B-FP8"
FLAGS = ["--max-model-len", "32768", "--max-num-seqs", "16", "--gpu-memory-utilization", "0.92",
         "--limit-mm-per-prompt", '{"image":12,"video":0}', "--reasoning-parser", "qwen3",
         "--enable-auto-tool-choice", "--tool-call-parser", "qwen3_coder", "--tool-strict-level", "function",
         "--default-chat-template-kwargs", '{"enable_thinking": false}', "--enable-prefix-caching",
         "--kv-cache-dtype", "fp8"]

app = modal.App("papercheck-test-model")
plain = modal.Image.debian_slim(python_version="3.12")
fetcher = plain.uv_pip_install("huggingface_hub").env({"HF_HOME": "/models"})
# The ready image of vLLM, as on Brev. Modal looks for "python", and the image has only "python3"
image = modal.Image.from_registry(
    "vllm/vllm-openai:v0.35.0",
    setup_dockerfile_commands=['RUN command -v python || ln -s "$(command -v python3)" /usr/local/bin/python', "ENTRYPOINT []"],
).env({"HF_HOME": "/models"})
models = modal.Volume.from_name("papercheck-test-models", create_if_missing=True)
key = modal.Secret.from_dict({"VLLM_API_KEY": os.environ.get("PC_API_KEY", "")})


@app.function(image=fetcher, volumes={"/models": models}, timeout=1800, cpu=4)
def download():
    from huggingface_hub import snapshot_download

    snapshot_download(MODEL)
    models.commit()


@app.function(image=image)
def try_image():
    """Without a GPU: does the image start, and is all there?"""
    print(subprocess.run("which python nvcc vllm; python --version", shell=True, capture_output=True, text=True))


@app.function(image=image, volumes={"/models": models}, secrets=[key], gpu="L40S", timeout=1800,
              max_containers=1, scaledown_window=120)
@modal.concurrent(max_inputs=32)
@modal.web_server(port=8000, startup_timeout=1200)
def server():
    if len(os.environ.get("VLLM_API_KEY", "")) < 20:
        raise RuntimeError("set PC_API_KEY to a long random text")
    subprocess.Popen(["vllm", "serve", MODEL, "--served-model-name", MODEL, "--port", "8000", *FLAGS])
