/** 公网部署用：给 dist 里的文件预先生成 .br 和 .gz，服务器直接发送，不用每次现压。 */
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { brotliCompress, constants as Z, gzip } from 'node:zlib';

const EXT = new Set(['.html', '.js', '.css', '.glb', '.hdr', '.svg', '.json', '.txt']), br = promisify(brotliCompress), gz = promisify(gzip);
const files = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? files(p) : [p]; });
const list = files(resolve(import.meta.dirname, '../dist')).filter((f) => EXT.has(extname(f)) && statSync(f).size > 1024); let raw = 0, out = 0;
// 逐个压缩，省内存；第 9 档比最高档只大一成多，但快十几倍，小服务器也能构建
for (const f of list) {
  const b = readFileSync(f); const [x, y] = await Promise.all([br(b, { params: { [Z.BROTLI_PARAM_QUALITY]: 9, [Z.BROTLI_PARAM_LGWIN]: 22, [Z.BROTLI_PARAM_SIZE_HINT]: b.length } }), gz(b, { level: 9 })]);
  writeFileSync(`${f}.br`, x); writeFileSync(`${f}.gz`, y); raw += b.length; out += x.length;
}
console.log(`预压缩 ${list.length} 个文件：${(raw / 1e6).toFixed(1)} MB -> ${(out / 1e6).toFixed(1)} MB`);
