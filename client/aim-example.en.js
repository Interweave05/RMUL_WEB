// aim(s) is called once per frame. It returns the gimbal angles to turn to and whether to fire.
// This example filters position to estimate speed and spin, adds lead and drop, and aims at the plate facing you.
// Angles are in radians, lengths in meters. After editing, click Run and try it in Training.
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const { robot: R, physics: W, muzzle } = info;
let tr = null;                  // track state: position, velocity, heading, spin

function track(f) {             // alpha-beta filter, f is one detection frame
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
  if (!tr || tr.n < 5 || s.t - tr.t > 0.3) return null;   // no target
  const me = s.me;
  let time = Math.hypot(tr.x - me.x, tr.y - me.y) / muzzle, yaw = 0, pitch = 0, face = 0, dist = 1, hit = 0;
  for (let i = 0; i < 4; i++) {                            // flight time and impact point depend on each other, so iterate
    const T = s.t - tr.t + s.delay + time;                 // detection delay + command delay + flight time
    const cx = tr.x + tr.vx * T, cy = tr.y + tr.vy * T, body = tr.yaw + tr.w * T;
    const back = Math.atan2(me.y - cy, me.x - cx);
    const plate = body + Math.round(wrap(back - body) / (Math.PI / 2)) * (Math.PI / 2);  // the plate facing me most
    const px = cx + R.armorR * Math.cos(plate) - me.vx * time;
    const py = cy + R.armorR * Math.sin(plate) - me.vy * time;
    dist = Math.hypot(px - me.x, py - me.y);
    const h = R.armorZ - R.pivotZ, L = Math.hypot(dist, h), path = L - R.muzzle[0];
    time = (Math.exp(W.drag * path) - 1) / (W.drag * muzzle);                             // flight time with air drag
    const drop = 0.5 * W.gravity * time * time;
    yaw = Math.atan2(py - me.y, px - me.x);
    pitch = Math.atan2(h + drop, dist) - Math.asin(R.muzzle[2] / L);                      // the barrel sits slightly above the pivot
    face = Math.cos(wrap(plate - yaw - Math.PI));
    // speed perpendicular to the plate on impact; too steep an angle does no damage
    hit = muzzle * Math.exp(-W.drag * path) * (Math.cos(pitch) * face * Math.cos(R.armorTilt) - Math.sin(pitch) * Math.sin(R.armorTilt));
  }
  const okYaw = Math.abs(wrap(yaw - me.gimbalYaw)) < (R.armorW * 0.4 * face) / dist;
  const okPitch = Math.abs(pitch - me.gimbalPitch) < (R.armorH * 0.4) / dist;
  return { yaw, pitch, fire: hit > info.rules.minHitSpeed + 0.6 && okYaw && okPitch };
}
