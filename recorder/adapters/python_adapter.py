#!/usr/bin/env python3
"""Adapter from the Python assembler to the protocol the four assemblers share.

Snapshot bytes on stdin. Exit 0 with {"payload": base64 or null, "trace": {...}} on stdout when
assembled or refused; exit 2 when the snapshot is rejected before assembly; exit 3 when it names a
tokenizer or renderer this assembler does not provide. Run it in the assembler's environment:

    uv run --quiet --project <assembler-python> python python_adapter.py < snapshot.json
"""
import base64
import json
import sys

from cwa import Snapshot, SnapshotError, UnsupportedComponentError, assemble


def main() -> int:
    raw = sys.stdin.buffer.read()
    try:
        document = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        print(f"not a JSON document: {error}", file=sys.stderr)
        return 2
    try:
        result = assemble(Snapshot.from_json(document))
    except SnapshotError as error:
        print("; ".join(error.problems), file=sys.stderr)
        return 2
    except UnsupportedComponentError as error:
        print(str(error), file=sys.stderr)
        return 3
    payload = base64.b64encode(result.payload).decode("ascii") if result.payload is not None else None
    sys.stdout.write(json.dumps({"payload": payload, "trace": result.trace}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
