/** 随网页分发的许可证文本：不能缺，也不能和依赖里的原文脱节 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { licensesText } from '../tools/licenses.ts';

const text = readFileSync('public/licenses.txt', 'utf8');
test('许可证文本和各依赖的原文一致', () => assert.equal(text, licensesText(), '先运行 npm run licenses'));
test('机器人模型的版权声明、条件和免责声明都在', () => { for (const s of ['Copyright (c) 2021, Qiayuan Liao', 'Redistributions in binary form must reproduce', 'Neither the name of the copyright holder', 'THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS']) assert.ok(text.includes(s), s); });
test('打进网页的依赖都列了许可证', () => { const deps = Object.keys((JSON.parse(readFileSync('package.json', 'utf8')) as { dependencies: Record<string, string> }).dependencies).filter((d) => d !== 'ws'), src = readFileSync('tools/licenses.ts', 'utf8'); for (const d of deps) assert.ok(src.includes(`node_modules/${d}/`), `${d} 没有列进 tools/licenses.ts`); });
