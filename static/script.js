let recognition;
let micActive = false;
let speaking = false;
let currentAudio = null;
let audioTimeout = null;
let isInterrupting = false;

// ----------- MIC CONTROL -----------
function initMic() {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    alert("❌ Browser mic not supported");
    return;
  }

  recognition = new SpeechRecognition();
  recognition.lang = "hi-IN";
  recognition.interimResults = false;
  recognition.continuous = true;

  recognition.onstart = () => {
    console.log("🎤 Mic listening...");
    micActive = true;
  };

  recognition.onresult = (e) => {
    const transcript = e.results[e.results.length - 1][0].transcript.trim();
    console.log("Heard:", transcript);

    if (transcript) {
      if (speaking && !isInterrupting) {
        // 🔥 Interrupt Jarvis if user speaks while Jarvis is speaking
        console.log("🔥 Interrupting Jarvis...");
        interruptJarvis();
        setTimeout(() => {
          sendMessage(transcript);
        }, 200);
      } else if (!speaking && !isInterrupting) {
        stopListening();
        sendMessage(transcript);
      }
    }
  };

  recognition.onerror = (e) => {
    console.error("Mic error:", e.error);
    micActive = false;
  };

  recognition.onend = () => {
    console.log("⏹️ Mic stopped");
    micActive = false;

    // Restart mic only if not speaking and not interrupting
    if (!speaking && !isInterrupting) {
      setTimeout(() => {
        if (!micActive && !speaking && !isInterrupting) {
          startListening();
        }
      }, 400);
    }
  };
}

function startListening() {
  if (!micActive && !speaking && !isInterrupting) {
    if (!recognition) initMic();
    try {
      recognition.start();
    } catch (e) {
      console.warn("Mic start error:", e);
    }
  }
}

function stopListening() {
  if (micActive && recognition) {
    try {
      recognition.stop();
      micActive = false;
    } catch (e) {
      console.warn("Stop mic error:", e);
    }
  }
}

// ----------- INTERRUPT SYSTEM -----------
function interruptJarvis() {
  isInterrupting = true;

  if (currentAudio) {
    currentAudio.pause();
    currentAudio.currentTime = 0;
    currentAudio = null;
  }
  if (audioTimeout) {
    clearTimeout(audioTimeout);
    audioTimeout = null;
  }
  speechSynthesis.cancel();

  speaking = false;
  stopListening();

  setTimeout(() => {
    isInterrupting = false;
    startListening();
  }, 200);
}

// ----------- SEND MESSAGE -----------
async function sendMessage(text) {
  const chat = document.getElementById("chat");

  if (!text) {
    const input = document.getElementById("userInput");
    text = input.value.trim();
    input.value = "";
  }
  if (!text) return;

  chat.innerHTML += `<div class='user'><b>You:</b> ${text}</div>`;
  let replyDiv = document.createElement("div");
  replyDiv.className = "jarvis";
  chat.appendChild(replyDiv);

  replyDiv.innerHTML = `<b>Jarvis:</b> <span id="jarvisText">सोच रहा हूँ...</span>`;

  try {
    const response = await fetch("/process", {
      method: "POST",
      body: new URLSearchParams({ text }),
      headers: { "Content-Type": "application/x-www-form-urlencoded" }
    });

    const data = await response.json();
    let el = replyDiv.querySelector("#jarvisText");
    el.textContent = "";

    // Typing animation
    let i = 0;
    function typeWriter() {
      if (i < data.reply.length && !isInterrupting) {
        el.textContent += data.reply.charAt(i);
        i++;
        setTimeout(typeWriter, 20);
      }
    }
    typeWriter();

    // Voice output
    if (data.audioBase64 && !isInterrupting) {
      speaking = true;
      stopListening();

      currentAudio = new Audio("data:audio/mp3;base64," + data.audioBase64);

      currentAudio.onended = () => {
        finishSpeaking();
      };

      await currentAudio.play();
    } else {
      finishSpeaking();
    }
  } catch (err) {
    console.error("Send message error:", err);
    finishSpeaking();
  }
}

function finishSpeaking() {
  speaking = false;
  currentAudio = null;
  if (audioTimeout) clearTimeout(audioTimeout);
  setTimeout(() => {
    if (!micActive && !speaking && !isInterrupting) {
      startListening();
    }
  }, 400);
}

// ----------- PAGE LOAD -----------
window.onload = () => {
  setTimeout(() => {
    startListening();
  }, 500);
};