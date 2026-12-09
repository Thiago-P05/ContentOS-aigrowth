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


    def test_mcp_url_requires_exact_site_endpoint(self):
        site = "https://app.example.com"
        url = site + "/mcp"
        self.assertEqual(setup.mcp_url(site, url), url)
        invalid = [
            ("https://app.example.com/", url),
            (site, url + "/"),
            (site, "https://app.example.com:443/mcp"),
            (site, "https://app.example.com/mcp?x=1"),
            (site, "https://app.example.com/mcp#fragment"),
            (site, "http://app.example.com/mcp"),
            (site, "https://other.example.com/mcp"),
            (site, "https://app.example.com/other"),
            (site, "https://user@app.example.com/mcp"),
            ("https://app.example.com/path", url),
        ]
        for invalid_site, invalid_url in invalid:
            with self.subTest(site=invalid_site, url=invalid_url), self.assertRaises(SystemExit):
                setup.mcp_url(invalid_site, invalid_url)

    def test_mcp_upsert_uses_stdin_and_verifies_without_secret(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp) / "docker"
            folder.mkdir()
            site = "https://app.example.com"
            url = site + "/mcp"
            (folder / ".env").write_text(
                "SITE_URL=" + site + "\nSUPABASE_PUBLIC_URL=https://api.example.com\n"
                "SERVICE_ROLE_KEY=sensitive-key\n")
            (folder.parent / "app.env").write_text(
                "APP_URL=" + site + "\nMCP_SERVER_URL=" + url + "\n")
            responses = [SimpleNamespace(returncode=0, stdout=""),
                         SimpleNamespace(returncode=0, stdout=url + "\n")]
            with patch.object(setup.subprocess, "run", side_effect=responses) as run, \
                 contextlib.redirect_stdout(io.StringIO()) as out:
                setup.mcp(folder)
            self.assertEqual(run.call_count, 2)
            upsert, verify = run.call_args_list
            self.assertIn("db", upsert.args[0])
            self.assertIn("psql", upsert.args[0])
            self.assertEqual(upsert.kwargs["timeout"], 30)
            self.assertTrue(upsert.kwargs["capture_output"])
            self.assertIn("insert into public.mcp_settings", upsert.kwargs["input"])
            self.assertIn(":'mcp_url'", upsert.kwargs["input"])
            self.assertIn(url, upsert.kwargs["input"])
            self.assertIn("select server_url from public.mcp_settings", verify.args[0][-1])
            self.assertNotIn("sensitive", str(upsert.args[0]))
            self.assertNotIn("sensitive", out.getvalue())
            self.assertIn(url, out.getvalue())

    def test_redirect_uri_rejects_unsafe_or_non_loopback_http(self):
        good = [
            "https://client.example/callback",
            "https://client.example/callback?state=1",
            "http://127.0.0.1:3000/callback",
            "http://localhost:8080/callback",
        ]
        for value in good:
            self.assertEqual(setup.redirect_uri(value), value)
        bad = [
            "",
            "http://client.example:8080/callback",
            "http://localhost/callback",
            "https://user:pass@client.example/callback",
            "https://client.example/callback#fragment",
            "https://client.example/callback*",
            "https://client.example/callback with space",
        ]
        for value in bad:
            with self.subTest(value=value), self.assertRaises(SystemExit):
                setup.redirect_uri(value)

    def test_mcp_client_public_confidential_and_secret_never_printed(self):
        cases = [
            ("public", "none", None),
            ("", "none", None),
            ("confidential", "client_secret_basic", "sensitive-secret"),
        ]
        for kind, method, secret in cases:
            with self.subTest(kind=kind or "default-public"), tempfile.TemporaryDirectory() as tmp:
                folder = Path(tmp) / "docker"
                folder.mkdir()
                site = "https://app.example.com"
                url = site + "/mcp"
                (folder / ".env").write_text(
                    "SITE_URL=" + site + "\nSUPABASE_PUBLIC_URL=https://api.example.com\n"
                    "SERVICE_ROLE_KEY=sensitive-key\n")
                (folder.parent / "app.env").write_text(
                    "APP_URL=" + site + "\nMCP_SERVER_URL=" + url + "\n")
                response = {"client_id": "00000000-0000-4000-8000-000000000001",
                            "client_name": "Agent", "client_type": kind or "public",
                            "token_endpoint_auth_method": method}
                if secret:
                    response["client_secret"] = secret
                with patch("builtins.input",
                           side_effect=["Agent", "https://client.example/callback", kind]), \
                     patch.object(setup.subprocess, "run",
                                  return_value=SimpleNamespace(returncode=0, stdout=json.dumps(response))) as run, \
                     contextlib.redirect_stdout(io.StringIO()) as out:
                    setup.mcp_client(folder)
                args, kwargs = run.call_args
                self.assertIn("supavisor", args[0])
                self.assertEqual(kwargs["timeout"], 30)
                self.assertTrue(kwargs["capture_output"])
                self.assertNotIn("sensitive-key", str(args[0]))
                self.assertIn("sensitive-key", kwargs["input"])
                self.assertNotIn("sensitive-secret", out.getvalue())
                data_line = next(line for line in kwargs["input"].splitlines() if line.startswith("data = "))
                body = json.loads(json.loads(data_line[len("data = "):]))
                self.assertEqual(body["name"], "Agent")
                self.assertEqual(body["client_name"], "Agent")
                self.assertEqual(body["redirect_uris"], ["https://client.example/callback"])
                self.assertEqual(body["client_type"], kind or "public")
                self.assertEqual(body["token_endpoint_auth_method"], method)
                record = json.loads((folder.parent / "mcp-client.json").read_text())
                self.assertEqual(record["client_id"], "00000000-0000-4000-8000-000000000001")
                self.assertEqual(record["name"], "Agent")
                self.assertEqual(record["redirect_uris"], ["https://client.example/callback"])
                self.assertEqual(record["authorization_server"], "https://api.example.com/auth/v1")
                self.assertEqual(record["mcp_server_url"], url)
                self.assertEqual(record["token_endpoint_auth_method"], method)
                self.assertEqual(record.get("client_secret"), secret)
                if secret is None:
                    self.assertNotIn("client_secret", record)
                if os.name != "nt":
                    self.assertEqual(stat.S_IMODE((folder.parent / "mcp-client.json").stat().st_mode), 0o600)

    def test_mcp_client_refuses_to_overwrite_json(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp) / "docker"
            folder.mkdir()
            site = "https://app.example.com"
            (folder / ".env").write_text(
                "SITE_URL=" + site + "\nSUPABASE_PUBLIC_URL=https://api.example.com\n"
                "SERVICE_ROLE_KEY=sensitive-key\n")
            (folder.parent / "app.env").write_text(
                "APP_URL=" + site + "\nMCP_SERVER_URL=" + site + "/mcp\n")
            (folder.parent / "mcp-client.json").write_text("{}")
            with patch("builtins.input", side_effect=["Agent", "https://client.example/callback", "public"]), \
                 patch.object(setup.subprocess, "run") as run:
                with self.assertRaises(SystemExit) as failure:
                    setup.mcp_client(folder)
            self.assertIn("refusing to overwrite", str(failure.exception))
            run.assert_not_called()

    def test_auth_keys_requires_verified_script(self):
        with tempfile.TemporaryDirectory() as tmp:
            with patch.object(setup.subprocess, "run") as run:
                with self.assertRaises(SystemExit) as failure:
                    setup.auth_keys(Path(tmp))
            self.assertIn("add-new-auth-keys.sh", str(failure.exception))
            run.assert_not_called()

    def test_auth_keys_runs_script_and_recreates_only_known_services(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp) / "docker"
            (folder / "utils").mkdir(parents=True)
            script = folder / "utils/add-new-auth-keys.sh"
            script.write_text("#!/bin/sh\n")
            responses = [
                SimpleNamespace(returncode=0, stdout="JWT_KEYS=super-secret\n", stderr=""),
                SimpleNamespace(returncode=0, stdout="db\nauth\nrest\nrealtime\nstorage\nfunctions\n", stderr=""),
                SimpleNamespace(returncode=0, stdout="", stderr=""),
            ]
            with patch.object(setup.subprocess, "run", side_effect=responses) as run, \
                 contextlib.redirect_stdout(io.StringIO()) as out:
                setup.auth_keys(folder)
            self.assertEqual(run.call_count, 3)
            first, services, recreate = run.call_args_list
            self.assertEqual(first.args[0], ["sh", str(script), "--update-env"])
            self.assertEqual(first.kwargs["cwd"], str(folder))
            self.assertTrue(first.kwargs["capture_output"])
            self.assertEqual(first.kwargs["timeout"], 120)
            self.assertEqual(services.args[0][-2:], ["config", "--services"])
            self.assertEqual(recreate.kwargs["timeout"], 300)
            self.assertEqual(recreate.args[0][-5:], ["auth", "rest", "realtime", "storage", "functions"])
            self.assertIn("--force-recreate", recreate.args[0])
            self.assertNotIn("db", recreate.args[0][-5:])
            self.assertNotIn("super-secret", out.getvalue())

    def test_check_ports_accepts_oauth_and_hook_environment(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            env = {
                "POSTGRES_PASSWORD": "pg-secret", "JWT_SECRET": "jwt-secret",
                "SITE_URL": "https://app.example.com",
                "API_EXTERNAL_URL": "https://api.example.com/auth/v1",
                "ANON_KEY": "anon-key", "SERVICE_ROLE_KEY": "service-key",
                "SUPABASE_PUBLIC_URL": "https://api.example.com",
            }
            auth_env = {
                "GOTRUE_JWT_SECRET": "jwt-secret", "GOTRUE_DISABLE_SIGNUP": "true",
                "GOTRUE_EXTERNAL_ANONYMOUS_USERS_ENABLED": "false",
                "GOTRUE_EXTERNAL_PHONE_ENABLED": "false",
                "GOTRUE_SITE_URL": "https://app.example.com",
                "API_EXTERNAL_URL": "https://api.example.com/auth/v1",
                "GOTRUE_OAUTH_SERVER_ENABLED": "true",
                "GOTRUE_OAUTH_SERVER_AUTHORIZATION_PATH": "/oauth/consent",
                "GOTRUE_OAUTH_SERVER_ALLOW_DYNAMIC_REGISTRATION": "false",
                "GOTRUE_HOOK_CUSTOM_ACCESS_TOKEN_ENABLED": "true",
                "GOTRUE_HOOK_CUSTOM_ACCESS_TOKEN_URI": "pg-functions://postgres/public/custom_access_token_hook",
            }
            config = {"services": {
                "db": {"environment": {"POSTGRES_PASSWORD": "pg-secret"}},
                "auth": {"environment": auth_env},
                "api-gw": {"environment": {"ANON_KEY": "anon-key", "SERVICE_ROLE_KEY": "service-key",
                                           "SUPABASE_PUBLIC_URL": "https://api.example.com"}},
                "storage": {"environment": {"STORAGE_PUBLIC_URL": "https://api.example.com"}},
            }}
            config_file = folder / "config.json"
            env_file = folder / ".env"
            config_file.write_text(json.dumps(config))
            env_file.write_text("".join(key + "=" + value + "\n" for key, value in env.items()))
            with contextlib.redirect_stdout(io.StringIO()) as out:
                setup.check_ports("supabase", config_file, env_file)
            self.assertIn("accepted", out.getvalue())
            auth_env["GOTRUE_HOOK_CUSTOM_ACCESS_TOKEN_URI"] = "http://localhost/hook"
            config_file.write_text(json.dumps(config))
            with self.assertRaises(SystemExit):
                setup.check_ports("supabase", config_file, env_file)
            auth_env["GOTRUE_HOOK_CUSTOM_ACCESS_TOKEN_URI"] = "pg-functions://postgres/public/custom_access_token_hook"
            auth_env["GOTRUE_OAUTH_SERVER_ENABLED"] = "false"
            config_file.write_text(json.dumps(config))
            with self.assertRaises(SystemExit):
                setup.check_ports("supabase", config_file, env_file)

    def test_mcp_psql_failure_mentions_bootstrap_without_secret(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp) / "docker"
            folder.mkdir()
            site = "https://app.example.com"
            (folder / ".env").write_text(
                "SITE_URL=" + site + "\nSUPABASE_PUBLIC_URL=https://api.example.com\n"
                "SERVICE_ROLE_KEY=sensitive-key\n")
            (folder.parent / "app.env").write_text(
                "APP_URL=" + site + "\nMCP_SERVER_URL=" + site + "/mcp\n")
            with patch.object(setup.subprocess, "run",
                              return_value=SimpleNamespace(returncode=1, stdout="")):
                with self.assertRaises(SystemExit) as failure:
                    setup.mcp(folder)
            message = str(failure.exception)
            self.assertIn("bootstrap", message)
            self.assertIn("mcp_oauth_hook", message)
            self.assertNotIn("sensitive", message)

    def test_mcp_client_timeout_is_ambiguous_and_writes_nothing(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp) / "docker"
            folder.mkdir()
            site = "https://app.example.com"
            (folder / ".env").write_text(
                "SITE_URL=" + site + "\nSUPABASE_PUBLIC_URL=https://api.example.com\n"
                "SERVICE_ROLE_KEY=sensitive-key\n")
            (folder.parent / "app.env").write_text(
                "APP_URL=" + site + "\nMCP_SERVER_URL=" + site + "/mcp\n")
            with patch("builtins.input",
                       side_effect=["Agent", "https://client.example/callback", "public"]), \
                 patch.object(setup.subprocess, "run",
                              side_effect=subprocess.TimeoutExpired("docker", 30)):
                with self.assertRaises(SystemExit) as failure:
                    setup.mcp_client(folder)
            message = str(failure.exception)
            self.assertIn("timed out", message)
            self.assertIn("created", message)
            self.assertFalse((folder.parent / "mcp-client.json").exists())

    def test_private_write_is_exclusive(self):
        with tempfile.TemporaryDirectory() as tmp:
            target = Path(tmp) / "secret"
            target.write_text("original")
            with self.assertRaises(FileExistsError):
                setup.private_write(target, "replacement")
            self.assertEqual(target.read_text(), "original")

    def test_client_name_rejects_invalid_values(self):
        for value in ("", "   ", "x" * 101, "bad\nname", "bad\x7fname"):
            with self.subTest(value=value), self.assertRaises(SystemExit):
                setup.client_name(value)

    def test_mcp_client_confidential_requires_secret(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp) / "docker"
            folder.mkdir()
            site = "https://app.example.com"
            (folder / ".env").write_text(
                "SITE_URL=" + site + "\nSUPABASE_PUBLIC_URL=https://api.example.com\n"
                "SERVICE_ROLE_KEY=sensitive-key\n")
            (folder.parent / "app.env").write_text(
                "APP_URL=" + site + "\nMCP_SERVER_URL=" + site + "/mcp\n")
            response = {
                "client_id": "00000000-0000-4000-8000-000000000001",
                "client_name": "Agent", "client_type": "confidential",
                "token_endpoint_auth_method": "client_secret_basic",
            }
            with patch("builtins.input",
                       side_effect=["Agent", "https://client.example/callback", "confidential"]), \
                 patch.object(setup.subprocess, "run",
                              return_value=SimpleNamespace(returncode=0, stdout=json.dumps(response))), \
                 contextlib.redirect_stdout(io.StringIO()) as out:
                with self.assertRaises(SystemExit) as failure:
                    setup.mcp_client(folder)
            self.assertIn("invalid or unconfirmed", str(failure.exception))
            self.assertFalse((folder.parent / "mcp-client.json").exists())
            self.assertNotIn("client_secret", out.getvalue())

if __name__ == "__main__":
    unittest.main()
