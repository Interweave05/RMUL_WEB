# 公网部署

需要一台能长期运行的 Linux 服务器和一个域名。纯静态托管、Serverless 函数不行，因为联机要一直开着的 WebSocket 服务。

- **地区**：选离玩家近的，延迟直接影响手感。中国大陆的服务器绑域名要先做 ICP 备案。
- **配置**：1 核 1 GB 可以起步。每位玩家对战时下行约 33 KB/s，首次打开要下载约 15 MB。
- **只能跑一个实例**：房间存在内存里，排行榜存在本机文件里，不要做多副本或负载均衡。

## 用 Docker（推荐）

1. 把域名解析到服务器，放行 80 和 443 端口。
2. 把代码放到服务器上：

   ```bash
   git clone https://github.com/KevinXu07/rmul-1v1.git && cd rmul-1v1
   ```

3. 填写域名：

   ```bash
   cp .env.example .env
   nano .env
   ```

4. 启动：

   ```bash
   docker compose up -d --build
   ```

Caddy 会自动申请 HTTPS 证书。打开 `https://你的域名/healthz`，看到 `"ok":true` 就是好了。

更新版本：

```bash
git pull && docker compose up -d --build
```

更新时服务器会停止接新房间，等正在打的比赛结束再重启，最多等三分钟。排行榜存在 `rank_data` 数据卷里，更新不会丢；`docker compose down -v` 会把它删掉。

## 不用 Docker

需要 Node.js 22.18 或更新版本。代码放在 `/opt/rmul-1v1`，执行：

```bash
npm ci && npm run build:public
```

- `rmul-1v1.service`：systemd 守护，崩溃或重启后自动拉起。如果 `node` 不在 `/usr/bin/node`，要改里面的路径。
- `nginx.conf`：Nginx 的 HTTPS 和 WebSocket 转发示例，把域名和证书路径换成自己的。

应用只监听 `127.0.0.1`。不要把 5180 端口直接开放到公网，否则别人可以伪造来源绕过限流。

## 设置项

用环境变量设置，Docker 方式写在 `compose.yaml` 里。

| 变量 | 默认 | 作用 |
| --- | --- | --- |
| `TRUST_PROXY` | 0 | 前面有几层自己的反向代理。公网部署填 1，否则所有玩家会被当成同一个来源 |
| `MAX_ROOMS` | 50 | 同时存在的房间上限 |
| `MAX_ROOMS_PER_IP` | 10 | 每个来源的房间上限 |
| `MAX_CONN_PER_IP` | 40 | 每个来源的连接上限。整个学校共用一个出口 IP 时可以调大 |
| `MAX_SPECTATORS` | 8 | 每间的观战人数上限 |
| `IDLE_MINUTES` | 15 | 没在比赛的房间闲置多久后解散 |
| `DRAIN_SECONDS` | 0 | 收到停止信号后，最多等正在打的比赛多少秒。部署配置里是 170 |
| `ALLOWED_ORIGINS` | 空 | 额外允许哪些网站连接，逗号分隔。同域名始终允许 |
| `DATA_DIR` | 代码目录下的 `data` | 排行榜数据目录，要能写。Docker 里是 `/data`，systemd 配置里是 `/var/lib/rmul-1v1` |
| `HOST`、`PORT` | 全部网卡、5180 | 监听地址和端口 |

在线匹配建的房间也算在 `MAX_ROOMS` 里，满了就继续排队。同一来源最多有 `MAX_ROOMS_PER_IP` × 2 人同时在匹配或匹配对局里。

建房和猜错房间码另有固定限速：每个来源可以连续 10 次，之后每 6 秒恢复一次。

## 管理排行榜

排行榜有“使用自瞄”和“不使用自瞄”两个，`list` 会都列出来。下面的命令服务器开着就能用，不用重启，几秒后生效。

先列出两个榜的前 100 名和他们的编号：

```bash
docker compose exec game node server/ranksadmin.ts list
```

昵称违规时，警告并清空他的成绩：

```bash
docker compose exec game node server/ranksadmin.ts clear 编号
```

- 他在两个榜上的成绩都会清零，不影响别人，对手以前赢到的分也不动。
- 这个昵称不能再拿来匹配，谁用都不行，大小写、全角半角和空格不同也算同一个。加几个字换个写法就拦不住了，发现后再清一次。
- 他点匹配时会看到警告，换了昵称才能继续；“排行”页也会提示。
- “编号”也可以直接写昵称。重名时会列出编号让你选。

其他命令把 `clear 编号` 换掉就行：

| 命令 | 作用 |
| --- | --- |
| `find 文字` | 找昵称里带这几个字的人，没上榜的也找得到 |
| `undo 编号` | 清错了，撤销最近一次警告，成绩还给他。清空后又打过的榜保留新成绩 |
| `warns` | 看警告记录 |
| `hide 编号` | 只从榜上隐藏，不清成绩，比如确认作弊时 |
| `show 编号` | 恢复显示 |
| `dev 编号` | 在他名字后面标“开发者”，`undev 编号` 去掉 |

要给自己标“开发者”：用平时打比赛的浏览器打开网站，“排行”页最下面有“你的编号”，复制下来，在服务器上运行：

```bash
docker compose exec game node server/ranksadmin.ts dev 编号
```

排行榜几秒后显示，对战从下次进房间开始显示，双方都看得到。编号跟着浏览器走，换设备或清除网站数据后会变，要重新标。

不用 Docker 时，加上 `DATA_DIR=/var/lib/rmul-1v1` 用 `sudo` 直接运行 `node server/ranksadmin.ts`。

## 出问题时

| 现象 | 原因 |
| --- | --- |
| 页面能开，但提示连不上联机服务 | 代理没有转发 WebSocket，或者没有传 `Host`，服务器按跨站拒绝了 |
| 人一多就提示连接或建房太频繁 | 没设 `TRUST_PROXY=1`，或者代理没有传 `X-Forwarded-For` |
| 排行页提示读取不到 | `DATA_DIR` 写不了，日志里会有“排行榜没有启用”。对战不受影响 |
| 证书申请失败 | 域名还没解析到这台服务器，或者 80 端口没放行 |

查看日志：

```bash
docker compose logs -f game
```
