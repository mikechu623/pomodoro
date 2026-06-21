// 生成一个简单的番茄图标 PNG（无需第三方库）
const fs = require('fs');
const zlib = require('zlib');
const path = require('path');

const SIZE = 256;
const cx = SIZE / 2, cy = SIZE / 2 + 16;
const r = 96;

function px(x, y) {
  // 返回 [R,G,B,A]
  const dx = x - cx, dy = y - cy;
  const dist = Math.sqrt(dx * dx + dy * dy * 1.05);
  // 叶子区域（顶部小三角）
  const lx = x - cx, ly = y - (cy - r + 8);
  if (ly < 0 && ly > -46 && Math.abs(lx) < 40 + ly * 0.6) {
    return [166, 227, 161, 255]; // 绿色叶子
  }
  if (dist <= r) {
    // 番茄红，带一点高光
    const hl = Math.max(0, 1 - Math.sqrt((x - (cx - 30)) ** 2 + (y - (cy - 30)) ** 2) / 80);
    const base = [243, 139, 168];
    return [
      Math.min(255, base[0] + hl * 30),
      Math.min(255, base[1] + hl * 50),
      Math.min(255, base[2] + hl * 50),
      255
    ];
  }
  return [0, 0, 0, 0]; // 透明
}

// 构建原始像素数据（每行前加 filter byte 0）
const raw = Buffer.alloc((SIZE * 4 + 1) * SIZE);
let p = 0;
for (let y = 0; y < SIZE; y++) {
  raw[p++] = 0; // filter type
  for (let x = 0; x < SIZE; x++) {
    const [r0, g0, b0, a0] = px(x, y);
    raw[p++] = r0; raw[p++] = g0; raw[p++] = b0; raw[p++] = a0;
  }
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  const crc = crc32(Buffer.concat([typeBuf, data]));
  crcBuf.writeUInt32BE(crc >>> 0, 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

// CRC32
const crcTable = (() => {
  const t = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(SIZE, 0);
ihdr.writeUInt32BE(SIZE, 4);
ihdr[8] = 8;   // bit depth
ihdr[9] = 6;   // color type RGBA
ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;

const idat = zlib.deflateSync(raw);
const png = Buffer.concat([
  sig,
  chunk('IHDR', ihdr),
  chunk('IDAT', idat),
  chunk('IEND', Buffer.alloc(0))
]);

const out = path.join(__dirname, 'assets', 'icon.png');
fs.writeFileSync(out, png);
console.log('图标已生成:', out, png.length, 'bytes');
