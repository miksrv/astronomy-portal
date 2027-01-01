"""Failures of the portal, indiweb and SQLite end as the errors the agent's loop expects."""

import http.client
import sqlite3
import urllib.request

import pytest

from observatory_agent import host
from observatory_agent.jobstate import _Transaction
from observatory_agent.portal import PortalClient, PortalError


@pytest.mark.parametrize("error", [http.client.IncompleteRead(b"{"), http.client.BadStatusLine(""), ConnectionResetError()])
def test_a_broken_answer_is_a_portal_error(monkeypatch, error):
    def fail(*args, **kwargs):
        raise error

    monkeypatch.setattr(urllib.request, "urlopen", fail)
    with pytest.raises(PortalError):
        PortalClient("http://portal.test", "token").get_jobs()
    assert host.indiweb_profile("http://indiweb.test") is None


def test_a_transaction_sqlite_rolled_back_itself_keeps_the_real_error():
    db = sqlite3.connect(":memory:", isolation_level=None)
    with pytest.raises(ValueError, match="the real one"):
        with _Transaction(db):
            db.execute("ROLLBACK")
            raise ValueError("the real one")
    with _Transaction(db):
        db.execute("CREATE TABLE t (id INTEGER)")
    assert not db.in_transaction
