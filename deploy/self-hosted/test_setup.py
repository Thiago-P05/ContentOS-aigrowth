import base64
import contextlib
import hashlib
import hmac
import importlib.util
import io
import json
import os
from pathlib import Path
import stat
import subprocess
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("setup", Path(__file__).with_name("setup.py"))
setup = importlib.util.module_from_spec(spec)
spec.loader.exec_module(setup)


class SetupTests(unittest.TestCase):
    def test_jwt_is_signed_for_expected_role(self):
        key = "a" * 64
        header, payload, signature = setup.jwt(key, "service_role").split(".")
        expected = setup.b64(hmac.new(key.encode(), (header + "." + payload).encode(), hashlib.sha256).digest())
        self.assertEqual(signature, expected)
        decoded = json.loads(base64.urlsafe_b64decode(payload + "=="))
        self.assertEqual(decoded["role"], "service_role")
        self.assertGreater(decoded["exp"], decoded["iat"])

    def test_ports_reject_any_drift(self):
        with tempfile.TemporaryDirectory() as tmp:
            config = Path(tmp) / "config.json"
            config.write_text(json.dumps({"services": {"db": {"ports": [{"published": "5432", "target": 5432}]}}}))
            with self.assertRaises(SystemExit), contextlib.redirect_stdout(io.StringIO()):
                setup.check_ports("supabase", config)

    def test_owner_secrets_only_in_stdin_and_uuid_persisted(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp) / "docker"
            folder.mkdir()
            (folder / ".env").write_text("SERVICE_ROLE_KEY=sensitive-key\n")
            response = type("Result", (), {"returncode": 0, "stdout": json.dumps({
                "id": "00000000-0000-4000-8000-000000000001", "email_confirmed_at": "yes"})})()
            with patch("builtins.input", return_value="owner@example.net"), \
                 patch.object(setup.getpass, "getpass", return_value="sensitive-password"), \
                 patch.object(setup.subprocess, "run", return_value=response) as run, \
                 contextlib.redirect_stdout(io.StringIO()) as out:
                setup.owner(folder)
            args, kwargs = run.call_args
            self.assertNotIn("sensitive", str(args))
            self.assertIn("sensitive-key", kwargs["input"])
            self.assertIn("sensitive-password", kwargs["input"])
            self.assertEqual(kwargs["timeout"], 30)
            self.assertNotIn("sensitive", out.getvalue())
            self.assertEqual((Path(tmp) / "owner.uuid").read_text(), "00000000-0000-4000-8000-000000000001\n")
            with self.assertRaises(SystemExit):
                setup.owner(folder)

    def test_owner_timeout_has_ambiguous_outcome_without_secret(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp) / "docker"
            folder.mkdir()
            (folder / ".env").write_text("SERVICE_ROLE_KEY=sensitive-key\n")
            with patch("builtins.input", return_value="owner@example.net"), \
                 patch.object(setup.getpass, "getpass", return_value="sensitive-password"), \
                 patch.object(setup.subprocess, "run", side_effect=subprocess.TimeoutExpired("docker", 30)):
                with self.assertRaises(SystemExit) as failure:
                    setup.owner(folder)
            self.assertIn("uncertain", str(failure.exception))
            self.assertNotIn("sensitive", str(failure.exception))
            self.assertFalse((Path(tmp) / "owner.uuid").exists())

    @unittest.skipIf(os.name == "nt", "POSIX permission bits required")
    def test_static_mounts_reject_private_mode(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            base = folder / "volumes"
            files = ["db/" + n + ".sql" for n in
                     ("realtime", "webhooks", "roles", "jwt", "_supabase", "logs", "pooler")]
            files += ["api/envoy/" + n for n in ("envoy.yaml", "cds.yaml", "lds.template.yaml", "docker-entrypoint.sh")]
            files += ["realtime/docker-entrypoint.sh", "pooler/pooler.exs", "functions/main/index.ts"]
            for name in files:
                path = base / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text("private-content-not-printed")
                path.chmod(0o644)
            for path in (base / "functions", base / "functions/main"):
                path.chmod(0o755)
            with contextlib.redirect_stdout(io.StringIO()) as out:
                setup.check_mounts(folder)
            self.assertNotIn("private-content-not-printed", out.getvalue())
            (base / "db/roles.sql").chmod(0o600)
            with self.assertRaises(SystemExit):
                setup.check_mounts(folder)

    def test_static_mount_rejects_simulated_private_file(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            (folder / "volumes/functions").mkdir(parents=True)
            with patch.object(Path, "lstat", return_value=SimpleNamespace(st_mode=stat.S_IFREG | 0o600)):
                with self.assertRaises(SystemExit) as failure:
                    setup.check_mounts(folder)
            self.assertIn("lacks other read", str(failure.exception))

    def test_rejects_invalid_domains(self):
        for value in ("https://example.net", "example.net:443", "example.net/path", "localhost"):
            with self.assertRaises(SystemExit):
                setup.domain(value)


if __name__ == "__main__":
    unittest.main()
