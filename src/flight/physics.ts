/**
 * Point-mass golf ball flight: drag, lift from spin, gravity, wind and air density.
 * Pure functions, metres and seconds throughout. x runs at the target, y to the right, z up.
 */
export const MASS = 0.04593;
export const RADIUS = 0.02135;
export const GRAVITY = 9.81;
export const STANDARD_DENSITY = 1.225;
export const MPH = 0.44704;
const AREA = Math.PI * RADIUS * RADIUS;
const RPM = (2 * Math.PI) / 60;
const DEG = Math.PI / 180;
const STEP = 0.01;
const MAX_TIME = 20;

export interface Launch {
  ballSpeedMph: number;
  launchDeg: number;
  spinRpm: number;
  /** Tilt of the spin axis. Positive curves right (a fade for a right-hander), negative curves left. */
  axisDeg?: number;
  /** Start direction, clockwise from the target line. */
  startDeg?: number;
}

export interface Air {
  /** kg/m³. */
  density: number;
  /** Speed of the air towards the target, m/s. A headwind is negative. */
  windAlong: number;
  /** Speed of the air to the right, m/s. */
  windAcross: number;
  /** Off: same wind at every height. On: wind is as measured at 10 m, weaker below and stronger above. */
  windGrowsWithHeight?: boolean;
}

export const STILL_AIR: Air = { density: STANDARD_DENSITY, windAlong: 0, windAcross: 0 };

/** Height of the ground, relative to the ball, at x metres along and y metres right. */
export type Ground = (x: number, y: number) => number;

export interface Landing {
  /** Distance along the target line where the ball meets the ground. */
  carry: number;
  /** Sideways finish, positive right. */
  side: number;
  /** Height of the ground there, relative to the ball. */
  height: number;
  /** Angle of descent below horizontal. */
  landingDeg: number;
  speed: number;
  time: number;
  /** True when it ran into rising ground while still climbing. */
  hitWhileRising: boolean;
}

export interface Flight {
  /** Null when the ball never comes down onto the ground asked about. */
  landing: Landing | null;
  apex: number;
  apexAt: number;
  /** x, y, z triples, one every `pathStep` of flight. Empty unless asked for. */
  path: number[];
}

export interface SimOptions {
  /** A level target this far above (+) or below (−) the ball. Use this or `ground`, not both. */
  targetHeight?: number;
  /** How far off that level target is. Lets the wind be judged by height above a straight slope to it. */
  targetDistance?: number;
  /** Real terrain. The ball stops where it first meets it, going up or coming down. */
  ground?: Ground;
  /** Seconds between saved path points. */
  pathStep?: number;
  /** Seconds between the steps of the working. Twice the usual is within a few centimetres of it, for half the work. */
  step?: number;
}

/** Dry air is close enough: full humidity changes density by well under 1%. */
export function airDensity(temperatureC: number, pressureHpa: number): number {
  return (pressureHpa * 100) / (287.05 * (temperatureC + 273.15));
}

/** Standard-atmosphere pressure at an altitude, for when no measured pressure is available. */
export function pressureAt(altitudeM: number): number {
  return 1013.25 * Math.pow(1 - 2.25577e-5 * altitudeM, 5.25588);
}

const ROUGHNESS = 0.03; // short grass, metres
const WIND_REF = Math.log(10 / ROUGHNESS);
const windFactor = (height: number): number => Math.max(0, Math.log(Math.max(height, ROUGHNESS) / ROUGHNESS) / WIND_REF);

export function simulate(launch: Launch, air: Air = STILL_AIR, options: SimOptions = {}): Flight {
  const { targetHeight = 0, targetDistance = 0, ground, pathStep = 0, step = STEP } = options;
  const rise = targetDistance > 0 ? targetHeight / targetDistance : 0;
  const groundAt = ground ?? ((x: number): number => rise * Math.max(0, Math.min(targetDistance, x)));
  const v0 = launch.ballSpeedMph * MPH;
  const la = launch.launchDeg * DEG;
  const st = (launch.startDeg ?? 0) * DEG;
  const spin0 = launch.spinRpm * RPM;
  const tilt = (launch.axisDeg ?? 0) * DEG;
  // Backspin axis lies across the line of travel. Tilting it leans the lift sideways. With y to the
  // right the axes are left-handed, which is why a right-curving tilt is positive in z here.
  const axX = Math.sin(st) * Math.cos(tilt);
  const axY = -Math.cos(st) * Math.cos(tilt);
  const axZ = Math.sin(tilt);
  const k0 = (0.5 * air.density * AREA) / MASS;

  let x = 0;
  let y = 0;
  let z = 0;
  let vx = v0 * Math.cos(la) * Math.cos(st);
  let vy = v0 * Math.cos(la) * Math.sin(st);
  let vz = v0 * Math.sin(la);
  let ax = 0;
  let ay = 0;
  let az = 0;
  let apex = 0;
  let apexAt = 0;
  const path: number[] = pathStep > 0 ? [0, 0, 0] : [];
  let nextPoint = pathStep;

  const accelerate = (ux0: number, uy0: number, uz: number, px: number, py: number, pz: number, t: number): void => {
    const w = air.windGrowsWithHeight ? windFactor(pz - groundAt(px, py)) : 1;
    const ux = ux0 - air.windAlong * w;
    const uy = uy0 - air.windAcross * w;
    const speed = Math.sqrt(ux * ux + uy * uy + uz * uz);
    if (speed < 1e-9) {
      ax = 0;
      ay = 0;
      az = -GRAVITY;
      return;
    }
    const s = Math.min((RADIUS * spin0 * Math.exp(-t / 60)) / speed, 0.6);
    const cd = 0.225 + 0.292 * s;
    const cl = (0.443 * s) / (0.153 + s);
    let lx = axY * uz - axZ * uy;
    let ly = axZ * ux - axX * uz;
    let lz = axX * uy - axY * ux;
    const ln = Math.sqrt(lx * lx + ly * ly + lz * lz) || 1;
    lx /= ln;
    ly /= ln;
    lz /= ln;
    const k = k0 * speed;
    ax = k * (cl * speed * lx - cd * ux);
    ay = k * (cl * speed * ly - cd * uy);
    az = k * (cl * speed * lz - cd * uz) - GRAVITY;
  };

  const h = step / 2;
  for (let t = 0; t < MAX_TIME; t += step) {
    accelerate(vx, vy, vz, x, y, z, t);
    const mx = vx + ax * h;
    const my = vy + ay * h;
    const mz = vz + az * h;
    accelerate(mx, my, mz, x + vx * h, y + vy * h, z + vz * h, t + h);
    const nx = x + mx * step;
    const ny = y + my * step;
    const nz = z + mz * step;
    const wx = vx + ax * step;
    const wy = vy + ay * step;
    const wz = vz + az * step;

    // The ball starts on the ground, even where rounding in the terrain puts it a touch below.
    const start = z - (ground ? ground(x, y) : targetHeight);
    const before = ground && t === 0 ? Math.max(0, start) : start;
    const after = nz - (ground ? ground(nx, ny) : targetHeight);
    // A level target only counts on the way down. Real ground stops the ball either way.
    const lands = ground ? after < 0 && before >= 0 : after < 0 && before >= 0 && wz < 0;
    if (lands) {
      const f = before / (before - after);
      const cx = x + f * (nx - x);
      const cy = y + f * (ny - y);
      const cz = z + f * (nz - z);
      const ex = vx + f * (wx - vx);
      const ey = vy + f * (wy - vy);
      const ez = vz + f * (wz - vz);
      if (pathStep > 0) path.push(cx, cy, cz);
      return {
        landing: {
          carry: cx,
          side: cy,
          height: cz,
          landingDeg: Math.atan2(-ez, Math.hypot(ex, ey)) / DEG,
          speed: Math.hypot(ex, ey, ez),
          time: t + f * step,
          hitWhileRising: ez > 0,
        },
        apex: Math.max(apex, cz),
        apexAt,
        path,
      };
    }
    x = nx;
    y = ny;
    z = nz;
    vx = wx;
    vy = wy;
    vz = wz;
    if (z > apex) {
      apex = z;
      apexAt = x;
    }
    if (pathStep > 0 && t + step >= nextPoint - 1e-9) {
      path.push(x, y, z);
      nextPoint += pathStep;
    }
    // Falling and already below a level target it never rose to: it cannot get there.
    if (!ground && vz < 0 && z < targetHeight && apex < targetHeight) break;
    // Fell off the edge of the known ground.
    if (z < -500 || Number.isNaN(after)) break;
  }
  return { landing: null, apex, apexAt, path };
}
