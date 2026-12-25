"""Veyrnox production queue. Use with PYTHONPATH=agent-harness and a private output folder."""
import argparse
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import time
import uuid
from cli_anything.veyrnox.client import Client, ApiError

MODEL = "veo-3.1-lite-a1"
PRICE = 23
LIMIT = 3500
FAILED = {"failed", "cancelled", "canceled", "expired"}


def persist():
    new = root / "ledger.tmp"
    with new.open("w") as f:
        json.dump(ledger, f, indent=2)
        f.flush()
        os.fsync(f.fileno())
    new.replace(log)


def render(row):
    name = row["id"]
    path = root / (name + ".mp4")
    if path.exists():
        return
    prompt = corrections.get(name, row["prompt"])
    inputs = dict(prompt=prompt, aspect_ratio=row["source"], duration_seconds=5)
    fingerprint = hashlib.sha256(json.dumps(inputs).encode()).hexdigest()
    entry = ledger.get(name)
    if not entry:
        if not args.submit:
            return
        total = sum(x["reserve"] for x in ledger.values())
        quote = api.request("POST", "/estimates", dict(model_id=MODEL, duration_seconds=5))
        if quote["maximum_credits"] != PRICE or total + PRICE > LIMIT:
            raise RuntimeError("Price or budget changed")
        if api.request("GET", "/balance")["balance"] < PRICE:
            raise RuntimeError("Insufficient balance")
        entry = ledger[name] = dict(key=str(uuid.uuid4()), digest=fingerprint, reserve=PRICE)
        persist()
    if entry["digest"] != fingerprint:
        raise RuntimeError("Do not alter a submitted prompt")
    if not entry.get("job"):
        if not args.submit:
            return
        result = api.request("POST", "/generations", dict(model_id=MODEL, inputs=inputs,
            idempotency_key=entry["key"], confirmed_credits=PRICE, max_charge_credits=PRICE))
        entry["job"] = str(uuid.UUID(result["job_id"]))
        persist()
        print(name, "submitted", flush=True)
        return
    if entry.get("state") != "succeeded":
        state = api.request("GET", "/generations/" + entry["job"])["state"]
        if entry.get("state") != state:
            print(name, state, flush=True)
            entry["state"] = state
            persist()
    if entry.get("state") == "succeeded":
        temp = path.with_suffix(".part")
        api.download(entry["job"], temp)
        temp.replace(path)


parser = argparse.ArgumentParser()
parser.add_argument("root", type=Path)
parser.add_argument("--submit", action="store_true")
parser.add_argument("--count", type=int, default=1)
parser.add_argument("--retake", nargs="+", default=[])
args = parser.parse_args()
root = args.root.resolve()
os.umask(0o077)
log = root / "ledger.json"
with (root / "queue.lock").open("a") as lock:
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    ledger = json.loads(log.read_text()) if log.exists() else {}
    notes = root / "corrections.json"
    corrections = json.loads(notes.read_text()) if notes.exists() else {}
    rows = json.loads((root / "briefs.json").read_text())
    api = Client()
    if api.base != "https://veyrnox.ai/api/v1/developer" or not 1 <= args.count <= len(rows):
        raise RuntimeError("Check endpoint or batch size")
    rows = rows[:args.count]
    if not all(re.fullmatch("[a-z0-9-]+", item["id"]) for item in rows):
        raise ValueError("Invalid template")
    if args.retake:
        for name in set(args.retake):
            entry = ledger.get(name, {})
            if not args.submit or entry.get("state") != "failed" or name not in {r["id"] for r in rows}:
                raise ValueError("A retake requires a failed shot and explicit submission")
            result = api.request("GET", "/generations/" + entry["job"])
            if result.get("state") != "failed" or result.get("refunded") is not True:
                raise RuntimeError("Unconfirmed failure or refund")
            # Retain the full reservation even when the service refunds it.
            ledger["prior:" + entry["key"]] = {**entry, "template": name}
            del ledger[name]
        persist()
    last_check = {}
    deadline = time.monotonic() + 3600
    next_send = 0
    while time.monotonic() < deadline:
        failures = [k for k, v in ledger.items() if not k.startswith("prior:") and v.get("state") in FAILED]
        if len(failures) > 5:
            raise RuntimeError("Review provider failures")
        pending = [r for r in rows if r["id"] not in failures and not (root / (r["id"] + ".mp4")).exists()]
        active = [r for r in pending if ledger.get(r["id"], {}).get("job")]
        waiting = [r for r in pending if r not in active]
        if not active and (not waiting or not args.submit):
            break
        now = time.monotonic()
        if args.submit and waiting and len(active) < 18 and now >= next_send:
            item = waiting[0]
            next_send = now + 6.5
        else:
            item = next((r for r in active if now >= last_check.get(r["id"], 0)), None)
            if not item:
                time.sleep(1)
                continue
        try:
            render(item)
        except ApiError as exc:
            if exc.status != 429:
                raise
            time.sleep(max(10, int(exc.retry_after or 60)))
        last_check[item["id"]] = time.monotonic() + (35 if item in active else 65)
    else:
        raise RuntimeError("Session time limit reached")
    print(sum(x["reserve"] for x in ledger.values()), "credits reserved")
    if failures:
        print("Review failed jobs", failures)
