"""The only code that talks to Brev. A failed or odd-looking answer is an error, never "nothing there"."""
import http.client
import json
import os
import re
import signal
import subprocess
import urllib.error
import urllib.request

DEFAULT_API = "https://brevapi.us-west-2-prod.control-plane.brev.dev"


class BrevError(Exception):
    pass


class ListError(BrevError):
    pass


class Result:
    def __init__(self, code, out, err, timed_out=False):
        self.code, self.out, self.err, self.timed_out = code, out, err, timed_out

    def why(self):
        if self.timed_out:
            return "timed out"
        lines = [x for x in (self.err + "\n" + self.out).splitlines() if x.strip() and "posthog" not in x]
        return "exit %s: %s" % (self.code, " | ".join(lines[-4:])[:500])


class Brev:
    def __init__(self, binary, home=None, call_timeout=60, create_timeout=180):
        self.binary, self.home = binary, home
        self.call_timeout, self.create_timeout = call_timeout, create_timeout

    def run(self, args, timeout=None, stdin=None):
        env = dict(os.environ)
        if self.home:
            env["HOME"] = self.home
        try:
            p = subprocess.Popen([self.binary] + args, env=env, stdin=subprocess.DEVNULL if stdin is None else subprocess.PIPE,
                                 stdout=subprocess.PIPE,
                                 stderr=subprocess.PIPE, text=True, errors="replace", start_new_session=True)
        except OSError as e:
            raise BrevError("cannot run the brev CLI: %s" % e) from None
        try:
            out, err = p.communicate(stdin, timeout=timeout or self.call_timeout)
            return Result(p.returncode, out, err)
        except subprocess.TimeoutExpired:
            try:
                os.killpg(p.pid, signal.SIGKILL)  # our own child only
            except ProcessLookupError:
                pass
            out, err = p.communicate()
            return Result(None, out or "", err or "", True)

    def list(self):
        r = self.run(["ls", "--json"])
        if r.code != 0:
            raise ListError("brev ls failed (%s)" % r.why())
        try:
            data = json.loads(r.out)
            rows = data["workspaces"]
            if rows is None:
                rows = []
            if not isinstance(rows, list) or not all(x["name"] and x["id"] for x in rows):
                raise ValueError
        except (ValueError, KeyError, TypeError):
            raise ListError("brev ls gave output that cannot be read") from None
        return rows

    @staticmethod
    def create_args(name, instance_type, script_path, disk_gb=0):
        """(arguments, stdin). The CLI takes a disk size only from a type list on stdin."""
        if not re.fullmatch(r"[A-Za-z0-9_][A-Za-z0-9_.-]*", instance_type):
            raise BrevError("exactly one instance type is allowed")
        args = ["create", name, "--startup-script", "@" + script_path, "--jupyter=false", "--detached"]
        if not disk_gb:
            return args + ["--type", instance_type], None
        return args + ["--stdin"], json.dumps([{"type": instance_type, "target_disk_gb": int(disk_gb)}])

    def dry_run(self, name, instance_type, script_path, disk_gb=0):
        args, stdin = self.create_args(name, instance_type, script_path, disk_gb)
        r = self.run(args + ["--dry-run"], stdin=stdin)
        want = "%s (%dGB disk)" % (instance_type, disk_gb) if disk_gb else instance_type
        if r.code != 0 or r.out.strip() != want:
            raise BrevError("dry run did not answer with exactly the allowed type (%s)" % r.why())

    def create(self, name, instance_type, script_path, disk_gb=0):
        args, stdin = self.create_args(name, instance_type, script_path, disk_gb)
        return self.run(args, self.create_timeout, stdin)

    def price(self, instance_type, disk_gb=0):
        """Dollars per hour, with the disk asked for where the provider bills it separately."""
        r = self.run(["search", "--json"])
        try:
            if r.code != 0:
                raise ValueError
            rows = [x for x in json.loads(r.out) if x["type"] == instance_type]
            if not rows:
                raise BrevError("%s is not offered right now (no capacity). Try again later." % instance_type)
            price = float(rows[0]["price_per_hour"])
            if not price > 0:
                raise ValueError
            price += float(rows[0].get("disk_price_per_gb_mo") or 0) * disk_gb / 730
        except (ValueError, KeyError, IndexError, TypeError):
            raise BrevError("could not read a live price for %s (%s)" % (instance_type, r.why())) from None
        return price

    def balance(self):
        r = self.run(["balance"])
        m = re.search(r"Credits:\s*\$(-?[0-9]+(?:\.[0-9]+)?)", r.out)
        if r.code != 0 or not m:
            raise BrevError("could not read the balance (%s)" % r.why())
        return float(m.group(1))

    def _port_json(self, args):
        r = self.run(args)
        if r.code != 0:
            raise BrevError("brev %s failed (%s)" % (" ".join(args[:2]), r.why()))
        try:
            return json.loads(r.out)
        except ValueError:
            raise BrevError("brev %s gave output that cannot be read" % " ".join(args[:2])) from None

    def http_endpoint(self, workspace_id, port):
        """The address of an already open public HTTP port, or "" if there is none."""
        rows = self._port_json(["ports", "ls", workspace_id, "--json"])
        for row in rows if isinstance(rows, list) else []:
            if isinstance(row, dict) and row.get("destination_port") == port \
                    and row.get("protocol") in ("HTTP", "HTTPS") and row.get("allow_public_unauthenticated"):
                return row.get("endpoint") or ""
        return ""

    def open_http_port(self, workspace_id, port):
        row = self._port_json(["ports", "open", workspace_id, str(port), "--protocol", "http", "--public", "--json"])
        if not isinstance(row, dict) or not row.get("endpoint"):
            raise BrevError("the port was opened but Brev returned no address")
        return row["endpoint"]

    # Second route for listing and deleting, on a different Brev host than the one `ls` also needs.
    def _rest(self, method, path):
        base = os.environ.get("BREV_API_URL", DEFAULT_API).rstrip("/")
        req = urllib.request.Request(base + path, method=method)
        req.add_header("Authorization", "Bearer " + os.environ.get("BREV_API_KEY", ""))
        req.add_header("User-Agent", "eval-runner")
        try:
            with urllib.request.urlopen(req, timeout=self.call_timeout) as r:
                return json.load(r)
        except (OSError, ValueError, http.client.HTTPException) as e:
            raise BrevError("REST %s failed: %s" % (method, type(e).__name__)) from None

    def rest_list(self):
        try:
            rows = []
            for org in self._rest("GET", "/api/organizations"):
                rows += self._rest("GET", "/api/organizations/%s/workspaces" % org["id"]) or []
            return [{"name": x["name"], "id": x["id"], "status": x.get("status", "")} for x in rows]
        except (KeyError, TypeError):
            raise ListError("REST list gave output that cannot be read") from None

    def delete(self, workspace_id):
        """Ask for deletion by CLI, then by REST. True only means a request was accepted."""
        r = self.run(["delete", workspace_id])
        if r.code == 0:
            return True, "cli accepted"
        try:
            self._rest("DELETE", "/api/workspaces/%s" % workspace_id)
            return True, "cli refused (%s); REST accepted" % r.why()
        except BrevError as e:
            return False, "cli: %s; %s" % (r.why(), e)
