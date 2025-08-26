from flask import Flask, render_template, request, jsonify
import google.generativeai as genai
import asyncio, base64, edge_tts, json, os, re
from collections import deque
from config import GEMINI_API_KEY

app = Flask(__name__)

# ---------------- Gemini Setup ----------------
genai.configure(api_key=GEMINI_API_KEY)
model = genai.GenerativeModel("gemini-1.5-flash")

# ---------------- Memory Setup ----------------
MEMORY_PATH = "memory.json"
CHAT_HISTORY = deque(maxlen=8)  # short-term memory

def load_memory():
    if not os.path.exists(MEMORY_PATH):
        return []
    try:
        with open(MEMORY_PATH, "r", encoding="utf-8") as f:
            return json.load(f)
    except:
        return []

def save_memory(mem_list):
    try:
        with open(MEMORY_PATH, "w", encoding="utf-8") as f:
            json.dump(mem_list, f, ensure_ascii=False, indent=2)
    except:
        pass

def extract_memories(user_text):
    facts = []
    m = re.search(r"मेरा नाम (.*?) है", user_text)
    if m: facts.append({"type": "name", "value": m.group(1)})
    m = re.search(r"(मेरा|मेरी) (शहर|city) (.*?) है", user_text)
    if m: facts.append({"type": "city", "value": m.group(3)})
    return facts

def merge_memory(new_facts):
    if not new_facts: return
    mem = load_memory()
    keyset = {(m["type"], m["value"]) for m in mem}
    for f in new_facts:
        if (f["type"], f["value"]) not in keyset:
            mem.append(f)
    save_memory(mem)

def render_memory_snippet(mem):
    return "; ".join([f"{m['type']}: {m['value']}" for m in mem[-10:]])

# ---------------- Jarvis Brain ----------------
def build_prompt(user_text):
    mem = render_memory_snippet(load_memory())
    history = "\n".join([f"User: {t['user']}\nJarvis: {t['jarvis']}" for t in CHAT_HISTORY])
    return (
        "तुम Jarvis हो, एक स्मार्ट AI असिस्टेंट। "
        "हमेशा यूजर को 'Sir' कहकर जवाब दो। "
        "Hindi में natural और respectful tone में बात करो। "
        "छोटे सवाल पर छोटा जवाब दो, बड़े सवाल पर detail दो।\n"
        f"[Memory] {mem}\n"
        f"{history}\n"
        f"User: {user_text}\nJarvis:"
    )

def clean_response(text: str) -> str:
    if not text: return ""
    return re.sub(r"^(Jarvis|यार्विस)\s*[:：-]*\s*", "", text.strip(), flags=re.I).strip()

def ask_jarvis(user_text):
    try:
        response = model.generate_content(build_prompt(user_text))
        return clean_response(response.text or "")
    except Exception as e:
        return f"माफ़ कीजिए Sir, समस्या हुई: {e}"

# ---------------- Fast TTS ----------------
async def tts_async(text):
    communicate = edge_tts.Communicate(text, voice="hi-IN-SwaraNeural")
    audio_chunks = []
    async for chunk in communicate.stream():
        if chunk["type"] == "audio":
            audio_chunks.append(chunk["data"])
    return base64.b64encode(b"".join(audio_chunks)).decode("utf-8")

def text_to_speech_base64(text):
    return asyncio.run(tts_async(text))

# ---------------- Routes ----------------
@app.route("/")
def index():
    return render_template("index.html")

@app.route("/process", methods=["POST"])
def process():
    user_text = request.form.get("text", "").strip()
    if not user_text:
        return jsonify({"reply": "❌ Empty input", "audioBase64": ""})

    merge_memory(extract_memories(user_text))
    ai_response = ask_jarvis(user_text)
    CHAT_HISTORY.append({"user": user_text, "jarvis": ai_response})

    audio_b64 = text_to_speech_base64(ai_response)

    return jsonify({"reply": ai_response, "audioBase64": audio_b64})

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000, debug=True)