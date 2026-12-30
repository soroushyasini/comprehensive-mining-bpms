"""Private-chat enrolment. One polling worker per dedicated bot."""
import base64
import json
import secrets
import logging
import os
import re
import ssl
import sys
import time
import urllib.request
from urllib.error import HTTPError, URLError
from socket import gaierror
from pathlib import Path
from urllib.parse import urlencode, urlsplit


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def post(url, body, headers, ca=None):
    ctx = ssl.create_default_context(cafile=ca)
    client = urllib.request.build_opener(NoRedirect(), urllib.request.HTTPSHandler(context=ctx))
    with client.open(urllib.request.Request(url, body, headers), timeout=35) as response:
        return json.load(response)


def bridge(action, **fields):
    url = os.environ["EMCORE_URL"]
    if urlsplit(url).scheme != "https":
        raise ValueError("HTTPS required")
    result = post(url, urlencode(dict(action=action, **fields)).encode(),
                  {"X-Emcore-Service": os.environ["EMCORE_BALE_SERVICE_KEY"]},
                  os.getenv("EMCORE_CA") or None)
    if not result.get("success"):
        raise RuntimeError("Internal API rejected request")
    return result["data"]


class Rejected(Exception):
    """A permanent rejection must not block later updates."""


class RateLimited(Exception):
    def __init__(self, delay):
        self.delay = min(86400, max(1, int(delay or 60)))


def bale(method, **fields):
    url = "https://tapi.bale.ai/bot" + os.environ["BALE_TOKEN"] + "/" + method
    try:
        result = post(url, json.dumps(fields).encode(), {"Content-Type": "application/json"})
    except HTTPError as error:
        if error.code == 429:
            try:
                delay = json.load(error).get("parameters", {}).get("retry_after")
            except (ValueError, AttributeError):
                delay = None
            raise RateLimited(delay or error.headers.get("Retry-After", "60")) from None
        if error.code in (400, 403):
            raise Rejected() from None
        raise
    if not result.get("ok"):
        if result.get("error_code") == 429:
            raise RateLimited((result.get("parameters") or {}).get("retry_after"))
        if result.get("error_code") in (400, 403):
            raise Rejected()
        raise RuntimeError("Bale rejected request")
    return result["result"]


def send_file(chat, result):
    ext = result["ext"]
    if ext not in ("pdf", "jpg", "png"):
        raise Rejected()
    boundary = secrets.token_hex(24)
    body = (f'--{boundary}\r\nContent-Disposition: form-data; name="chat_id"\r\n\r\n{chat}\r\n'
            f'--{boundary}\r\nContent-Disposition: form-data; name="document"; filename="EMCORE.{ext}"\r\n'
            'Content-Type: application/octet-stream\r\n\r\n').encode()
    body += base64.b64decode(result["attachment"], validate=True) + f'\r\n--{boundary}--\r\n'.encode()
    url = "https://tapi.bale.ai/bot" + os.environ["BALE_TOKEN"] + "/sendDocument"
    if not post(url, body, {"Content-Type": "multipart/form-data; boundary=" + boundary}).get("ok"):
        raise Rejected()


def fetch_file(document):
    path = bale("getFile", file_id=document["file_id"])["file_path"]
    if not re.fullmatch(r"[a-zA-Z0-9_./-]+", path) or ".." in path:
        raise Rejected()
    url = "https://tapi.bale.ai/file/bot" + os.environ["BALE_TOKEN"] + "/" + path
    with urllib.request.build_opener(NoRedirect()).open(url, timeout=30) as response:
        raw = response.read(1048577)
    if len(raw) > 1048576:
        raise Rejected()
    return base64.b64encode(raw).decode()


def followup(cb, msg, user, match):
    chat = msg["chat"]["id"]
    doc = msg.get("document") if not cb else None
    args = dict(token=match[1], chat_id=chat, bale_id=user["id"],
                kind="click" if cb else "file" if doc else "note", note=match[2] or "")
    if cb:
        try:
            bale("answerCallbackQuery", callback_query_id=cb["id"])
        except Exception:
            logging.warning("Follow-up acknowledgement unavailable")
    try:
        result = bridge("followup", **args)
        if result.get("upload") and doc:
            ext = doc.get("file_name", "").lower().split(".")[-1]
            if ext not in ("pdf", "png", "jpg", "jpeg") or doc.get("file_size", 0) > 1048576:
                raise Rejected()
            result = bridge("followup", **args, ext="jpg" if ext == "jpeg" else ext,
                            attachment=fetch_file(doc))
        if "attachment" in result:
            send_file(chat, result)
            return
        if cb and msg.get("message_id"):
            try:
                bale("editMessageText", chat_id=chat, message_id=msg["message_id"], **result)
                return
            except Rejected:
                pass
        bale("sendMessage", chat_id=chat, **result)
    except HTTPError as exc:
        if exc.code not in (400, 403, 404, 409, 413, 422):
            raise
        bale("sendMessage", chat_id=chat, text="درخواست پذیرفته نشد. دسترسی، اعتبار دکمه و نوع فایل را در پنل بررسی کنید.")
    except Rejected:
        bale("sendMessage", chat_id=chat, text="ارسال ناموفق بود. وضعیت کار را در پنل بررسی کنید.")


def handle(update):
    cb = update.get("callback_query") or {}
    msg = cb.get("message") or update.get("message") or {}
    chat = msg.get("chat", {})
    user = cb.get("from") or msg.get("from") or {}
    if chat.get("type") != "private" or not user.get("id") or user.get("is_bot"):
        return
    content = cb.get("data", "") if cb else msg.get("text") or msg.get("caption") or ""
    match = re.fullmatch((r"fu:" if cb else "#") + r"([a-f0-9]{24})(?:\s+(.*))?", content.strip(), re.S)
    if match:
        return followup(cb, msg, user, match)
    if not cb and not msg.get("text", "").startswith("/start "):
        if msg.get("text") == "/start":
            bale("sendMessage", chat_id=chat["id"], text="از پنل اتصال بله در سامانه شرکت، لینک اختصاصی را باز کنید.")
        return
    payload = cb.get("data", "") if cb else msg["text"].removeprefix("/start ")
    if not re.fullmatch(r"(yes|no):[0-9a-f]{32}" if cb else r"[0-9a-f]{48}", payload):
        return
    name = " ".join(user.get(k) or "" for k in ("first_name", "last_name")).strip()
    result = bridge("receive", update_id=update["update_id"], chat_type="private",
                    bale_id=user["id"], chat_id=chat["id"], payload=payload,
                    display_name=name[:150] or str(user["id"]))
    if cb:
        try:
            bale("answerCallbackQuery", callback_query_id=cb["id"])
        except Exception:
            logging.warning("Callback acknowledgement unavailable")
    if result["state"] == "challenge":
        buttons = [{"text": title, "callback_data": key + ":" + result["ticket"]}
                   for title, key in [("تأیید اتصال", "yes"), ("انصراف", "no")]]
        bale("sendMessage", chat_id=chat["id"], reply_markup={"inline_keyboard": [buttons]},
             text="اتصال این حساب به EMCORE را فقط در صورتی تأیید کنید که خودتان درخواست داده‌اید.")
    else:
        text = {"accepted": "برای تأیید نهایی به پنل شرکت برگردید.",
                "cancelled": "درخواست لغو شد."}.get(result["state"], "درخواست معتبر نیست یا قبلاً استفاده شده است.")
        bale("sendMessage", chat_id=chat["id"], text=text)


def deliver():
    job = bridge("claim", admin_tests=1, reminders=1)["job"]
    if job:
        if job.get("kind") in ("reminder", "followup"):
            result = dict(kind=job["kind"], version_id=job["version_id"])
            try:
                markup = {"reply_markup": job["reply_markup"]} if "reply_markup" in job else {}
                bale("sendMessage", chat_id=job["chat_id"], text=job["text"], **markup)
            except Rejected:
                bridge("result", state="failed", **result)
            except RateLimited as exc:
                bridge("result", state="retry", delay=exc.delay, **result)
                return exc.delay
            except URLError as exc:
                # Retry only failures before a request could reach Bale.
                if not isinstance(exc.reason, (gaierror, ConnectionRefusedError)):
                    raise
                bridge("result", state="retry", delay=30, **result)
                return 30
            else:
                bridge("result", state="sent", **result)
            return 0
        admin = job.get("kind") == "admin_test"
        message = ("پیام آزمایشی مدیر مرکز اعلان‌های EMCORE برای بررسی ارتباط با بله. نیازی به پاسخ نیست."
                   if admin else "اتصال شما به EMCORE تأیید شد. این پیام آزمایشی است.")
        try:
            bale("sendMessage", chat_id=job["chat_id"], text=message)
        except Rejected:
            state = "failed"
        else:
            state = "sent"
        extra = {"kind": "admin_test"} if admin else {}
        bridge("result", version_id=job["version_id"], state=state, **extra)
        return 0
    return 5


def main():
    name = bridge("health")["bot"]
    if bale("getMe")["username"].lower() != name.lower() or bale("getWebhookInfo").get("url"):
        raise RuntimeError("Check dedicated bot name and webhook")
    print("API and bot ready", flush=True)
    if "--check" in sys.argv:
        return
    cursor = Path(os.environ.get("STATE_DIR", "/state")) / (name + ".offset")
    offset = int(cursor.read_text()) if cursor.exists() else 0
    resume_at = 0
    while True:
        try:
            timeout = 5
            if time.monotonic() >= resume_at:
                try:
                    wait = deliver()
                    if wait == 0:
                        timeout = 1
                    elif wait > 5:
                        resume_at = time.monotonic() + wait
                except Exception as exc:
                    logging.warning("Queue unavailable (%s)", type(exc).__name__)
            for item in bale("getUpdates", offset=offset, timeout=timeout, limit=30):
                try:
                    handle(item)
                except Rejected:
                    logging.warning("Reply rejected")
                next_id = item["update_id"] + 1
                temp = cursor.with_suffix(".tmp")
                temp.write_text(str(next_id))
                temp.replace(cursor)
                offset = next_id
        except Exception as error:
            logging.warning("Polling interrupted (%s)", type(error).__name__)
            time.sleep(8)


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        sys.exit("Startup failed: " + type(error).__name__)
