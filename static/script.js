let recognition;
let micActive = false;        // mic engine state
let speaking = false;         // Jarvis is playing TTS audio
let isInterrupting = false;   // user is cutting Jarvis
let currentAudio = null;      // <audio> element for TTS
let audioTimeout = null;
let wantMic = true;           // we WANT the mic running always
let lastTTSText = "";         // last spoken text (for echo-guard)
let ignorePhrases = [
  "à¤œà¥€ sir, à¤à¤• à¤¸à¥‡à¤•à¤‚à¤¡", "à¤œà¥€ à¤¸à¤°, à¤à¤• à¤¸à¥‡à¤•à¤‚à¤¡", "à¤œà¥€ à¤¸à¤° à¤à¤• à¤¸à¥‡à¤•à¤‚à¤¡",
  "namaste sir", "à¤¨à¤®à¤¸à¥à¤¤à¥‡ sir", "à¤¨à¤®à¤¸à¥à¤¤à¥‡ à¤¸à¤°", "ok sir", "à¤“à¤•à¥‡ à¤¸à¤°"
];

// ---------- Small talk list (fast replies) ----------
const SMALL_TALK = [
  "thanks jarvis","thank you jarvis","thik hai jarvis","good jarvis",
  "ok jarvis","hello jarvis","hi jarvis","bye jarvis",
  "à¤§à¤¨à¥à¤¯à¤µà¤¾à¤¦","à¤ à¥€à¤• à¤¹à¥ˆ","à¤…à¤šà¥à¤›à¤¾","à¤¹à¤¾à¤¯","à¤¹à¥‡à¤²à¥‹","à¤¶à¥à¤•à¥à¤°à¤¿à¤¯à¤¾"
];

// ---------- Helpers ----------
function escapeHtml(str) {
  return str.replaceAll("&","&amp").replaceAll("<","&lt").replaceAll(">","&gt");
}

function normalize(s) {
  return (s || "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isEcho(transcript) {
  if (!speaking) return false;
  const t = normalize(transcript);
  if (!t) return true;
  const last = normalize(lastTTSText);
  if (!last) return false;

  if (last.includes(t)) return true;

  const tw = new Set(t.split(" "));
  const lw = new Set(last.split(" "));
  let inter = 0;
  tw.forEach(w => { if (lw.has(w)) inter++; });
  const union = new Set([...tw, ...lw]).size || 1;
  const jaccard = inter / union;
  return jaccard >= 0.65;
}

// ---------- Mic Control ----------
function initMic() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) {
    alert("âŒ Browser mic not supported");
    return;
  }
  recognition = new SR();
  recognition.lang = "hi-IN";
  recognition.interimResults = false;
  recognition.continuous = true;

  recognition.onstart = () => {
    micActive = true;
    console.log("ðŸŽ¤ Mic ON");
  };

  recognition.onresult = (e) => {
    const transcript = (e.results[e.results.length - 1][0].transcript || "").trim();
    if (!transcript) return;
    console.log("Heard:", transcript);

    if (isEcho(transcript) || ignorePhrases.some(p => normalize(transcript).includes(normalize(p)))) {
      console.log("ðŸ›¡ï¸ Echo-guard: ignored");
      return;
    }

    if (speaking && !isInterrupting) {
      interruptJarvis(() => sendMessage(transcript));
      return;
    }

    sendMessage(transcript);
  };

  recognition.onerror = (e) => {
    console.warn("âš ï¸ Mic error:", e.error);
    micActive = false;

    if (wantMic) {
      setTimeout(() => {
        console.log("ðŸ”„ Restarting mic after error...");
        startListening();
      }, 800);
    }
  };

  recognition.onend = () => {
    micActive = false;
    console.log("â¹ï¸ Mic ended");

    if (wantMic && !isInterrupting) {
      setTimeout(() => {
        console.log("ðŸ”„ Restarting mic after end...");
        startListening();
      }, 400);
    }
  };
}

function startListening() {
  if (!recognition) initMic();
  if (!recognition) return;

  try {
    recognition.start();
    micActive = true;
    console.log("â–¶ï¸ Mic start called");
  } catch (e) {
    if (e.name === "InvalidStateError") {
      micActive = true; // already running
    } else {
      console.warn("start error:", e.name);
      setTimeout(() => { startListening(); }, 1000);
    }
  }
}

function hardStopMic() {
  if (recognition && micActive) {
    try { recognition.stop(); } catch {}
  }
  micActive = false;
}

// ---------- Interrupt System ----------
function interruptJarvis(afterStopCallback) {
  console.log("â›” Interruptingâ€¦");
  isInterrupting = true;

  if (currentAudio) {
    try {
      currentAudio.pause();
      currentAudio.currentTime = 0;
    } catch {}
    currentAudio = null;
  }
  if (audioTimeout) {
    clearTimeout(audioTimeout);
    audioTimeout = null;
  }
  try { speechSynthesis.cancel(); } catch {}

  speaking = false;
  lastTTSText = "";

  setTimeout(() => {
    isInterrupting = false;
    if (typeof afterStopCallback === "function") afterStopCallback();
  }, 120);
}

// ---------- Send message ----------
async function sendMessage(text) {
  const chat = document.getElementById("chat");
  if (!text) {
    const inp = document.getElementById("userInput");
    text = (inp.value || "").trim();
    inp.value = "";
  }
  if (!text) return;

  chat.innerHTML += `<div class='user'><b>You:</b> ${escapeHtml(text)}</div>`;

  const replyDiv = document.createElement("div");
  replyDiv.className = "jarvis";
  chat.appendChild(replyDiv);

  const isSmallTalk = SMALL_TALK.some(p => normalize(text).includes(normalize(p))) || text.trim().length <= 10;

  if (!isSmallTalk && text.length > 15) {
    const ph = "à¤œà¥€ Sir, à¤à¤• à¤¸à¥‡à¤•à¤‚à¤¡...";
    replyDiv.innerHTML = `<b>Jarvis:</b> <span id="jarvisText">${ph}</span>`;
    try {
      const u = new SpeechSynthesisUtterance(ph);
      u.lang = "hi-IN";
      u.rate = 1.15;
      lastTTSText = ph;
      speechSynthesis.cancel();
      speechSynthesis.speak(u);
    } catch {}
  } else {
    replyDiv.innerHTML = `<b>Jarvis:</b> <span id="jarvisText"></span>`;
  }

  let data;
  try {
    const res = await fetch("/process", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ text })
    });
    data = await res.json();
  } catch (err) {
    console.error("Network/process error:", err);
    replyDiv.querySelector("#jarvisText").textContent = "à¤®à¤¾à¤«à¤¼ à¤•à¥€à¤œà¤¿à¤ Sir, à¤•à¤¨à¥‡à¤•à¥à¤¶à¤¨ à¤¸à¤®à¤¸à¥à¤¯à¤¾ à¤†à¤ˆà¥¤";
    return;
  }

  try { speechSynthesis.cancel(); } catch {}

  const el = replyDiv.querySelector("#jarvisText");
  el.textContent = "";
  let i = 0;
  const txt = data.reply || "";
  function typeWriter() {
    if (i < txt.length && !isInterrupting) {
      el.textContent += txt.charAt(i++);
      setTimeout(typeWriter, 14);
    }
  }
  typeWriter();

  if (data.audioBase64 && !isInterrupting) {
    speaking = true;
    lastTTSText = txt;

    currentAudio = new Audio("data:audio/mp3;base64," + data.audioBase64);
    currentAudio.onended = () => {
      speaking = false;
      currentAudio = null;
      if (audioTimeout) { clearTimeout(audioTimeout); audioTimeout = null; }
    };
    currentAudio.onerror = () => {
      speaking = false;
      currentAudio = null;
      if (audioTimeout) { clearTimeout(audioTimeout); audioTimeout = null; }
    };

    try {
      await currentAudio.play();
      const durMs = Math.max(0, Math.floor((data.duration || 0) * 1000));
      if (durMs > 0) {
        audioTimeout = setTimeout(() => {
          if (speaking && currentAudio) {
            try { currentAudio.pause(); currentAudio.currentTime = 0; } catch {}
            currentAudio = null;
            speaking = false;
          }
        }, durMs + 400);
      }
    } catch (e) {
      console.warn("Audio play blocked:", e?.name || e);
      speaking = false;
      currentAudio = null;
    }
  } else {
    speaking = false;
    lastTTSText = txt;
  }
}

// ---------- Page load ----------
window.onload = () => {
  setTimeout(() => {
    wantMic = true;
    startListening();
  }, 500);
};