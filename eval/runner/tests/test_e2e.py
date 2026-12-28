"""Whole runs: runner.py -> real brev CLI -> fake Brev -> real job.sh -> fake vision server."""
import json
import os
import signal
import subprocess
import time

from fakes import wait_for


def ok_ids(world):
    return sorted(r["id"] for r in world.results() if r["status"] == "ok")


def test_normal_run(world):
    world.write_manifest(8, images=3)
    p = world.run(*world.start_args())
    assert p.returncode == 0
    world.assert_deleted()
    assert ok_ids(world) == sorted(world.ids)
    assert sorted(world.sent()) == sorted(world.ids)  # each item sent once
    assert world.state()["job_state"] == "done"
    # exactly one create request, one type, one machine
    assert len(world.fake.posts) == 1
    body = world.fake.posts[0]
    assert body["instanceType"] == "massedcompute_L40S" and body["cloudCredId"] == "shadeform"
    assert body["name"].startswith("pc-eval-") and body["diskStorage"] == "120Gi"
    assert "forceJupyterInstall" not in body["vmBuild"]
    script = body["vmBuild"]["lifeCycleScriptAttr"]["script"]
    assert script.startswith("#!/bin/bash") and "bak-" not in script
    args = json.load(open(os.path.join(world.stub, "docker_run.json")))
    assert '{"image":3,"video":0}' in args and "--reasoning-parser" in args
    import fake_vllm
    assert fake_vllm.requests(world.stub)[0]["thinking"] == {"enable_thinking": False}
    log = open(os.path.join(world.state_dir, "out", world.state()["run_id"], "log.txt")).read()
    assert "stage: smoke_test" in log and "final: done" in log


def test_start_needs_confirmation(world):
    args = [a for a in world.start_args() if a != "--confirm-spend"]
    assert world.run(*args).returncode == 2
    assert world.run("start", "--confirm-spend", *world.start_args()[4:]).returncode == 2  # no --max-spend
    over = world.start_args()
    over[over.index("--max-spend") + 1] = "50"
    assert world.run(*over).returncode == 2  # more than the balance
    assert world.fake.posts == [] and not os.path.exists(os.path.join(world.state_dir, "state.json"))


def test_plan_changes_nothing(world):
    p = world.run("plan", "--type", "massedcompute_L40S", "--max-spend", "1.6")
    assert p.returncode == 0 and "$1.176 per hour" in p.stdout and "MAXIMUM" in p.stdout
    assert world.fake.posts == [] and world.fake.deletes == []
    assert not os.path.exists(world.state_dir) and os.listdir(world.store) == []


def test_refuses_when_a_machine_exists(world):
    world.fake.add("someone-elses-box")
    p = world.run(*world.start_args())
    assert p.returncode == 2 and "already exist" in p.stderr
    assert world.fake.posts == [] and len(world.fake.machines) == 1


def test_price_above_cap_refused(world):
    p = world.run(*world.start_args(), PC_MAX_PRICE="1.0")
    assert p.returncode == 2 and world.fake.posts == []


def test_controller_started_twice(world):
    world.vllm(delay=0.5)
    first, second = world.popen(*world.start_args()), world.popen(*world.start_args())
    codes = sorted([first.wait(60), second.wait(60)])
    assert codes == [0, 2]
    assert len(world.fake.posts) == 1
    world.assert_deleted()
    # and once more after it finished: the record blocks it
    assert world.run(*world.start_args()).returncode == 2
    assert len(world.fake.posts) == 1


def test_killed_right_after_create_then_restarted(world):
    world.fake.run_script = False
    made = []

    def kill_controller():
        made.append(True)
        os.kill(controller.pid, signal.SIGKILL)  # before the CLI even gets the reply
        controller.wait()

    world.fake.on_create = kill_controller
    controller = world.popen(*world.start_args("--no-reaper"))
    wait_for(lambda: made and controller.poll() is not None)
    assert world.state()["phase"] == "creating" and world.state()["workspace_id"] is None
    assert len(world.fake.machines) == 1
    again = world.run(*world.start_args())
    assert again.returncode == 2 and len(world.fake.posts) == 1
    p = world.run("watch")  # finds it by name, sees no heartbeat, deletes
    assert p.returncode == 1
    world.assert_deleted()


def test_delete_in_fresh_process_with_record(world):
    world.fake.run_script = False
    assert world.run(*world.start_args("--no-watch", "--no-reaper")).returncode == 0
    assert len(world.fake.machines) == 1
    assert world.run("delete").returncode == 0
    world.assert_deleted()


def test_delete_with_no_record(world):
    world.fake.add("pc-eval-old-1")
    world.fake.add("pc-eval-old-2", status="FAILURE")
    assert world.run("delete").returncode == 0
    assert world.fake.machines == {}


def test_delete_leaves_and_reports_foreign_machines(world):
    world.fake.add("pc-eval-old-1")
    keep = world.fake.add("not-ours")
    p = world.run("delete")
    assert p.returncode == 4 and "not-ours" in p.stderr and list(world.fake.machines) == [keep]
    assert world.run("delete", "--all").returncode == 0 and world.fake.machines == {}


def test_create_times_out_but_machine_was_made(world):
    world.fake.create_mode = "hang_made"
    p = world.run(*world.start_args())
    assert p.returncode == 0, "the run continues on the machine that exists"
    assert len(world.fake.posts) == 1
    world.assert_deleted()


def test_create_times_out_and_nothing_was_made(world):
    world.fake.create_mode = "hang_not_made"
    started = time.time()
    p = world.run(*world.start_args(), PC_SETTLE_S="9")
    assert p.returncode == 1 and len(world.fake.posts) == 1
    assert time.time() - started >= 9, "must keep looking for the settle time"
    world.assert_deleted()


def test_create_fails(world):
    world.fake.create_mode = "fail400"
    p = world.run(*world.start_args())
    assert p.returncode == 1 and len(world.fake.posts) == 1
    world.assert_deleted()


def test_create_fails_but_machine_was_made(world):
    world.fake.create_mode = "fail500_made"
    p = world.run(*world.start_args())
    assert p.returncode == 1 and len(world.fake.posts) == 1 and world.fake.deletes
    world.assert_deleted()


def test_create_fails_and_machine_appears_late(world):
    world.fake.create_mode = "late"
    world.fake.late_s = 5  # well after the first look-ups and the three "not there" reads
    world.fake.run_script = False
    p = world.run(*world.start_args(), PC_SETTLE_S="9")
    assert p.returncode == 1 and world.fake.deletes, "the late machine must be found and deleted"
    world.assert_deleted()


def test_list_error_before_start_refuses(world):
    world.fake.list_errors = -1
    p = world.run(*world.start_args())
    assert p.returncode == 2 and world.fake.posts == []


def test_list_errors_during_delete_are_not_empty(world):
    world.fake.run_script = False
    world.run(*world.start_args("--no-watch", "--no-reaper"))
    world.fake.list_errors = -1
    world.fake.delete_fail = -1
    p = world.run("delete")
    assert p.returncode == 3 and "NOT CONFIRMED DELETED" in p.stderr
    assert len(world.fake.machines) == 1 and world.state()["phase"] != "closed"
    assert os.path.exists(os.path.join(world.state_dir, "NOT_DELETED"))


def test_list_down_for_good_still_sends_delete_and_stays_loud(world):
    world.fake.run_script = False
    world.run(*world.start_args("--no-watch", "--no-reaper"))
    world.fake.list_errors = -1
    p = world.run("delete")
    assert p.returncode == 3 and world.fake.machines == {}, "delete is still sent by id"
    assert "NOT CONFIRMED" in p.stderr


def test_list_recovers(world):
    world.fake.run_script = False
    world.run(*world.start_args("--no-watch", "--no-reaper"))
    world.fake.list_errors = 4
    assert world.run("delete").returncode == 0
    world.assert_deleted()


def test_delete_fails_several_times(world):
    world.fake.run_script = False
    world.run(*world.start_args("--no-watch", "--no-reaper"))
    world.fake.delete_fail = 5  # CLI and REST routes both fail at first
    assert world.run("delete").returncode == 0
    assert len(world.fake.deletes) >= 6
    world.assert_deleted()


def test_delete_hangs_then_works(world):
    world.fake.run_script = False
    world.run(*world.start_args("--no-watch", "--no-reaper"))
    world.fake.delete_hang = 1
    assert world.run("delete").returncode == 0
    world.assert_deleted()


def test_delete_accepted_but_nothing_happens(world):
    world.fake.run_script = False
    world.run(*world.start_args("--no-watch", "--no-reaper"))
    world.fake.delete_ignore = -1
    p = world.run("delete")
    assert p.returncode == 3 and "NOT CONFIRMED DELETED" in p.stderr and len(world.fake.machines) == 1


def test_delete_while_deploying_is_retried(world):
    world.fake.run_script = False
    world.run(*world.start_args("--no-watch", "--no-reaper"))
    ws = next(iter(world.fake.machines.values()))
    ws["status"] = "DEPLOYING"  # the CLI refuses to delete; the REST route must be used
    assert world.run("delete").returncode == 0
    world.assert_deleted()


def test_server_never_healthy(world):
    world.vllm(healthy=False)
    p = world.run(*world.start_args(), PC_HEALTH_LIMIT_S="3")
    assert p.returncode == 1 and "never became healthy" in p.stdout
    world.assert_deleted()
    assert world.sent() == [] and all(r["status"] == "not_run" for r in world.results())


def test_no_gpu_fails_fast(world):
    open(os.path.join(world.stub, "NO_GPU"), "w").close()
    p = world.run(*world.start_args())
    assert p.returncode == 1 and "no working GPU" in p.stdout
    world.assert_deleted()


def test_smoke_test_fails_stops_the_job(world):
    world.vllm(default="500")
    p = world.run(*world.start_args())
    assert p.returncode == 1 and "smoke test failed" in p.stdout
    assert set(world.sent()) == {"item-0", "item-1"}, "nothing beyond the smoke items"
    world.assert_deleted()


def test_bad_json_and_500_are_recorded_not_dropped(world):
    world.vllm(by_id={"item-3": "badjson", "item-4": "500", "item-5": "500once"})
    p = world.run(*world.start_args())
    assert p.returncode == 1  # some items failed
    world.assert_deleted()
    rows = {r["id"]: r for r in world.results()}
    assert len(rows) == 8
    assert rows["item-3"]["status"] == "error" and rows["item-3"]["raw"] == "{not json"
    assert rows["item-3"]["attempts"] == 3 and "HTTP 500" in rows["item-4"]["error"]
    assert rows["item-5"]["status"] == "ok" and rows["item-5"]["attempts"] == 2
    assert rows["item-0"]["prompt_tokens"] == 100 and rows["item-0"]["latency_s"] >= 0


def test_missing_image_refused_before_spending(world):
    os.remove(os.path.join(world.tmp, "img", "item-6-0.png"))
    p = world.run(*world.start_args())
    assert p.returncode == 2 and "missing image" in p.stderr and world.fake.posts == []


def test_missing_image_allowed_is_recorded(world):
    os.remove(os.path.join(world.tmp, "img", "item-6-0.png"))
    world.run(*world.start_args("--allow-missing"))
    world.assert_deleted()
    rows = {r["id"]: r for r in world.results()}
    assert "missing image" in rows["item-6"]["error"] and len(rows) == 8


def test_client_killed_midway_then_resumed(world):
    world.write_manifest(12)
    world.vllm(delay=0.7)
    first = world.popen(*world.start_args(), PC_CONCURRENCY="1")
    parts = lambda: [n for _, _, ns in os.walk(world.store) for n in ns if n.endswith(".jsonl") and n.startswith("part-")]
    wait_for(lambda: len(parts()) >= 2)
    subprocess.run(["pkill", "-9", "-f", "bundle/client.py.*" + world.tmp], check=True)
    assert first.wait(60) == 1
    world.assert_deleted()
    run_id = world.state()["run_id"]
    done_first = set(ok_ids(world))
    assert 0 < len(done_first) < 12
    before = len(world.sent())
    world.vllm()
    assert world.run("archive").returncode == 0
    p = world.run(*world.start_args("--run-id", run_id))
    assert p.returncode == 0
    world.assert_deleted()
    assert ok_ids(world) == sorted(world.ids) and len(world.results()) == 12
    assert not set(world.sent()[before:]) & done_first, "finished items must not be sent again"
    # no doubled ok records across all uploaded parts
    seen = []
    for d, _, names in os.walk(world.store):
        for n in names:
            if n.startswith("part-") and n.endswith(".jsonl"):
                seen += [json.loads(x)["id"] for x in open(os.path.join(d, n)) if '"status": "ok"' in x]
    assert sorted(seen) == sorted(world.ids)


def uploads_blocked(world):
    return os.path.join(world.store, "FAIL_PUT")


def test_upload_fails_then_recovers(world):
    world.vllm(delay=0.6)
    p = world.popen(*world.start_args(), PC_STALE_S="30", PC_CONCURRENCY="1")
    wait_for(lambda: world.sent())
    open(uploads_blocked(world), "w").close()
    time.sleep(2)
    os.remove(uploads_blocked(world))
    assert p.wait(60) == 0
    world.assert_deleted()
    assert ok_ids(world) == sorted(world.ids) and len(world.sent()) == 8


def test_upload_never_recovers_goes_stale_and_deletes(world):
    world.vllm(delay=1)
    p = world.popen(*world.start_args(), PC_CONCURRENCY="1")
    wait_for(lambda: len(world.sent()) >= 2)
    open(uploads_blocked(world), "w").close()
    assert p.wait(60) == 1
    world.assert_deleted()
    assert world.state()["outcome"] == "heartbeat went stale"


def test_no_heartbeat_at_all(world):
    world.fake.run_script = False
    p = world.run(*world.start_args(), PC_FIRST_BEAT_S="2")
    assert p.returncode == 1 and "never sent a heartbeat" in p.stdout
    world.assert_deleted()


def test_controller_time_limit(world):
    world.vllm(delay=20)
    p = world.run(*world.start_args(), PC_MAX_MINUTES="0.1", PC_BOOT_ALLOWANCE_S="-30")
    assert p.returncode == 1 and "time or cost limit" in p.stdout
    world.assert_deleted()


def test_machine_time_limit(world):
    world.vllm(delay=20)
    # job limit = 30s run limit - 26s = 4s, well before the controller's own limit
    p = world.run(*world.start_args(), PC_MAX_MINUTES="0.5", PC_BOOT_ALLOWANCE_S="26", PC_STALE_S="20")
    assert p.returncode == 1 and "hard time limit reached" in p.stdout
    world.assert_deleted()


def test_watch_interrupted_deletes(world):
    world.vllm(delay=5)
    p = world.popen(*world.start_args())
    wait_for(lambda: world.sent())
    p.send_signal(signal.SIGTERM)
    time.sleep(0.2)
    p.send_signal(signal.SIGINT)  # a second signal must not stop the delete
    assert p.wait(60) != 0
    world.assert_deleted()


def test_reaper_deletes_when_watch_is_killed(world):
    world.fake.run_script = False
    p = world.popen(*world.start_args(), PC_MAX_MINUTES="0.1", PC_FIRST_BEAT_S="100")
    wait_for(lambda: os.path.exists(os.path.join(world.state_dir, "state.json")) and world.state()["seen"])
    p.kill()
    p.wait()
    wait_for(lambda: world.state()["phase"] == "closed", 40)
    world.assert_deleted()


def test_two_state_folders_still_one_machine(world):
    world.vllm(delay=0.5)
    first = world.popen(*world.start_args())
    wait_for(lambda: world.sent())
    other = world.argv(*world.start_args())
    other[other.index("--state-dir") + 1] += "-other"
    p = subprocess.run(other, env=world.env, capture_output=True, text=True, timeout=30)
    assert p.returncode == 2 and "another start" in p.stderr
    assert first.wait(60) == 0 and len(world.fake.posts) == 1


def test_reaper_takes_over_a_failed_delete(world):
    world.fake.run_script = False
    world.fake.delete_ignore = -1
    p = world.popen(*world.start_args(), PC_FIRST_BEAT_S="1", PC_DELETE_TIMEOUT_S="2", PC_MAX_MINUTES="5")
    assert p.wait(60) == 3, "watch gives up loudly"
    world.fake.delete_ignore = 0  # the fault clears; nobody runs anything by hand
    wait_for(lambda: world.state()["phase"] == "closed", 30)
    world.assert_deleted()


def test_type_not_offered_refuses(world):
    world.fake.sold_out = True
    p = world.run(*world.start_args())
    assert p.returncode == 2 and "not offered right now" in p.stderr and world.fake.posts == []
