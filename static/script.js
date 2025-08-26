let recognition;
let micActive = false;
let speaking = false;

// Escape HTML
function escapeHtml(str) {
  return str.replaceAll("&", "&amp;")
            .replaceAll("<", "&lt;")
            .replaceAll(">", "&gt;");
}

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

  recognition.onstart = () => { micActive = true; };
  recognition.onresult = (e) => {
    const transcript = e.results[e.results.length - 1][0].transcript.trim();
    if (transcript) {
      stopListening();
      sendMessage(transcript);
    }
  };
  recognition.onend = () => { micActive = false; };
}

function startListening() {
  if (!micActive && !speaking) {
    if (!recognition) initMic();
    try { recognition.start(); } catch {}
  }
}

function stopListening() {
  if (micActive) {
    recognition.stop();
    micActive = false;
  }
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

  chat.innerHTML += `<div class='user'><b>You:</b> ${escapeHtml(text)}</div>`;

  let replyDiv = document.createElement("div");
  replyDiv.className = "jarvis";
  chat.appendChild(replyDiv);

  // Long question → placeholder
  if (text.length > 15) {
    replyDiv.innerHTML = `<b>Jarvis:</b> <span id="jarvisText">जी Sir, एक सेकंड...</span>`;
    let placeholderVoice = new SpeechSynthesisUtterance("जी Sir, एक सेकंड...");
    placeholderVoice.lang = "hi-IN";
    speechSynthesis.speak(placeholderVoice);
  } else {
    replyDiv.innerHTML = `<b>Jarvis:</b> <span id="jarvisText"></span>`;
  }

  const response = await fetch("/process", {
    method: "POST",
    body: new URLSearchParams({ text }),
    headers: { "Content-Type": "application/x-www-form-urlencoded" }
  });
  const data = await response.json();

  // Typing animation
  let i = 0;
  let el = replyDiv.querySelector("#jarvisText");
  el.textContent = "";
  function typeWriter() {
    if (i < data.reply.length) {
      el.textContent += data.reply.charAt(i);
      i++;
      setTimeout(typeWriter, 15);
    }
  }
  typeWriter();

  // Voice output
  if (data.audioBase64) {
    speaking = true;
    const audio = new Audio("data:audio/mp3;base64," + data.audioBase64);
    audio.play();
    audio.onended = () => { speaking = false; startListening(); };
  } else {
    startListening();
  }
}

// ----------- PAGE LOAD -----------
window.onload = () => { startListening(); };