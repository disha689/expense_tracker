"""Try the AI bill scan on one picture, without starting the website. It uses one scan from your quota.

Run:   python scan_check.py path\to\bill.jpg
It reads ANTHROPIC_API_KEY from your .env file."""
import sys
from pathlib import Path

from app import scan
from app.auth import load_env


def main(argv=None):
    argv = sys.argv[1:] if argv is None else argv
    load_env()
    if len(argv) != 1:
        print("Usage: python scan_check.py path\\to\\bill.jpg")
        return 2
    path = Path(argv[0])
    if not path.is_file():
        print(f"Could not find {path}")
        return 2
    if not scan.is_configured():
        print("ANTHROPIC_API_KEY is not set. Put it in your .env file first.")
        return 2
    image = path.read_bytes()
    if len(image) > scan.MAX_IMAGE_BYTES:
        print("That picture is bigger than 5 MB. Use a smaller one.")
        return 2
    print(f"Reading {path.name} with {scan.model()} ...")
    try:
        result = scan.read_bill(image)
    except scan.ScanError as e:
        print(f"Scan failed ({e.code}): {e}")
        return 1
    for key, value in result.items():
        print(f"  {key}: {value}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
