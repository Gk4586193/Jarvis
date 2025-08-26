
from flask import Flask, render_template, request, jsonify
import google.generativeai as genai
import asyncio, base64, edge_tts, json, os, re
from collections import deque
from config import GEMINI_API_KEY

app = Flask(__name__)

# Enable debug logging
import logging
logging.basicConfig(level=logging.DEBUG)

# ---------------- Gemini Setup ----------------
print("🔧 Initializing Gemini AI...")
try:
    genai.configure(api_key=GEMINI_API_KEY)
    model = genai.GenerativeModel("gemini-1.5-flash")
    print("✅ Gemini AI configured successfully")
except Exception as e:
    print(f"❌ Gemini setup failed: {e}")
    model = None

# ---------------- Memory ----------------
MEMORY_PATH = "memory.json"
CHAT_HISTORY = deque(maxlen=8)

def load_memory():
    if not os.path.exists(MEMORY_PATH): 
        print("📝 No memory file found, creating new one")
        return []
    try:
        with open(MEMORY_PATH, "r", encoding="utf-8") as f:
            data = json.load(f)
            print(f"📝 Loaded {len(data)} memory items")
            return data
    except Exception as e:
        print(f"❌ Memory load error: {e}")
        return []

def save_memory(mem):
    try:
        with open(MEMORY_PATH, "w", encoding="utf-8") as f:
            json.dump(mem, f, ensure_ascii=False, indent=2)
        print(f"💾 Saved {len(mem)} memory items")
    except Exception as e:
        print(f"❌ Memory save error: {e}")

def merge_memory(facts):
    if not facts: return
    mem = load_memory()
    for f in facts:
        if f not in mem:
            mem.append(f)
    save_memory(mem)

def render_memory_snippet(mem):
    return "; ".join([f"{m.get('type', 'info')}: {m.get('value', str(m))}" for m in mem[-10:]])

# ---------------- Brain ----------------
def build_prompt(user_text):
    mem = render_memory_snippet(load_memory())
    history = "\n".join(
        [f"User: {t['user']}\nJarvis: {t['jarvis']}" for t in CHAT_HISTORY]
    )
    prompt = (
        "तुम Jarvis हो, एक स्मार्ट AI असिस्टेंट। "
        "हमेशा यूजर को 'Sir' कहकर आदर दिखाओ लेकिन हर जवाब की शुरुआत बार-बार 'नमस्ते Sir' से मत करो। "
        "Hindi में respectful और natural tone में जवाब दो। संक्षिप्त और सटीक उत्तर दो।\n"
        f"[Memory] {mem}\n{history}\nUser: {user_text}\nJarvis:"
    )
    print(f"🧠 Generated prompt length: {len(prompt)} chars")
    return prompt

def clean_response(text: str) -> str:
    if not text: return ""
    cleaned = re.sub(r"^(Jarvis|यार्विस|jarvis)\s*[:：-]*\s*", "", text.strip(), flags=re.I)
    print(f"✨ Cleaned response: {cleaned[:50]}...")
    return cleaned

def ask_jarvis(user_text):
    print(f"🤖 Processing user input: {user_text}")
    try:
        if GEMINI_API_KEY == "dummy_key_for_testing":
            response = "Sir, कृपया पहले Secrets में GEMINI_API_KEY add करें।"
            print("⚠️ Using dummy API key")
            return response
        
        if not model:
            response = "Sir, AI model initialization में समस्या है।"
            print("❌ Model not initialized")
            return response
        
        print("🔄 Generating AI response...")
        ai_response = model.generate_content(build_prompt(user_text))
        response_text = clean_response(ai_response.text or "")
        
        if not response_text:
            response_text = "Sir, मुझे समझ नहीं आया। कृपया फिर से कहें।"
        
        print(f"✅ AI response generated: {response_text[:50]}...")
        return response_text
        
    except Exception as e:
        error_msg = f"माफ़ कीजिए Sir, समस्या हुई: {str(e)}"
        print(f"❌ AI error: {e}")
        return error_msg

# ---------------- TTS ----------------
async def tts_async(text):
    print(f"🔊 Generating TTS for: {text[:30]}...")
    try:
        communicate = edge_tts.Communicate(text, voice="hi-IN-SwaraNeural")
        audio_chunks = []
        async for chunk in communicate.stream():
            if chunk["type"] == "audio":
                audio_chunks.append(chunk["data"])
        
        if audio_chunks:
            audio_data = b"".join(audio_chunks)
            base64_audio = base64.b64encode(audio_data).decode("utf-8")
            print(f"✅ TTS generated: {len(base64_audio)} chars")
            return base64_audio
        else:
            print("❌ No audio chunks generated")
            return ""
    except Exception as e:
        print(f"❌ TTS error: {e}")
        return ""

def text_to_speech_base64(text):
    try:
        return asyncio.run(tts_async(text))
    except Exception as e:
        print(f"❌ TTS asyncio error: {e}")
        return ""

# ---------------- Routes ----------------
@app.route("/")
def index():
    print("📄 Serving index page")
    return render_template("index.html")

@app.route("/process", methods=["POST"])
def process():
    print("\n" + "="*50)
    print("📨 Received POST request to /process")
    
    try:
        # Get user input
        user_text = request.form.get("text", "").strip()
        print(f"📝 User input: '{user_text}'")
        
        if not user_text:
            print("❌ Empty input received")
            return jsonify({
                "reply": "कुछ तो कहिए Sir", 
                "audioBase64": "",
                "status": "error"
            })

        # Generate AI response
        print("🤖 Calling ask_jarvis...")
        ai_response = ask_jarvis(user_text)
        
        # Save to chat history
        CHAT_HISTORY.append({"user": user_text, "jarvis": ai_response})
        print(f"💭 Added to chat history. Total: {len(CHAT_HISTORY)}")
        
        # Generate TTS
        print("🔊 Generating TTS...")
        audio_b64 = text_to_speech_base64(ai_response)
        
        # Prepare response
        response_data = {
            "reply": ai_response, 
            "audioBase64": audio_b64,
            "status": "success"
        }
        
        print(f"✅ Response ready - Reply: {len(ai_response)} chars, Audio: {len(audio_b64)} chars")
        print("="*50 + "\n")
        
        return jsonify(response_data)
        
    except Exception as e:
        error_msg = f"Server error: {str(e)}"
        print(f"❌ Process error: {e}")
        return jsonify({
            "reply": "Sir, server में समस्या है।", 
            "audioBase64": "",
            "status": "error",
            "error": error_msg
        }), 500

@app.route("/health")
def health():
    return jsonify({
        "status": "healthy",
        "gemini_configured": GEMINI_API_KEY != "dummy_key_for_testing",
        "model_ready": model is not None
    })

if __name__ == "__main__":
    print("\n🚀 Starting Jarvis Flask Server...")
    print(f"🔑 API Key Status: {'✅ Real' if GEMINI_API_KEY != 'dummy_key_for_testing' else '⚠️ Dummy'}")
    print(f"🤖 Model Status: {'✅ Ready' if model else '❌ Failed'}")
    print("📡 Server running on http://0.0.0.0:5000")
    print("🎤 Open in browser to start voice interaction\n")
    
    app.run(host="0.0.0.0", port=5000, debug=True)
