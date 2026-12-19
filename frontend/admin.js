(function () {
    "use strict";

    const API_STORAGE_KEY = "ruleta_api_base";
    const FRONT_STORAGE_KEY = "ruleta_front_base";
    const ADMIN_SESSION_KEY = "ruleta_admin_key";

    const PRESET_COLORS = ["#7C1F2B", "#164234", "#B88E44", "#1E5140", "#922735", "#2A3B36"];

    const loginScreen = document.getElementById("login-screen");
    const adminScreen = document.getElementById("admin-screen");
    const loginApiInput = document.getElementById("login-api");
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
    const savePrizesBtn = document.getElementById("save-prizes-btn");

    const couponNoteInput = document.getElementById("coupon-note");
    const couponCountInput = document.getElementById("coupon-count");
    const createCouponBtn = document.getElementById("create-coupon-btn");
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
            return normalizeApiBase(stored);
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
        currentUrl.pathname = currentUrl.pathname.replace(/admin\.html$/i, "index.html");
        if (!currentUrl.pathname.endsWith(".html")) {
            currentUrl.pathname = currentUrl.pathname.replace(/\/?$/, "/index.html");
        }
        return currentUrl.toString();
    }

    function getAdminKey() {
        return sessionStorage.getItem(ADMIN_SESSION_KEY) || "";
    }

    function buildCouponLink(token) {
        return getFrontBase() + "?c=" + encodeURIComponent(token);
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
        const rows = prizesContainer.querySelectorAll(".prize-row");
        rows.forEach(function (row, idx) {
            const pctEl = row.querySelector(".pct-pill");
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
            const row = document.createElement("div");
            row.className = "prize-row";

            row.innerHTML =
                '<input class="color-input" type="color" value="' + escapeHtml(prize.color || "#164234") + '" aria-label="Color">' +
                '<input class="text-input prize-name-input" type="text" maxlength="60" value="' + escapeHtml(prize.name || "") + '" placeholder="Nombre del premio">' +
                '<div class="field-weight stepper">' +
                    '<button class="step-btn" data-action="w-dec" type="button">-</button>' +
                    '<input class="number-input prize-weight-input" type="number" min="0" value="' + escapeHtml(prize.weight) + '" aria-label="Peso">' +
                    '<button class="step-btn" data-action="w-inc" type="button">+</button>' +
                '</div>' +
                '<div class="field-stock stepper">' +
                    '<button class="step-btn" data-action="s-dec" type="button">-</button>' +
                    '<input class="number-input prize-stock-input" type="number" min="0" value="' + escapeHtml(prize.stock) + '" aria-label="Cantidad">' +
                    '<button class="step-btn" data-action="s-inc" type="button">+</button>' +
                '</div>' +
                '<div class="field-pct pct-pill">0%</div>' +
                '<button class="danger-btn" data-action="remove" type="button" title="Quitar">&times;</button>';

            const colorInput = row.querySelector(".color-input");
            const nameInput = row.querySelector(".prize-name-input");
            const weightInput = row.querySelector(".prize-weight-input");
            const stockInput = row.querySelector(".prize-stock-input");

            colorInput.addEventListener("input", function () {
                prize.color = colorInput.value;
            });
            nameInput.addEventListener("input", function () {
                prize.name = nameInput.value;
            });
            weightInput.addEventListener("input", function () {
                prize.weight = Math.max(0, parseInt(weightInput.value, 10) || 0);
                updateLivePercentages();
            });
            stockInput.addEventListener("input", function () {
                prize.stock = Math.max(0, parseInt(stockInput.value, 10) || 0);
                updateLivePercentages();
                updateStats();
            });

            row.querySelector('[data-action="w-dec"]').addEventListener("click", function () {
                prize.weight = Math.max(0, (Number(prize.weight) || 0) - 1);
                weightInput.value = prize.weight;
                updateLivePercentages();
            });
            row.querySelector('[data-action="w-inc"]').addEventListener("click", function () {
                prize.weight = (Number(prize.weight) || 0) + 1;
                weightInput.value = prize.weight;
                updateLivePercentages();
            });
            row.querySelector('[data-action="s-dec"]').addEventListener("click", function () {
                prize.stock = Math.max(0, (Number(prize.stock) || 0) - 1);
                stockInput.value = prize.stock;
                updateLivePercentages();
                updateStats();
            });
            row.querySelector('[data-action="s-inc"]').addEventListener("click", function () {
                prize.stock = (Number(prize.stock) || 0) + 1;
                stockInput.value = prize.stock;
                updateLivePercentages();
                updateStats();
            });
            row.querySelector('[data-action="remove"]').addEventListener("click", function () {
                if (state.prizes.length <= 1) {
                    showToast("Debe quedar al menos un premio");
                    return;
                }
                state.prizes.splice(index, 1);
                renderPrizes();
                updateStats();
            });

            prizesContainer.appendChild(row);
        });

        updateLivePercentages();
    }

    function copyText(text, okMessage) {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(function () {
                showToast(okMessage);
            }).catch(function () {
                showToast(text);
            });
        } else {
            showToast(text);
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
                    '<button class="ghost-btn" data-action="copy" type="button">Copiar enlace</button>' +
                    (!coupon.used ? '<button class="danger-btn" data-action="delete" type="button">Borrar</button>' : "") +
                "</div></td>";

            tr.querySelector('[data-action="copy"]').addEventListener("click", function () {
                copyText(buildCouponLink(coupon.token), "Enlace copiado");
            });

            const deleteBtn = tr.querySelector('[data-action="delete"]');
            if (deleteBtn) {
                deleteBtn.addEventListener("click", async function () {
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
            }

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
        loginApiInput.value = getApiBase();
    }

    // Tabs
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

    // Events
    loginBtn.addEventListener("click", async function () {
        const apiVal = normalizeApiBase(loginApiInput.value);
        const keyVal = loginKeyInput.value.trim();
        loginError.textContent = "";

        if (!apiVal) {
            loginError.textContent = "Ingresá la dirección del servidor";
            return;
        }
        if (!keyVal) {
            loginError.textContent = "Ingresá la clave";
            return;
        }

        localStorage.setItem(API_STORAGE_KEY, apiVal);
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

    savePrizesBtn.addEventListener("click", async function () {
        savePrizesBtn.disabled = true;
        try {
            const payload = {
                prizes: state.prizes.map(function (p) {
                    return {
                        id: Number(p.id) || 0,
                        name: (p.name || "").trim() || "Premio",
                        color: p.color || "#164234",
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
                copyText(buildCouponLink(data.created[0].token), "Enlace creado y copiado");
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

    async function init() {
        initSnow();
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
