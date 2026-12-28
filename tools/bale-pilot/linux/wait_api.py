import os
import time
from urllib.error import HTTPError
from worker import bridge
last = None
while True:
    try:
        if bridge("health")["bot"] != "emidco_bot":
            raise ValueError("name mismatch")
        print("EMCORE ready; starting dedicated worker", flush=True)
        break
    except Exception as exc:
        current = exc.code if isinstance(exc, HTTPError) else type(exc).__name__
        if current != last:
            print("Waiting for EMCORE API:", current, flush=True)
            last = current
        time.sleep(45)
os.execv("/usr/local/bin/python", ["python", "-uB", "worker.py"])
