from __future__ import annotations

import argparse
import os
import socket
import secrets
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path


DEFAULT_REPOSITORY_URL = "https://github.com/qaflabindia/LENS-CE.git"
DEFAULT_INSTALL_DIR = Path.home() / ".lens" / "source"
CORE_SERVICES = ("postgres", "redis", "api", "client")
REQUIRED_ENV = {
    "JWT_SECRET": lambda: secrets.token_urlsafe(48),
    "JWT_REFRESH_SECRET": lambda: secrets.token_urlsafe(48),
    "LENS_SECRET_VAULT_KEY": lambda: secrets.token_hex(32),
}
PLACEHOLDER_VALUES = {
    "replace-with-strong-secret",
    "replace-with-strong-refresh-secret",
    "replace-with-stable-random-vault-key",
    "your-super-secret-jwt-key-change-in-production",
}
LOCAL_PORTS = {
    "api": 3000,
    "client": 5173,
    "postgres": 5433,
    "redis": 6379,
}


class LensCliError(RuntimeError):
    pass


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    command = args.command or "up"

    try:
        if command == "doctor":
            run_doctor(args)
        elif command == "bootstrap":
            repo_dir = bootstrap(args)
            print(f"LENS is configured at {repo_dir}")
        elif command == "install":
            repo_dir = bootstrap(args)
            print(f"LENS source and runtime configuration are ready at {repo_dir}")
        elif command == "up":
            repo_dir = bootstrap(args)
            if getattr(args, "pull", False):
                compose(repo_dir, ["pull", "postgres", "redis"])
            compose(repo_dir, ["up", "--build", "-d", *CORE_SERVICES])
            wait_seconds = getattr(args, "wait_seconds", 180)
            wait_for_http("http://localhost:3000/health", "API", wait_seconds)
            wait_for_http("http://localhost:5173", "UI", wait_seconds)
            print("LENS is running")
            print("  UI:  http://localhost:5173")
            print("  API: http://localhost:3000")
        elif command == "down":
            repo_dir = resolve_repo_dir(args, clone_if_missing=False)
            compose(repo_dir, ["down"])
        elif command == "status":
            repo_dir = resolve_repo_dir(args, clone_if_missing=False)
            compose(repo_dir, ["ps"])
        elif command == "logs":
            repo_dir = resolve_repo_dir(args, clone_if_missing=False)
            compose(repo_dir, ["logs", "--tail", str(args.tail), *args.services])
        elif command == "update":
            repo_dir = resolve_repo_dir(args, clone_if_missing=True)
            update_source(repo_dir)
        else:
            raise LensCliError(f"Unknown command: {command}")
    except LensCliError as exc:
        print(f"lens: {exc}", file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        print("\nlens: interrupted", file=sys.stderr)
        return 130

    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="lens",
        description="Install and run the LENS agentic command center locally.",
    )
    add_common_options(parser)

    subparsers = parser.add_subparsers(dest="command")

    install_parser = subparsers.add_parser("install", help="clone or locate the LENS source tree")
    add_common_options(install_parser, suppress_defaults=True)

    bootstrap_parser = subparsers.add_parser("bootstrap", help="configure source, env, runtime folders, and prerequisites")
    add_common_options(bootstrap_parser, suppress_defaults=True)

    up_parser = subparsers.add_parser("up", help="start the local LENS stack")
    add_common_options(up_parser, suppress_defaults=True)
    up_parser.add_argument("--wait-seconds", type=int, default=180, help="health-check timeout per endpoint")
    up_parser.add_argument("--pull", action="store_true", help="pull database/cache images before starting")

    down_parser = subparsers.add_parser("down", help="stop the local LENS stack")
    add_common_options(down_parser, suppress_defaults=True)

    status_parser = subparsers.add_parser("status", help="show Docker Compose service status")
    add_common_options(status_parser, suppress_defaults=True)

    logs_parser = subparsers.add_parser("logs", help="show Docker Compose logs")
    add_common_options(logs_parser, suppress_defaults=True)
    logs_parser.add_argument("services", nargs="*", help="optional service names")
    logs_parser.add_argument("--tail", type=int, default=120, help="number of recent log lines")

    update_parser = subparsers.add_parser("update", help="pull the installed LENS source tree")
    add_common_options(update_parser, suppress_defaults=True)

    doctor_parser = subparsers.add_parser("doctor", help="check local prerequisites")
    add_common_options(doctor_parser, suppress_defaults=True)

    return parser


def add_common_options(parser: argparse.ArgumentParser, *, suppress_defaults: bool = False) -> None:
    default_marker: str | None = argparse.SUPPRESS if suppress_defaults else None
    parser.add_argument(
        "--repo",
        default=default_marker if suppress_defaults else os.environ.get("LENS_REPO_DIR"),
        help="path to a LENS checkout; defaults to this checkout or ~/.lens/source",
    )
    parser.add_argument(
        "--repository-url",
        default=default_marker if suppress_defaults else os.environ.get("LENS_REPOSITORY_URL", DEFAULT_REPOSITORY_URL),
        help="Git URL used when the source tree must be cloned",
    )
    parser.add_argument(
        "--ref",
        default=default_marker if suppress_defaults else os.environ.get("LENS_REPOSITORY_REF"),
        help="optional Git branch or tag to checkout after clone",
    )
    parser.add_argument(
        "--no-update",
        action="store_true",
        default=argparse.SUPPRESS if suppress_defaults else False,
        help="do not fast-forward the managed checkout before configuring it",
    )


def resolve_repo_dir(args: argparse.Namespace, *, clone_if_missing: bool) -> Path:
    requested_repo = Path(args.repo).expanduser() if args.repo else None
    candidates = [requested_repo] if requested_repo else [Path.cwd(), package_checkout_root(), DEFAULT_INSTALL_DIR]

    for candidate in candidates:
        if candidate and is_lens_checkout(candidate):
            return candidate.resolve()

    repo_dir = requested_repo or DEFAULT_INSTALL_DIR
    if repo_dir.exists() and not is_lens_checkout(repo_dir):
        raise LensCliError(f"{repo_dir} exists but does not look like a LENS checkout")
    if not clone_if_missing:
        raise LensCliError(f"LENS source is not installed at {repo_dir}; run `lens install` first")

    clone_source(args.repository_url, args.ref, repo_dir)
    return repo_dir.resolve()


def bootstrap(args: argparse.Namespace) -> Path:
    ensure_host_prerequisites()
    repo_dir = resolve_repo_dir(args, clone_if_missing=True)
    update_managed_checkout(repo_dir, args)
    ensure_local_runtime_files(repo_dir)
    ensure_mock_fabric_mount(repo_dir)
    ensure_docker_ready()
    ensure_ports_available()
    return repo_dir


def package_checkout_root() -> Path:
    return Path(__file__).resolve().parents[2]


def is_lens_checkout(path: Path) -> bool:
    return (
        (path / "docker-compose.yml").is_file()
        and (path / "server" / "package.json").is_file()
        and (path / "client" / "package.json").is_file()
    )


def clone_source(repository_url: str, ref: str | None, repo_dir: Path) -> None:
    ensure_command("git")
    repo_dir.parent.mkdir(parents=True, exist_ok=True)

    command = ["git", "clone", "--depth", "1"]
    if ref:
        command.extend(["--branch", ref])
    command.extend([repository_url, str(repo_dir)])
    run(command)

    if ref and not branch_or_tag_exists(repo_dir, ref):
        run(["git", "fetch", "--depth", "1", "origin", ref], cwd=repo_dir)
        run(["git", "checkout", ref], cwd=repo_dir)


def branch_or_tag_exists(repo_dir: Path, ref: str) -> bool:
    result = subprocess.run(
        ["git", "rev-parse", "--verify", "--quiet", ref],
        cwd=repo_dir,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        check=False,
    )
    return result.returncode == 0


def update_source(repo_dir: Path) -> None:
    git_dir = repo_dir / ".git"
    if not git_dir.exists():
        raise LensCliError(f"{repo_dir} is not a Git checkout")
    run(["git", "pull", "--ff-only"], cwd=repo_dir)


def update_managed_checkout(repo_dir: Path, args: argparse.Namespace) -> None:
    if args.no_update or repo_dir != DEFAULT_INSTALL_DIR.resolve():
        return
    if (repo_dir / ".git").exists():
        update_source(repo_dir)


def ensure_local_runtime_files(repo_dir: Path) -> None:
    shared_dir = repo_dir / "shared"
    shared_dir.mkdir(parents=True, exist_ok=True)
    (repo_dir / "server" / "wallet").mkdir(parents=True, exist_ok=True)

    env_file = repo_dir / ".env"
    env_example = repo_dir / ".env.example"
    if env_file.exists():
        content = env_file.read_text(encoding="utf-8")
        created = False
    else:
        if not env_example.exists():
            raise LensCliError(".env.example is missing; cannot create local configuration")
        content = env_example.read_text(encoding="utf-8")
        created = True

    content, changed = ensure_env_values(content)
    if created or changed:
        env_file.write_text(content, encoding="utf-8")
        action = "Created" if created else "Updated"
        print(f"{action} local configuration at {env_file}")


def ensure_env_values(content: str) -> tuple[str, bool]:
    lines = content.splitlines()
    changed = False

    for key, factory in REQUIRED_ENV.items():
        replacement = f'{key}="{factory()}"'
        found = False
        for index, line in enumerate(lines):
            if not line.startswith(f"{key}="):
                continue
            found = True
            value = line.split("=", 1)[1].strip().strip('"').strip("'")
            if not value or value in PLACEHOLDER_VALUES:
                lines[index] = replacement
                changed = True
            break
        if not found:
            lines.append(replacement)
            changed = True

    if not content.endswith("\n"):
        changed = True

    return "\n".join(lines) + "\n", changed


def ensure_mock_fabric_mount(repo_dir: Path) -> None:
    connection_profile = (
        repo_dir.parent
        / "agentic-ledger"
        / "fabric-samples"
        / "test-network"
        / "organizations"
        / "peerOrganizations"
        / "org1.example.com"
        / "connection-org1.json"
    )
    if connection_profile.exists():
        return

    connection_profile.parent.mkdir(parents=True, exist_ok=True)
    connection_profile.write_text('{"name":"lens-local-mock","version":"1.0.0"}\n', encoding="utf-8")


def compose(repo_dir: Path, compose_args: list[str]) -> None:
    ensure_command("docker")
    command = ["docker", "compose", *compose_args]
    run(command, cwd=repo_dir)


def run_doctor(args: argparse.Namespace) -> None:
    print("LENS doctor")
    print_status("python", sys.version.split()[0])
    print_status("git", command_version(["git", "--version"]))
    print_status("docker", command_version(["docker", "--version"]))
    print_status("docker compose", command_version(["docker", "compose", "version"]))
    print_status("docker daemon", "ready" if docker_daemon_ready() else "not running")

    try:
        repo_dir = resolve_repo_dir(args, clone_if_missing=False)
    except LensCliError:
        print_status("source", "not installed")
    else:
        print_status("source", str(repo_dir))
        print_status(".env", "present" if (repo_dir / ".env").exists() else "missing")
        print_status("shared", "present" if (repo_dir / "shared").exists() else "missing")
        for service, port in LOCAL_PORTS.items():
            status = "available"
            if port_is_open(port) and not docker_container_is_running(f"lens_{service}"):
                status = "in use by another process"
            print_status(f"port {port}", status)


def print_status(label: str, value: str) -> None:
    print(f"  {label}: {value}")


def command_version(command: list[str]) -> str:
    executable = command[0]
    if not shutil.which(executable):
        return "missing"
    result = subprocess.run(command, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, check=False)
    if result.returncode != 0:
        return "unavailable"
    return result.stdout.strip()


def ensure_command(name: str) -> None:
    if not shutil.which(name):
        raise LensCliError(f"`{name}` is required but was not found on PATH")


def ensure_host_prerequisites() -> None:
    ensure_command("git")
    ensure_command("docker")
    compose_version = command_version(["docker", "compose", "version"])
    if compose_version in {"missing", "unavailable"}:
        raise LensCliError("Docker Compose v2 is required; install Docker Desktop or the Docker Compose plugin")


def ensure_docker_ready() -> None:
    if not docker_daemon_ready():
        raise LensCliError("Docker is installed but the daemon is not reachable; start Docker Desktop and run `lens` again")


def docker_daemon_ready() -> bool:
    if not shutil.which("docker"):
        return False
    result = subprocess.run(
        ["docker", "info"],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        check=False,
    )
    return result.returncode == 0


def ensure_ports_available() -> None:
    conflicts = []
    for service, port in LOCAL_PORTS.items():
        if port_is_open(port) and not docker_container_is_running(f"lens_{service}"):
            conflicts.append(f"{port} ({service})")
    if conflicts:
        joined = ", ".join(conflicts)
        raise LensCliError(f"required local ports are already in use: {joined}")


def port_is_open(port: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.settimeout(0.3)
        return sock.connect_ex(("127.0.0.1", port)) == 0


def docker_container_is_running(name: str) -> bool:
    if not shutil.which("docker"):
        return False
    result = subprocess.run(
        ["docker", "ps", "--filter", f"name=^/{name}$", "--format", "{{.Names}}"],
        text=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        check=False,
    )
    return name in result.stdout.splitlines()


def wait_for_http(url: str, label: str, timeout_seconds: int) -> None:
    deadline = time.monotonic() + timeout_seconds
    while time.monotonic() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=5) as response:
                if 200 <= response.status < 500:
                    print(f"{label} is reachable at {url}")
                    return
        except (OSError, urllib.error.URLError):
            time.sleep(3)

    raise LensCliError(f"{label} did not become reachable at {url} within {timeout_seconds} seconds")


def run(command: list[str], cwd: Path | None = None) -> None:
    display = " ".join(command)
    if cwd:
        print(f"$ {display}  [{cwd}]")
    else:
        print(f"$ {display}")
    env = os.environ.copy()
    if cwd:
        env["PWD"] = str(cwd)
    result = subprocess.run(command, cwd=cwd, env=env, check=False)
    if result.returncode != 0:
        raise LensCliError(f"command failed with exit code {result.returncode}: {display}")


if __name__ == "__main__":
    raise SystemExit(main())
