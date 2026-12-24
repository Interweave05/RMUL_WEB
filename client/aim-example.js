// 每一帧调用一次 aim(s)，返回云台要转到的角度和要不要开火。
// 这份示例：滤波估计速度和转速，算提前量和抬枪，挑正对自己的那块装甲板打。
// 角度用弧度，长度用米。改完点“运行”，去训练里试。
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const { robot: R, physics: W, muzzle } = info;
let tr = null;                  // 跟踪状态：位置、速度、朝向、转速

function track(f) {             // α-β 滤波，f 是一帧识别结果
  const dt = tr ? f.t - tr.t : 0;
  if (!tr || dt > 0.3 || Math.hypot(f.x - tr.x, f.y - tr.y) > 0.8) {
    tr = { t: f.t, x: f.x, y: f.y, vx: 0, vy: 0, yaw: f.yaw, w: 0, n: 1 };
    return;
  }
  if (dt <= 0) return;
  const x = tr.x + tr.vx * dt, y = tr.y + tr.vy * dt, yaw = tr.yaw + tr.w * dt;
  const ex = f.x - x, ey = f.y - y, ea = wrap(f.yaw - yaw);
  const a = Math.max(0.45, 1 / (tr.n + 1)), b = tr.n < 6 ? 0.5 : 0.12;
  tr = { t: f.t, n: tr.n + 1, x: x + a * ex, y: y + a * ey, vx: tr.vx + (b * ex) / dt, vy: tr.vy + (b * ey) / dt,
    yaw: yaw + a * ea, w: tr.w + (b * ea) / dt };
}

function aim(s) {
  for (const f of s.frames) track(f);
  if (!tr || tr.n < 5 || s.t - tr.t > 0.3) return null;   // 没有目标
  const me = s.me;
  let time = Math.hypot(tr.x - me.x, tr.y - me.y) / muzzle, yaw = 0, pitch = 0, face = 0, dist = 1, hit = 0;
  for (let i = 0; i < 4; i++) {                            // 飞行时间和落点互相影响，迭代几次
    const T = s.t - tr.t + s.delay + time;                 // 识别延迟 + 指令延迟 + 飞行时间
    const cx = tr.x + tr.vx * T, cy = tr.y + tr.vy * T, body = tr.yaw + tr.w * T;
    const back = Math.atan2(me.y - cy, me.x - cx);
    const plate = body + Math.round(wrap(back - body) / (Math.PI / 2)) * (Math.PI / 2);  // 最正对我的那块
    const px = cx + R.armorR * Math.cos(plate) - me.vx * time;
    const py = cy + R.armorR * Math.sin(plate) - me.vy * time;
    dist = Math.hypot(px - me.x, py - me.y);
    const h = R.armorZ - R.pivotZ, L = Math.hypot(dist, h), path = L - R.muzzle[0];
    time = (Math.exp(W.drag * path) - 1) / (W.drag * muzzle);                             // 有空气阻力的飞行时间
    const drop = 0.5 * W.gravity * time * time;
    yaw = Math.atan2(py - me.y, px - me.x);
    pitch = Math.atan2(h + drop, dist) - Math.asin(R.muzzle[2] / L);                      // 枪管比转轴高一点
    face = Math.cos(wrap(plate - yaw - Math.PI));
    // 打到板面时的法向速度，太斜就不计伤
    hit = muzzle * Math.exp(-W.drag * path) * (Math.cos(pitch) * face * Math.cos(R.armorTilt) - Math.sin(pitch) * Math.sin(R.armorTilt));
  }
  const okYaw = Math.abs(wrap(yaw - me.gimbalYaw)) < (R.armorW * 0.4 * face) / dist;
  const okPitch = Math.abs(pitch - me.gimbalPitch) < (R.armorH * 0.4) / dist;
  return { yaw, pitch, fire: hit > info.rules.minHitSpeed + 0.6 && okYaw && okPitch };
}
