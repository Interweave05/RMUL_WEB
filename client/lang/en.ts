/** English. Keys are the Chinese source text. {0} is a placeholder; {0|one|many} picks a form by number. */
export const EN: Record<string, string> = {
  // 通用
  '步兵对抗赛 1V1': 'Infantry 1v1', '步兵对抗赛': 'Infantry 1v1', '正在布置场地': 'Setting up the arena', '启动失败：{0}': 'Failed to start: {0}',
  '这个浏览器没有开启 WebGL2，换用新版 Chrome、Edge 或 Safari 试试': 'WebGL2 is not available in this browser. Try a recent Chrome, Edge or Safari',
  '，': ', ', '、': ', ', '。': '.', '{0}。': '{0}.', '{0}数值': '{0} value', '{0} 秒': '{0} s', '{0} 米': '{0} m',
  '红方': 'Red', '蓝方': 'Blue', '你': 'You', '对方': 'Opponent', '操作手': 'Operator', '靶车': 'Target', '等待对手': 'Waiting for opponent',
  '返回': 'Back', '继续': 'Resume', '准备': 'Ready', '取消': 'Cancel', '菜单': 'Menu', '语言': 'Language',

  // 按键说明
  '移动': 'Move', '鼠标': 'Mouse', '云台': 'Aim', '左键': 'Left click', '发射': 'Fire', '右键': 'Right click', '按住自瞄': 'Hold for auto-aim', 'F / 空格': 'F / Space', '小陀螺': 'Spin', '超级电容加速': 'Supercap boost', '第一 / 第三视角': 'First / third person', '暂停': 'Pause',
  '点这里开始操作': 'Click here to take control', '观战中，按 V 切换机位': 'Spectating. Press V to change camera',

  // 主菜单
  '5 × 5 米场地，两分钟，200 血量。打空对方血条，或在哨响时剩得更多。': "A 5 × 5 m arena, two minutes, 200 HP. Destroy your opponent, or have more health left when time runs out.",
  '更新日志': 'Changelog', '致谢': 'Credits', '人机': 'Solo', '联机': 'Online', '排行': 'Ranks', '训练': 'Training', '整备': 'Setup', '设置': 'Settings',
  '在线 {0} 人': '{0} online', '{0} 人在对战': '{0} playing', '{0} 人在匹配': '{0} in queue',
  '对手难度': 'Opponent', '出场': 'Side', '开始比赛': 'Start match', '开始训练': 'Start training',
  '赛制': 'Format', '单局': 'Single', 'BO2 小组赛': 'BO2 group', 'BO3 淘汰赛': 'BO3 knockout', '规则': 'Rules', '2027 命中回血': '2027 heal on hit', '2026 不回血': '2026 no healing',
  '只用第一视角': 'First person only', '和真实操作间一样，只能看图传': 'Like the real operator room: camera feed only', '允许自瞄': 'Allow auto-aim', '按住右键锁定装甲板': 'Hold right click to lock onto armor', '调参数': 'Tune',
  '新队员': 'Rookie', '不转小陀螺，瞄得慢，常打空': 'Never spins, aims slowly, misses a lot', '校内赛': 'Campus', '会走位，被打才转小陀螺': 'Moves around, spins only when hit',
  '区域赛': 'Regional', '变向躲自瞄，会用掩体散热': 'Dodges auto-aim, cools down behind cover', '全国赛': 'National', '小陀螺加随机变向，拉开距离换血': 'Spins, changes direction, trades from range',

  // 训练
  '靶车动作': 'Drill', '靶车速度': 'Speed', '慢': 'Slow', '中': 'Medium', '快': 'Fast', '距离': 'Distance', '计算枪口热量': 'Barrel heat', '关掉可以一直打，打开和正式比赛一样': 'Off lets you fire nonstop. On works like a real match',
  '跳靶': 'Flick', '打中就换位置，用来找灵敏度': 'Moves when hit. Good for finding your sensitivity', '静止': 'Still', '停着不动，看弹着点和散布': 'Stays put. Check impact points and spread', '平移': 'Strafe', '左右匀速来回，练跟枪': 'Steady side to side. Practice tracking',
  '原地旋转，练等装甲板': 'Rotates in place. Practice timing the plates', '陀螺平移': 'Spin + strafe', '边转边走，调自瞄用': 'Spins while moving. For tuning auto-aim', '实战走位': 'Combat', '全国赛 AI 的走位，只躲不开火': 'National AI movement. Dodges, never fires',
  '最近 20 发命中率': 'Last 20 shots', '1–6 动作': '1–6 Drill', '[ ] 灵敏度': '[ ] Sens', 'R 清零': 'R Reset', '手动': 'Manual', '命中': 'Hits', '{0} 次': '{0}', '平均用时': 'Avg time', '首发偏差': 'First shot', '基本准': 'On target', '甩过': 'Over by', '不够': 'Short by', '击毁': 'Destroyed', '{0} 台': '{0}',
  '训练暂停': 'Training paused', '灵敏度 {0}': 'Sensitivity {0}', '成绩已清零': 'Stats reset', '不限时': 'No time limit', '训练中': 'Training',

  // 联机
  '名字': 'Name', '操作手名字': 'Operator name', '自瞄': 'Auto-aim', '使用': 'On', '不使用': 'Off', '使用自瞄': 'Auto-aim on', '不使用自瞄': 'Auto-aim off', '在线匹配': 'Quick match', '和朋友打': 'Play with a friend', '房间码': 'Room code', '加入房间': 'Join room', '创建房间': 'Create room',
  '房间码是 4 位字母或数字': 'A room code is 4 letters or digits',
  '只会匹配到同样选了“{0}”的人。{1}固定为单局、2027 规则，计入“{2}”榜。': 'You only meet players who also picked “{0}”. {1}Always a single round under 2027 rules. Counts towards the “{2}” leaderboard.',
  '双方都不能用自瞄，自己写的也不行。': 'Neither side can use auto-aim, including your own program. ',
  '现在用自己写的自瞄（{0}）。要换回自带的，去“整备”里改。': 'You are using your own auto-aim ({0}). To go back to the built-in one, open Setup.',
  '匹配中': 'Searching', '匹配中 {0}': 'Searching {0}', '{0}，只匹配同样选择的人。': '{0}. You only meet players who picked the same.', '连接断了，正在重连。': 'Connection lost. Reconnecting.', '服务器房间满了，有空位就开打。': 'The server is full. You will start as soon as there is space.',
  '有 {0} 人在排队。': '{0} players in the queue.', '现在只有你在排，来人就开打。': 'You are the only one in the queue. The match starts when someone joins.', '{0}的那边有 {1} 人在等。': '{0}: {1} {1|player|players} waiting on that side.', '换到{0}的': 'Switch to {0}',
  '边打人机边等': 'Play AI while waiting', '也可以去练靶。找到对手会自动切过去，人机那局作废。': 'Training works too. You are moved over when an opponent is found, and the AI match is dropped.', '取消匹配': 'Leave queue', '退出匹配': 'Leave match',
  '找到对手': 'Opponent found', '找到对手了，{0}': 'Opponent found - {0}', '继续找对手': 'Still looking for an opponent', '正在连接…': 'Connecting…', '邀请链接': 'Invite link', '复制链接': 'Copy link', '已复制': 'Copied',
  '已准备': 'Ready', '整备中': 'Setting up', '把链接或房间码发过去': 'Send them the link or the code', '这局双方都可以用自瞄。': 'Both sides can use auto-aim.', '这局双方都不能用自瞄。': 'Neither side can use auto-aim.', '你已准备，等对方准备好就开打。': 'You are ready. Waiting for your opponent.',
  '这台电脑有多个网络地址，对方打不开时换这个：{0}': 'This computer has several network addresses. If the link does not open for them, try: {0}', '本房间自瞄：{0}': 'Auto-aim in this room: {0}', '本房间不允许自瞄': 'Auto-aim is not allowed in this room',
  '取消准备': 'Not ready', '坐下来打': 'Take a seat', '座位已满，正在观战': 'Both seats are taken. You are spectating', '座位已满，进入观战': 'Both seats are taken. Spectating', '离开房间': 'Leave room',
  '这个座位在别处重新连接了': 'This seat was reconnected from somewhere else', '连接中断，正在重连。比赛中按异常离线每秒扣 5% 血量': 'Connection lost, reconnecting. In a match you lose 5% HP per second while offline', '与服务器的连接已断开': 'Disconnected from the server',
  '连不上联机服务。用 npm start 启动游戏后再试': "Can't reach the game server. If you host it yourself, start it with npm start", '已重新连接': 'Reconnected',
  '快捷短语': 'Quick chat', '按数字键发消息': 'Press a number to chat', 'GLHF': 'GLHF', '你好': 'Hi', '我准备好了': "I'm ready", '等我一下': 'One moment', 'GG': 'GG', '打得漂亮': 'Well played', '谢谢': 'Thanks', '再来一场？': 'Rematch?', '我先走了': 'Gotta go',

  // 排行榜
  '榜单': 'Board', '正在读取…': 'Loading…', '读取不到排行榜，可能是服务器没有启用，或者网络断了。': "Can't load the leaderboard. It may be disabled on this server, or you may be offline.", '重新读取': 'Try again',
  '开发者': 'Developer', '你的编号：': 'Your ID: ', '复制': 'Copy',
  '自接自瞄': 'Own auto-aim', '这位玩家用的是自己接入的自瞄算法，不是游戏自带的': 'This player uses an auto-aim algorithm they plugged in themselves, not the built-in one', '标“自接自瞄”的玩家，最近一局用的是自己接入的自瞄算法，不是游戏自带的。': '“Own auto-aim” means the player used an algorithm they plugged in themselves in their latest match, not the built-in one.',
  '你现在 {0} 分，再打 {1} 局在线匹配就能上榜。': 'Your rating is {0}. Play {1} more quick {1|match|matches} to get listed.', '你现在 {0} 分，暂时没有显示在榜上。': 'Your rating is {0}. You are not listed at the moment.', '你还没有计分的对局，打满 {0} 局在线匹配就能上榜。': 'You have no rated matches yet. Play {0} quick matches to get listed.',
  '等级分': 'Rating', '局数': 'Played', '胜率': 'Wins', '还没有人上榜': 'Nobody is listed yet',
  '只算自瞄选“{0}”的在线匹配，中途退出算输。{1} 天没打会先从榜上隐藏。成绩跟着这个浏览器走，清除网站数据后要从头开始。': 'Only quick matches with auto-aim set to “{0}” count. Leaving early is a loss. You are hidden after {1} days without a match. Your record belongs to this browser, so clearing site data starts you over.',
  '“{0}”榜等级分 {1}（{2}）{3}': '“{0}” rating {1} ({2}){3}', '，再打 {0} 局就能上榜': ', {0} more {0|match|matches} to get listed',

  '请使用文明礼貌的昵称进行游戏。如使用违规词汇，将被警告并清空你的排行榜成绩！': 'Please play under a respectful name. Offensive names get a warning, and your leaderboard record is wiped!',
  '你的昵称“{0}”违规，已警告并清空你的排行榜成绩。换一个文明的昵称才能继续匹配。': 'Your name “{0}” breaks the rules. You have been warned and your leaderboard record was wiped. Pick a respectful name to keep matching.',

  // 整备
  '摩擦轮弹速': 'Muzzle speed', '打 100 发几乎不会超速。': 'Almost never over the limit in 100 shots.', '打 100 发，有 {0}% 的概率至少一发超过 25 m/s，发射机构会锁 15 秒。': 'In 100 shots there is a {0}% chance that at least one exceeds 25 m/s, which locks the launcher for 15 s.',
  '热量闭环': 'Heat control', '热量快到 80 时自动停火。关掉可以多打一发，代价是锁到热量归零': 'Stops firing just below 80 heat. Off gives you one extra shot, then locks until heat is zero', '功率闭环': 'Power control', '限制底盘在 120 W 内。关掉起步更猛，缓冲能量耗尽会断电 5 秒': 'Keeps the chassis within 120 W. Off accelerates harder, but an empty buffer cuts power for 5 s', '自瞄火控': 'Fire control', '自瞄时按住左键，只在能打中的瞬间击发': 'With auto-aim and left click held, fires only when the shot will land',

  // 设置
  '画质': 'Quality', '低': 'Low', '高': 'High', '极致': 'Ultra', '动态分辨率': 'Dynamic resolution', '掉帧时自动降低渲染分辨率': 'Lowers the render resolution when frames drop', '视野': 'FOV', '灵敏度': 'Sensitivity', '音量': 'Volume',
  '和 CS2 用同一套算法，直接填你在 CS2 里的数值。800 DPI 时转一圈要移动 {0} 厘米。{1}': 'Same formula as CS2, so just enter your CS2 value. At 800 DPI a full turn takes {0} cm. {1}', '这个浏览器不提供原始鼠标输入，手感会带上系统的鼠标加速。': 'This browser has no raw mouse input, so system mouse acceleration applies.',
  '完整自检': 'Full self-check', '按真实流程自检 15 秒，关掉只要 5 秒': '15 s before each round, as in real matches. Off takes 5 s', '裁判语音': 'Referee voice', '图传画面效果': 'Video link effects', '镜头畸变、噪点和受击干扰': 'Lens distortion, noise and interference when hit',

  // 更新日志和致谢
  '你离开的 {0} 天里更新了': 'New in the {0} {0|day|days} you were away', '上次来之后更新了': 'New since your last visit', ' 等 {0} 项': ' and more ({0} in total)', '知道了': 'Got it', '新': 'New',
  '源代码': 'Source code', '本游戏按 ': 'This game is open source under ', ' 许可证开源，': '. ', '在 GitHub 上查看源码': 'View the source on GitHub', '机器人模型': 'Robot model', '外形来自广东工业大学 DynamicX 战队的开源项目 ': 'The body comes from ', '，作者 Qiayuan Liao，BSD 3-Clause 许可证。装甲板、枪管、灯条和全部材质是本游戏另做的。': ', an open-source project by team DynamicX of Guangdong University of Technology. Author: Qiayuan Liao. BSD 3-Clause license. The armor plates, barrel, light bars and all materials were made for this game.',
  '画面': 'Rendering', '字体': 'Fonts', '站酷庆科黄油体、League Gothic、Barlow Semi Condensed': 'ZCOOL QingKe HuangYou, League Gothic, Barlow Semi Condensed', '数值来自 RoboMaster 高校联盟赛比赛规则手册。': 'Numbers come from the RoboMaster University League rules manual.',
  '这是玩家自制的非官方游戏，和大疆、RoboMaster 组委会无关。以上作者和团队没有参与本游戏，也没有为它背书。': 'This is an unofficial fan-made game, not affiliated with DJI or the RoboMaster organizing committee. The authors and teams above did not take part in it and do not endorse it.', '查看第三方许可证全文': 'Third-party licenses',

  // 比赛画面
  '功率': 'Power', '缓冲': 'Buffer', '跟随': 'Follow', '允许发弹量': 'Projectiles left', '自检': 'Check', '结束': 'Over', '第 {0} 局，{1}': 'Round {0}, {1}', '上一发 {0} m/s': 'Last shot {0} m/s', '弹速上限 {0} m/s': 'Limit {0} m/s',
  '底盘断电 {0} 秒': 'Chassis power cut, {0} s', '弹速严重超限，本局锁定发射机构': 'Far over the speed limit. Launcher locked for this round', '弹速超限，发射机构锁定 {0} 秒': 'Over the speed limit. Launcher locked, {0} s', '热量严重超限，本局锁定发射机构': 'Severe overheat. Launcher locked for this round', '热量超限，归零后解锁': 'Overheated. Unlocks at zero heat', '允许发弹量已用完': 'Out of projectiles',
  '装甲受撞击，扣 2 血': 'Armor rammed, -2 HP', '底盘断电': 'Chassis power cut', '热量超限': 'Overheated', '弹速超限': 'Over speed limit', '{0}底盘断电 5 秒': '{0}: chassis power cut for 5 s', '{0}弹速超限，发射机构锁定': '{0}: over the speed limit, launcher locked', '{0}热量超限，发射机构锁定': '{0}: overheated, launcher locked',
  '{0}主动冲撞，口头警告': '{0}: ramming, verbal warning', '{0}冲撞犯规，黄牌': '{0}: ramming foul, yellow card', '{0}累计 3 张黄牌，红牌罚下': '{0}: three yellow cards, sent off', '黄牌\n操作界面遮挡 {0} 秒': 'Yellow card\nView blocked for {0} s',
  '角度太斜，打中装甲板也不计伤': 'Angle too steep: hits on this plate do no damage', '太近了，枪口压不到装甲板': 'Too close: the barrel cannot reach the armor',
  '裁判系统自检': 'Referee system check', '{0} 对 {1}': '{0} vs {1}', '比赛开始': 'Fight', '开始': 'Fight', '{0}胜': '{0} wins', '{0}获胜': '{0} wins', '平局': 'Draw', '本局平局': 'Draw', '还剩一分钟': 'One minute left', '还剩三十秒': 'Thirty seconds left', '还剩十秒': 'Ten seconds left',
  '这局不能用自瞄': 'Auto-aim is off in this match', '识别中': 'Detecting', '没看到装甲板': 'No armor in sight', '{0}，火控停火': '{0}, holding fire', '图传画面断开': 'Video link lost', '本局不再解锁': 'Locked for the rest of the round', '热量 {0}，约 {1} 秒后恢复': 'Heat {0}, back in about {1} s',
  '自检中': 'CHECK', '准备中': 'READY', '本局结束': 'OVER', '{0} 赛季 步兵对抗赛': 'Infantry 1v1, {0} season', '单局决胜': 'Single round', '第 {0} 局  {1}': 'Round {0}  {1}',
  '已暂停': 'Paused', '退出比赛，按异常离线处理': 'Leave match (counts as going offline)', '退出到主菜单': 'Quit to main menu', '退出比赛': 'Leave match', '第 {0} 局': 'Round {0}', '大比分 {0} : {1}。可以调整弹速和闭环再上场。': 'Score {0} : {1}. You can adjust your setup before the next round.', '等待对方准备': 'Waiting for opponent', '{0}掉线了，回来后才能开始下一局': '{0} disconnected. The next round starts once they are back',

  // 结算
  '胜利': 'Victory', '落败': 'Defeat', '蓝方胜': 'Blue wins', '红方胜': 'Red wins', '第 {0} 局剩余血量': 'HP left, round {0}', '剩余血量': 'HP left', '造成伤害': 'Damage dealt', '命中回血': 'Healed by hits', '发弹 / 命中': 'Shots / hits', '命中率': 'Accuracy',
  '{0}已经离开。': '{0} has left.', '换个对手': 'New opponent', '回房间等人': 'Back to room', '等{0}同意，同意后马上开打。': 'Waiting for {0} to accept. The match starts right away.', '{0}想再来一场。': '{0} wants a rematch.', '同意，再来一场': 'Accept rematch', '再来一场': 'Rematch', '回主菜单': 'Main menu',
  '双方同时被击毁': 'Both robots were destroyed at the same time', '击毁对方机器人': 'One robot was destroyed', '时间耗尽，剩余血量更高': 'Time ran out, decided by HP left', '血量相同，首次被扣血更晚': 'Equal HP, decided by who was hit later', '均为满血，总发弹量更高': 'Both at full HP, decided by shots fired', '均为满血且发弹量相同，首次发弹更早': 'Both at full HP with equal shots, decided by who fired first', '无法判定胜负，平局': 'No tiebreaker applies, draw', '对方累计 3 张黄牌被罚下': 'One side was sent off with three yellow cards',
  '大比分 {0} : {1}': 'Score {0} : {1}', '大比分 {0} : {1}，平局': 'Score {0} : {1}, draw', '比分相同，局均净胜剩余血量 {0}': 'Tied score, {0} more HP left per round on average',

  // 服务器消息
  '有一方是旧版页面，这局不计分': 'One side has an outdated page, so this match is not rated', '两边是同一个浏览器，这局不计分': 'Both sides are the same browser, so this match is not rated', '两边在同一个网络，而且有一方一枪没开，这局不计分': 'Both sides share a network and one never fired, so this match is not rated', '服务器记录出错，这局没有计分': 'The server failed to save the result, so this match is not rated',
  '服务器正在更新，过几分钟再来匹配': 'The server is updating. Queue again in a few minutes', '服务器正在更新，过几分钟再开房间': 'The server is updating. Create a room in a few minutes', '服务器正在更新，过几分钟再来': 'The server is updating. Come back in a few minutes', '房间已解散': 'The room was closed', '没有及时准备，已退出匹配': 'You did not ready up in time and left the queue', '客户端版本不一致，请刷新页面': 'Your page is out of date. Refresh it',
  '你的网络里匹配的人太多了，过一会儿再试': 'Too many players are queueing from your network. Try again later', '服务器房间已满，过一会儿再试': 'The server is full. Try again later', '你的网络开的房间太多了，先用完已有的': 'Your network has too many open rooms. Use the existing ones first', '建房太频繁，过一会儿再试': 'You are creating rooms too fast. Try again later', '尝试次数太多，过一会儿再试': 'Too many attempts. Try again later',
  '你的昵称违规，已警告并清空你的排行榜成绩。换一个文明的昵称再来匹配': 'Your name breaks the rules. You have been warned and your leaderboard record was wiped. Pick a respectful name and queue again', '这个昵称违规，换一个文明的昵称再来匹配': 'This name breaks the rules. Pick a respectful name and queue again',
  '没有找到这个房间，检查房间码': 'Room not found. Check the code', '观战人数已满': 'No more spectators can join', '对方离开了，继续找对手': 'Your opponent left. Looking for a new one', '对方没有准备，继续找对手': 'Your opponent did not ready up. Looking for a new one', '房间闲置太久，已解散': 'The room was idle for too long and was closed', '这个房间出了故障，请重新开一个': 'This room ran into an error. Create a new one',

  // 自瞄参数
  '自瞄参数': 'Auto-aim settings', '调自瞄参数': 'Tune auto-aim', '延迟 {0}，误差 {1} mm，视野 {2}°，丢失超时 {3}': 'delay {0}, error {1} mm, FOV {2}°, lost timeout {3}', '不开火': 'No shots', '识别延迟': 'Delay', '从相机曝光到算出结果的时间。越大，对手变向时越容易打空': 'From camera exposure to a finished result. The larger it is, the easier it misses when the target changes direction', '识别误差': 'Error', '位置误差，朝向误差按每毫米 0.06° 一起变': 'Position error. Heading error grows with it, 0.06° per mm',
  '相机视野': 'Camera FOV', '对手在这个水平范围内才能识别到': 'Targets are only detected within this horizontal range', '丢失超时': 'Lost timeout', '对手躲进掩体后，还按预测跟踪多久': 'How long to keep tracking by prediction after the target hides', '3 米外的命中率，按当前参数仿真': 'Simulated accuracy at 3 m with these settings', '恢复默认': 'Reset to default', '急停变向': 'Dodging',

  // 自己写的自瞄
  '用自己写的自瞄': 'Use your own auto-aim', '自己写的自瞄：{0}': 'Your own auto-aim: {0}', '自己写的自瞄': 'Your own auto-aim', '网页脚本': 'Page script', '本地程序': 'Local program', '，全自动': ', full auto', '来源': 'Source', '自带': 'Built-in', '全自动': 'Full auto', '不用按右键，走位和小陀螺也可以交给程序': 'No right click needed. The program can also drive and spin',
  '正在连接。浏览器问能不能访问本机时，选允许。': 'Connecting. If the browser asks for access to this device, allow it.', '正在启动…': 'Starting…', '已连上本地程序，可以去打了。': 'Connected to your program. Ready to play.', '脚本能运行，可以去打了。': 'The script runs. Ready to play.', '还没有运行。': 'Not running yet.', '自瞄脚本': 'Auto-aim script',
  '浏览器不让保存，关掉页面后代码会丢，记得保存到文件。': 'The browser blocked saving. Your code is lost when you close the page, so save it to a file.', '文件超过 1 MB，没有载入。': 'The file is larger than 1 MB and was not loaded.', '恢复示例': 'Restore example', '再点一次，丢掉现在的代码': 'Click again to discard your code', '保存到文件': 'Save to file', '运行': 'Run', '从文件载入': 'Load from file',
  '本地程序地址': 'Local program address', '地址要以 ws:// 开头，比如 ws://127.0.0.1:9600。': 'The address must start with ws://, such as ws://127.0.0.1:9600.', '下载 Python 示例': 'Download the Python example', '连接': 'Connect', '先在你的电脑上启动程序，再点连接。请用 Chrome 或 Edge，Safari 连不了本机程序。': 'Start the program on your computer first, then connect. Use Chrome or Edge. Safari cannot reach local programs.',
  '现在用的是游戏自带的自瞄。': 'You are using the built-in auto-aim.', '接口说明': 'API docs', '代码只在你的电脑上运行，不会上传。程序拿到的识别结果和自带自瞄一样，也有误差和延迟。用了自己的程序，排行榜上会标“自接自瞄”。': 'Code only runs on your computer and is never uploaded. Your program gets the same detections as the built-in auto-aim, with the same error and delay. If you use your own program, the leaderboard shows “Own auto-aim” next to your name.',
  '脚本启动 3 秒没有反应，已经停掉，检查有没有死循环': 'The script did not respond within 3 s and was stopped. Check for an endless loop', '脚本 1.5 秒没有返回，已经停掉，检查有没有死循环': 'The script did not return within 1.5 s and was stopped. Check for an endless loop', '自瞄程序出错：{0}': 'Auto-aim program error: {0}', '没连上本地自瞄程序，正在重试': 'Local auto-aim program not connected, retrying', '自瞄脚本启动中': 'Auto-aim script starting', '自瞄程序没有回应': 'No response from the auto-aim program', '自瞄程序没有给出目标': 'The auto-aim program has no target',
  '这个网址不是 https，浏览器不让它连你电脑上的程序': 'This page is not on https, so the browser will not let it reach programs on your computer', '浏览器拒绝了访问本机。点地址栏左边的图标，在网站权限里改成允许，再点连接': 'The browser denied access to this device. Click the icon left of the address bar, allow it in the site permissions, then connect again', '浏览器不允许连这个地址': 'The browser does not allow this address',
  '要用文本消息发回 JSON，收到的是二进制': 'Send JSON as a text message. A binary one was received', '发回来的不是 JSON': 'The reply is not JSON', '和本地程序的连接断了，正在重连': 'Lost the connection to your program, reconnecting', '连不上 {0}，正在重试。先确认程序已经启动': "Can't reach {0}, retrying. Make sure the program is running", '第 # 行，': 'Line #: ', '没有找到 aim 函数': 'No aim function found', 'aim 要返回普通对象': 'aim must return a plain object', '脚本启动失败': 'The script failed to start', '浏览器不支持运行脚本：': 'This browser cannot run scripts: ',
};
