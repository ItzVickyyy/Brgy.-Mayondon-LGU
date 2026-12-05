"""Take the database back after a new version did not start (patch 433).

``scripts/auto-update.ps1`` runs this with the NEW program image while the program
is stopped:  python -m app.rollback_cli <revision the database had before>

It goes back only when every migration on the way is marked ``rollback_safe = True``.
Mark a migration so ONLY when its downgrade cannot lose anything: it removes what
the upgrade added and raises while that holds data. All downgrades run in one
transaction, so a refusal leaves the database exactly as it was.

Exit code: 0 = the database is at the asked revision, 1 = refused or failed.
"""

import sys

from alembic import command
from alembic.script import ScriptDirectory

from app.migrate_on_start import alembic_config, read_database, say


def unsafe_revisions(script: ScriptDirectory, current: str, target: str) -> list[str]:
    """The migrations between ``target`` and ``current`` that are not marked safe."""
    return [
        revision.revision
        for revision in script.iterate_revisions(current, target)
        if getattr(revision.module, "rollback_safe", False) is not True
    ]


def main(argv: list[str]) -> int:
    if len(argv) != 1:
        say("STOP: give the revision to go back to.")
        return 1
    target = argv[0]
    try:
        config = alembic_config()
        current, _ = read_database()
        if current == (target,):
            say(f"The database is already at {target}.")
            return 0
        if len(current) != 1:
            say("STOP: the database revision is not clear. Nothing was changed.")
            return 1
        unsafe = unsafe_revisions(
            ScriptDirectory.from_config(config), current[0], target
        )
        if unsafe:
            say(
                f"STOP: not marked safe to undo: {', '.join(unsafe)}. Nothing was changed."
            )
            return 1
        command.downgrade(config, target)
    except Exception as exc:  # noqa: BLE001
        say(f"STOP: could not go back: {type(exc).__name__}: {exc}")
        return 1
    say(f"The database is back at {target}.")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
