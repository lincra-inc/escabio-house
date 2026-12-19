(function () {
    "use strict";

    const API_STORAGE_KEY = "ruleta_api_base";
    const FRONT_STORAGE_KEY = "ruleta_front_base";
    const ADMIN_SESSION_KEY = "ruleta_admin_key";
    const INVITE_TEMPLATE_KEY = "ruleta_invite_template";
    const DEFAULT_INVITE_TEMPLATE =
        "Has obtenido un bono para tu siguiente compra. Para obtenerlo, utilizá la Ruleta Navideña de Escabio House 🎄\n\n" +
        "Entrá desde acá (1 solo giro):\n{link}";

    const PRESET_COLORS = ["#9E1116", "#171311", "#B88E44", "#7C1F2B", "#2A2421", "#63090C"];

    const loginScreen = document.getElementById("login-screen");
    const adminScreen = document.getElementById("admin-screen");
    const loginKeyInput = document.getElementById("login-key");
    const loginBtn = document.getElementById("login-btn");
    const loginError = document.getElementById("login-error");
    const refreshBtn = document.getElementById("refresh-btn");
    const logoutBtn = document.getElementById("logout-btn");
    const tabBtns = document.querySelectorAll(".tab-btn");

    const statStock = document.getElementById("stat-stock");
    const statAvailable = document.getElementById("stat-available");
    const statUsed = document.getElementById("stat-used");

    const prizesContainer = document.getElementById("prizes-container");
    const addPrizeBtn = document.getElementById("add-prize-btn");
    const undoPrizesBtn = document.getElementById("undo-prizes-btn");
    const savePrizesBtn = document.getElementById("save-prizes-btn");

    const couponNoteInput = document.getElementById("coupon-note");
    const couponCountInput = document.getElementById("coupon-count");
    const createCouponBtn = document.getElementById("create-coupon-btn");
    const inviteTemplateInput = document.getElementById("invite-template");
    const resetTemplateBtn = document.getElementById("reset-template-btn");
    const couponsTbody = document.getElementById("coupons-tbody");
    const couponsEmpty = document.getElementById("coupons-empty");

    const exportCsvBtn = document.getElementById("export-csv-btn");
    const resetHistoryBtn = document.getElementById("reset-history-btn");
    const historyTbody = document.getElementById("history-tbody");
    const historyEmpty = document.getElementById("history-empty");

    const configApiInput = document.getElementById("config-api");
    const configFrontInput = document.getElementById("config-front");
    const saveConfigBtn = document.getElementById("save-config-btn");

    const toastEl = document.getElementById("toast");

    let state = { prizes: [], coupons: [], history: [] };
    let undoStack = [];

    function showToast(message) {
        toastEl.textContent = message;
        toastEl.classList.add("is-visible");
        clearTimeout(showToast.timer);
        showToast.timer = setTimeout(function () {
            toastEl.classList.remove("is-visible");
        }, 2500);
    }

    function normalizeApiBase(rawValue) {
        let value = (rawValue || "").trim().replace(/\/+$/, "");
        if (!value) {
            return "";
        }
        if (value.indexOf("://") === -1) {
            value = "https:" + "//" + value;
        }
        return value;
    }

    function getApiBase() {
        const stored = localStorage.getItem(API_STORAGE_KEY);
        if (stored && stored.trim() !== "") {
            const normalized = normalizeApiBase(stored);
            if (normalized.indexOf(".") !== -1) {
                return normalized;
            }
            localStorage.removeItem(API_STORAGE_KEY);
        }
        const configured = (window.RULETA_CONFIG && window.RULETA_CONFIG.apiBase) ? window.RULETA_CONFIG.apiBase : "";
        return normalizeApiBase(configured);
    }

    function getFrontBase() {
        const stored = localStorage.getItem(FRONT_STORAGE_KEY);
        if (stored && stored.trim() !== "") {
            return stored.trim().replace(/\/+$/, "");
        }
        const currentUrl = new URL(window.location.href);
        currentUrl.search = "";
        currentUrl.hash = "";
        currentUrl.pathname = currentUrl.pathname.replace(/admin\.html$/i, "");
        if (!currentUrl.pathname.endsWith("/")) {
            currentUrl.pathname += "/";
        }
        return currentUrl.toString();
    }

    function getAdminKey() {
        return sessionStorage.getItem(ADMIN_SESSION_KEY) || "";
    }

    function buildCouponLink(token) {
        return getFrontBase() + "?c=" + encodeURIComponent(token);
    }

    function getInviteTemplate() {
        const stored = localStorage.getItem(INVITE_TEMPLATE_KEY);
        if (stored && stored.trim() !== "") {
            return stored;
        }
        return DEFAULT_INVITE_TEMPLATE;
    }

    function buildWhatsAppInviteMessage(coupon) {
        const link = buildCouponLink(coupon.token);
        let template = getInviteTemplate();
        if (template.indexOf("{link}") === -1) {
            template = template.trimEnd() + "\n" + link;
        } else {
            template = template.replace(/\{link\}/g, link);
        }
        return template.replace(/\{nombre\}/g, coupon.note || "");
    }

    function openWhatsAppInvite(coupon) {
        const waUrl = "https:" + "//wa.me/?text=" + encodeURIComponent(buildWhatsAppInviteMessage(coupon));
        window.open(waUrl, "_blank", "noopener,noreferrer");
    }

    function escapeHtml(text) {
        const div = document.createElement("div");
        div.textContent = text == null ? "" : String(text);
        return div.innerHTML;
    }

    function formatDate(unixSeconds) {
        if (!unixSeconds) {
            return "-";
        }
        const d = new Date(unixSeconds * 1000);
        return d.toLocaleString("es-AR", {
            day: "2-digit",
            month: "2-digit",
            hour: "2-digit",
            minute: "2-digit"
        });
    }

    function clonePrizes(list) {
        return list.map(function (p) {
            return {
                id: p.id,
                name: p.name,
                color: p.color,
                weight: p.weight,
                stock: p.stock,
                won_count: p.won_count || 0
            };
        });
    }

    function pushUndoSnapshot() {
        undoStack.push(clonePrizes(state.prizes));
        if (undoStack.length > 40) {
            undoStack.shift();
        }
        if (undoPrizesBtn) {
            undoPrizesBtn.disabled = undoStack.length === 0;
        }
    }

    function resetUndoStack() {
        undoStack = [];
        if (undoPrizesBtn) {
            undoPrizesBtn.disabled = true;
        }
    }

    async function apiRequest(path, options) {
        const apiBase = getApiBase();
        if (!apiBase) {
            throw new Error("Falta configurar el servidor");
        }
        const headers = Object.assign({
            "X-Admin-Key": getAdminKey()
        }, (options && options.headers) ? options.headers : {});

        const response = await fetch(apiBase + path, Object.assign({}, options, { headers: headers }));
        const data = await response.json();
        if (!response.ok || data.ok === false) {
            throw new Error(data.error || "Error del servidor");
        }
        return data;
    }

    // Festive QR invitation card matching Escabio House reference image
    function drawRoundedRect(ctx, x, y, w, h, r) {
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.lineTo(x + w - r, y);
        ctx.quadraticCurveTo(x + w, y, x + w, y + r);
        ctx.lineTo(x + w, y + h - r);
        ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
        ctx.lineTo(x + r, y + h);
        ctx.quadraticCurveTo(x, y + h, x, y + h - r);
        ctx.lineTo(x, y + r);
        ctx.quadraticCurveTo(x, y, x + r, y);
        ctx.closePath();
    }

    function downloadQrInviteCard(coupon) {
        if (!window.RuletaQR || !window.RuletaQR.generateMatrix) {
            showToast("Generador QR no disponible");
            return;
        }
        const linkUrl = buildCouponLink(coupon.token);
        let matrix;
        try {
            matrix = window.RuletaQR.generateMatrix(linkUrl);
        } catch (error) {
            showToast(error.message || "No se pudo generar el QR");
            return;
        }

        const canvas = document.createElement("canvas");
        canvas.width = 1080;
        canvas.height = 1350;
        const ctx = canvas.getContext("2d");

        // Dark crimson / charcoal gradient matching ruleta.jpg
        const bg = ctx.createRadialGradient(540, 260, 80, 540, 650, 920);
        bg.addColorStop(0, "#3a1013");
        bg.addColorStop(0.5, "#150e0c");
        bg.addColorStop(1, "#080605");
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, 1080, 1350);

        // Subtle red/gold diagonal corner glows
        const redGlow = ctx.createRadialGradient(140, 1180, 20, 140, 1180, 420);
        redGlow.addColorStop(0, "rgba(158, 17, 22, 0.35)");
        redGlow.addColorStop(1, "rgba(158, 17, 22, 0)");
        ctx.fillStyle = redGlow;
        ctx.fillRect(0, 0, 1080, 1350);

        // Gold outer border
        ctx.strokeStyle = "#d9a441";
        ctx.lineWidth = 10;
        drawRoundedRect(ctx, 52, 52, 976, 1246, 46);
        ctx.stroke();

        ctx.strokeStyle = "rgba(245, 214, 132, 0.35)";
        ctx.lineWidth = 3;
        drawRoundedRect(ctx, 76, 76, 928, 1198, 36);
        ctx.stroke();

        // Warm marquee bulbs along top and bottom
        for (let i = 0; i < 11; i += 1) {
            const lx = 150 + i * (780 / 10);
            [116, 1234].forEach(function (ly) {
                const g = ctx.createRadialGradient(lx, ly, 2, lx, ly, 22);
                g.addColorStop(0, "rgba(255, 244, 200, 0.95)");
                g.addColorStop(0.45, "rgba(217, 164, 65, 0.45)");
                g.addColorStop(1, "rgba(217, 164, 65, 0)");
                ctx.fillStyle = g;
                ctx.beginPath();
                ctx.arc(lx, ly, 22, 0, Math.PI * 2);
                ctx.fill();
                ctx.fillStyle = "#fff5d2";
                ctx.beginPath();
                ctx.arc(lx, ly, 6.5, 0, Math.PI * 2);
                ctx.fill();
            });
        }

        // Gold crown logo
        ctx.save();
        ctx.translate(540, 212);
        ctx.strokeStyle = "#f0c45c";
        ctx.lineWidth = 9;
        ctx.lineJoin = "round";
        ctx.beginPath();
        ctx.moveTo(-64, 34);
        ctx.lineTo(-74, -26);
        ctx.lineTo(-32, 4);
        ctx.lineTo(0, -44);
        ctx.lineTo(32, 4);
        ctx.lineTo(74, -26);
        ctx.lineTo(64, 34);
        ctx.closePath();
        ctx.stroke();
        ctx.restore();

        // Brand & headline
        ctx.textAlign = "center";
        ctx.fillStyle = "#f8f2e6";
        ctx.font = "900 58px 'Impact', 'Arial Black', sans-serif";
        ctx.fillText("ESCABIO HOUSE", 540, 326);

        ctx.fillStyle = "#d9a441";
        ctx.font = "700 22px 'Segoe UI', Arial, sans-serif";
        ctx.fillText("BURGERS & MORE  ·  EDICIÓN NAVIDEÑA", 540, 366);

        // Red ribbon badge
        ctx.fillStyle = "#9e1116";
        drawRoundedRect(ctx, 130, 408, 820, 126, 22);
        ctx.fill();
        ctx.strokeStyle = "#f5d684";
        ctx.lineWidth = 3;
        drawRoundedRect(ctx, 130, 408, 820, 126, 22);
        ctx.stroke();

        ctx.fillStyle = "#ffffff";
        ctx.font = "900 38px 'Impact', 'Arial Black', sans-serif";
        ctx.fillText("TENÉS DISPONIBLE UN BONO", 540, 464);
        ctx.fillStyle = "#f5d684";
        ctx.font = "900 40px 'Impact', 'Arial Black', sans-serif";
        ctx.fillText("PARA LA RULETA NAVIDEÑA", 540, 512);

        // Optional recipient name
        let qrTopY = 602;
        if (coupon.note) {
            ctx.fillStyle = "rgba(248, 242, 230, 0.85)";
            ctx.font = "600 28px 'Segoe UI', Arial, sans-serif";
            ctx.fillText("Para: " + coupon.note, 540, 582);
            qrTopY = 616;
        }

        // White quiet-zone frame + QR matrix
        const qrBoxSize = 480;
        const qrBoxX = (1080 - qrBoxSize) / 2;
        ctx.fillStyle = "#f8f2e6";
        drawRoundedRect(ctx, qrBoxX - 24, qrTopY - 24, qrBoxSize + 48, qrBoxSize + 48, 28);
        ctx.fill();
        ctx.strokeStyle = "#d9a441";
        ctx.lineWidth = 5;
        drawRoundedRect(ctx, qrBoxX - 24, qrTopY - 24, qrBoxSize + 48, qrBoxSize + 48, 28);
        ctx.stroke();

        const moduleCount = matrix.length;
        const quiet = 2;
        const cell = qrBoxSize / (moduleCount + quiet * 2);
        ctx.fillStyle = "#120d0b";
        for (let r = 0; r < moduleCount; r += 1) {
            for (let c = 0; c < moduleCount; c += 1) {
                if (matrix[r][c]) {
                    const x = qrBoxX + (c + quiet) * cell;
                    const y = qrTopY + (r + quiet) * cell;
                    ctx.fillRect(Math.floor(x), Math.floor(y), Math.ceil(cell), Math.ceil(cell));
                }
            }
        }

        // Footer caption
        ctx.fillStyle = "#f5d684";
        ctx.font = "700 30px Georgia, 'Times New Roman', serif";
        ctx.fillText("¡Escaneá y girá para ganar!", 540, qrTopY + qrBoxSize + 72);

        ctx.fillStyle = "rgba(248, 242, 230, 0.56)";
        ctx.font = "600 21px 'Segoe UI', Arial, sans-serif";
        ctx.fillText("Cupón válido por 1 solo giro", 540, qrTopY + qrBoxSize + 108);

        const a = document.createElement("a");
        const safeName = (coupon.note || coupon.token).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
        a.download = "bono-escabio-" + (safeName || "ruleta") + ".png";
        a.href = canvas.toDataURL("image/png");
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        showToast("Imagen QR descargada");
    }

    // Subtle background snow
    function initSnow() {
        const canvas = document.getElementById("snow-canvas");
        const ctx = canvas.getContext("2d");
        let flakes = [];

        function resize() {
            const dpr = Math.min(window.devicePixelRatio || 1, 2);
            canvas.width = Math.floor(window.innerWidth * dpr);
            canvas.height = Math.floor(window.innerHeight * dpr);
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            flakes = [];
            for (let i = 0; i < 36; i += 1) {
                flakes.push({
                    x: Math.random() * window.innerWidth,
                    y: Math.random() * window.innerHeight,
                    r: 1 + Math.random() * 1.8,
                    vy: 10 + Math.random() * 18,
                    phase: Math.random() * Math.PI * 2
                });
            }
        }

        let last = performance.now();
        function loop(now) {
            const dt = Math.min(0.05, (now - last) / 1000);
            last = now;
            ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
            for (let i = 0; i < flakes.length; i += 1) {
                const f = flakes[i];
                f.y += f.vy * dt;
                f.x += Math.sin(now * 0.0007 + f.phase) * 8 * dt;
                if (f.y > window.innerHeight + 6) {
                    f.y = -6;
                    f.x = Math.random() * window.innerWidth;
                }
                ctx.beginPath();
                ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
                ctx.fillStyle = "rgba(246, 239, 226, 0.2)";
                ctx.fill();
            }
            requestAnimationFrame(loop);
        }

        resize();
        window.addEventListener("resize", resize);
        requestAnimationFrame(loop);
    }

    function updateStats() {
        let totalStock = 0;
        for (let i = 0; i < state.prizes.length; i += 1) {
            totalStock += Math.max(0, Number(state.prizes[i].stock) || 0);
        }
        let availableCoupons = 0;
        let usedCoupons = 0;
        for (let i = 0; i < state.coupons.length; i += 1) {
            if (state.coupons[i].used) {
                usedCoupons += 1;
            } else {
                availableCoupons += 1;
            }
        }
        statStock.textContent = String(totalStock);
        statAvailable.textContent = String(availableCoupons);
        statUsed.textContent = String(usedCoupons);
    }

    function updateLivePercentages() {
        let activeWeightTotal = 0;
        for (let i = 0; i < state.prizes.length; i += 1) {
            const p = state.prizes[i];
            if (Number(p.stock) > 0 && Number(p.weight) > 0) {
                activeWeightTotal += Number(p.weight);
            }
        }
        const cards = prizesContainer.querySelectorAll(".prize-card");
        cards.forEach(function (card, idx) {
            const pctEl = card.querySelector(".pct-pill");
            const p = state.prizes[idx];
            if (!p || !pctEl) {
                return;
            }
            if (Number(p.stock) <= 0 || Number(p.weight) <= 0 || activeWeightTotal <= 0) {
                pctEl.textContent = "0%";
            } else {
                const pct = (Number(p.weight) / activeWeightTotal) * 100;
                pctEl.textContent = pct >= 10 ? pct.toFixed(0) + "%" : pct.toFixed(1) + "%";
            }
        });
    }

    function renderPrizes() {
        prizesContainer.innerHTML = "";
        state.prizes.forEach(function (prize, index) {
            const card = document.createElement("div");
            card.className = "prize-card";

            card.innerHTML =
                '<div class="prize-card-top">' +
                    '<input class="color-input" type="color" value="' + escapeHtml(prize.color || "#9E1116") + '" aria-label="Color">' +
                    '<input class="text-input prize-name-input" type="text" maxlength="60" value="' + escapeHtml(prize.name || "") + '" placeholder="Nombre del premio">' +
                    '<button class="danger-btn prize-remove-btn" data-action="remove" type="button" title="Quitar premio" aria-label="Quitar premio">&times;</button>' +
                '</div>' +
                '<div class="prize-card-controls">' +
                    '<div class="control-group">' +
                        '<span class="control-label">Probabilidad (peso)</span>' +
                        '<div class="stepper">' +
                            '<button class="step-btn" data-action="w-dec" type="button" aria-label="Bajar probabilidad">&minus;</button>' +
                            '<input class="number-input prize-weight-input" type="number" min="0" value="' + escapeHtml(prize.weight) + '" aria-label="Probabilidad">' +
                            '<button class="step-btn" data-action="w-inc" type="button" aria-label="Subir probabilidad">+</button>' +
                        '</div>' +
                    '</div>' +
                    '<div class="control-group">' +
                        '<span class="control-label">Stock disponible</span>' +
                        '<div class="stepper">' +
                            '<button class="step-btn" data-action="s-dec" type="button" aria-label="Bajar stock">&minus;</button>' +
                            '<input class="number-input prize-stock-input" type="number" min="0" value="' + escapeHtml(prize.stock) + '" aria-label="Stock">' +
                            '<button class="step-btn" data-action="s-inc" type="button" aria-label="Subir stock">+</button>' +
                        '</div>' +
                    '</div>' +
                    '<div class="control-group pct-group">' +
                        '<span class="control-label">% Real</span>' +
                        '<div class="pct-pill">0%</div>' +
                    '</div>' +
                '</div>';

            const colorInput = card.querySelector(".color-input");
            const nameInput = card.querySelector(".prize-name-input");
            const weightInput = card.querySelector(".prize-weight-input");
            const stockInput = card.querySelector(".prize-stock-input");

            colorInput.addEventListener("focus", pushUndoSnapshot);
            colorInput.addEventListener("input", function () {
                prize.color = colorInput.value;
            });
            nameInput.addEventListener("focus", pushUndoSnapshot);
            nameInput.addEventListener("input", function () {
                prize.name = nameInput.value;
            });
            weightInput.addEventListener("focus", pushUndoSnapshot);
            weightInput.addEventListener("input", function () {
                prize.weight = Math.max(0, parseInt(weightInput.value, 10) || 0);
                updateLivePercentages();
            });
            stockInput.addEventListener("focus", pushUndoSnapshot);
            stockInput.addEventListener("input", function () {
                prize.stock = Math.max(0, parseInt(stockInput.value, 10) || 0);
                updateLivePercentages();
                updateStats();
            });

            card.querySelector('[data-action="w-dec"]').addEventListener("click", function () {
                pushUndoSnapshot();
                prize.weight = Math.max(0, (Number(prize.weight) || 0) - 1);
                weightInput.value = prize.weight;
                updateLivePercentages();
            });
            card.querySelector('[data-action="w-inc"]').addEventListener("click", function () {
                pushUndoSnapshot();
                prize.weight = (Number(prize.weight) || 0) + 1;
                weightInput.value = prize.weight;
                updateLivePercentages();
            });
            card.querySelector('[data-action="s-dec"]').addEventListener("click", function () {
                pushUndoSnapshot();
                prize.stock = Math.max(0, (Number(prize.stock) || 0) - 1);
                stockInput.value = prize.stock;
                updateLivePercentages();
                updateStats();
            });
            card.querySelector('[data-action="s-inc"]').addEventListener("click", function () {
                pushUndoSnapshot();
                prize.stock = (Number(prize.stock) || 0) + 1;
                stockInput.value = prize.stock;
                updateLivePercentages();
                updateStats();
            });
            card.querySelector('[data-action="remove"]').addEventListener("click", function () {
                if (state.prizes.length <= 1) {
                    showToast("Debe quedar al menos un premio");
                    return;
                }
                pushUndoSnapshot();
                state.prizes.splice(index, 1);
                renderPrizes();
                updateStats();
            });

            prizesContainer.appendChild(card);
        });

        updateLivePercentages();
    }

    function copyText(text, okMessage) {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(function () {
                showToast(okMessage);
            }).catch(function () {
                showToast(okMessage);
            });
        } else {
            showToast(okMessage);
        }
    }

    function renderCoupons() {
        couponsTbody.innerHTML = "";
        if (state.coupons.length === 0) {
            couponsEmpty.classList.remove("hidden");
            return;
        }
        couponsEmpty.classList.add("hidden");

        state.coupons.forEach(function (coupon) {
            const tr = document.createElement("tr");
            const badgeClass = coupon.used ? "badge-used" : "badge-available";
            const badgeText = coupon.used ? "Usado" : "Disponible";
            const noteText = coupon.note || "Sin nota";
            const prizeText = coupon.used ? (coupon.prize_name || "-") : "-";

            tr.innerHTML =
                "<td>" + escapeHtml(noteText) + "</td>" +
                '<td><span class="badge ' + badgeClass + '">' + badgeText + "</span></td>" +
                "<td>" + escapeHtml(prizeText) + "</td>" +
                '<td><div class="inline-actions">' +
                    '<button class="ghost-btn" data-action="copy" type="button">Copiar mensaje</button>' +
                    (!coupon.used ? '<button class="ghost-btn whatsapp-btn" data-action="wa" type="button">WhatsApp</button>' : "") +
                    (!coupon.used ? '<button class="ghost-btn" data-action="qr" type="button">Tarjeta QR</button>' : "") +
                    '<button class="danger-btn" data-action="delete" type="button">Borrar</button>' +
                "</div></td>";

            tr.querySelector('[data-action="copy"]').addEventListener("click", function () {
                copyText(buildWhatsAppInviteMessage(coupon), "Mensaje copiado para WhatsApp");
            });

            const waBtn = tr.querySelector('[data-action="wa"]');
            if (waBtn) {
                waBtn.addEventListener("click", function () {
                    openWhatsAppInvite(coupon);
                });
            }

            const qrBtn = tr.querySelector('[data-action="qr"]');
            if (qrBtn) {
                qrBtn.addEventListener("click", function () {
                    downloadQrInviteCard(coupon);
                });
            }

            tr.querySelector('[data-action="delete"]').addEventListener("click", async function () {
                if (coupon.used && !window.confirm("¿Seguro que querés borrar este enlace ya usado?")) {
                    return;
                }
                try {
                    await apiRequest("/api/admin/coupons?token=" + encodeURIComponent(coupon.token), {
                        method: "DELETE"
                    });
                    showToast("Enlace borrado");
                    await loadState();
                } catch (error) {
                    showToast(error.message);
                }
            });

            couponsTbody.appendChild(tr);
        });
    }

    function renderHistory() {
        historyTbody.innerHTML = "";
        if (state.history.length === 0) {
            historyEmpty.classList.remove("hidden");
            return;
        }
        historyEmpty.classList.add("hidden");

        state.history.forEach(function (entry) {
            const tr = document.createElement("tr");
            tr.innerHTML =
                "<td>" + escapeHtml(formatDate(entry.timestamp)) + "</td>" +
                "<td>" + escapeHtml(entry.note || "Sin nota") + "</td>" +
                "<td>" + escapeHtml(entry.prize_name) + "</td>" +
                '<td><span class="code-chip">' + escapeHtml(entry.claim_code) + "</span></td>";
            historyTbody.appendChild(tr);
        });
    }

    async function loadState() {
        const data = await apiRequest("/api/admin/state", { method: "GET" });
        state = {
            prizes: Array.isArray(data.prizes) ? data.prizes : [],
            coupons: Array.isArray(data.coupons) ? data.coupons : [],
            history: Array.isArray(data.history) ? data.history : []
        };
        resetUndoStack();
        updateStats();
        renderPrizes();
        renderCoupons();
        renderHistory();
    }

    function showAdminPanel() {
        loginScreen.classList.add("hidden");
        adminScreen.classList.remove("hidden");
        configApiInput.value = getApiBase();
        configFrontInput.value = localStorage.getItem(FRONT_STORAGE_KEY) || "";
    }

    function showLoginPanel() {
        adminScreen.classList.add("hidden");
        loginScreen.classList.remove("hidden");
    }

    tabBtns.forEach(function (btn) {
        btn.addEventListener("click", function () {
            const target = btn.getAttribute("data-tab");
            tabBtns.forEach(function (b) { b.classList.remove("is-active"); });
            btn.classList.add("is-active");

            ["prizes", "links", "history", "config"].forEach(function (name) {
                const section = document.getElementById("tab-" + name);
                if (name === target) {
                    section.classList.remove("hidden");
                } else {
                    section.classList.add("hidden");
                }
            });
        });
    });

    loginBtn.addEventListener("click", async function () {
        const apiVal = getApiBase();
        const keyVal = loginKeyInput.value.trim();
        loginError.textContent = "";

        if (!apiVal) {
            loginError.textContent = "Servidor no configurado";
            return;
        }
        if (!keyVal) {
            loginError.textContent = "Ingresá la clave";
            return;
        }

        sessionStorage.setItem(ADMIN_SESSION_KEY, keyVal);
        loginBtn.disabled = true;

        try {
            await loadState();
            showAdminPanel();
        } catch (error) {
            sessionStorage.removeItem(ADMIN_SESSION_KEY);
            loginError.textContent = error.message || "No se pudo entrar";
        } finally {
            loginBtn.disabled = false;
        }
    });

    loginKeyInput.addEventListener("keydown", function (event) {
        if (event.key === "Enter") {
            loginBtn.click();
        }
    });

    refreshBtn.addEventListener("click", async function () {
        try {
            await loadState();
            showToast("Datos actualizados");
        } catch (error) {
            showToast(error.message);
        }
    });

    logoutBtn.addEventListener("click", function () {
        sessionStorage.removeItem(ADMIN_SESSION_KEY);
        loginKeyInput.value = "";
        showLoginPanel();
    });

    addPrizeBtn.addEventListener("click", function () {
        pushUndoSnapshot();
        const nextColor = PRESET_COLORS[state.prizes.length % PRESET_COLORS.length];
        state.prizes.push({
            id: 0,
            name: "Nuevo premio",
            color: nextColor,
            weight: 10,
            stock: 5
        });
        renderPrizes();
        updateStats();
    });

    undoPrizesBtn.addEventListener("click", function () {
        if (undoStack.length === 0) {
            return;
        }
        state.prizes = undoStack.pop();
        undoPrizesBtn.disabled = undoStack.length === 0;
        renderPrizes();
        updateStats();
        showToast("Cambio deshecho");
    });

    savePrizesBtn.addEventListener("click", async function () {
        savePrizesBtn.disabled = true;
        try {
            const payload = {
                prizes: state.prizes.map(function (p) {
                    return {
                        id: Number(p.id) || 0,
                        name: (p.name || "").trim() || "Premio",
                        color: p.color || "#9E1116",
                        weight: Math.max(0, parseInt(p.weight, 10) || 0),
                        stock: Math.max(0, parseInt(p.stock, 10) || 0)
                    };
                })
            };
            const data = await apiRequest("/api/admin/prizes", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload)
            });
            state.prizes = Array.isArray(data.prizes) ? data.prizes : state.prizes;
            resetUndoStack();
            renderPrizes();
            updateStats();
            showToast("Cambios guardados");
        } catch (error) {
            showToast(error.message);
        } finally {
            savePrizesBtn.disabled = false;
        }
    });

    createCouponBtn.addEventListener("click", async function () {
        const note = couponNoteInput.value.trim();
        const count = Math.min(50, Math.max(1, parseInt(couponCountInput.value, 10) || 1));
        createCouponBtn.disabled = true;

        try {
            const data = await apiRequest("/api/admin/coupons", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ note: note, count: count })
            });
            couponNoteInput.value = "";
            couponCountInput.value = "1";
            await loadState();

            if (Array.isArray(data.created) && data.created.length === 1) {
                copyText(buildWhatsAppInviteMessage(data.created[0]), "Enlace creado y mensaje copiado");
            } else {
                showToast("Se crearon " + (data.created ? data.created.length : count) + " enlaces");
            }
        } catch (error) {
            showToast(error.message);
        } finally {
            createCouponBtn.disabled = false;
        }
    });

    exportCsvBtn.addEventListener("click", function () {
        if (state.history.length === 0) {
            showToast("No hay datos para descargar");
            return;
        }
        const rows = [["Fecha", "Nota", "Premio", "Codigo"]];
        state.history.forEach(function (entry) {
            rows.push([
                formatDate(entry.timestamp),
                entry.note || "",
                entry.prize_name || "",
                entry.claim_code || ""
            ]);
        });
        const csv = rows.map(function (cols) {
            return cols.map(function (value) {
                return '"' + String(value).replace(/"/g, '""') + '"';
            }).join(",");
        }).join("\n");

        const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = "historial-ruleta.csv";
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
    });

    resetHistoryBtn.addEventListener("click", async function () {
        if (!window.confirm("¿Seguro que querés borrar el historial de giros?")) {
            return;
        }
        try {
            await apiRequest("/api/admin/reset_history", { method: "POST" });
            await loadState();
            showToast("Historial borrado");
        } catch (error) {
            showToast(error.message);
        }
    });

    saveConfigBtn.addEventListener("click", function () {
        const apiVal = normalizeApiBase(configApiInput.value);
        const frontVal = configFrontInput.value.trim().replace(/\/+$/, "");
        if (apiVal) {
            localStorage.setItem(API_STORAGE_KEY, apiVal);
        } else {
            localStorage.removeItem(API_STORAGE_KEY);
        }
        if (frontVal) {
            localStorage.setItem(FRONT_STORAGE_KEY, frontVal);
        } else {
            localStorage.removeItem(FRONT_STORAGE_KEY);
        }
        showToast("Configuración guardada");
    });

    inviteTemplateInput.addEventListener("input", function () {
        const value = inviteTemplateInput.value;
        if (value.trim() === "") {
            localStorage.removeItem(INVITE_TEMPLATE_KEY);
        } else {
            localStorage.setItem(INVITE_TEMPLATE_KEY, value);
        }
    });

    resetTemplateBtn.addEventListener("click", function () {
        localStorage.removeItem(INVITE_TEMPLATE_KEY);
        inviteTemplateInput.value = DEFAULT_INVITE_TEMPLATE;
        showToast("Mensaje restablecido");
    });

    async function init() {
        initSnow();
        inviteTemplateInput.value = getInviteTemplate();
        if (getApiBase() && getAdminKey()) {
            try {
                await loadState();
                showAdminPanel();
                return;
            } catch (error) {
                sessionStorage.removeItem(ADMIN_SESSION_KEY);
            }
        }
        showLoginPanel();
    }

    init();
})();
