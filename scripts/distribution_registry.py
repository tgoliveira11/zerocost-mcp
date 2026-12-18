"""Registry job boundary. Fail closed until the writer is installed."""
import os
from scripts.distribution_gate import verify_request

if __name__ == "__main__":
    verify_request(os.environ)
    raise SystemExit("Registry writer disabled")
