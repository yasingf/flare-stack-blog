#!/usr/bin/env python3
"""Send one Markdown draft to Yasin's Blog using a scoped token or OpenSSH."""

import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
import urllib.error
import urllib.request
import uuid


NAMESPACE = "blog.yasing.top/api/agent/posts"
CONFIG = Path.home() / ".config" / "flare-stack-blog" / "agent"


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def authenticate(args, body, headers):
    if args.ssh_key:
        stamp = str(int(time.time()))
        message = (stamp + "\n" + headers["Idempotency-Key"] + "\n").encode() + body
        armor = subprocess.run(
            ["ssh-keygen", "-q", "-Y", "sign", "-f", str(args.ssh_key.expanduser()),
             "-n", NAMESPACE, "-O", "hashalg=sha512", "-"],
            input=message, stdout=subprocess.PIPE, check=True,
        ).stdout.decode("ascii").strip().splitlines()
        headers["X-Blog-Timestamp"] = stamp
        headers["Authorization"] = "SSHSig " + "".join(armor[1:-1])
        return

    token = None if args.token_file else os.environ.get("BLOG_AGENT_TOKEN")
    if not token:
        path = args.token_file or CONFIG / "token"
        token = path.expanduser().read_text(encoding="ascii").strip()
    if not re.fullmatch(r"[A-Za-z0-9_-]{32,128}", token):
        raise ValueError("Invalid draft token format")
    headers["Authorization"] = "Bearer " + token


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("file", help="UTF-8 Markdown file or - to read stdin")
    cli.add_argument("--title", required=True)
    cli.add_argument("--summary")
    cli.add_argument("--dry-run", action="store_true", help="Check without saving")
    cli.add_argument("--request-id", type=uuid.UUID, default=uuid.uuid4(),
                     help="Reuse this UUID when retrying the same submission")
    auth = cli.add_mutually_exclusive_group()
    auth.add_argument("--token-file", type=Path, help="Path to the draft token")
    auth.add_argument("--ssh-key", type=Path, nargs="?", const=CONFIG / "id_ed25519",
                      help="Sign with OpenSSH instead of a token, optionally specify the key")
    args = cli.parse_args()

    try:
        text = (sys.stdin.buffer.read().decode("utf-8-sig") if args.file == "-"
                else Path(args.file).expanduser().read_text(encoding="utf-8-sig"))
        data = {"title": args.title, "markdown": text, "dryRun": args.dry_run}
        if args.summary is not None:
            data["summary"] = args.summary
        body = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode()
        if len(body) > 256 * 1024:
            raise ValueError("JSON body exceeds 256 KiB")
        headers = {
            "Content-Type": "application/json",
            "Idempotency-Key": str(args.request_id),
            "User-Agent": "Mozilla/5.0 (compatible; BlogDraftClient/1.0)",
        }
        authenticate(args, body, headers)
        request = urllib.request.Request("https://" + NAMESPACE, data=body, headers=headers)
        with urllib.request.build_opener(NoRedirect).open(request, timeout=30) as response:
            result = json.load(response)
        result["requestId"] = str(args.request_id)
        print(json.dumps(result, ensure_ascii=False))
        return 0
    except urllib.error.HTTPError as error:
        try:
            reason = json.loads(error.read(2048)).get("code")
        except (ValueError, AttributeError):
            reason = None
        message = f"HTTP {error.code} {reason or 'request failed'}"
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        message = str(error)
    print(json.dumps({"error": message, "requestId": str(args.request_id)}), file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main())
