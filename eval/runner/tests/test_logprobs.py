"""Log-probabilities are asked for and kept only when the manifest item says so."""
import argparse

from pc import client

ARGS = argparse.Namespace(model="m", max_tokens=10, images_root=".")
REPLY = {"choices": [{"message": {"content": "yes"}, "finish_reason": "stop",
                      "logprobs": {"content": [{"token": "yes", "logprob": -0.1, "bytes": [1], "top_logprobs": []}]}}],
         "usage": {}}


def test_sent_and_kept_only_when_asked():
    plain = {"id": "a", "images": [], "prompt": "p"}
    asked = dict(plain, logprobs=True)
    assert "logprobs" not in client.build_body(ARGS, plain)
    assert client.build_body(ARGS, asked)["logprobs"] is True
    assert "logprobs" not in client.parse_reply(plain, REPLY)
    assert client.parse_reply(asked, REPLY)["logprobs"] == [{"token": "yes", "logprob": -0.1}]


def test_server_that_sends_none_is_not_an_error():
    reply = {"choices": [{"message": {"content": "yes"}, "finish_reason": "stop"}]}
    assert client.parse_reply({"id": "a", "images": [], "prompt": "p", "logprobs": True}, reply)["logprobs"] == []
