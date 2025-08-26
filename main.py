# This file is kept only for backward compatibility
# Main Flask app is in app.py

from app import app

if __name__ == "__main__":
    print("⚠️ Please run 'python app.py' instead for the main application")
    app.run(host="0.0.0.0", port=5000, debug=True)