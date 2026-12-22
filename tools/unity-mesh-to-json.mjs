// Unity text Mesh (.asset, uncompressed, readable) -> JSON {position, normal, tangent?, uv?, color?, index} for three.js.
// Mirrors X (Unity left-handed -> three right-handed) and flips triangle winding.
// node unity-mesh-to-json.mjs <in.asset> <out.json>
import fs from 'node:fs';
const [, , inp, out] = process.argv;
const t = fs.readFileSync(inp, 'utf8');
const hex = k => Buffer.from((t.match(new RegExp(k + ': ([0-9a-f]*)')) || [])[1] || '', 'hex');
const idxFmt = +(t.match(/m_IndexFormat: (\d)/) || [0, 0])[1];
const ib = hex('m_IndexBuffer');
const index = [];
for (let i = 0; i < ib.length; i += idxFmt ? 4 : 2) index.push(idxFmt ? ib.readUInt32LE(i) : ib.readUInt16LE(i));
for (let i = 0; i < index.length; i += 3) [index[i + 1], index[i + 2]] = [index[i + 2], index[i + 1]];
const vc = +t.match(/m_VertexCount: (\d+)/)[1];
const chBlock = t.match(/m_Channels:\n([\s\S]*?)\n    m_DataSize/)[1];
const ch = [...chBlock.matchAll(/stream: (\d+)\s+offset: (\d+)\s+format: (\d+)\s+dimension: (\d+)/g)].map(m => m.slice(1).map(Number));
const data = hex('_typelessdata');
const SIZE = { 0: 4, 1: 2, 2: 1, 3: 1, 4: 2, 5: 2 }; // float32, float16, unorm8, snorm8, unorm16, snorm16
const streamStride = {};
for (const [s, o, f, d] of ch) if (d) streamStride[s] = Math.max(streamStride[s] || 0, o + SIZE[f] * d);
const streamBase = {}; let acc = 0;
for (const s of Object.keys(streamStride).sort()) { streamBase[s] = acc; acc += Math.ceil(streamStride[s] * vc / 16) * 16; }
const half = h => { const s = h >> 15, e = (h >> 10) & 31, f = h & 1023; return (s ? -1 : 1) * (e ? Math.pow(2, e - 15) * (1 + f / 1024) : Math.pow(2, -14) * f / 1024); };
const read = (pos, f) => f === 0 ? data.readFloatLE(pos) : f === 1 ? half(data.readUInt16LE(pos)) : f === 2 ? data[pos] / 255 : f === 3 ? data.readInt8(pos) / 127 : f === 4 ? data.readUInt16LE(pos) / 65535 : data.readInt16LE(pos) / 32767;
const names = ['position', 'normal', 'tangent', 'color', 'uv', 'uv1', 'uv2', 'uv3'];
const res = { name: (t.match(/m_Name: (.*)/) || [])[1], index };
ch.slice(0, 8).forEach(([s, o, f, d], k) => {
  if (!d) return;
  const arr = [];
  for (let v = 0; v < vc; v++) for (let c = 0; c < d; c++) {
    let x = read(streamBase[s] + v * streamStride[s] + o + c * SIZE[f], f);
    if (c === 0 && k <= 2) x = -x;                 // mirror X of position, normal, tangent
    if (k === 2 && c === 3) x = -x;                // tangent handedness
    arr.push(+x.toFixed(5));
  }
  res[names[k]] = arr;
});
fs.writeFileSync(out, JSON.stringify(res));
console.log(`${res.name}: ${vc} verts, ${index.length / 3} tris, ${Object.keys(res).filter(k => k !== 'index' && k !== 'name').join(' ')}`);
