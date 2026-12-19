(function (global) {
    "use strict";

    // Pure-JS QR Code generator (Byte mode, EC Level M, Versions 1..6, up to 106 UTF-8 bytes)
    var VERSION_SPECS = [
        null,
        { size: 21, totalCodewords: 26,  ecPerBlock: 10, blocks: [16],           align: [] },
        { size: 25, totalCodewords: 44,  ecPerBlock: 16, blocks: [28],           align: [6, 18] },
        { size: 29, totalCodewords: 70,  ecPerBlock: 26, blocks: [44],           align: [6, 22] },
        { size: 33, totalCodewords: 100, ecPerBlock: 18, blocks: [32, 32],       align: [6, 26] },
        { size: 37, totalCodewords: 134, ecPerBlock: 24, blocks: [43, 43],       align: [6, 30] },
        { size: 41, totalCodewords: 172, ecPerBlock: 16, blocks: [27, 27, 27, 27], align: [6, 34] }
    ];

    var GF_EXP = new Array(512);
    var GF_LOG = new Array(256);
    (function initGf() {
        var x = 1;
        for (var i = 0; i < 255; i++) {
            GF_EXP[i] = x;
            GF_LOG[x] = i;
            x <<= 1;
            if (x & 0x100) {
                x ^= 0x11D;
            }
        }
        for (var j = 255; j < 512; j++) {
            GF_EXP[j] = GF_EXP[j - 255];
        }
    })();

    function gfMul(a, b) {
        if (a === 0 || b === 0) {
            return 0;
        }
        return GF_EXP[GF_LOG[a] + GF_LOG[b]];
    }

    function polyMul(p, q) {
        var res = new Array(p.length + q.length - 1).fill(0);
        for (var i = 0; i < p.length; i++) {
            for (var j = 0; j < q.length; j++) {
                res[i + j] ^= gfMul(p[i], q[j]);
            }
        }
        return res;
    }

    function rsGeneratorPoly(degree) {
        var poly = [1];
        for (var i = 0; i < degree; i++) {
            poly = polyMul(poly, [1, GF_EXP[i]]);
        }
        return poly;
    }

    function rsComputeEc(data, ecCount) {
        var gen = rsGeneratorPoly(ecCount);
        var res = data.slice();
        for (var k = 0; k < ecCount; k++) {
            res.push(0);
        }
        for (var i = 0; i < data.length; i++) {
            var coef = res[i];
            if (coef !== 0) {
                for (var j = 0; j < gen.length; j++) {
                    res[i + j] ^= gfMul(gen[j], coef);
                }
            }
        }
        return res.slice(data.length);
    }

    function utf8Bytes(str) {
        var out = [];
        for (var i = 0; i < str.length; i++) {
            var c = str.charCodeAt(i);
            if (c < 0x80) {
                out.push(c);
            } else if (c < 0x800) {
                out.push(0xC0 | (c >> 6), 0x80 | (c & 0x3F));
            } else {
                out.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 0x3F), 0x80 | (c & 0x3F));
            }
        }
        return out;
    }

    function chooseVersion(byteLen) {
        for (var v = 1; v < VERSION_SPECS.length; v++) {
            var spec = VERSION_SPECS[v];
            var dataCodewords = 0;
            for (var i = 0; i < spec.blocks.length; i++) {
                dataCodewords += spec.blocks[i];
            }
            if (byteLen <= dataCodewords - 2) {
                return v;
            }
        }
        throw new Error("Enlace demasiado largo para QR");
    }

    function encodeData(bytes, version) {
        var spec = VERSION_SPECS[version];
        var totalData = spec.blocks.reduce(function (a, b) { return a + b; }, 0);
        var bits = [];

        function pushBits(val, len) {
            for (var i = len - 1; i >= 0; i--) {
                bits.push((val >> i) & 1);
            }
        }

        pushBits(4, 4);
        pushBits(bytes.length, 8);
        for (var i = 0; i < bytes.length; i++) {
            pushBits(bytes[i], 8);
        }
        var maxBits = totalData * 8;
        pushBits(0, Math.min(4, maxBits - bits.length));
        while (bits.length % 8 !== 0) {
            bits.push(0);
        }

        var dataCodewords = [];
        for (var b = 0; b < bits.length; b += 8) {
            var val = 0;
            for (var k = 0; k < 8; k++) {
                val = (val << 1) | bits[b + k];
            }
            dataCodewords.push(val);
        }

        var pads = [0xEC, 0x11];
        var padIdx = 0;
        while (dataCodewords.length < totalData) {
            dataCodewords.push(pads[padIdx % 2]);
            padIdx++;
        }

        var dataBlocks = [];
        var ecBlocks = [];
        var offset = 0;
        for (var bi = 0; bi < spec.blocks.length; bi++) {
            var len = spec.blocks[bi];
            var block = dataCodewords.slice(offset, offset + len);
            offset += len;
            dataBlocks.push(block);
            ecBlocks.push(rsComputeEc(block, spec.ecPerBlock));
        }

        var interleaved = [];
        var maxDataLen = Math.max.apply(null, spec.blocks);
        for (var di = 0; di < maxDataLen; di++) {
            for (var db = 0; db < dataBlocks.length; db++) {
                if (di < dataBlocks[db].length) {
                    interleaved.push(dataBlocks[db][di]);
                }
            }
        }
        for (var ei = 0; ei < spec.ecPerBlock; ei++) {
            for (var eb = 0; eb < ecBlocks.length; eb++) {
                interleaved.push(ecBlocks[eb][ei]);
            }
        }

        return interleaved;
    }

    function createMatrix(size) {
        var m = [];
        var reserved = [];
        for (var r = 0; r < size; r++) {
            m.push(new Array(size).fill(0));
            reserved.push(new Array(size).fill(false));
        }
        return { modules: m, reserved: reserved, size: size };
    }

    function setModule(grid, r, c, val, isReserved) {
        if (r < 0 || c < 0 || r >= grid.size || c >= grid.size) {
            return;
        }
        grid.modules[r][c] = val ? 1 : 0;
        if (isReserved) {
            grid.reserved[r][c] = true;
        }
    }

    function drawFinder(grid, top, left) {
        for (var r = -1; r <= 7; r++) {
            for (var c = -1; c <= 7; c++) {
                var rr = top + r;
                var cc = left + c;
                if (rr < 0 || cc < 0 || rr >= grid.size || cc >= grid.size) {
                    continue;
                }
                var isDark = (
                    (r >= 0 && r <= 6 && (c === 0 || c === 6)) ||
                    (c >= 0 && c <= 6 && (r === 0 || r === 6)) ||
                    (r >= 2 && r <= 4 && c >= 2 && c <= 4)
                );
                setModule(grid, rr, cc, isDark, true);
            }
        }
    }

    function drawAlignment(grid, cy, cx) {
        for (var r = -2; r <= 2; r++) {
            for (var c = -2; c <= 2; c++) {
                var dist = Math.max(Math.abs(r), Math.abs(c));
                setModule(grid, cy + r, cx + c, dist !== 1, true);
            }
        }
    }

    function formatBits(maskId) {
        var data = (0 << 3) | maskId;
        var rem = data << 10;
        var poly = 0x537;
        for (var i = 14; i >= 10; i--) {
            if ((rem >> i) & 1) {
                rem ^= poly << (i - 10);
            }
        }
        return ((data << 10) | rem) ^ 0x5412;
    }

    function writeFormatInfo(grid, maskId) {
        var bits = formatBits(maskId);
        var s = grid.size;
        for (var i = 0; i <= 5; i++) {
            setModule(grid, 8, i, (bits >> (14 - i)) & 1, true);
        }
        setModule(grid, 8, 7, (bits >> 8) & 1, true);
        setModule(grid, 8, 8, (bits >> 7) & 1, true);
        setModule(grid, 7, 8, (bits >> 6) & 1, true);
        for (var j = 0; j <= 5; j++) {
            setModule(grid, 5 - j, 8, (bits >> j) & 1, true);
        }
        for (var k = 0; k <= 6; k++) {
            setModule(grid, s - 1 - k, 8, (bits >> (14 - k)) & 1, true);
        }
        for (var m = 0; m <= 7; m++) {
            setModule(grid, 8, s - 8 + m, (bits >> (7 - m)) & 1, true);
        }
        setModule(grid, s - 8, 8, 1, true);
    }

    function generateMatrix(text) {
        var bytes = utf8Bytes(String(text || ""));
        var version = chooseVersion(bytes.length);
        var spec = VERSION_SPECS[version];
        var codewords = encodeData(bytes, version);
        var grid = createMatrix(spec.size);

        drawFinder(grid, 0, 0);
        drawFinder(grid, 0, spec.size - 7);
        drawFinder(grid, spec.size - 7, 0);

        for (var i = 8; i < spec.size - 8; i++) {
            var dark = i % 2 === 0;
            setModule(grid, 6, i, dark, true);
            setModule(grid, i, 6, dark, true);
        }

        for (var ai = 0; ai < spec.align.length; ai++) {
            for (var aj = 0; aj < spec.align.length; aj++) {
                var ar = spec.align[ai];
                var ac = spec.align[aj];
                if (grid.reserved[ar][ac]) {
                    continue;
                }
                drawAlignment(grid, ar, ac);
            }
        }

        writeFormatInfo(grid, 0);

        var allBits = [];
        for (var cw = 0; cw < codewords.length; cw++) {
            for (var bi = 7; bi >= 0; bi--) {
                allBits.push((codewords[cw] >> bi) & 1);
            }
        }

        var bitIdx = 0;
        var upward = true;
        for (var col = spec.size - 1; col >= 1; col -= 2) {
            if (col === 6) {
                col -= 1;
            }
            for (var step = 0; step < spec.size; step++) {
                var row = upward ? spec.size - 1 - step : step;
                for (var dc = 0; dc < 2; dc++) {
                    var c = col - dc;
                    if (!grid.reserved[row][c]) {
                        var bit = bitIdx < allBits.length ? allBits[bitIdx] : 0;
                        bitIdx++;
                        if ((row + c) % 2 === 0) {
                            bit ^= 1;
                        }
                        grid.modules[row][c] = bit;
                    }
                }
            }
            upward = !upward;
        }

        writeFormatInfo(grid, 0);
        return grid.modules;
    }

    global.RuletaQR = {
        generateMatrix: generateMatrix
    };
})(typeof window !== "undefined" ? window : global);
