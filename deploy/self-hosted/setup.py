#!/usr/bin/env python3
"""Fresh-only private configuration and private Auth Admin bootstrap (Linux)."""
import base64
import getpass
import hashlib
import hmac
import json
import os
from pathlib import Path
import re
import secrets
import stat
import subprocess
import sys
import time
import uuid
from urllib.parse import urlsplit

os.umask(0o077)
ROOT = Path(__file__).resolve().parents[2]
PIN = "a2e41ea71b65622ee64fc7a6e08030beea6e435d"


def fail(message):
    raise SystemExit(message)


def private_write(path, value):
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as file:
        file.write(value)


def read_env(path):
    result = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        if re.match(r"^[A-Z][A-Z0-9_]*=", line):
            key, value = line.split("=", 1)
            if key in result:
                fail("Duplicate key in private env; stop.")
            result[key] = value.strip('"')
    return result


def b64(data):
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def jwt(secret, role):
    now = int(time.time())
    head = b64(b'{"alg":"HS256","typ":"JWT"}')
    payload = b64(json.dumps({"iss": "supabase-demo", "role": role,
                              "iat": now, "exp": now + 10 * 365 * 86400},
                             separators=(",", ":")).encode())
    body = f"{head}.{payload}"
    return body + "." + b64(hmac.new(secret.encode(), body.encode(), hashlib.sha256).digest())


def domain(value):
    if len(value) > 253 or not re.fullmatch(r"(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}", value):
        fail("Use distinct lowercase public DNS names without scheme, port or path.")
    return value


def parse_https_origin(value, label):
    try:
        parts = urlsplit(value)
        port = parts.port
    except ValueError:
        fail(label + " is not a valid HTTPS origin.")
    if (parts.scheme != "https" or parts.netloc != parts.hostname or port is not None
            or parts.path or parts.query or parts.fragment or not parts.hostname):
        fail(label + " must be a bare lowercase HTTPS origin without credentials, port, path, query or fragment.")
    domain(parts.hostname)
    return value


def mcp_url(site_url, server_url):
    site = parse_https_origin(site_url, "SITE_URL")
    if server_url != site + "/mcp":
        fail("MCP_SERVER_URL must be exactly SITE_URL + '/mcp'.")
    try:
        parts = urlsplit(server_url)
        port = parts.port
    except ValueError:
        fail("MCP_SERVER_URL is not a valid HTTPS endpoint.")
    if (parts.scheme != "https" or parts.netloc != parts.hostname or port is not None
            or parts.path != "/mcp" or parts.query or parts.fragment
            or parts.username or parts.password or not parts.hostname):
        fail("MCP_SERVER_URL must be an exact lowercase HTTPS /mcp URL without credentials, port, query or extra path.")
    domain(parts.hostname)
    return server_url


def redirect_uri(value):
    if not value or any(ord(ch) < 0x21 or ord(ch) == 0x7f for ch in value):
        fail("Redirect URI must be a non-empty URL without spaces or control characters.")
    if "*" in value:
        fail("Redirect URI must not contain wildcards.")
    try:
        parts = urlsplit(value)
        port = parts.port
    except ValueError:
        fail("Redirect URI is not a valid URL.")
    if parts.username is not None or parts.password is not None or parts.fragment:
        fail("Redirect URI must not include credentials or a fragment.")
    if not parts.hostname:
        fail("Redirect URI must include a host.")
    if parts.scheme == "https":
        return value
    if parts.scheme == "http" and parts.hostname in ("127.0.0.1", "localhost") and port is not None:
        return value
    fail("Redirect URI must use HTTPS or http://127.0.0.1|localhost with an explicit port.")


def client_name(value):
    value = value.strip()
    if not 1 <= len(value) <= 100:
        fail("Client name must be 1 to 100 characters.")
    if any(ord(ch) < 0x20 or ord(ch) == 0x7f for ch in value):
        fail("Client name must not contain control characters.")
    return value


def init(folder, app_domain, api_domain):
    app_domain, api_domain = domain(app_domain), domain(api_domain)
    if app_domain == api_domain:
        fail("The two DNS names must differ.")
    folder = folder.resolve()
    if folder == ROOT or ROOT in folder.parents:
        fail("The Supabase directory must be outside the repository.")
    marker = folder.parent / "supabase-commit.txt"
    if not marker.is_file() or marker.read_text().strip() != PIN:
        fail("Missing verified commit marker; follow the documented archive procedure.")
    env = folder / ".env"
    if env.exists():
        fail("Refusing to overwrite existing Supabase .env.")
    template = (folder / ".env.example").read_text(encoding="utf-8")
    secret = secrets.token_hex(32)
    vals = {
        "POSTGRES_PASSWORD": secrets.token_hex(32), "JWT_SECRET": secret,
        "ANON_KEY": jwt(secret, "anon"), "SERVICE_ROLE_KEY": jwt(secret, "service_role"),
        "DASHBOARD_USERNAME": "admin", "DASHBOARD_PASSWORD": secrets.token_hex(32),
        "SECRET_KEY_BASE": secrets.token_hex(64), "REALTIME_DB_ENC_KEY": secrets.token_hex(8),
        "VAULT_ENC_KEY": secrets.token_hex(16), "PG_META_CRYPTO_KEY": secrets.token_hex(32),
        "LOGFLARE_PUBLIC_ACCESS_TOKEN": secrets.token_hex(32),
        "LOGFLARE_PRIVATE_ACCESS_TOKEN": secrets.token_hex(32),
        "S3_PROTOCOL_ACCESS_KEY_ID": secrets.token_hex(16),
        "S3_PROTOCOL_ACCESS_KEY_SECRET": secrets.token_hex(32),
        "MINIO_ROOT_PASSWORD": secrets.token_hex(32), "POOLER_TENANT_ID": secrets.token_hex(16),
        "SMTP_ADMIN_EMAIL": "noreply@" + app_domain, "SMTP_HOST": "localhost",
        "SMTP_USER": secrets.token_hex(16), "SMTP_PASS": secrets.token_hex(32),
        "SMTP_SENDER_NAME": "ContentOS", "OPENAI_API_KEY": "",
        "SUPABASE_PUBLIC_URL": "https://" + api_domain,
        "API_EXTERNAL_URL": "https://" + api_domain + "/auth/v1",
        "SITE_URL": "https://" + app_domain, "DISABLE_SIGNUP": "true",
        "ENABLE_PHONE_SIGNUP": "false", "ENABLE_ANONYMOUS_USERS": "false",
        "PROXY_DOMAIN": api_domain, "CERTBOT_EMAIL": "noreply@" + app_domain,
    }
    for key, value in vals.items():
        template, count = re.subn(r"(?m)^" + key + r"=.*$", lambda _: key + "=" + value, template)
        if count != 1:
            fail("Upstream env template drift; refusing configuration: " + key)
    private_write(env, template)
    print("Private Supabase .env created. SMTP is intentionally nonfunctional until configured.")


def compose(folder):
    return ["docker", "compose", "--project-directory", str(folder), "--env-file", str(folder / ".env"),
            "-f", str(folder / "docker-compose.yml"), "-f", str(ROOT / "deploy/self-hosted/supabase.override.yaml")]


def owner(folder):
    folder = folder.resolve()
    target = folder.parent / "owner.uuid"
    if target.exists():
        fail("owner.uuid already exists; do not create another owner.")
    email = input("Owner email: ").strip()
    password = getpass.getpass("Owner password (save in password manager): ")
    if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email) or len(password) < 12:
        fail("Invalid email or password shorter than 12 characters.")
    key = read_env(folder / ".env")["SERVICE_ROLE_KEY"]
    body = json.dumps({"email": email, "password": password, "email_confirm": True}, separators=(",", ":"))
    # Curl config is stdin, not argv; config quoting prevents injection.
    def quote(s):
        return '"' + s.replace('\\', '\\\\').replace('"', '\\"') + '"'
    config = ("silent\nshow-error\nfail\nmax-time = 20\n"
              "url = \"http://auth:9999/admin/users\"\n"
              "header = " + quote("Authorization: Bearer " + key) + "\n"
              "header = \"Content-Type: application/json\"\n"
              "data = " + quote(body) + "\n")
    try:
        p = subprocess.run(compose(folder) + ["exec", "-T", "supavisor", "curl", "--config", "-"],
                           input=config, text=True, capture_output=True, timeout=30)
    except subprocess.TimeoutExpired:
        fail("Admin request timed out; result uncertain. Inspect Auth privately before retrying.")
    if p.returncode:
        fail("Admin request failed or result uncertain; inspect Auth privately before retrying; no response logged.")
    try:
        parsed = json.loads(p.stdout)
        user_id = str(uuid.UUID(parsed["id"]))
        if not parsed.get("email_confirmed_at"):
            raise ValueError()
    except (ValueError, KeyError, TypeError):
        fail("Admin response invalid or unconfirmed; inspect Auth privately before retrying.")
    private_write(target, user_id + "\n")
    print("Owner UUID saved privately; password was not saved.")


def check_mounts(folder):
    # Check static bind sources, not mutable storage/PGDATA nor private env files.
    files = ["db/" + n + ".sql" for n in
             ("realtime", "webhooks", "roles", "jwt", "_supabase", "logs", "pooler")]
    files += ["api/envoy/" + n for n in ("envoy.yaml", "cds.yaml", "lds.template.yaml", "docker-entrypoint.sh")]
    files += ["realtime/docker-entrypoint.sh", "pooler/pooler.exs"]
    base = folder / "volumes"
    paths = [base / name for name in files]
    functions = base / "functions"
    if not functions.is_dir():
        fail("Missing functions bind source; stop.")
    paths += [functions, *functions.rglob("*")]
    for path in paths:
        info = path.lstat()
        if stat.S_ISDIR(info.st_mode):
            if info.st_mode & 0o005 != 0o005:
                fail("Bind source directory lacks other read/traverse permissions; stop.")
        elif stat.S_ISREG(info.st_mode):
            if not info.st_mode & 0o004:
                fail("Bind source file lacks other read permission; stop.")
            with path.open("rb") as source:
                source.read(1)  # Verify access without printing file contents.
        else:
            fail("Unexpected bind source type; stop.")
    print("Static bind source modes and reads accepted; runtime access still requires smoke.")


def app(folder):
    folder = folder.resolve()
    env = read_env(folder / ".env")
    user_id = str(uuid.UUID((folder.parent / "owner.uuid").read_text().strip()))
    api, site = env["SUPABASE_PUBLIC_URL"], env["SITE_URL"]
    domain(api.removeprefix("https://")); domain(site.removeprefix("https://"))
    if not api.startswith("https://") or not site.startswith("https://") or api == site:
        fail("Expected distinct HTTPS origins.")
    vals = {"CONTENTOS_DOMAIN": site[8:], "SUPABASE_DOMAIN": api[8:], "APP_URL": site,
            "MCP_SERVER_URL": site + "/mcp", "ALLOWED_USER_ID": user_id,
            "CONTENTOS_ENABLE_SIGNUP": "false", "SUPABASE_URL": api,
            "NEXT_PUBLIC_SUPABASE_URL": api, "NEXT_PUBLIC_SUPABASE_ANON_KEY": env["ANON_KEY"],
            "SUPABASE_SERVICE_ROLE_KEY": env["SERVICE_ROLE_KEY"],
            "CONNECTION_ENCRYPTION_SECRET": secrets.token_hex(32), "CRON_SECRET": secrets.token_hex(32)}
    private_write(folder.parent / "app.env", "".join(k + "=" + v + "\n" for k, v in vals.items()))
    print("Private app.env created. Keep it and the Supabase .env in backups.")


def mcp(folder):
    folder = folder.resolve()
    supabase_env = read_env(folder / ".env")
    app_env = read_env(folder.parent / "app.env")
    site = parse_https_origin(supabase_env["SITE_URL"], "SITE_URL")
    if app_env.get("APP_URL") != site:
        fail("app.env APP_URL must match SITE_URL; rerun setup.py app.")
    url = mcp_url(site, app_env["MCP_SERVER_URL"])
    psql = compose(folder) + ["exec", "-T", "-e", "PGOPTIONS=-c search_path=public,extensions",
                              "db", "psql", "-X", "-U", "postgres", "-d", "postgres",
                              "-v", "ON_ERROR_STOP=1"]
    script = ("\\set mcp_url '" + url + "'\n"
              "insert into public.mcp_settings (id, server_url) values (true, :'mcp_url') "
              "on conflict (id) do update set server_url = excluded.server_url;\n")
    try:
        p = subprocess.run(psql, input=script, text=True, capture_output=True, timeout=30)
    except subprocess.TimeoutExpired:
        fail("mcp_settings update timed out; aplicá el bootstrap y verificá que la migración mcp_oauth_hook esté aplicada.")
    if p.returncode:
        fail("No se pudo configurar mcp_settings; aplicá el bootstrap y verificá que la migración mcp_oauth_hook esté aplicada.")
    try:
        p = subprocess.run(psql + ["-t", "-A", "-c", "select server_url from public.mcp_settings where id;"],
                           text=True, capture_output=True, timeout=30)
    except subprocess.TimeoutExpired:
        fail("mcp_settings verification timed out; inspect the database privately.")
    if p.returncode or p.stdout.strip() != url:
        fail("mcp_settings verification failed; inspect the database privately.")
    print("MCP server URL configured: " + url)


def mcp_client(folder):
    folder = folder.resolve()
    supabase_env = read_env(folder / ".env")
    app_env = read_env(folder.parent / "app.env")
    site = parse_https_origin(supabase_env["SITE_URL"], "SITE_URL")
    api = parse_https_origin(supabase_env["SUPABASE_PUBLIC_URL"], "SUPABASE_PUBLIC_URL")
    url = mcp_url(site, app_env["MCP_SERVER_URL"])
    name = client_name(input("Client name: "))
    redirect = redirect_uri(input("Redirect URI: ").strip())
    kind = input("Client type [public]: ").strip().lower() or "public"
    if kind not in ("public", "confidential"):
        fail("Client type must be public or confidential.")
    method = "none" if kind == "public" else "client_secret_basic"
    target = folder.parent / "mcp-client.json"
    if target.exists():
        fail("mcp-client.json already exists; refusing to overwrite. Revoke or rename it explicitly first.")
    key = supabase_env["SERVICE_ROLE_KEY"]
    # Auth v2.199.0 requires client_name; name is kept as a harmless alias.
    body = json.dumps({"name": name, "client_name": name, "redirect_uris": [redirect],
                       "client_type": kind, "token_endpoint_auth_method": method},
                      separators=(",", ":"))

    def quote(s):
        return '"' + s.replace('\\', '\\\\').replace('"', '\\"') + '"'

    config = ("silent\nshow-error\nfail\nmax-time = 20\n"
              "url = \"http://auth:9999/admin/oauth/clients\"\n"
              "header = " + quote("Authorization: Bearer " + key) + "\n"
              "header = " + quote("apikey: " + key) + "\n"
              "header = \"Content-Type: application/json\"\n"
              "data = " + quote(body) + "\n")
    try:
        p = subprocess.run(compose(folder) + ["exec", "-T", "supavisor", "curl", "--config", "-"],
                           input=config, text=True, capture_output=True, timeout=30)
    except subprocess.TimeoutExpired:
        fail("OAuth client registration timed out; it may have been created. Inspect Auth privately before retrying.")
    if p.returncode:
        fail("OAuth client registration failed or is uncertain; it may have been created. No response logged.")
    try:
        parsed = json.loads(p.stdout)
        client_id = str(uuid.UUID(parsed["client_id"]))
        issued_name = parsed.get("client_name") or parsed.get("name") or name
        if not isinstance(issued_name, str):
            raise ValueError()
        secret = parsed.get("client_secret")
        if kind == "confidential" and (not isinstance(secret, str) or not secret):
            raise ValueError()
        if secret is not None and (not isinstance(secret, str) or not secret):
            raise ValueError()
    except (ValueError, KeyError, TypeError):
        fail("OAuth client response invalid or unconfirmed; it may have been created. Inspect Auth privately before retrying.")
    record = {"client_id": client_id, "name": issued_name, "redirect_uris": [redirect],
              "authorization_server": api + "/auth/v1", "mcp_server_url": url,
              "token_endpoint_auth_method": method}
    if secret:
        record["client_secret"] = secret
    private_write(target, json.dumps(record, indent=2) + "\n")
    print("OAuth client saved privately at " + str(target) + "; client_id: " + client_id)


def auth_keys(folder):
    folder = folder.resolve()
    script = folder / "utils/add-new-auth-keys.sh"
    if not script.is_file():
        fail("Missing $SB/utils/add-new-auth-keys.sh; use the verified Supabase archive from the documented pin.")
    try:
        p = subprocess.run(["sh", str(script), "--update-env"], cwd=str(folder),
                           capture_output=True, text=True, timeout=120)
    except subprocess.TimeoutExpired:
        fail("Auth key generation timed out; inspect the Supabase directory privately before retrying.")
    if p.returncode:
        fail("Auth key generation failed; inspect the Supabase directory privately. No output was logged.")
    try:
        p = subprocess.run(compose(folder) + ["config", "--services"],
                           capture_output=True, text=True, timeout=60)
    except subprocess.TimeoutExpired:
        fail("Compose service discovery timed out; inspect Compose privately.")
    if p.returncode:
        fail("Compose service discovery failed; inspect Compose privately.")
    services = set(p.stdout.split())
    targets = [name for name in ("auth", "rest", "realtime", "storage", "functions") if name in services]
    if not targets:
        fail("Expected Auth-related services were not found; inspect Compose privately.")
    try:
        p = subprocess.run(compose(folder) + ["up", "-d", "--force-recreate", *targets],
                           capture_output=True, text=True, timeout=300)
    except subprocess.TimeoutExpired:
        fail("Service recreation timed out; inspect Docker privately before retrying.")
    if p.returncode:
        fail("Service recreation failed; inspect Docker privately. No output was logged.")
    print("Auth signing keys generated and Auth-related services recreated. Verify JWKS at /auth/v1/.well-known/jwks.json; no keys were printed.")


def check_ports(kind, config_file, env_file=None):
    data = json.loads(Path(config_file).read_text(encoding="utf-8-sig"))
    found = []
    for service, cfg in data["services"].items():
        for port in cfg.get("ports", []):
            found.append((service, str(port.get("published", "")), str(port.get("target", "")), port.get("protocol", "tcp")))
    expected = [] if kind == "supabase" else [("proxy", "80", "80", "tcp"),
              ("proxy", "443", "443", "tcp"), ("proxy", "443", "443", "udp")]
    if sorted(found) != sorted(expected):
        fail("Port configuration drift: refuse to start. Inspect config privately.")
    if env_file is not None:
        env = read_env(Path(env_file))
        services = data["services"]
        def require(service, key, value):
            if services[service].get("environment", {}).get(key) != value:
                fail("Resolved environment drift: refuse to start. Inspect config privately.")
        if kind == "supabase":
            require("db", "POSTGRES_PASSWORD", env["POSTGRES_PASSWORD"])
            require("auth", "GOTRUE_JWT_SECRET", env["JWT_SECRET"])
            require("auth", "GOTRUE_DISABLE_SIGNUP", "true")
            require("auth", "GOTRUE_EXTERNAL_ANONYMOUS_USERS_ENABLED", "false")
            require("auth", "GOTRUE_EXTERNAL_PHONE_ENABLED", "false")
            require("auth", "GOTRUE_SITE_URL", env["SITE_URL"])
            require("auth", "API_EXTERNAL_URL", env["API_EXTERNAL_URL"])
            require("auth", "GOTRUE_OAUTH_SERVER_ENABLED", "true")
            require("auth", "GOTRUE_OAUTH_SERVER_AUTHORIZATION_PATH", "/oauth/consent")
            require("auth", "GOTRUE_OAUTH_SERVER_ALLOW_DYNAMIC_REGISTRATION", "false")
            require("auth", "GOTRUE_HOOK_CUSTOM_ACCESS_TOKEN_ENABLED", "true")
            require("auth", "GOTRUE_HOOK_CUSTOM_ACCESS_TOKEN_URI", "pg-functions://postgres/public/custom_access_token_hook")
            for key in ("ANON_KEY", "SERVICE_ROLE_KEY", "SUPABASE_PUBLIC_URL"):
                require("api-gw", key, env[key])
            require("storage", "STORAGE_PUBLIC_URL", env["SUPABASE_PUBLIC_URL"])
        else:
            for key in ("APP_URL", "SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "ALLOWED_USER_ID", "CONTENTOS_ENABLE_SIGNUP", "CRON_SECRET"):
                require("app", key, env[key])
            for key in ("CONTENTOS_DOMAIN", "SUPABASE_DOMAIN"):
                require("proxy", key, env[key])
            require("tick", "CRON_SECRET", env["CRON_SECRET"])
            for service in ("app", "tick"):
                args = services[service]["build"]["args"]
                for key in ("NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"):
                    if args.get(key) != env[key]:
                        fail("Resolved build arguments drift: refuse to start.")
            if env["CONTENTOS_ENABLE_SIGNUP"] != "false" or env["SUPABASE_URL"] != env["NEXT_PUBLIC_SUPABASE_URL"]:
                fail("Unsafe app configuration; refuse to start.")
    print("Port configuration accepted: " + kind)


if __name__ == "__main__":
    try:
        if len(sys.argv) == 5 and sys.argv[1] == "init":
            init(Path(sys.argv[2]), sys.argv[3], sys.argv[4])
        elif len(sys.argv) == 3 and sys.argv[1] == "owner":
            owner(Path(sys.argv[2]))
        elif len(sys.argv) == 3 and sys.argv[1] == "app":
            app(Path(sys.argv[2]))
        elif len(sys.argv) == 3 and sys.argv[1] == "mcp":
            mcp(Path(sys.argv[2]))
        elif len(sys.argv) == 3 and sys.argv[1] == "mcp-client":
            mcp_client(Path(sys.argv[2]))
        elif len(sys.argv) == 3 and sys.argv[1] == "auth-keys":
            auth_keys(Path(sys.argv[2]))
        elif len(sys.argv) == 3 and sys.argv[1] == "check-mounts":
            check_mounts(Path(sys.argv[2]))
        elif len(sys.argv) == 5 and sys.argv[1] == "check-ports" and sys.argv[2] in ("supabase", "app"):
            check_ports(sys.argv[2], sys.argv[3], sys.argv[4])
        else:
            fail("Usage: setup.py init SUPABASE_DOCKER APP_DOMAIN API_DOMAIN | owner|app|mcp|mcp-client|auth-keys|check-mounts SUPABASE_DOCKER | check-ports supabase|app CONFIG_JSON ENV_FILE")
    except (OSError, KeyError, ValueError, subprocess.SubprocessError):
        fail("Setup failed; inspect local files and service state privately. No secrets printed.")
