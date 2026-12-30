import unittest
from unittest.mock import patch
import worker


class BotTests(unittest.TestCase):
    @patch("worker.bale")
    @patch("worker.bridge")
    def test_followup(self, api, bale):
        msg = {"chat": {"type": "private", "id": 13}, "message_id": 45}
        user = {"id": 99}
        api.return_value = {"text": "OK"}
        worker.handle({"callback_query": {"from": user, "message": msg,
                       "id": "test", "data": "fu:" + "a"*24}})
        self.assertEqual(api.call_args.kwargs["bale_id"], 99)
        bale.assert_called_with("editMessageText", chat_id=13, message_id=45, text="OK")
        worker.handle({"message": {**msg, "from": user, "text": "#" + "a"*24 + " یادداشت"}})
        self.assertEqual(api.call_args.kwargs["note"], "یادداشت")
        self.assertEqual(api.call_args.kwargs["kind"], "note")

    @patch("worker.bale")
    @patch("worker.bridge")
    def test_no_download_without_authorization(self, api, bale):
        api.return_value = {"text": "closed"}
        worker.handle({"message": {"chat": {"type": "private", "id": 3},
                       "from": {"id": 2}, "document": {"file_id": "unused"}, "caption": "#" + "a"*24}})
        bale.assert_called_once_with("sendMessage", chat_id=3, text="closed")

    @patch("worker.bale")
    @patch("worker.bridge")
    def test_roundtrip(self, api, bale):
        msg = {"chat": {"type": "private", "id": 123}, "from": {"id": 99},
               "text": "/start " + "a"*48}
        api.return_value = {"state": "challenge", "ticket": "c"*32}
        worker.handle({"update_id": 1, "message": msg})
        action = bale.call_args.kwargs["reply_markup"]["inline_keyboard"][0][0]["callback_data"]
        self.assertEqual(action, "yes:"+"c"*32)
        api.return_value = {"state": "accepted"}
        worker.handle({"update_id": 2, "callback_query": {"id": "test", "message": msg,
                       "from": {"id": 99}, "data": action}})
        self.assertEqual(api.call_args.kwargs["bale_id"], 99)
        self.assertEqual(api.call_args.kwargs["payload"], action)
        self.assertIn("پنل", bale.call_args.kwargs["text"])
        api.return_value = {"job": {"chat_id": 123, "version_id": "v"}}
        worker.deliver()
        api.assert_called_with("result", version_id="v", state="sent")

    @patch("worker.bridge")
    def test_no_group_link(self, api):
        worker.handle({"message": {"chat": {"type": "group"}, "from": {"id": 1},
                                   "text": "/start " + "a"*48}})
        api.assert_not_called()

    @patch("worker.bale", side_effect=TimeoutError)
    @patch("worker.bridge", return_value={"job": {"chat_id": 2, "version_id": "v"}})
    def test_unknown_delivery(self, api, bale):
        with self.assertRaises(TimeoutError):
            worker.deliver()
        api.assert_called_once_with("claim", admin_tests=1, reminders=1)

    @patch("worker.bale")
    @patch("worker.bridge", return_value={"job": {"chat_id": 2, "version_id": "v", "kind": "reminder","text":"test"}})
    def test_reminder(self, api, bale):
        worker.deliver()
        bale.assert_called_with("sendMessage", chat_id=2, text="test")
        api.assert_called_with("result", kind="reminder", version_id="v", state="sent")
        bale.side_effect = worker.RateLimited(90)
        self.assertEqual(worker.deliver(), 90)
        api.assert_called_with("result", kind="reminder", version_id="v", state="retry", delay=90)
        bale.side_effect = worker.Rejected()
        worker.deliver()
        api.assert_called_with("result", kind="reminder", version_id="v", state="failed")
        bale.side_effect = worker.URLError(worker.gaierror())
        self.assertEqual(worker.deliver(), 30)
        api.assert_called_with("result", kind="reminder", version_id="v", state="retry", delay=30)

    @patch("worker.bale")
    @patch("worker.bridge", return_value={"job": {"chat_id": 2, "version_id": "v", "kind": "admin_test"}})
    def test_admin_delivery(self, api, bale):
        worker.deliver()
        self.assertIn("مدیر", bale.call_args.kwargs["text"])
        api.assert_called_with("result", version_id="v", state="sent", kind="admin_test")


if __name__ == "__main__":
    unittest.main()
