"""Live mode: the same fake Brev, machine script and gateway as the batch tests, with a conversation going
through the local address. No real model, no real machine."""
import base64
import hashlib
import json
import os
import shutil
import signal
import socket
import subprocess
import time
import urllib.error
import urllib.request

import pytest

import fake_vllm
from conftest import free_port
from fakes import HERE, wait_for
from pc import controller, jobgen, proxy, sizing

LOCAL = urllib.request.build_opener(urllib.request.ProxyHandler({}))
TOOL = {"type": "function", "function": {
    "name": "save_rule", "description": "Save the rule",
    "parameters": {"type": "object", "properties": {"title": {"type": "string"}}, "required": ["title"]}}}


def live_args(world, *extra, max_spend="2"):
    world.direct()
    return ["live", "--confirm-spend", "--max-spend", max_spend, "--type", "massedcompute_L40S"] + list(extra)


def output(world, name="live"):
    try:
        with open(os.path.join(world.tmp, "controller-%s.out" % name)) as f:
            return f.read()
    except FileNotFoundError:
        return ""


def call(url, path="/chat/completions", body=None, headers=None):
    req = urllib.request.Request(url + path, None if body is None else json.dumps(body).encode(),
                                 headers or {"Content-Type": "application/json", "Authorization": "Bearer dummy"})
    try:
        with LOCAL.open(req, timeout=30) as r:
            return r.status, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()


def url_of(world):
    return "http://127.0.0.1:%d/v1" % world.state()["proxy_port"]


def serving(world, *extra, **env):
    world.vllm(chat=True, **env.pop("vllm", {}))
    proc = world.popen(*live_args(world, *extra), **env)
    wait_for(lambda: "READY: " in output(world) or proc.poll() is not None, 40)
    assert proc.poll() is None, output(world)
    return proc, url_of(world)


def chat_requests(world):
    return [r["body"] for r in fake_vllm.requests(world.stub)]


def image(seed, size):
    return "data:image/png;base64," + base64.b64encode(b"\x89PNG" + hashlib.shake_256(seed).digest(size)).decode()


def question(pictures=()):
    content = [{"type": "image_url", "image_url": {"url": u}} for u in pictures]
    return content + [{"type": "text", "text": "make a rule"}]


def stop(world, proc):
    p = world.run("stop")
    assert p.returncode == 0, p.stdout + p.stderr
    assert proc.wait(60) == 0, output(world)
    world.assert_deleted()
    return p


def test_conversation_with_tools_pictures_and_streaming(world):
    proc, url = serving(world)
    pictures = [image(b"%d" % n, 900_000 if n == 0 else 20_000) for n in range(8)]
    body = {"model": "anything", "messages": [{"role": "system", "content": "You write rules."},
                                              {"role": "user", "content": question(pictures)}],
            "tools": [TOOL], "tool_choice": "auto", "parallel_tool_calls": False}
    code, raw = call(url, body=body)
    assert code == 200, raw
    message = json.loads(raw)["choices"][0]["message"]
    assert message["tool_calls"][0]["function"] == {"name": "save_rule", "arguments": '{"title": "Totals"}'}
    body["messages"] += [{"role": "assistant", "content": None, "tool_calls": message["tool_calls"]},
                         {"role": "tool", "tool_call_id": "call_1", "content": '{"saved": true}'}]
    code, raw = call(url, body=body)
    assert code == 200 and json.loads(raw)["choices"][0]["message"]["content"] == "The total is 1."
    first, second = chat_requests(world)
    for seen in (first, second):  # nothing is lost or changed on the way to the model server
        assert seen["tools"] == [TOOL] and seen["tool_choice"] == "auto" and seen["parallel_tool_calls"] is False
        assert [p["image_url"]["url"] for p in seen["messages"][1]["content"][:8]] == pictures
        assert seen["model"] == controller.DEFAULTS["model"] and seen["stream"] is False
        assert seen["chat_template_kwargs"] == {"enable_thinking": False}
    assert second["messages"] == body["messages"]
    assert max(world.edge.sizes) < 1_000_000, "no request through the port may be large"
    assert world.edge.paths.count("POST /blob HTTP/1.1") == 9, "each picture is sent once, the big one in two"

    schema = {"type": "json_schema", "json_schema": {"name": "answer", "schema": {"type": "object"}}}
    code, raw = call(url, body={"messages": [{"role": "user", "content": "total?"}], "response_format": schema,
                                "chat_template_kwargs": {"enable_thinking": True}})
    assert code == 200 and json.loads(raw)["choices"][0]["message"]["content"] == '{"total": 1}'
    assert chat_requests(world)[-1]["response_format"] == schema
    assert chat_requests(world)[-1]["chat_template_kwargs"] == {"enable_thinking": True}

    code, raw = call(url, body={"messages": [{"role": "user", "content": "go"}], "tools": [TOOL],
                                "stream": True, "stream_options": {"include_usage": True}})
    assert code == 200
    events = [line[6:] for line in raw.decode().split("\n\n") if line.startswith("data: ")]
    assert events[-1] == "[DONE]"
    chunks = [json.loads(e) for e in events[:-1]]
    call0 = chunks[0]["choices"][0]["delta"]["tool_calls"][0]
    assert call0["index"] == 0 and call0["id"] == "call_1" and call0["function"]["name"] == "save_rule"
    assert chunks[1]["choices"][0]["finish_reason"] == "tool_calls" and chunks[2]["usage"]["total_tokens"] == 105
    assert "stream_options" not in chat_requests(world)[-1]

    with open(os.path.join(world.stub, "docker_run.json")) as f:
        run = json.load(f)
    for flag, value in [("--tool-call-parser", "qwen3_coder"), ("--tool-strict-level", "function"),
                        ("--max-model-len", "32768"), ("--kv-cache-dtype", "fp8"), ("--reasoning-parser", "qwen3"),
                        ("--default-chat-template-kwargs", '{"enable_thinking": false}'),
                        ("--limit-mm-per-prompt", '{"image":12,"video":0}'), ("--max-num-seqs", "4")]:
        assert run[run.index(flag) + 1] == value
    assert "--enable-auto-tool-choice" in run and "--enable-prefix-caching" in run

    assert call(url, "/models")[0] == 200
    assert call(url[:-3], "/health")[0] == 200
    status = world.run("status")
    assert "money used: about $" in status.stdout and url in status.stdout
    with open(os.path.join(world.state_dir, "key")) as f:
        key = f.read()
    p = stop(world, proc)
    assert "money used: about $" in p.stdout
    assert "stopped by the stop command" in output(world) and "4 requests answered, 0 failed" in output(world)
    assert key not in output(world) and key not in json.dumps(chat_requests(world))
    assert not os.path.exists(os.path.join(world.state_dir, "key"))
    with pytest.raises(urllib.error.URLError):
        call(url, "/models")


def test_model_server_error_reaches_the_caller(world):
    proc, url = serving(world, vllm={"status": 400})
    code, raw = call(url, body={"messages": [{"role": "user", "content": "hi"}]})
    assert code == 400 and "maximum context length" in json.loads(raw)["error"]["message"]
    code, raw = call(url, body={"messages": [{"role": "user", "content": "hi"}], "stream": True})
    assert code == 200 and b"maximum context length" in raw and b"[DONE]" not in raw
    stop(world, proc)


def test_only_local_json_requests_are_taken(world):
    proc, url = serving(world)
    hi = {"messages": [{"role": "user", "content": "hi"}]}
    assert call(url, body=hi, headers={"Content-Type": "text/plain"})[0] == 415
    assert call(url, body=hi, headers={"Content-Type": "application/json", "Host": "evil.example"})[0] == 403
    assert call(url, body={"nothing": 1})[0] == 400
    assert call(url, "/completions", body=hi)[0] == 404
    assert chat_requests(world) == []
    with socket.socket() as s:  # nothing listens for other computers
        assert s.connect_ex(("127.0.0.1", world.state()["proxy_port"])) == 0
    stop(world, proc)


def test_not_ready_answers_503_and_stop_still_deletes(world):
    args = live_args(world)
    world.edge.blocked_until = time.time() + 3600
    proc = world.popen(*args)
    wait_for(lambda: os.path.exists(os.path.join(world.state_dir, "ALLOW_HOST")), 30)
    code, raw = call(url_of(world), body={"messages": []})
    assert code == 503 and "not ready" in json.loads(raw)["error"]["message"]
    assert world.run("stop").returncode == 0
    assert proc.wait(60) == 1, "it never served, so it did not succeed: " + output(world)
    world.assert_deleted()


def test_time_limit_ends_the_session(world):
    proc, _ = serving(world, PC_MAX_MINUTES="0.15")
    assert proc.wait(60) == 0, output(world)
    assert "time or cost limit reached" in output(world)
    world.assert_deleted()


def test_minutes_option_is_a_limit(world):
    proc, _ = serving(world, "--minutes", "0.15")
    assert proc.wait(60) == 0, output(world)
    assert world.state()["max_runtime_s"] == pytest.approx(9)
    world.assert_deleted()


def test_watch_takes_over_after_a_crash(world):
    proc, url = serving(world)
    port = world.state()["proxy_port"]
    proc.kill()
    proc.wait()
    assert world.fake.machines
    again = world.popen("watch")
    wait_for(lambda: "READY: " in output(world, "watch"), 30)
    assert world.state()["proxy_port"] == port
    assert call(url, body={"messages": [{"role": "user", "content": "hi"}]})[0] == 200
    assert world.run("stop").returncode == 0
    assert again.wait(60) == 0, output(world, "watch")
    world.assert_deleted()
    assert len(world.fake.posts) == 1


def test_stop_with_nothing_running_deletes(world):
    proc, _ = serving(world, "--no-reaper")
    proc.kill()
    proc.wait()
    p = world.run("stop")
    assert p.returncode == 0 and "deleting from here" in p.stdout
    world.assert_deleted()
    assert "already closed" in world.run("stop").stdout


def test_reaper_deletes_a_dead_live_run(world):
    proc, _ = serving(world, PC_MAX_MINUTES="0.15")
    proc.kill()
    proc.wait()
    wait_for(lambda: world.state()["phase"] == "closed", 30)
    assert world.fake.machines == {}


def test_model_server_dying_deletes_the_machine(world):
    proc, _ = serving(world)
    with open(os.path.join(world.stub, "vllm.pid")) as f:
        os.kill(int(f.read()), signal.SIGKILL)
    assert proc.wait(60) == 1
    assert "server container stopped" in output(world)
    world.assert_deleted()


def test_nohup_run_survives_hangup(world):
    world.vllm(chat=True)
    world.direct()
    with open(os.path.join(world.tmp, "controller-live.out"), "a") as out:
        proc = subprocess.Popen(["nohup"] + world.argv(*live_args(world)), env=world.env, stdout=out, stderr=out,
                                stdin=subprocess.DEVNULL, start_new_session=True)
    wait_for(lambda: "READY: " in output(world), 40)
    proc.send_signal(signal.SIGHUP)
    time.sleep(1)
    assert proc.poll() is None and world.fake.machines
    proc.send_signal(signal.SIGTERM)
    assert proc.wait(60) == 1
    world.assert_deleted()


@pytest.mark.parametrize("extra, why", [
    (["--max-spend", "50"], "more than the balance"),
    (["--minutes", "0"], "--minutes must be"),
    (["--max-model-len", "200000"], "more than"),
    (["--port", "BUSY"], "cannot listen"),
])
def test_refused_before_any_machine(world, extra, why):
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        s.listen(1)
        args = live_args(world) + [str(s.getsockname()[1]) if x == "BUSY" else x for x in extra]
        p = world.run(*args)
    assert p.returncode == 2 and why in p.stderr, p.stderr
    assert world.fake.posts == []


def test_live_needs_confirmation(world):
    p = world.run(*[a for a in live_args(world) if a != "--confirm-spend"])
    assert p.returncode == 2 and "live spends money" in p.stderr and world.fake.posts == []


def test_plan_live_rents_nothing(world):
    world.env.pop("PC_CONCURRENCY")
    p = world.run("plan", "--live", "--type", "massedcompute_L40S", "--max-spend", "2")
    assert p.returncode == 0, p.stdout + p.stderr
    for text in ("context 32768 tokens", "16 requests at once", "8 conversations of the full context",
                 "--tool-call-parser qwen3_coder", "MAXIMUM if deletion works"):
        assert text in p.stdout
    assert world.fake.posts == [] and not os.path.exists(os.path.join(world.state_dir, "state.json"))
    assert world.run("plan", "--minutes", "30").returncode == 2


def test_batch_runs_keep_their_flags(world):
    cfg = dict(controller.DEFAULTS, max_images=2, concurrency=4)
    assert "--enable-auto-tool-choice" not in jobgen.vllm_flags(cfg)
    assert "--kv-cache-dtype" not in jobgen.vllm_flags(cfg)


def test_what_fits_on_48_gb():
    cfg = controller.live_settings(controller.settings("massedcompute_L40S"))
    fit = sizing.live_fit(45, cfg)
    assert cfg["concurrency"] == 16 and 250_000 < fit["kv_tokens"] < 320_000
    assert fit["full"] == fit["kv_tokens"] // 32768 and fit["each"] > 15_000


def test_stream_chunks_keep_reasoning_and_text():
    reply = {"choices": [{"message": {"content": "a", "reasoning": "r"}, "finish_reason": "stop"}], "usage": {"a": 1}}
    first, last = proxy.chunks(reply, False)
    assert first["choices"][0]["delta"] == {"role": "assistant", "content": "a", "reasoning_content": "r"}
    assert last["choices"][0]["finish_reason"] == "stop"


AI_SDK = os.environ.get("PC_AI_SDK_DIR")


@pytest.mark.skipif(not AI_SDK, reason="set PC_AI_SDK_DIR to a folder with ai and @ai-sdk/openai-compatible")
def test_ai_sdk_can_hold_a_conversation(world):
    proc, url = serving(world)
    script = os.path.join(AI_SDK, "ai_sdk_client.mjs")
    shutil.copy(os.path.join(HERE, "ai_sdk_client.mjs"), script)
    env = {k: v for k, v in world.env.items() if "proxy" not in k.lower()}
    p = subprocess.run(["node", script, url], env=env, capture_output=True, text=True, timeout=60)
    assert p.returncode == 0, p.stdout + p.stderr
    result = json.loads(p.stdout)
    assert result["generate"] == {"calls": ["save_rule"], "saved": [{"title": "Totals"}], "text": "The total is 1."}
    assert result["stream"] == result["generate"]
    assert result["object"] == {"total": 1}
    seen = chat_requests(world)
    assert seen[0]["tools"][0]["function"]["name"] == "save_rule"
    assert len([p for p in seen[0]["messages"][1]["content"] if p["type"] == "image_url"]) == 8
    assert seen[-1]["response_format"]["type"] == "json_schema"
    stop(world, proc)
