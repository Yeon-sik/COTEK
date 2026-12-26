"""Verify the native checkpoint in the terminated simulator application's container."""
import json
from pathlib import Path
import sys


def verify(container):
    paths = list(container.rglob("snapshot-v2.json"))
    if len(paths) != 1:
        raise ValueError(f"Expected one native checkpoint in this container, found {len(paths)}")
    checkpoint = json.loads(paths[0].read_text(encoding="utf-8"))
    if checkpoint["version"] != 2 or checkpoint["revision"] < 2:
        raise ValueError("The native checkpoint is missing independently committed changes")
    data = checkpoint["snapshot"]
    notes = [n for n in data["notes"] if "Local smoke memo" in (n["title"] + n["content"])]
    tasks = [t for t in data["tasks"] if t["text"] == "Local smoke task"]
    if len(notes) != 1 or len(tasks) != 1:
        raise ValueError(f"Expected one smoke note and one smoke task, found {len(notes)} and {len(tasks)}")
    note, task = notes[0], tasks[0]
    if not note["id"] or not task["id"] or note["id"] == task["id"]:
        raise ValueError("Records must have distinct, nonempty IDs")
    if note.get("deletedAt") or task.get("deletedAt"):
        raise ValueError("Expected both records to be active")
    if not note["deviceId"] or note["deviceId"] != task["deviceId"]:
        raise ValueError("The device ID changed across application restarts")
    # The shell compares this identity before and after an in-place reinstall.
    return {"note": note["id"], "task": task["id"], "device": note["deviceId"]}


if __name__ == "__main__":
    print(json.dumps(verify(Path(sys.argv[1])), sort_keys=True))
