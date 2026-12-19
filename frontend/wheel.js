(function () {
    "use strict";

    const API_STORAGE_KEY = "ruleta_api_base";
    const FALLBACK_PRIZES = [
        { id: 1, name: "Hamburguesa Simple Gratis", color: "#9E1116", available: true },
        { id: 2, name: "Cerveza Gratis", color: "#171311", available: true },
        { id: 3, name: "20% OFF Proxima Compra", color: "#9E1116", available: true },
        { id: 4, name: "Papas Gratis", color: "#171311", available: true },
        { id: 5, name: "15% OFF Proxima Compra", color: "#9E1116", available: true },
        { id: 6, name: "Upgrade Medallon Doble", color: "#171311", available: true },
        { id: 7, name: "Papas con Salsa Gratis", color: "#9E1116", available: true },
        { id: 8, name: "50% OFF Hamburguesa", color: "#9E1116", available: true },
        { id: 9, name: "Volve a Girar", color: "#171311", available: true },
        { id: 10, name: "Papas con Salsa Gratis", color: "#9E1116", available: true }
    ];

    const snowCanvas = document.getElementById("snow-canvas");
    const snowCtx = snowCanvas.getContext("2d");
    const fxCanvas = document.getElementById("fx-canvas");
    const fxCtx = fxCanvas.getContext("2d");
    const wheelCanvas = document.getElementById("wheel-canvas");
    const wheelCtx = wheelCanvas.getContext("2d");
    const pointerWrap = document.getElementById("pointer-wrap");
    const spinBtn = document.getElementById("spin-btn");
    const wheelSection = document.getElementById("wheel-section");
    const wheelHint = document.getElementById("wheel-hint");
    const guestTag = document.getElementById("guest-tag");
    const statusSection = document.getElementById("status-section");
    const statusIcon = document.getElementById("status-icon");
    const statusTitle = document.getElementById("status-title");
    const statusSubtitle = document.getElementById("status-subtitle");
    const statusPrize = document.getElementById("status-prize");
    const statusClaimWrap = document.getElementById("status-claim-wrap");
    const statusClaim = document.getElementById("status-claim");
    const resultModal = document.getElementById("result-modal");
    const modalPrizeName = document.getElementById("modal-prize-name");
    const modalClaimCode = document.getElementById("modal-claim-code");
    const copyClaimBtn = document.getElementById("copy-claim-btn");
    const audioToggle = document.getElementById("audio-toggle");
    const audioIcon = document.getElementById("audio-icon");
    const toastEl = document.getElementById("toast");

    let prizes = FALLBACK_PRIZES.slice();
    let currentAngle = 0;
    let isSpinning = false;
    let audioEnabled = true;
    let audioCtx = null;
    let lastTickSlice = -1;
    let pointerKick = 0;
    let ambientTime = 0;

    function getApiBase() {
        const stored = localStorage.getItem(API_STORAGE_KEY);
        if (stored && stored.trim() !== "") {
            return stored.trim().replace(/\/+$/, "");
        }
        const configured = (window.RULETA_CONFIG && window.RULETA_CONFIG.apiBase) ? window.RULETA_CONFIG.apiBase : "";
        return configured.trim().replace(/\/+$/, "");
    }

    function getTokenFromUrl() {
        const params = new URLSearchParams(window.location.search);
        return (params.get("c") || params.get("token") || "").trim();
    }

    function showToast(message) {
        toastEl.textContent = message;
        toastEl.classList.add("is-visible");
        clearTimeout(showToast.timer);
        showToast.timer = setTimeout(function () {
            toastEl.classList.remove("is-visible");
        }, 2400);
    }

    function ensureAudio() {
        if (!audioEnabled) {
            return null;
        }
        if (!audioCtx) {
            const AudioContextRef = window.AudioContext || window.webkitAudioContext;
            if (AudioContextRef) {
                audioCtx = new AudioContextRef();
            }
        }
        if (audioCtx && audioCtx.state === "suspended") {
            audioCtx.resume();
        }
        return audioCtx;
    }

    function playTickSound() {
        const ctx = ensureAudio();
        if (!ctx) {
            return;
        }
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(920, now);
        osc.frequency.exponentialRampToValueAtTime(340, now + 0.035);
        gain.gain.setValueAtTime(0.06, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.05);
    }

    function playWinChime() {
        const ctx = ensureAudio();
        if (!ctx) {
            return;
        }
        const notes = [523.25, 659.25, 783.99, 1046.5];
        const base = ctx.currentTime;
        notes.forEach(function (freq, idx) {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = "sine";
            osc.frequency.setValueAtTime(freq, base + idx * 0.09);
            gain.gain.setValueAtTime(0.001, base + idx * 0.09);
            gain.gain.exponentialRampToValueAtTime(0.09, base + idx * 0.09 + 0.02);
            gain.gain.exponentialRampToValueAtTime(0.001, base + idx * 0.09 + 0.55);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(base + idx * 0.09);
            osc.stop(base + idx * 0.09 + 0.6);
        });
    }

    audioToggle.addEventListener("click", function () {
        audioEnabled = !audioEnabled;
        audioIcon.innerHTML = audioEnabled ? "&#128266;" : "&#128263;";
    });

    let snowflakes = [];
    let sparkles = [];

    function resizeAmbientCanvases() {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        snowCanvas.width = Math.floor(window.innerWidth * dpr);
        snowCanvas.height = Math.floor(window.innerHeight * dpr);
        snowCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

        fxCanvas.width = Math.floor(window.innerWidth * dpr);
        fxCanvas.height = Math.floor(window.innerHeight * dpr);
        fxCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

        const count = Math.min(58, Math.max(26, Math.floor(window.innerWidth / 24)));
        snowflakes = [];
        for (let i = 0; i < count; i += 1) {
            snowflakes.push({
                x: Math.random() * window.innerWidth,
                y: Math.random() * window.innerHeight,
                r: 1 + Math.random() * 2.1,
                vy: 14 + Math.random() * 22,
                drift: (Math.random() - 0.5) * 14,
                phase: Math.random() * Math.PI * 2,
                alpha: 0.14 + Math.random() * 0.34
            });
        }
    }

    function spawnCelebrationBurst() {
        const originX = window.innerWidth / 2;
        const originY = window.innerHeight / 2 - 40;
        const palette = ["#f5d684", "#d9a441", "#f8f2e6", "#b8181e", "#ffcf70"];
        for (let i = 0; i < 95; i += 1) {
            const angle = Math.random() * Math.PI * 2;
            const speed = 130 + Math.random() * 360;
            sparkles.push({
                x: originX,
                y: originY,
                vx: Math.cos(angle) * speed,
                vy: Math.sin(angle) * speed - 130,
                size: 3 + Math.random() * 4.5,
                rotation: Math.random() * Math.PI * 2,
                vRot: (Math.random() - 0.5) * 8,
                color: palette[i % palette.length],
                life: 1,
                decay: 0.34 + Math.random() * 0.35
            });
        }
    }

    function wrapSliceText(text, maxChars) {
        const words = String(text || "").toUpperCase().split(/\s+/).filter(Boolean);
        const lines = [];
        let current = "";
        for (let i = 0; i < words.length; i += 1) {
            const word = words[i];
            if (!current) {
                current = word;
            } else if ((current + " " + word).length <= maxChars) {
                current += " " + word;
            } else {
                lines.push(current);
                current = word;
            }
        }
        if (current) {
            lines.push(current);
        }
        return lines.slice(0, 3);
    }

    function drawWheel() {
        const size = wheelCanvas.width;
        const cx = size / 2;
        const cy = size / 2;
        const outerRadius = size * 0.488;
        const rimWidth = size * 0.056;
        const sliceRadius = outerRadius - rimWidth;
        const count = Math.max(prizes.length, 1);
        const arc = (Math.PI * 2) / count;

        wheelCtx.clearRect(0, 0, size, size);

        // Outer brushed gold bezel
        const rimGrad = wheelCtx.createLinearGradient(0, 0, size, size);
        rimGrad.addColorStop(0, "#fff0c1");
        rimGrad.addColorStop(0.24, "#b98229");
        rimGrad.addColorStop(0.5, "#f5d684");
        rimGrad.addColorStop(0.76, "#8c5f18");
        rimGrad.addColorStop(1, "#e5bc63");

        wheelCtx.beginPath();
        wheelCtx.arc(cx, cy, outerRadius, 0, Math.PI * 2);
        wheelCtx.fillStyle = rimGrad;
        wheelCtx.fill();

        // Inner dark ring channel for lights
        wheelCtx.beginPath();
        wheelCtx.arc(cx, cy, outerRadius - size * 0.012, 0, Math.PI * 2);
        wheelCtx.fillStyle = "#5c390b";
        wheelCtx.fill();

        wheelCtx.beginPath();
        wheelCtx.arc(cx, cy, sliceRadius + 8, 0, Math.PI * 2);
        wheelCtx.fillStyle = "#d9a441";
        wheelCtx.fill();

        wheelCtx.beginPath();
        wheelCtx.arc(cx, cy, sliceRadius + 3, 0, Math.PI * 2);
        wheelCtx.fillStyle = "#100d0b";
        wheelCtx.fill();

        // Slices
        wheelCtx.save();
        wheelCtx.translate(cx, cy);
        wheelCtx.rotate(currentAngle);

        for (let i = 0; i < count; i += 1) {
            const prize = prizes[i] || { name: "", color: "#171311", available: true };
            const start = -Math.PI / 2 + i * arc;
            const end = start + arc;

            wheelCtx.beginPath();
            wheelCtx.moveTo(0, 0);
            wheelCtx.arc(0, 0, sliceRadius, start, end);
            wheelCtx.closePath();

            wheelCtx.fillStyle = prize.color || (i % 2 === 0 ? "#9E1116" : "#171311");
            wheelCtx.fill();

            // Subtle radial sheen like painted wood/brushed metal in reference
            const sliceSheen = wheelCtx.createRadialGradient(0, 0, sliceRadius * 0.22, 0, 0, sliceRadius);
            sliceSheen.addColorStop(0, "rgba(0, 0, 0, 0.34)");
            sliceSheen.addColorStop(0.55, "rgba(255, 255, 255, 0.06)");
            sliceSheen.addColorStop(1, "rgba(0, 0, 0, 0.26)");
            wheelCtx.fillStyle = sliceSheen;
            wheelCtx.fill();

            // Crisp gold divider
            wheelCtx.beginPath();
            wheelCtx.moveTo(0, 0);
            wheelCtx.lineTo(Math.cos(start) * sliceRadius, Math.sin(start) * sliceRadius);
            wheelCtx.strokeStyle = "#e8c068";
            wheelCtx.lineWidth = 4;
            wheelCtx.stroke();

            // Wrapped label text oriented radially outward
            wheelCtx.save();
            wheelCtx.rotate(start + arc / 2);
            wheelCtx.textAlign = "center";
            wheelCtx.textBaseline = "middle";
            const fontSize = count >= 10 ? 22 : count > 7 ? 25 : 29;
            wheelCtx.font = "900 " + fontSize + "px 'Impact', 'Arial Black', sans-serif";
            wheelCtx.fillStyle = prize.available === false ? "rgba(248, 242, 230, 0.42)" : "#ffffff";
            wheelCtx.shadowColor = "rgba(0, 0, 0, 0.72)";
            wheelCtx.shadowBlur = 5;

            const lines = wrapSliceText(prize.name, count >= 10 ? 11 : 13);
            const lineHeight = fontSize * 1.12;
            const textRadius = sliceRadius * 0.68;

            wheelCtx.translate(textRadius, 0);
            wheelCtx.rotate(Math.PI / 2);
            const startY = -((lines.length - 1) * lineHeight) / 2;
            for (let li = 0; li < lines.length; li += 1) {
                wheelCtx.fillText(lines[li], 0, startY + li * lineHeight);
            }
            wheelCtx.restore();
        }

        wheelCtx.restore();

        // Warm marquee bulbs around the bezel (matching reference image)
        const lightCount = 28;
        const bulbRadius = outerRadius - rimWidth * 0.5;
        for (let i = 0; i < lightCount; i += 1) {
            const a = (i / lightCount) * Math.PI * 2 - Math.PI / 2;
            const lx = cx + Math.cos(a) * bulbRadius;
            const ly = cy + Math.sin(a) * bulbRadius;
            const pulse = 0.65 + 0.35 * Math.sin(ambientTime * 2.6 + i * 0.9);

            const glow = wheelCtx.createRadialGradient(lx, ly, 1, lx, ly, 16);
            glow.addColorStop(0, "rgba(255, 244, 200, " + (0.85 * pulse).toFixed(2) + ")");
            glow.addColorStop(0.45, "rgba(245, 198, 92, " + (0.45 * pulse).toFixed(2) + ")");
            glow.addColorStop(1, "rgba(245, 198, 92, 0)");
            wheelCtx.beginPath();
            wheelCtx.arc(lx, ly, 16, 0, Math.PI * 2);
            wheelCtx.fillStyle = glow;
            wheelCtx.fill();

            wheelCtx.beginPath();
            wheelCtx.arc(lx, ly, 7, 0, Math.PI * 2);
            wheelCtx.fillStyle = "#fff6d6";
            wheelCtx.fill();
        }

        // Inner gold collar behind center Escabio House button
        wheelCtx.beginPath();
        wheelCtx.arc(cx, cy, size * 0.142, 0, Math.PI * 2);
        wheelCtx.fillStyle = "#d9a441";
        wheelCtx.fill();
    }

    let lastFrameTime = performance.now();
    function animationLoop(now) {
        const dt = Math.min(0.05, (now - lastFrameTime) / 1000);
        lastFrameTime = now;
        ambientTime += dt;

        snowCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);
        for (let i = 0; i < snowflakes.length; i += 1) {
            const flake = snowflakes[i];
            flake.y += flake.vy * dt;
            flake.x += (flake.drift + Math.sin(ambientTime * 0.9 + flake.phase) * 9) * dt;
            if (flake.y > window.innerHeight + 8) {
                flake.y = -8;
                flake.x = Math.random() * window.innerWidth;
            }
            if (flake.x < -8) { flake.x = window.innerWidth + 8; }
            if (flake.x > window.innerWidth + 8) { flake.x = -8; }

            snowCtx.beginPath();
            snowCtx.arc(flake.x, flake.y, flake.r, 0, Math.PI * 2);
            snowCtx.fillStyle = "rgba(255, 244, 224, " + flake.alpha.toFixed(2) + ")";
            snowCtx.fill();
        }

        fxCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);
        for (let i = sparkles.length - 1; i >= 0; i -= 1) {
            const p = sparkles[i];
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            p.vy += 320 * dt;
            p.vx *= 0.99;
            p.rotation += p.vRot * dt;
            p.life -= p.decay * dt;
            if (p.life <= 0) {
                sparkles.splice(i, 1);
                continue;
            }
            fxCtx.save();
            fxCtx.translate(p.x, p.y);
            fxCtx.rotate(p.rotation);
            fxCtx.globalAlpha = Math.max(0, p.life);
            fxCtx.fillStyle = p.color;
            fxCtx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.65);
            fxCtx.restore();
        }

        pointerKick *= Math.pow(0.001, dt);
        pointerWrap.style.transform = "translateX(-50%) rotate(" + (-pointerKick).toFixed(2) + "deg)";

        drawWheel();
        requestAnimationFrame(animationLoop);
    }

    function showStatusScreen(icon, title, subtitle, prizeName, claimCode) {
        wheelSection.classList.add("hidden");
        statusSection.classList.remove("hidden");
        statusIcon.innerHTML = icon;
        statusTitle.textContent = title;
        statusSubtitle.textContent = subtitle;

        if (prizeName) {
            statusPrize.textContent = prizeName;
            statusPrize.classList.remove("hidden");
        } else {
            statusPrize.classList.add("hidden");
        }

        if (claimCode) {
            statusClaim.textContent = claimCode;
            statusClaimWrap.classList.remove("hidden");
        } else {
            statusClaimWrap.classList.add("hidden");
        }
    }

    function animateSpinToPrize(prizeIndex, prizeName, claimCode) {
        const count = Math.max(prizes.length, 1);
        const arc = (Math.PI * 2) / count;
        const normalizedTarget = ((count - prizeIndex - 0.5) * arc) % (Math.PI * 2);
        const currentMod = ((currentAngle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
        let delta = normalizedTarget - currentMod;
        if (delta <= 0) {
            delta += Math.PI * 2;
        }
        const extraSpins = 6 * Math.PI * 2;
        const jitter = (Math.random() - 0.5) * (arc * 0.42);
        const startAngle = currentAngle;
        const totalDelta = extraSpins + delta + jitter;
        const duration = 5600;
        const startTime = performance.now();
        lastTickSlice = -1;

        function step(now) {
            const elapsed = now - startTime;
            const t = Math.min(1, elapsed / duration);
            const eased = 1 - Math.pow(1 - t, 4.2);
            currentAngle = startAngle + totalDelta * eased;

            const relativeAngle = ((-currentAngle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
            const sliceIdx = Math.floor(relativeAngle / arc) % count;
            if (sliceIdx !== lastTickSlice) {
                lastTickSlice = sliceIdx;
                pointerKick = 20 * (1 - t * 0.5);
                playTickSound();
            }

            if (t < 1) {
                requestAnimationFrame(step);
            } else {
                isSpinning = false;
                spinBtn.disabled = true;
                wheelHint.textContent = "Giro utilizado";
                spawnCelebrationBurst();
                playWinChime();

                modalPrizeName.textContent = prizeName;
                modalClaimCode.textContent = claimCode;
                resultModal.classList.add("is-open");
            }
        }

        requestAnimationFrame(step);
    }

    async function handleSpinClick() {
        if (isSpinning) {
            return;
        }
        const apiBase = getApiBase();
        const token = getTokenFromUrl();
        if (!apiBase || !token) {
            showToast("Enlace no válido");
            return;
        }

        ensureAudio();
        isSpinning = true;
        spinBtn.disabled = true;
        wheelHint.textContent = "Girando...";

        try {
            const response = await fetch(apiBase + "/api/spin", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ token: token })
            });
            const data = await response.json();
            if (!response.ok || !data.ok) {
                isSpinning = false;
                if (data.status === "used") {
                    showStatusScreen("&#127873;", "Ya usaste tu giro", "Este enlace fue utilizado anteriormente.", data.prize_name, data.claim_code);
                } else {
                    showToast(data.error || "No se pudo realizar el giro");
                    wheelHint.textContent = data.error || "Intentá de nuevo";
                }
                return;
            }

            animateSpinToPrize(data.prize_index, data.prize_name, data.claim_code);
        } catch (error) {
            isSpinning = false;
            spinBtn.disabled = false;
            wheelHint.textContent = "Error de conexión";
            showToast("No se pudo conectar con el servidor");
        }
    }

    copyClaimBtn.addEventListener("click", function () {
        const code = modalClaimCode.textContent.trim();
        if (!code) {
            return;
        }
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(code).then(function () {
                showToast("Código copiado");
            }).catch(function () {
                showToast(code);
            });
        } else {
            showToast(code);
        }
    });

    spinBtn.addEventListener("click", handleSpinClick);

    async function init() {
        resizeAmbientCanvases();
        window.addEventListener("resize", resizeAmbientCanvases);
        requestAnimationFrame(animationLoop);

        const apiBase = getApiBase();
        const token = getTokenFromUrl();

        if (!apiBase) {
            spinBtn.disabled = true;
            wheelHint.textContent = "Servidor no configurado todavía";
            return;
        }

        if (!token) {
            showStatusScreen("&#127876;", "Necesitás un enlace válido", "Pedí tu cupón personal para poder girar la ruleta.", "", "");
            return;
        }

        try {
            const response = await fetch(apiBase + "/api/spin/status?token=" + encodeURIComponent(token));
            const data = await response.json();
            if (Array.isArray(data.prizes) && data.prizes.length > 0) {
                prizes = data.prizes;
            }

            if (data.status === "valid") {
                if (data.note) {
                    guestTag.textContent = "Para: " + data.note;
                }
                spinBtn.disabled = false;
                wheelHint.textContent = "Tocá el centro para girar";
            } else if (data.status === "used") {
                showStatusScreen("&#127873;", "Ya usaste tu giro", "Este enlace ya fue utilizado.", data.prize_name, data.claim_code);
            } else if (data.status === "empty") {
                showStatusScreen("&#10052;", "Sin stock disponible", "Todos los premios de esta edición ya fueron entregados.", "", "");
            } else {
                showStatusScreen("&#127876;", "Enlace no válido", "Revisá el link que te enviaron o pedí uno nuevo.", "", "");
            }
        } catch (error) {
            spinBtn.disabled = true;
            wheelHint.textContent = "No hay conexión con el servidor";
        }
    }

    init();
})();
