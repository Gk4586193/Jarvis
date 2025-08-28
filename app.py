from flask import Flask, render_template, request, jsonify
import google.generativeai as genai
import asyncio
import base64
import edge_tts
import json, os, re, tempfile, subprocess, random
from collections import deque
from config import GEMINI_API_KEY

app = Flask(__name__)

# ---------------- Gemini Setup ----------------
genai.configure(api_key=GEMINI_API_KEY)
model = genai.GenerativeModel("gemini-1.5-flash")

# ---------------- Memory Setup ----------------
MEMORY_PATH = "memory.json"
CHAT_HISTORY = deque(maxlen=8)  # short-term context

# ---------------- Global State ----------------
CURRENT_TTS_TASK = None  # <-- Track current TTS for interrupt

# 🔑 interrupt keywords
INTERRUPT_KEYWORDS = {
    "रुको", "रुक", "चुप", "बस", "stop", "pause",
    "jarvis ruk", "jarvis stop", "ruk jao", "rukna"
}

# 🔑 dynamic interrupt replies
INTERRUPT_REPLIES = [
    "ठीक है सर, मैं रुक गई।",
    "जी सर, मैंने बोलना रोक दिया।",
    "ओके, अब मैं चुप हूँ।",
    "ठीक है, जैसा आप चाहें।",
    "ठीक है सर, आगे से ध्यान रखूँगी।"
]

# ---------------- Memory Helpers ----------------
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

def extract_memories(user_text):
    facts = []
    m = re.search(r"मेरा नाम (.*?) है", user_text)
    if m:
        facts.append({"type": "name", "value": m.group(1)})
    m = re.search(r"(मेरा|मेरी) (शहर|city) (.*?) है", user_text)
    if m:
        facts.append({"type": "city", "value": m.group(3)})
    return facts

def merge_memory(new_facts):
    if not new_facts:
        return
    mem = load_memory()
    keyset = {(m["type"], m["value"]) for m in mem}
    for f in new_facts:
        if (f["type"], f["value"]) not in keyset:
            mem.append(f)
            keyset.add((f["type"], f["value"]))
    save_memory(mem)

def render_memory_snippet(mem):
    return "; ".join([f"{m['type']}: {m['value']}" for m in mem[-10:]])

# ---------------- Jarvis Brain ----------------
def build_prompt(user_text):
    mem = render_memory_snippet(load_memory())
    history = "\n".join(
        [f"User: {t['user']}\nJarvis: {t['jarvis']}" for t in CHAT_HISTORY]
    )
    return (
        "तुम Jarvis हो, एक स्मार्ट AI असिस्टेंट। "
        "हमेशा user को 'Sir' कहकर संबोधित करो लेकिन हर जवाब की शुरुआत 'नमस्ते Sir' से बार-बार मत करो। "
        "Hindi में natural और respectful tone में जवाब दो। "
        "छोटे सवाल पर छोटा जवाब दो, बड़े सवाल पर detail दो।\n"
        f"[Memory] {mem}\n"
        f"{history}\n"
        f"User: {user_text}\nJarvis:"
    )

def clean_response(text: str) -> str:
    if not text:
        return ""
    cleaned = re.sub(r"^(Jarvis|जार्विस)\s*[:：-]*\s*", "", text.strip(), flags=re.I)
    return cleaned.strip()

def ask_jarvis(user_text):
    try:
        response = model.generate_content(build_prompt(user_text))
        return clean_response(response.text or "")
    except Exception as e:
        return f"माफ़ कीजिए Sir, समस्या हुई: {e}"

# ---------------- Fast Edge TTS ----------------
async def tts_async(text, tmp_path):
    global CURRENT_TTS_TASK
    communicate = edge_tts.Communicate(text, voice="hi-IN-SwaraNeural")
    CURRENT_TTS_TASK = communicate  # track current

    audio_chunks = []
    async for chunk in communicate.stream():
        if CURRENT_TTS_TASK is None:
            # interrupted -> stop early
            return None
        if chunk["type"] == "audio" and "data" in chunk:
            audio_chunks.append(chunk["data"])

    audio_bytes = b"".join(audio_chunks)

    with open(tmp_path, "wb") as f:
        f.write(audio_bytes)

    return base64.b64encode(audio_bytes).decode("utf-8")

def get_audio_duration(filepath):
    try:
        result = subprocess.run(
            [
                "ffprobe",
                "-v",
                "error",
                "-show_entries",
                "format=duration",
                "-of",
                "default=noprint_wrappers=1:nokey=1",
                filepath,
            ],
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
        )
        return float(result.stdout.decode().strip())
    except Exception:
        return 0.0

def text_to_speech_with_duration(text):
    global CURRENT_TTS_TASK
    with tempfile.NamedTemporaryFile(delete=False, suffix=".mp3") as tmp:
        tmp_path = tmp.name

    audio_b64 = asyncio.run(tts_async(text, tmp_path))
    if audio_b64 is None:  # interrupted
        CURRENT_TTS_TASK = None
        return "", 0.0

    duration = get_audio_duration(tmp_path)
    os.remove(tmp_path)

    CURRENT_TTS_TASK = None
    return audio_b64, duration

# ---------------- Routes ----------------
@app.route("/")
def index():
    return render_template("index.html")

@app.route("/process", methods=["POST"])
def process():
    # Accept either "text" or "interrupt" param (compat with frontend)
    is_interrupt_param = request.form.get("interrupt", "").strip().lower() == "true"
    user_text = request.form.get("text", "").strip()

    # If interrupt param set -> treat as interrupt
    if is_interrupt_param:
        global CURRENT_TTS_TASK
        CURRENT_TTS_TASK = None
        ai_response = random.choice(INTERRUPT_REPLIES)
        CHAT_HISTORY.append({"user": "[interrupt]", "jarvis": ai_response})
        audio_b64, duration = text_to_speech_with_duration(ai_response)
        return jsonify({"reply": ai_response, "audioBase64": audio_b64, "duration": duration})

    # If no text provided -> early return (preserve previous behavior)
    if not user_text:
        return jsonify({"reply": "❌ Empty input", "audioBase64": "", "duration": 0})

    normalized = user_text.lower()
    if any(k in normalized for k in INTERRUPT_KEYWORDS):
        global CURRENT_TTS_TASK
        CURRENT_TTS_TASK = None
        # choose random polite reply
        ai_response = random.choice(INTERRUPT_REPLIES)
        CHAT_HISTORY.append({"user": user_text, "jarvis": ai_response})

        # 🔊 give voice also for interrupt
        audio_b64, duration = text_to_speech_with_duration(ai_response)

        return jsonify({
            "reply": ai_response,
            "audioBase64": audio_b64,
            "duration": duration
        })

    merge_memory(extract_memories(user_text))

    ai_response = ask_jarvis(user_text)
    CHAT_HISTORY.append({"user": user_text, "jarvis": ai_response})

    audio_b64, duration = text_to_speech_with_duration(ai_response)

    return jsonify({
        "reply": ai_response,
        "audioBase64": audio_b64,
        "duration": duration
    })

@app.route("/interrupt", methods=["POST"])
def interrupt():
    global CURRENT_TTS_TASK
    CURRENT_TTS_TASK = None
    return jsonify({"status": "interrupted"})

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000, debug=True)