# -*- coding: utf-8 -*-
"""
Spark AI Caller (experimental) - مساعد الاتصال الآلي لمؤسسة سبارك

The call goes out from the phone's own SIM through Microsoft Phone Link (Bluetooth).
Phone Link plays the guardian's voice on the laptop speakers and takes its "microphone"
from the Windows default recording device. This program:
  * captures the speakers with WASAPI loopback  -> sends it to Gemini Live (16 kHz PCM)
  * plays Gemini's voice into "CABLE Input"      -> Phone Link hears it from "CABLE Output"
  * keeps both transcripts, summarises the call and saves the note to the student's
    record on the Spark Google Apps Script server (existing addNote action).

The UI is a small local web page (Arabic, RTL) opened in the default browser.
"""
import asyncio
import json
import os
import queue
import sys
import threading
import time
import urllib.request
import webbrowser
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import numpy as np

APP_NAME = "Spark AI Caller"
VERSION = "0.1"
DEFAULT_SERVER = "https://script.google.com/macros/s/AKfycbzIyoGo8lPYvyzl_OIwqh9fjD4CpU8QycpbJuuqeVFDImUvd9-P8O4ximXxpnz-l9oH/exec"
ORG = "مؤسسة سبارك للابتكار والإبداع"
PORT = 8765
SEND_RATE = 16000   # Gemini Live input
RECV_RATE = 24000   # Gemini Live output
MAX_CALL_SEC = 6 * 60

PURPOSES = {
    "follow": "متابعة غياب الطالب ومعرفة السبب وتشجيعه على الانتظام",
    "confirm": "تأكيد تسجيل الطالب في البرنامج والتأكد من صحة بياناته والتزامه بالمواعيد",
    "info": "إبلاغ ولي الأمر بموعد أو نشاط قادم",
    "general": "مكالمة عامة",
}
PURPOSE_LABEL = {"follow": "متابعة غياب", "confirm": "تأكيد تسجيل", "info": "إبلاغ بموعد/نشاط", "general": "عام"}


def base_dir():
    return os.path.dirname(sys.executable) if getattr(sys, "frozen", False) else os.path.dirname(os.path.abspath(__file__))


CFG_PATH = os.path.join(base_dir(), "spark_caller_config.json")
CALLS_DIR = os.path.join(base_dir(), "calls")


def load_cfg():
    cfg = {"server": DEFAULT_SERVER, "token": "", "me": None, "gemini_key": "", "live_model": "",
           "text_model": "gemini-flash-latest", "voice": "Kore", "out_device": "CABLE Input",
           "half_duplex": False}
    try:
        with open(CFG_PATH, encoding="utf-8") as f:
            cfg.update(json.load(f))
    except Exception:
        pass
    return cfg


def save_cfg(cfg):
    with open(CFG_PATH, "w", encoding="utf-8") as f:
        json.dump(cfg, f, ensure_ascii=False, indent=2)


CFG = load_cfg()

# ---------------------------------------------------------------- server API


class ApiError(Exception):
    def __init__(self, code, msg):
        super().__init__(msg)
        self.code = code


def api(action, **payload):
    body = dict(payload, action=action, token=CFG.get("token", ""))
    req = urllib.request.Request(CFG["server"], data=json.dumps(body, ensure_ascii=False).encode("utf-8"),
                                 headers={"Content-Type": "text/plain;charset=utf-8"}, method="POST")
    try:
        # urllib follows Apps Script's 302 with a GET, which is what the server expects
        with urllib.request.urlopen(req, timeout=60) as r:
            text = r.read().decode("utf-8")
    except Exception as e:
        raise ApiError("NETWORK", "تعذّر الاتصال بالخادم: %s" % e)
    try:
        res = json.loads(text)
    except Exception:
        raise ApiError("BADRESP", "ردّ غير متوقع من الخادم")
    if not res.get("ok"):
        raise ApiError(res.get("code") or "ERROR", res.get("error") or "حدث خطأ")
    return res.get("data")


def att_stats(rows):
    o = {"total": 0, "absent": 0, "excused": 0, "present": 0, "late": 0}
    for a in rows:
        o["total"] += 1
        s = a.get("status")
        if s == "غائب":
            o["absent"] += 1
        elif s == "متأخر":
            o["late"] += 1
        elif s == "بعذر":
            o["excused"] += 1
        else:
            o["present"] += 1
    n = o["total"] - o["excused"]
    o["rate"] = round((o["present"] + o["late"]) * 100 / n) if n > 0 else None
    return o


def digits(s):
    return "".join(ch for ch in str(s or "") if ch.isdigit())


def load_students():
    d = api("bootstrap")
    CFG["me"] = d.get("me")
    att = {}
    for a in d.get("attendance") or []:
        att.setdefault(a.get("studentId"), []).append(a)
    out = []
    for s in d.get("students") or []:
        st = att_stats(att.get(s.get("id"), []))
        flag = "يحتاج متابعة" if st["absent"] >= 3 or (st["rate"] is not None and st["rate"] < 75) else ("تنبيه" if st["absent"] >= 2 else "")
        out.append({"id": s.get("id"), "name": s.get("name") or "", "phone": digits(s.get("phone")),
                    "category": s.get("category") or "", "gender": s.get("gender") or "",
                    "age": s.get("age") or "", "notes": s.get("notes") or "", "st": st, "flag": flag})
    out.sort(key=lambda x: (x["flag"] != "يحتاج متابعة", x["flag"] != "تنبيه", x["name"]))
    return out


# ---------------------------------------------------------------- audio (Windows WASAPI)


def resample(x, src, dst):
    if src == dst or len(x) == 0:
        return x
    n = int(round(len(x) * dst / src))
    if n <= 0:
        return np.zeros(0, dtype=np.float32)
    return np.interp(np.linspace(0, len(x) - 1, n), np.arange(len(x)), x).astype(np.float32)


class Audio:
    """Loopback capture of the default speakers + playback into the virtual cable."""

    def __init__(self, out_name):
        import pyaudiowpatch as pyaudio  # Windows only
        self.pa = pyaudio.PyAudio()
        self.pyaudio = pyaudio
        wasapi = self.pa.get_host_api_info_by_type(pyaudio.paWASAPI)
        spk = self.pa.get_device_info_by_index(wasapi["defaultOutputDevice"])
        self.loop = None
        if spk.get("isLoopbackDevice"):
            self.loop = spk
        else:
            for lb in self.pa.get_loopback_device_info_generator():
                if spk["name"] in lb["name"]:
                    self.loop = lb
                    break
        if not self.loop:
            raise RuntimeError("لم أجد جهاز التقاط صوت السماعات (Loopback). تأكد أن السماعات هي جهاز الإخراج الافتراضي")
        self.out = None
        for i in range(self.pa.get_device_count()):
            dv = self.pa.get_device_info_by_index(i)
            if dv["hostApi"] == wasapi["index"] and dv["maxOutputChannels"] > 0 and out_name.lower() in dv["name"].lower() and not dv.get("isLoopbackDevice"):
                self.out = dv
                break
        if not self.out:
            raise RuntimeError("لم أجد جهاز «%s». ثبّت VB-CABLE ثم أعد تشغيل الكمبيوتر" % out_name)
        if spk["name"] == self.out["name"]:
            raise RuntimeError("جهاز الإخراج الافتراضي هو الكيبل نفسه. اجعل السماعات هي الافتراضية للإخراج")
        self.in_rate = int(self.loop["defaultSampleRate"])
        self.in_ch = int(self.loop["maxInputChannels"]) or 2
        self.out_rate = int(self.out["defaultSampleRate"])
        self.out_ch = min(2, int(self.out["maxOutputChannels"])) or 1
        self.spk_name = spk["name"]
        self.cable_name = self.out["name"]
        self.in_stream = None
        self.out_stream = None

    def open(self, on_input):
        frames_in = int(self.in_rate / 20)  # 50 ms

        def cb(data, frame_count, time_info, status):
            a = np.frombuffer(data, dtype=np.int16).astype(np.float32) / 32768.0
            if self.in_ch > 1:
                a = a.reshape(-1, self.in_ch).mean(axis=1)
            on_input(a)
            return (None, self.pyaudio.paContinue)

        self.in_stream = self.pa.open(format=self.pyaudio.paInt16, channels=self.in_ch, rate=self.in_rate, input=True,
                                      input_device_index=self.loop["index"], frames_per_buffer=frames_in, stream_callback=cb)
        self.out_stream = self.pa.open(format=self.pyaudio.paInt16, channels=self.out_ch, rate=self.out_rate, output=True,
                                       output_device_index=self.out["index"], frames_per_buffer=int(self.out_rate / 50))

    def write(self, mono_float):
        x = np.clip(mono_float, -1, 1)
        pcm = (x * 32767).astype(np.int16)
        if self.out_ch > 1:
            pcm = np.repeat(pcm[:, None], self.out_ch, axis=1).reshape(-1)
        self.out_stream.write(pcm.tobytes())

    def close(self):
        for s in (self.in_stream, self.out_stream):
            try:
                if s:
                    s.stop_stream()
                    s.close()
            except Exception:
                pass
        try:
            self.pa.terminate()
        except Exception:
            pass


def audio_test():
    """Plays a short tone into the cable and measures the speaker loopback level."""
    au = Audio(CFG["out_device"])
    levels = []
    au.open(lambda a: levels.append(float(np.sqrt(np.mean(a * a))) if len(a) else 0.0))
    t = np.arange(int(au.out_rate * 0.6)) / au.out_rate
    au.write(0.3 * np.sin(2 * np.pi * 660 * t).astype(np.float32))
    time.sleep(2.5)
    au.close()
    peak = max(levels) if levels else 0.0
    return {"speakers": au.spk_name, "cable": au.cable_name, "in_rate": au.in_rate, "out_rate": au.out_rate,
            "loopback_peak": round(peak, 4)}


# ---------------------------------------------------------------- call session


class Call:
    def __init__(self, student, purpose, extra):
        self.s = student
        self.purpose = purpose
        self.extra = extra.strip()
        self.state = "ready"        # ready -> live -> ending -> summarizing -> done / error
        self.lines = []             # [{"who": "ai"|"guardian"|"sys", "text": ...}]
        self.error = ""
        self.summary = ""
        self.started = None
        self.ended = None
        self.saved = False
        self._answer = threading.Event()
        self._stop = threading.Event()
        self.thread = None

    # -- transcript helpers (Live API sends transcription in small pieces)
    def add(self, who, text):
        if not text:
            return
        if self.lines and self.lines[-1]["who"] == who and who != "sys":
            self.lines[-1]["text"] += text
        else:
            self.lines.append({"who": who, "text": text})

    def sys(self, text):
        self.lines.append({"who": "sys", "text": text})

    def view(self):
        return {"state": self.state, "lines": self.lines[-200:], "error": self.error, "summary": self.summary,
                "elapsed": int((self.ended or time.time()) - self.started) if self.started else 0, "saved": self.saved,
                "student": {"id": self.s["id"], "name": self.s["name"], "phone": self.s["phone"]},
                "purpose": PURPOSE_LABEL.get(self.purpose, "")}

    def system_prompt(self):
        s = self.s
        first = (s["name"].split() or ["الطالب"])[0]
        st = s["st"]
        me = (CFG.get("me") or {}).get("name") or "فريق المؤسسة"
        facts = ["اسم الطالب: %s" % s["name"]]
        if s["category"]:
            facts.append("الفئة/البرنامج: %s" % s["category"])
        if s["age"]:
            facts.append("العمر: %s" % s["age"])
        if st["total"]:
            facts.append("الحضور المسجّل: غاب %d مرة من %d لقاء، نسبة الالتزام %s" % (st["absent"], st["total"], ("%d%%" % st["rate"]) if st["rate"] is not None else "غير معروفة"))
        return (
            "أنت مساعد صوتي آلي (ذكاء اصطناعي) تتصل نيابة عن %s، والموظف المسؤول هو %s. "
            "أنت الآن في مكالمة هاتفية حقيقية مع ولي أمر الطالب %s.\n"
            "هدف المكالمة: %s.\n"
            "معلومات عن الطالب:\n- %s\n"
            "%s"
            "قواعد إلزامية:\n"
            "1) في أول جملة: سلّم، وعرّف بنفسك بوضوح أنك مساعد آلي بالذكاء الاصطناعي من %s، وأن المكالمة تُسجَّل نصياً لحفظ الملاحظات في ملف الطالب، واسأل إن كان الوقت مناسباً.\n"
            "2) إذا رفض ولي الأمر التحدث مع مساعد آلي أو طلب موظفاً: اعتذر بلطف، أخبره أن موظفاً سيتصل به، ثم ودّعه واستدعِ end_call.\n"
            "3) تكلّم باللهجة الفلسطينية البسيطة المهذبة، بجمل قصيرة جداً، واترك له المجال ليتكلم. لا تُطِل.\n"
            "4) لا تخترع معلومات أو وعوداً أو مواعيد غير موجودة أعلاه. إذا سُئلت عن شيء لا تعرفه قل إن الموظف سيتابع معه.\n"
            "5) لا تطلب معلومات حساسة (أرقام هويات، حسابات، كلمات مرور).\n"
            "6) عندما يتحقق الهدف أو بعد 4 دقائق تقريباً: لخّص ما اتفقتم عليه في جملة، اشكره وودّعه، ثم استدعِ الأداة end_call.\n"
            % (ORG, me, first, PURPOSES.get(self.purpose, PURPOSES["general"]), "\n- ".join(facts),
               ("تعليمات إضافية من الموظف: %s\n" % self.extra) if self.extra else "", ORG)
        )

    def start(self):
        self.thread = threading.Thread(target=self._run, daemon=True)
        self.thread.start()

    def answered(self):
        self._answer.set()

    def stop(self):
        self._stop.set()
        self._answer.set()

    def _run(self):
        try:
            asyncio.run(self._live())
        except Exception as e:
            self.error = str(e)
            self.state = "error"
            return
        if self.state == "error":
            return
        self.ended = self.ended or time.time()
        self._save_transcript()
        self.state = "summarizing"
        try:
            self.summary = summarize(self)
        except Exception as e:
            self.summary = ""
            self.error = "تعذّر التلخيص: %s" % e
        self.state = "done"

    async def _live(self):
        from google import genai
        from google.genai import types

        client = genai.Client(api_key=CFG["gemini_key"])
        model = CFG.get("live_model") or await pick_live_model(client)
        self.sys("النموذج: %s" % model)
        au = Audio(CFG["out_device"])
        loop = asyncio.get_running_loop()
        inq = asyncio.Queue(maxsize=200)
        playq = queue.Queue()
        speaking_until = [0.0]
        half = bool(CFG.get("half_duplex"))
        live_audio = [False]

        def on_input(a):
            if not live_audio[0]:
                return
            if half and time.time() < speaking_until[0]:
                a = np.zeros_like(a)
            pcm = (np.clip(resample(a, au.in_rate, SEND_RATE), -1, 1) * 32767).astype(np.int16).tobytes()
            try:
                loop.call_soon_threadsafe(inq.put_nowait, pcm)
            except Exception:
                pass

        def player():
            while True:
                item = playq.get()
                if item is None:
                    return
                au.write(item)
                speaking_until[0] = time.time() + 0.4

        config = types.LiveConnectConfig(
            response_modalities=["AUDIO"],
            system_instruction=self.system_prompt(),
            input_audio_transcription=types.AudioTranscriptionConfig(),
            output_audio_transcription=types.AudioTranscriptionConfig(),
            speech_config=types.SpeechConfig(voice_config=types.VoiceConfig(
                prebuilt_voice_config=types.PrebuiltVoiceConfig(voice_name=CFG.get("voice") or "Kore"))),
            tools=[types.Tool(function_declarations=[types.FunctionDeclaration(
                name="end_call",
                description="إنهاء المكالمة بعد توديع ولي الأمر",
                parameters=types.Schema(type="OBJECT", properties={"reason": types.Schema(type="STRING", description="سبب الإنهاء باختصار")}),
            )])],
        )
        au.open(on_input)
        pt = threading.Thread(target=player, daemon=True)
        pt.start()
        self.state = "ringing"
        self.sys("بانتظار رد ولي الأمر… اضغط «ردّ ولي الأمر» عندما يرد.")
        try:
            async with client.aio.live.connect(model=model, config=config) as session:
                # wait for the guardian to pick up (the user presses the button)
                while not self._answer.is_set():
                    await asyncio.sleep(0.1)
                if self._stop.is_set():
                    return
                self.state = "live"
                self.started = time.time()
                live_audio[0] = True
                await session.send_client_content(turns=types.Content(role="user", parts=[types.Part(
                    text="ولي الأمر ردّ على الهاتف الآن. ابدأ بالتحية والتعريف بنفسك حسب القواعد.")]), turn_complete=True)
                end_flag = asyncio.Event()

                async def sender():
                    while not end_flag.is_set():
                        try:
                            pcm = await asyncio.wait_for(inq.get(), 0.5)
                        except asyncio.TimeoutError:
                            continue
                        await session.send_realtime_input(audio=types.Blob(data=pcm, mime_type="audio/pcm;rate=%d" % SEND_RATE))

                async def receiver():
                    while not end_flag.is_set():
                        async for msg in session.receive():
                            if msg.data:
                                a = np.frombuffer(msg.data, dtype=np.int16).astype(np.float32) / 32768.0
                                playq.put(resample(a, RECV_RATE, au.out_rate))
                            sc = msg.server_content
                            if sc:
                                if sc.interrupted:
                                    try:
                                        while True:
                                            playq.get_nowait()
                                    except queue.Empty:
                                        pass
                                if sc.input_transcription and sc.input_transcription.text:
                                    self.add("guardian", sc.input_transcription.text)
                                if sc.output_transcription and sc.output_transcription.text:
                                    self.add("ai", sc.output_transcription.text)
                            if msg.tool_call:
                                for fc in msg.tool_call.function_calls or []:
                                    if fc.name == "end_call":
                                        self.sys("المساعد أنهى المحادثة. أغلق الخط من Phone Link إذا لم يُغلق.")
                                        await session.send_tool_response(function_responses=[types.FunctionResponse(id=fc.id, name=fc.name, response={"ok": True})])
                                        end_flag.set()
                            if msg.go_away:
                                self.sys("انتهت جلسة Gemini من طرف الخادم.")
                                end_flag.set()
                            if end_flag.is_set():
                                break

                async def watchdog():
                    while not end_flag.is_set():
                        if self._stop.is_set():
                            self.sys("أوقفت المكالمة يدوياً.")
                            end_flag.set()
                        elif time.time() - self.started > MAX_CALL_SEC:
                            self.sys("تجاوزت المكالمة الحد الأقصى للمدة.")
                            end_flag.set()
                        await asyncio.sleep(0.2)

                async def guard(fn):
                    try:
                        await fn()
                    except asyncio.CancelledError:
                        raise
                    except Exception as e:  # a dead sender/receiver must not leave the call hanging
                        self.error = "انقطع الاتصال مع Gemini: %s" % e
                        self.sys(self.error)
                    finally:
                        end_flag.set()

                tasks = [asyncio.create_task(guard(c)) for c in (sender, receiver, watchdog)]
                await end_flag.wait()
                self.state = "ending"
                # let the goodbye finish playing
                t0 = time.time()
                while not playq.empty() and time.time() - t0 < 8:
                    await asyncio.sleep(0.2)
                await asyncio.sleep(0.8)
                for t in tasks:
                    t.cancel()
                await asyncio.gather(*tasks, return_exceptions=True)
        finally:
            live_audio[0] = False
            self.ended = time.time()
            playq.put(None)
            au.close()

    def transcript_text(self):
        who = {"ai": "المساعد", "guardian": "ولي الأمر", "sys": "—"}
        return "\n".join("%s: %s" % (who[l["who"]], l["text"].strip()) for l in self.lines if l["who"] != "sys")

    def _save_transcript(self):
        try:
            os.makedirs(CALLS_DIR, exist_ok=True)
            name = datetime.now().strftime("%Y-%m-%d_%H%M") + "_" + "".join(c for c in self.s["name"] if c.isalnum() or c == " ").strip().replace(" ", "_")[:40] + ".txt"
            with open(os.path.join(CALLS_DIR, name), "w", encoding="utf-8") as f:
                f.write("%s\n%s · %s\n\n%s\n" % (self.s["name"], self.s["phone"], PURPOSE_LABEL.get(self.purpose, ""), self.transcript_text()))
        except Exception:
            pass

    def note_text(self, summary):
        dur = int((self.ended or time.time()) - (self.started or time.time()))
        d = ("%d ثانية" % dur) if dur < 60 else ("%d دقيقة" % round(dur / 60))
        body = " · ".join(x.strip().lstrip("-• ").strip() for x in summary.splitlines() if x.strip())
        return "🤖 مكالمة آلية (%s) – حوالي %s: %s [ملخص ذكي]" % (PURPOSE_LABEL.get(self.purpose, "عام"), d, body)


async def pick_live_model(client):
    best = None
    async for m in await client.aio.models.list():
        acts = m.supported_actions or []
        if "bidiGenerateContent" in acts:
            name = m.name.split("/")[-1]
            score = (("native-audio" in name) * 2) + ("preview" not in name) + (("2.5" in name) or ("3" in name))
            if not best or score > best[0]:
                best = (score, name)
    if not best:
        raise RuntimeError("لا يوجد نموذج Gemini Live متاح لهذا المفتاح")
    CFG["live_model"] = best[1]
    save_cfg(CFG)
    return best[1]


def summarize(call):
    from google import genai
    from google.genai import types
    text = call.transcript_text()
    if not text.strip():
        return "لم يُسجَّل أي كلام (قد لا يكون ولي الأمر ردّ)."
    client = genai.Client(api_key=CFG["gemini_key"])
    prompt = ("لخّص هذه المكالمة الهاتفية بين مساعد آلي من %s وولي أمر الطالب \"%s\". هدفها: %s.\n"
              "اكتب من 2 إلى 4 نقاط قصيرة بالعربية تبدأ كل منها بـ \"- \": نتيجة المكالمة، ما قاله ولي الأمر، ما تم الاتفاق عليه، والمتابعة المطلوبة من الموظف إن وجدت. "
              "لا تخترع شيئاً غير موجود في النص، ولا تكتب مقدمة.\n\nنص المكالمة:\n%s"
              % (ORG, call.s["name"], PURPOSES.get(call.purpose), text))
    r = client.models.generate_content(model=CFG.get("text_model") or "gemini-flash-latest", contents=prompt,
                                       config=types.GenerateContentConfig(temperature=0.2))
    return (r.text or "").strip()


# ---------------------------------------------------------------- local web UI


STATE = {"students": [], "call": None, "loaded_at": None}


def ui_html():
    p = os.path.join(getattr(sys, "_MEIPASS", base_dir()), "ui.html")
    with open(p, encoding="utf-8") as f:
        return f.read()


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def _send(self, code, obj, ctype="application/json; charset=utf-8"):
        data = obj if isinstance(obj, bytes) else (obj.encode("utf-8") if isinstance(obj, str) else json.dumps(obj, ensure_ascii=False).encode("utf-8"))
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def _body(self):
        n = int(self.headers.get("Content-Length") or 0)
        try:
            return json.loads(self.rfile.read(n).decode("utf-8") or "{}")
        except Exception:
            return {}

    def do_GET(self):
        if self.path in ("/", "/index.html"):
            return self._send(200, ui_html(), "text/html; charset=utf-8")
        if self.path == "/api/state":
            c = STATE["call"]
            return self._send(200, {"ok": True, "version": VERSION, "me": CFG.get("me"), "logged": bool(CFG.get("token")),
                                    "has_key": bool(CFG.get("gemini_key")), "out_device": CFG.get("out_device"),
                                    "live_model": CFG.get("live_model"), "voice": CFG.get("voice"), "half_duplex": CFG.get("half_duplex"),
                                    "call": c.view() if c else None})
        self._send(404, {"ok": False})

    def do_POST(self):
        # only accept requests from our own page
        origin = self.headers.get("Origin") or ""
        if origin and origin not in ("http://127.0.0.1:%d" % PORT, "http://localhost:%d" % PORT):
            return self._send(403, {"ok": False, "error": "forbidden"})
        b = self._body()
        try:
            r = self.route(self.path, b)
            self._send(200, {"ok": True, "data": r})
        except ApiError as e:
            if e.code == "AUTH":
                CFG["token"] = ""
                save_cfg(CFG)
            self._send(200, {"ok": False, "code": e.code, "error": str(e)})
        except Exception as e:
            self._send(200, {"ok": False, "code": "ERROR", "error": str(e)})

    def route(self, path, b):
        if path == "/api/login":
            CFG["token"] = ""
            d = api("login", username=b.get("username", ""), pin=b.get("pin", ""))
            CFG["token"] = d["token"]
            CFG["me"] = d["me"]
            if (d["me"].get("level") or 0) < 2:
                raise ApiError("FORBIDDEN", "حسابك للمشاهدة فقط ولا يستطيع حفظ الملاحظات")
            save_cfg(CFG)
            return d["me"]
        if path == "/api/settings":
            for k in ("gemini_key", "voice", "out_device", "live_model"):
                if k in b:
                    CFG[k] = str(b[k]).strip()
            if "half_duplex" in b:
                CFG["half_duplex"] = bool(b["half_duplex"])
            save_cfg(CFG)
            return True
        if path == "/api/students":
            STATE["students"] = load_students()
            STATE["loaded_at"] = time.time()
            return STATE["students"]
        if path == "/api/audiotest":
            return audio_test()
        if path == "/api/dial":
            c = STATE["call"]
            if c and c.state in ("ringing", "live", "ending", "summarizing"):
                raise ApiError("BUSY", "توجد مكالمة جارية")
            if not CFG.get("gemini_key"):
                raise ApiError("NOKEY", "أضف مفتاح Gemini من الإعدادات")
            s = next((x for x in STATE["students"] if x["id"] == b.get("id")), None)
            if not s:
                raise ApiError("NOT_FOUND", "الطالب غير موجود")
            phone = digits(b.get("phone") or s["phone"])
            if len(phone) < 9:
                raise ApiError("BAD", "رقم الجوال غير صالح")
            c = Call(s, b.get("purpose") or "general", b.get("extra") or "")
            STATE["call"] = c
            c.start()
            # Phone Link registers itself for tel: links on Windows
            try:
                os.startfile("tel:" + phone)  # type: ignore[attr-defined]
            except Exception:
                webbrowser.open("tel:" + phone)
            return c.view()
        if path == "/api/answered":
            if STATE["call"]:
                STATE["call"].answered()
            return True
        if path == "/api/stop":
            if STATE["call"]:
                STATE["call"].stop()
            return True
        if path == "/api/save":
            c = STATE["call"]
            if not c or c.state != "done":
                raise ApiError("BAD", "لا توجد مكالمة منتهية")
            summary = (b.get("summary") or c.summary or "").strip()
            if not summary:
                raise ApiError("BAD", "الملخص فارغ")
            note = c.note_text(summary)
            api("addNote", id=c.s["id"], note=note)
            c.saved = True
            return note
        if path == "/api/logout":
            CFG["token"] = ""
            CFG["me"] = None
            save_cfg(CFG)
            return True
        raise ApiError("NOT_FOUND", "غير موجود")


def main():
    srv = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    url = "http://127.0.0.1:%d/" % PORT
    print("%s %s" % (APP_NAME, VERSION))
    print("Open: " + url)
    print("Keep this window open while calling. Close it to quit.")
    threading.Timer(0.8, lambda: webbrowser.open(url)).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
