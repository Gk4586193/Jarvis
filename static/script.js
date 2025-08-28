let recognition = null;
let isRecognizing = false;
let currentAudio = null;
let isJarvisSpeaking = false;
let isInterrupting = false;
let jarvisLastReplyText = ""; // last jarvis reply (used to detect loopback)

/* --- Helper: create SpeechRecognition --- */
function createRecognition() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return null;
  const r = new SR();
  r.lang = "hi-IN";
  r.interimResults = false;
  r.continuous = true;
  return r;
}

/* --- Helper: simple similarity check (word overlap) --- */
function isLikelyJarvisSpeech(transcript, jarvisText) {
  if (!jarvisText || !transcript) return false;
  const a = jarvisText.toLowerCase().replace(/[^\w\s]/g, "").split(/\s+/).filter(Boolean);
  const b = transcript.toLowerCase().replace(/[^\w\s]/g, "").split(/\s+/).filter(Boolean);
  if (a.length === 0 || b.length === 0) return false;

  let common = 0;
  const aset = new Set(a);
  for (const w of b) if (aset.has(w)) common++;

  const overlapRatio = common / Math.max(a.length, b.length); // conservative
  return overlapRatio >= 0.6; // threshold
}

/* --- UI: add message with labels and optional typing animation --- */
const chatBox = document.getElementById("chat");

function addMessage(sender, text) {
  if (!chatBox) return;
  const msg = document.createElement("div");
  msg.className = sender;
  if (sender === "user") {
    msg.innerHTML = `<b>You:</b> ${escapeHtml(text)}`;
  } else if (sender === "jarvis") {
    msg.innerHTML = `<b>Jarvis:</b> ${escapeHtml(text)}`;
    jarvisLastReplyText = String(text || "");
  } else {
    msg.innerText = text;
  }
  chatBox.appendChild(msg);
  chatBox.scrollTop = chatBox.scrollHeight;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, function(m) {
    return ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" })[m];
  });
}

/* --- typing animation for Jarvis (adds message then types) --- */
async function typeWriterAndShow(text) {
  if (!chatBox) return;
  const p = document.createElement("div");
  p.className = "jarvis";
  p.innerHTML = `<b>Jarvis:</b> <span class="tw"></span>`;
  chatBox.appendChild(p);
  const span = p.querySelector(".tw");
  for (let i = 0; i < text.length; i++) {
    span.innerText += text.charAt(i);
    chatBox.scrollTop = chatBox.scrollHeight;
    await new Promise(r => setTimeout(r, 28)); // typing speed - tweak if needed
  }
  jarvisLastReplyText = text;
}

/* --- Interrupt request to server --- */
async function sendInterrupt() {
  if (isInterrupting) return;
  isInterrupting = true;

  // stop playing audio locally
  if (currentAudio) {
    try { currentAudio.pause(); } catch (e) {}
    currentAudio = null;
  }
  isJarvisSpeaking = false;

  // POST interrupt param to /process (app.py supports it)
  try {
    const res = await fetch("/process", {
      method: "POST",
      body: new URLSearchParams({ interrupt: "true" }),
      headers: { "Content-Type": "application/x-www-form-urlencoded" }
    });
    const data = await res.json();

    const reply = data.reply && data.reply.trim()
      ? data.reply
      : "ठीक है, मैंने बोलना रोक दिया।";

    // show with typing animation if text non-empty
    if (reply) {
      await typeWriterAndShow(reply);
    } else {
      addMessage("jarvis", reply);
    }

    if (data.audioBase64) {
      playAudio(data.audioBase64, data.duration, reply);
    } else {
      setTimeout(() => {
        if (!isRecognizing) startRecognition();
      }, 300);
    }
  } catch (e) {
    console.warn("Interrupt request failed:", e);
    addMessage("jarvis", "⚠️ Interrupt में error आया।");
    setTimeout(() => {
      if (!isRecognizing) startRecognition();
    }, 300);
  } finally {
    isInterrupting = false;
  }
}

/* --- Start (or ensure) recognition --- */
function startRecognition() {
  if (isRecognizing && recognition) return;

  recognition = createRecognition();
  if (!recognition) {
    console.warn("SpeechRecognition not supported");
    return;
  }

  recognition.onstart = () => { isRecognizing = true; updateMicStatus("Mic: Listening"); };

  recognition.onresult = (e) => {
    const transcript = e.results[e.results.length - 1][0].transcript.trim();
    if (!transcript) return;

    // If Jarvis speaking: check loopback vs actual user interrupt
    if (isJarvisSpeaking) {
      if (isLikelyJarvisSpeech(transcript, jarvisLastReplyText)) {
        // ignore Jarvis loopback
        return;
      } else {
        // real user interruption
        addMessage("user", transcript);
        sendInterrupt();
        return;
      }
    }

    // Normal user message
    addMessage("user", transcript);

    // stop recognition briefly while processing message
    try { recognition.stop(); } catch (e) {}
    isRecognizing = false;

    sendMessage(transcript);
  };

  recognition.onend = () => {
    isRecognizing = false;
    updateMicStatus("Mic: Standby");
    if (!isJarvisSpeaking && !isInterrupting) {
      setTimeout(() => startRecognition(), 300);
    }
  };

  recognition.onerror = (ev) => {
    isRecognizing = false;
    updateMicStatus("Mic: Error");
    if (!isJarvisSpeaking && !isInterrupting) {
      setTimeout(() => startRecognition(), 600);
    }
  };

  try {
    recognition.start();
  } catch (e) {
    // ignore start errors
  }
}

/* --- send a normal message to server --- */
async function sendMessage(text) {
  try {
    const res = await fetch("/process", {
      method: "POST",
      body: new URLSearchParams({ text }),
      headers: { "Content-Type": "application/x-www-form-urlencoded" }
    });
    const data = await res.json();
    const reply = data.reply && data.reply.trim() ? data.reply : "";

    // Show typing animation for Jarvis reply
    if (reply) {
      await typeWriterAndShow(reply);
    } else {
      addMessage("jarvis", reply);
    }

    // Play audio if any
    if (data.audioBase64) {
      playAudio(data.audioBase64, data.duration, reply);
    } else {
      // no audio, ensure mic restarts
      setTimeout(() => { if (!isRecognizing) startRecognition(); }, 300);
    }
  } catch (e) {
    console.error("SendMessage error:", e);
    addMessage("jarvis", "⚠️ SendMessage error");
    setTimeout(() => { if (!isRecognizing) startRecognition(); }, 300);
  }
}

/* --- play audio but KEEP mic ON; ignore loopback via heuristic --- */
function playAudio(base64Audio, durationSec, replyText) {
  // create and play audio, but do not stop recognition
  const audio = new Audio("data:audio/mp3;base64," + base64Audio);
  currentAudio = audio;
  isJarvisSpeaking = true;
  updateMicStatus("Mic: Jarvis speaking (listening for interrupts)");

  jarvisLastReplyText = String(replyText || jarvisLastReplyText || "");

  audio.onended = () => {
    currentAudio = null;
    isJarvisSpeaking = false;
    updateMicStatus("Mic: Standby");
    setTimeout(() => startRecognition(), 300);
  };
  audio.onerror = () => {
    currentAudio = null;
    isJarvisSpeaking = false;
    updateMicStatus("Mic: Error");
    setTimeout(() => startRecognition(), 300);
  };
  audio.play().catch(() => {
    currentAudio = null;
    isJarvisSpeaking = false;
    updateMicStatus("Mic: Playback blocked");
    setTimeout(() => startRecognition(), 300);
  });

  // Safety timeout to stop audio if duration known and audio still playing
  if (durationSec && durationSec > 0) {
    setTimeout(() => {
      if (currentAudio === audio && isJarvisSpeaking) {
        try { audio.pause(); } catch (e) {}
        currentAudio = null;
        isJarvisSpeaking = false;
        updateMicStatus("Mic: Standby");
        startRecognition();
      }
    }, durationSec * 1000 + 500);
  }
}

/* --- Mic status UI helper --- */
function updateMicStatus(text) {
  const el = document.getElementById("micStatus");
  if (el) el.innerText = text;
}

/* --- Utility: send text from optional input box (if present) --- */
async function sendTextFromInput(inputId) {
  const el = document.getElementById(inputId);
  if (!el) return;
  const txt = el.value.trim();
  if (!txt) return;
  addMessage("user", txt);
  el.value = "";
  await sendMessage(txt);
}

/* --- init --- */
window.onload = () => {
  // if there is an input with id "userInput" attach enter-key handler
  const ui = document.getElementById("userInput");
  if (ui) {
    ui.addEventListener("keydown", (e) => {
      if (e.key === "Enter") sendTextFromInput("userInput");
    });
  }

  setTimeout(() => startRecognition(), 500);
};