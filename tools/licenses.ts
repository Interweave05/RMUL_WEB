/** 把随网页分发的第三方内容的许可证原文汇总成 public/licenses.txt。升级依赖后重跑：npm run licenses */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const ITEMS: [name: string, url: string, use: string, file: string][] = [
  ['rm_description', 'https://github.com/rm-controls/rm_description', '机器人外形网格，提交 a4b31828。有修改：重新拼装、简化网格、重做材质，并增加了装甲板、枪管、灯条等部件', 'tools/source/LICENSE-rm_description'],
  ['three.js', 'https://github.com/mrdoob/three.js', '3D 渲染', 'node_modules/three/LICENSE'],
  ['postprocessing', 'https://github.com/pmndrs/postprocessing', '泛光、抗锯齿、色调映射', 'node_modules/postprocessing/LICENSE.md'],
  ['n8ao', 'https://github.com/N8python/n8ao', '环境光遮蔽', 'node_modules/n8ao/LICENSE'],
  ['ZCOOL QingKe HuangYou', 'https://fontsource.org/fonts/zcool-qingke-huangyou', '字体', 'node_modules/@fontsource/zcool-qingke-huangyou/LICENSE'],
  ['League Gothic', 'https://fontsource.org/fonts/league-gothic', '字体', 'node_modules/@fontsource/league-gothic/LICENSE'],
  ['Barlow Semi Condensed', 'https://fontsource.org/fonts/barlow-semi-condensed', '字体', 'node_modules/@fontsource/barlow-semi-condensed/LICENSE'],
];
const bar = '='.repeat(72);
export const licensesText = (): string => [
  '步兵对抗赛 1V1：第三方内容与许可证\n\n本游戏自己的部分按 GNU AGPL v3.0 发布，源码和许可证在 https://github.com/KevinXu07/rmul-1v1\n\n以下作者和团队没有参与本游戏，也没有为它背书。',
  ...ITEMS.map(([name, url, use, file]) => `${bar}\n${name}\n${url}\n用途：${use}\n${bar}\n\n${readFileSync(resolve(ROOT, file), 'utf8').replace(/\r\n/g, '\n').trim()}`),
].join('\n\n') + '\n';

if (import.meta.main ?? process.argv[1] === import.meta.filename) { writeFileSync(resolve(ROOT, 'public/licenses.txt'), licensesText()); console.log('已更新 public/licenses.txt'); }
