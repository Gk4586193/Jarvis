import os

# Read API key from Replit secrets
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")

if not GEMINI_API_KEY:
    print("⚠️ WARNING: GEMINI_API_KEY not found. Please add it in the Secrets tab.")
    print("The app will start but AI features won't work until you add the API key.")
    GEMINI_API_KEY = "dummy_key_for_testing"