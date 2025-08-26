
let recognition;
let micActive = false;
let speaking = false;
let currentAudio = null;
let audioTimeout = null;
let isInterrupting = false;
let micRestartAttempts = 0;
const MAX_MIC_RESTART_ATTEMPTS = 3;

// ----------- LOGGING -----------
function log(message, type = 'info') {
    const timestamp = new Date().toLocaleTimeString();
    const prefix = type === 'error' ? '❌' : type === 'warn' ? '⚠️' : type === 'success' ? '✅' : 'ℹ️';
    console.log(`${prefix} [${timestamp}] ${message}`);
}

// ----------- STATE MANAGEMENT -----------
function updateState(newState) {
    log(`State update: micActive=${micActive}→${newState.micActive || micActive}, speaking=${speaking}→${newState.speaking || speaking}, interrupting=${isInterrupting}→${newState.isInterrupting || isInterrupting}`);
    
    if (newState.micActive !== undefined) micActive = newState.micActive;
    if (newState.speaking !== undefined) speaking = newState.speaking;
    if (newState.isInterrupting !== undefined) isInterrupting = newState.isInterrupting;
}

// ----------- MIC CONTROL -----------
function initMic() {
    log("Initializing microphone...");
    
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
        log("Speech recognition not supported in this browser", 'error');
        alert("❌ Speech recognition not supported in this browser");
        return false;
    }

    recognition = new SpeechRecognition();
    recognition.lang = "hi-IN";
    recognition.interimResults = false;
    recognition.continuous = true;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => {
        log("🎤 Microphone started listening", 'success');
        updateState({ micActive: true });
        micRestartAttempts = 0;
    };

    recognition.onresult = (event) => {
        try {
            const transcript = event.results[event.results.length - 1][0].transcript.trim();
            const confidence = event.results[event.results.length - 1][0].confidence;
            
            log(`🎤 Heard: "${transcript}" (confidence: ${confidence?.toFixed(2) || 'unknown'})`);

            if (transcript && transcript.length > 1) {
                if (speaking && !isInterrupting) {
                    log("🔥 User interrupted Jarvis - stopping current speech");
                    interruptJarvis();
                    setTimeout(() => {
                        if (!isInterrupting) {
                            sendMessage(transcript);
                        }
                    }, 300);
                } else if (!speaking && !isInterrupting) {
                    log("📤 Sending user message to Jarvis");
                    stopListening();
                    sendMessage(transcript);
                }
            }
        } catch (error) {
            log(`Error processing speech result: ${error.message}`, 'error');
        }
    };

    recognition.onerror = (event) => {
        log(`🎤 Speech recognition error: ${event.error}`, 'error');
        updateState({ micActive: false });
        
        // Handle specific error types
        if (event.error === 'no-speech') {
            log("No speech detected, restarting mic...");
            restartMicWithDelay(1000);
        } else if (event.error === 'audio-capture') {
            log("Audio capture failed - check microphone permissions", 'error');
        } else if (event.error === 'not-allowed') {
            log("Microphone permission denied", 'error');
            alert("❌ Please allow microphone access to use voice features");
        } else {
            restartMicWithDelay(2000);
        }
    };

    recognition.onend = () => {
        log("🎤 Speech recognition ended");
        updateState({ micActive: false });

        // Auto-restart mic if not speaking and not interrupting
        if (!speaking && !isInterrupting) {
            restartMicWithDelay(500);
        }
    };

    return true;
}

function startListening() {
    if (micActive || speaking || isInterrupting) {
        log(`Cannot start mic: micActive=${micActive}, speaking=${speaking}, interrupting=${isInterrupting}`, 'warn');
        return;
    }

    if (!recognition && !initMic()) {
        log("Failed to initialize microphone", 'error');
        return;
    }

    try {
        log("🎤 Starting microphone...");
        recognition.start();
    } catch (error) {
        log(`Failed to start microphone: ${error.message}`, 'error');
        updateState({ micActive: false });
        restartMicWithDelay(2000);
    }
}

function stopListening() {
    if (!micActive || !recognition) {
        return;
    }

    try {
        log("🎤 Stopping microphone...");
        recognition.stop();
        updateState({ micActive: false });
    } catch (error) {
        log(`Error stopping microphone: ${error.message}`, 'error');
    }
}

function restartMicWithDelay(delay = 1000) {
    if (micRestartAttempts >= MAX_MIC_RESTART_ATTEMPTS) {
        log(`Max mic restart attempts (${MAX_MIC_RESTART_ATTEMPTS}) reached`, 'error');
        return;
    }

    micRestartAttempts++;
    log(`Restarting mic in ${delay}ms (attempt ${micRestartAttempts}/${MAX_MIC_RESTART_ATTEMPTS})`);
    
    setTimeout(() => {
        if (!speaking && !isInterrupting && !micActive) {
            startListening();
        }
    }, delay);
}

// ----------- INTERRUPT SYSTEM -----------
function interruptJarvis() {
    log("🔥 Interrupting Jarvis...");
    updateState({ isInterrupting: true });

    // Stop current audio
    if (currentAudio) {
        try {
            currentAudio.pause();
            currentAudio.currentTime = 0;
            currentAudio = null;
            log("🔇 Audio stopped");
        } catch (error) {
            log(`Error stopping audio: ${error.message}`, 'error');
        }
    }

    // Clear audio timeout
    if (audioTimeout) {
        clearTimeout(audioTimeout);
        audioTimeout = null;
    }

    // Stop speech synthesis
    try {
        speechSynthesis.cancel();
        log("🔇 Speech synthesis cancelled");
    } catch (error) {
        log(`Error cancelling speech synthesis: ${error.message}`, 'error');
    }

    updateState({ speaking: false });
    stopListening();

    // Reset interrupt flag and restart mic
    setTimeout(() => {
        updateState({ isInterrupting: false });
        log("✅ Interrupt complete, restarting mic...");
        setTimeout(() => {
            if (!speaking && !micActive) {
                startListening();
            }
        }, 200);
    }, 300);
}

// ----------- SEND MESSAGE -----------
async function sendMessage(text) {
    const chat = document.getElementById("chat");

    try {
        // Get text from input if not provided
        if (!text) {
            const input = document.getElementById("userInput");
            text = input.value.trim();
            input.value = "";
        }
        
        if (!text) {
            log("Empty message, ignoring", 'warn');
            return;
        }

        log(`📤 Sending message: "${text}"`);

        // Add user message to chat
        chat.innerHTML += `<div class='user'><b>You:</b> ${text}</div>`;
        
        // Add Jarvis thinking message
        let replyDiv = document.createElement("div");
        replyDiv.className = "jarvis";
        chat.appendChild(replyDiv);
        replyDiv.innerHTML = `<b>Jarvis:</b> <span id="jarvisText">सोच रहा हूँ...</span>`;

        // Scroll to bottom
        chat.scrollTop = chat.scrollHeight;

        // Send to backend
        const response = await fetch("/process", {
            method: "POST",
            body: new URLSearchParams({ text }),
            headers: { "Content-Type": "application/x-www-form-urlencoded" }
        });

        if (!response.ok) {
            throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        }

        const data = await response.json();
        log(`📥 Received response: ${data.reply?.substring(0, 50)}...`);

        if (data.status === 'error') {
            throw new Error(data.error || 'Server returned error status');
        }

        // Update chat with response
        let textElement = replyDiv.querySelector("#jarvisText");
        textElement.textContent = "";

        // Typing animation
        let i = 0;
        function typeWriter() {
            if (i < data.reply.length && !isInterrupting) {
                textElement.textContent += data.reply.charAt(i);
                i++;
                setTimeout(typeWriter, 20);
            }
        }
        typeWriter();

        // Play audio response
        if (data.audioBase64 && !isInterrupting) {
            await playAudioResponse(data.audioBase64);
        } else {
            finishSpeaking();
        }

    } catch (error) {
        log(`Error sending message: ${error.message}`, 'error');
        
        // Show error in chat
        let errorDiv = document.createElement("div");
        errorDiv.className = "jarvis";
        errorDiv.innerHTML = `<b>Jarvis:</b> <span style="color:#ff4444;">Error: ${error.message}</span>`;
        chat.appendChild(errorDiv);
        
        finishSpeaking();
    }
}

async function playAudioResponse(audioBase64) {
    try {
        log("🔊 Playing audio response...");
        updateState({ speaking: true });
        stopListening();

        currentAudio = new Audio("data:audio/mp3;base64," + audioBase64);
        
        currentAudio.onended = () => {
            log("🔊 Audio playback finished");
            finishSpeaking();
        };

        currentAudio.onerror = (error) => {
            log(`Audio playback error: ${error}`, 'error');
            finishSpeaking();
        };

        await currentAudio.play();
        log("🔊 Audio playback started");

    } catch (error) {
        log(`Error playing audio: ${error.message}`, 'error');
        finishSpeaking();
    }
}

function finishSpeaking() {
    log("✅ Finishing speech, preparing to restart mic...");
    updateState({ speaking: false });
    currentAudio = null;
    
    if (audioTimeout) {
        clearTimeout(audioTimeout);
        audioTimeout = null;
    }

    // Restart microphone after a short delay
    setTimeout(() => {
        if (!micActive && !speaking && !isInterrupting) {
            log("🎤 Restarting microphone after speech...");
            startListening();
        }
    }, 600);
}

// ----------- MANUAL INPUT -----------
function handleManualInput() {
    const input = document.getElementById("userInput");
    const text = input.value.trim();
    if (text) {
        sendMessage(text);
    }
}

// ----------- PAGE LOAD -----------
window.onload = () => {
    log("🚀 Page loaded, initializing Jarvis...");
    
    // Add enter key support for manual input
    const input = document.getElementById("userInput");
    if (input) {
        input.addEventListener("keypress", (e) => {
            if (e.key === "Enter") {
                handleManualInput();
            }
        });
    }
    
    // Test server connectivity
    fetch("/health")
        .then(response => response.json())
        .then(data => {
            log(`Server health check: ${JSON.stringify(data)}`, 'success');
        })
        .catch(error => {
            log(`Server health check failed: ${error.message}`, 'error');
        });

    // Start microphone after a delay
    setTimeout(() => {
        log("🎤 Starting initial microphone...");
        startListening();
    }, 1000);
};

// ----------- GLOBAL ERROR HANDLER -----------
window.addEventListener('error', (event) => {
    log(`Global error: ${event.error?.message || event.message}`, 'error');
});

window.addEventListener('unhandledrejection', (event) => {
    log(`Unhandled promise rejection: ${event.reason}`, 'error');
});
