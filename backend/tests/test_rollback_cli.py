"""Patch 433: only migrations marked safe are undone automatically."""

from alembic.script import ScriptDirectory

from app import rollback_cli
from app.migrate_on_start import alembic_config


def script() -> ScriptDirectory:
    return ScriptDirectory.from_config(alembic_config())


def test_the_two_franchise_migrations_are_safe_to_undo() -> None:
    assert rollback_cli.unsafe_revisions(script(), "b8e5f2a6c471", "f6c3a8d1b457") == []


def test_an_unmarked_migration_is_refused() -> None:
    unsafe = rollback_cli.unsafe_revisions(script(), "b8e5f2a6c471", "base")
    assert "f6c3a8d1b457" in unsafe
