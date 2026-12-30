"""``python -m seeding.nightly_checks``: run every check, exit 1 on a problem."""
import sys

from . import main

sys.exit(main())
