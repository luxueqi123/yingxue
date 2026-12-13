"""Exercise the production gateway with an isolated HTTP origin and no network."""
import subprocess
import sys
import tempfile
from email.parser import Parser
from pathlib import Path


ORIGIN = """
map $arg_test $policy {
    default "public, max-age=60";
    denied "no-store";
    changed "public, max-age=10";
    omitted "";
}
map $arg_test $fixture_cookie {
    default "";
    cookie "fixture=1; Path=/";
}
server {
    listen 127.0.0.1:8080;
    location / {
        add_header Cache-Control $policy always;
        add_header Set-Cookie $fixture_cookie always;
        if ($arg_test = failure) { return 503; }
        return 200 "{}";
    }
}
"""


def docker(*args):
    return subprocess.check_output(["docker", *args], text=True).strip()


def check(container):
    def request(path, method="GET"):
        raw = docker("exec", container, "curl", "-sS", "-D", "-", "-o", "/dev/null",
                     "-X", method, "http://127.0.0.1:3000" + path)
        status, fields = raw.split("\n", 1)
        assert status.split()[1] == ("503" if "test=failure" in path else "200"), (path, status)
        return Parser().parsestr(fields)

    for path in ("/api/public/creator-tools", "/api/public/creator-tools?surface=video-templates"):
        headers = request(path)
        assert headers.get_all("Cache-Control") == ["private, max-age=20, must-revalidate"]
        assert "Cookie" in headers.get_all("Vary")
    for path in ("/api/auth/session", "/api/public/membership-plans", "/api/workbench/tools",
                 "/api/health", "/api/public/creator-tools/private", "/api/public/creator-tools/"):
        assert request(path).get_all("Cache-Control") == ["private, no-store"], path
    catalog = "/api/public/creator-tools"
    for case in ("denied", "omitted", "failure", "changed", "cookie"):
        assert request(catalog + "?test=" + case).get_all("Cache-Control") == ["private, no-store"], case
    assert request(catalog, "POST").get_all("Cache-Control") == ["private, no-store"]
    for path in ("/toolbox", "/workbench/?category=shop", "/video-templates", "/ai-video-templates/one?clip=abc"):
        query = "?surface=video-templates" if "templates" in path else ""
        expected = f"<{catalog}{query}>; rel=preload; as=fetch; crossorigin=anonymous"
        assert request(path).get_all("Link") == [expected], path
    for path in ("/pricing", "/blog", "/toolbox/image", "/admin/workbench", "/video-templates/x/y"):
        assert not request(path).get("Link"), path


def run(image):
    config = Path(__file__).resolve().parents[2] / "nginx.conf"
    with tempfile.TemporaryDirectory() as folder:
        origin = Path(folder) / "origin.conf"
        origin.write_text(ORIGIN)
        container = docker(
            "run", "--detach", "--pull=never", "--network=none", "--add-host=backend:127.0.0.1",
            "--volume", f"{config}:/etc/nginx/conf.d/default.conf:ro",
            "--volume", f"{origin}:/etc/nginx/conf.d/origin.conf:ro",
            "--entrypoint", "nginx", image, "-g", "daemon off;",
        )
        try:
            docker("exec", container, "curl", "-sS", "--retry", "5", "--retry-connrefused",
                   "-o", "/dev/null", "http://127.0.0.1:3000/api/health")
            check(container)
            print("Verified public catalog hints, private reuse, and cache exclusions")
        finally:
            docker("rm", "-f", container)


if __name__ == "__main__":
    run(sys.argv[1] if len(sys.argv) > 1 else "nginx:1.27-alpine")
