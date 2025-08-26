from flask import Flask, render_template, request, jsonify
import asyncio
import base64
import edge_tts
import json, os, re, tempfile, subprocess
from collections import deque

# ---------- Gemini ----------
import google.generativeai as genai
from config import GEMINI_API_KEY

app = Flask(__name__)

# ---- Gemini setup ----
genai.configure(api_key=GEMINI_API_KEY)
model = genai.GenerativeModel("gemini-1.5-flash")

# ---- Memory / History ----
MEMORY_PATH = "memory.json"
CHAT_HISTORY = deque(maxlen=8)

def load_memory():
    if not os.path.exists(MEMORY_PATH):
        return []
    try:
        with open(MEMORY_PATH, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return []

def save_memory(mem_list):
    try:
        with open(MEMORY_PATH, "w", encoding="utf-8") as f:
            json.dump(mem_list, f, ensure_ascii=False, indent=2)
    except Exception:
        pass

def extract_memories(user_text: str):
    facts = []
    m = re.search(r"à¤®à¥‡à¤°à¤¾ à¤¨à¤¾à¤® (.*?) à¤¹à¥ˆ", user_text)
    if m: facts.append({"type": "name", "value": m.group(1)})
    m = re.search(r"(à¤®à¥‡à¤°à¤¾|à¤®à¥‡à¤°à¥€) (à¤¶à¤¹à¤°|city) (.*?) à¤¹à¥ˆ", user_text)
    if m: facts.append({"type": "city", "value": m.group(3)})
    return facts

def merge_memory(new_facts):
    if not new_facts: return
    mem = load_memory()
    keyset = {(m["type"], m["value"]) for m in mem}
    for f in new_facts:
        key = (f["type"], f["value"])
        if key not in keyset:
            mem.append(f)
            keyset.add(key)
    save_memory(mem)

def render_memory_snippet(mem):
    return "; ".join([f"{m['type']}: {m['value']}" for m in mem[-10:]])

# ---- Prompt / Brain ----
def build_prompt(user_text: str) -> str:
    mem = render_memory_snippet(load_memory())
    history = "\n".join([f"User: {t['user']}\nJarvis: {t['jarvis']}" for t in CHAT_HISTORY])
    return (
        "à¤¤à¥à¤® Jarvis à¤¹à¥‹, à¤à¤• à¤¸à¥à¤®à¤¾à¤°à¥à¤Ÿ AI à¤…à¤¸à¤¿à¤¸à¥à¤Ÿà¥‡à¤‚à¤Ÿà¥¤ "
        "à¤¯à¥‚à¤œà¤° à¤•à¥‹ 'Sir' à¤•à¤¹à¤•à¤° à¤†à¤¦à¤° à¤¦à¤¿à¤–à¤¾à¤“, à¤²à¥‡à¤•à¤¿à¤¨ à¤¹à¤° à¤œà¤µà¤¾à¤¬ 'à¤¨à¤®à¤¸à¥à¤¤à¥‡ Sir' à¤¸à¥‡ à¤¶à¥à¤°à¥‚ à¤¨ à¤•à¤°à¥‹à¥¤ "
        "Hindi à¤®à¥‡à¤‚ natural à¤”à¤° respectful à¤Ÿà¥‹à¤¨ à¤°à¤–à¥‹à¥¤ "
        "à¤›à¥‹à¤Ÿà¥‡ à¤¸à¤µà¤¾à¤² à¤ªà¤° à¤›à¥‹à¤Ÿà¤¾ à¤œà¤µà¤¾à¤¬, à¤¬à¤¡à¤¼à¥‡ à¤¸à¤µà¤¾à¤² à¤ªà¤° à¤œà¤¼à¥à¤¯à¤¾à¤¦à¤¾ detail à¤¦à¥‹à¥¤\n"
        f"[Memory] {mem}\n"
        f"{history}\n"
        f"User: {user_text}\nJarvis:"
    )

def clean_response(text: str) -> str:
    if not text: return ""
    cleaned = re.sub(r"^(Jarvis|à¤¯à¤¾à¤°à¥à¤µà¤¿à¤¸)\s*[:ï¼š-]*\s*", "", text.strip(), flags=re.I)
    return cleaned.strip()

def ask_jarvis(user_text: str) -> str:
    try:
        resp = model.generate_content(build_prompt(user_text))
        return clean_response(resp.text or "")
    except Exception as e:
        return f"à¤®à¤¾à¤«à¤¼ à¤•à¥€à¤œà¤¿à¤ Sir, à¤¸à¤®à¤¸à¥à¤¯à¤¾ à¤¹à¥à¤ˆ: {e}"

# ---- Edge TTS + duration ----
async def tts_async(text: str, tmp_path: str) -> str:
    communicate = edge_tts.Communicate(text, voice="hi-IN-SwaraNeural")
    audio_bytes = b""
    async for chunk in communicate.stream():
        if chunk.get("type") == "audio" and "data" in chunk:
            audio_bytes += chunk["data"]
    with open(tmp_path, "wb") as f:
        f.write(audio_bytes)
    return base64.b64encode(audio_bytes).decode("utf-8")

def ffprobe_duration(path: str) -> float:
    try:
        out = subprocess.run(
            ["ffprobe", "-v", "error", "-show_entries", "format=duration",
             "-of", "default=noprint_wrappers=1:nokey=1", path],
            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, check=False
        )
        return float((out.stdout or b"0").decode().strip() or 0)
    except Exception:
        return 0.0

def tts_with_duration(text: str):
    with tempfile.NamedTemporaryFile(delete=False, suffix=".mp3") as tmp:
        tmp_path = tmp.name
    try:
        audio_b64 = asyncio.run(tts_async(text, tmp_path))
        duration = ffprobe_duration(tmp_path)
        return audio_b64, duration
    finally:
        try: os.remove(tmp_path)
        except Exception: pass

# ---- Routes ----
@app.route("/")
def index():
    return render_template("index.html")

@app.route("/process", methods=["POST"])
def process():
    if request.form.get("interrupt") == "true":
        return jsonify({"reply": "", "audioBase64": "", "duration": 0})

    user_text = (request.form.get("text") or "").strip()
    if not user_text:
        return jsonify({"reply": "âŒ Empty input", "audioBase64": "", "duration": 0})

    # memory
    merge_memory(extract_memories(user_text))

    # LLM reply
    reply = ask_jarvis(user_text)
    CHAT_HISTORY.append({"user": user_text, "jarvis": reply})

    # TTS
    audio_b64, duration = tts_with_duration(reply)

    return jsonify({"reply": reply, "audioBase64": audio_b64, "duration": duration})

if __name__ == "__main__":
    # âœ… Use port 5000 for Replit forwarding
    app.run(host="0.0.0.0", port=5000, debug=True)