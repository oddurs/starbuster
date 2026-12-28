from __future__ import annotations

import unittest
from unittest import mock

import requests

from scripts import tess_fetch


def _reply(content: dict[str, object]) -> mock.Mock:
    return mock.Mock(json=mock.Mock(return_value=content))


class TestTessFetch(unittest.TestCase):
    def test_a_reply_without_rows_is_asked_for_again(self) -> None:
        get = mock.Mock(side_effect=[_reply({"status": "EXECUTING", "msg": ""}), _reply({"data": [{"ID": "1"}]})])
        self.assertEqual(tess_fetch.rows_of(get, "data", wait=0), [{"ID": "1"}])

    def test_an_archive_that_sends_no_rows_is_a_request_error(self) -> None:
        get = mock.Mock(return_value=_reply({"status": "ERROR", "msg": "database down"}))
        with self.assertRaisesRegex(requests.RequestException, "database down"):
            tess_fetch.rows_of(get, "data", wait=0)
        self.assertEqual(get.call_count, 3)

    def test_an_empty_answer_is_an_answer(self) -> None:
        get = mock.Mock(return_value=_reply({"data": []}))
        self.assertEqual(tess_fetch.rows_of(get, "data", wait=0), [])
        self.assertEqual(get.call_count, 1)


if __name__ == "__main__":
    unittest.main()
