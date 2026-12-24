/**
 * 排行榜管理，服务器开着也能用：
 *   node server/ranksadmin.ts list            看两个榜的前 50 名和他们的编号
 *   node server/ranksadmin.ts hide <编号>     从两个榜上隐藏（名字不合适，或者确认作弊）
 *   node server/ranksadmin.ts show <编号>     恢复显示
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { dataDir, Ranks, TABLES } from './ranks.ts';

const [cmd, id] = process.argv.slice(2), file = join(dataDir(), 'ranks.db');
if (!existsSync(file)) { console.error(`没有找到 ${file}，还没人打过计分的对局，或者 DATA_DIR 不对`); process.exit(1); }
const ranks = new Ranks(dataDir()), { db } = ranks;
if (cmd === 'list') {
  TABLES.forEach((t, i) => {
    console.log(i ? '\n不使用自瞄' : '使用自瞄');
    console.table((db.prepare(`SELECT * FROM ${t} ORDER BY rating DESC LIMIT 50`).all() as Record<string, string | number>[]).map((r) => ({ 编号: r.id, 名字: r.name, 等级分: Math.round(Number(r.rating)), 局数: r.games, 胜: r.wins, 自接自瞄: r.prog ? '是' : '', 已隐藏: r.hidden ? '是' : '', 最近: new Date(Number(r.last)).toLocaleString('zh-CN') })));
  });
} else if ((cmd === 'hide' || cmd === 'show') && id) {
  const n = ranks.hide(id, cmd === 'hide'); console.log(n ? (cmd === 'hide' ? '已隐藏，几秒后生效' : '已恢复显示，几秒后生效') : '没有这个编号'); if (!n) process.exitCode = 1;
} else { console.error('用法：list | hide <编号> | show <编号>'); process.exitCode = 1; }
db.close(); // 不关会留下自己名下的临时文件，用 sudo 运行时会让服务器写不了
