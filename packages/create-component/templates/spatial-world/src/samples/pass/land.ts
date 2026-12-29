/** 翻山那条路和两边的山。一个单位一米，灯在原点，路往 -z 去，尽头是垭口 */
import type {OneLight} from '../../stage/lights';
import {ease, mix, type V3} from '../../stage/maths';
import {ridges, valley} from '../../stage/mountains';

const lot = (n: number) => { const s = Math.sin(n * 12.9898 + 4.1) * 43758.5453; return s - Math.floor(s); };
/** 一条忽左忽右的线，-1 到 1，不重样 */
const wander = (x: number) => { const i = Math.floor(x), u = x - i; return mix(lot(i), lot(i + 1), u * u * u * (u * (u * 6 - 15) + 10)) * 2 - 1; };
export const PASS = -15500;
/** 谷底的中线 */
const middle = (z: number) => 900 * Math.sin(z / 5200 + 0.35) - 900 * Math.sin(0.35) + 260 * Math.sin(z / 1900) * ease(400, 3000, Math.abs(z));
/** 路在谷底里绕来绕去，弯有大有小；灯跟前是直的，往镜头这边偏右，人才不会挡住灯 */
const winding = (z: number) => 520 * wander(z / 1150 + 3.3) + 210 * wander(z / 430 + 9) + 60 * wander(z / 150);
export const roadAt = (z: number) => middle(z) - 1.6 + 13 * ease(2, 34, z) + winding(z) * ease(30, 1600, Math.abs(z)) * mix(1, 0.6, ease(-6000, PASS, z));
/** 路本身多高：一路缓缓上坡，最后陡起来 */
const climb = (z: number) => 420 * ease(0, PASS, z) + 1250 * ease(-9500, PASS, z);
export const height = (x: number, z: number) => {
  const away = Math.abs(x - middle(z)), wide = mix(1150, 420, ease(-4000, PASS, z)), wild = ridges(x / 7200 + 2.3, z / 7200 + 0.6, 10);
  const spur = ridges(x / 3600 + 8.1, z / 3600 + 3.7, 3), rise = valley(away + 2600 * (spur - 0.55) * ease(wide * 0.5, wide * 2, away), wide * 0.7, 5200), near = Math.hypot(x, z);
  const floor = climb(z) + 46 * (ridges(x / 1300, z / 1300, 5) - 0.4) * ease(60, 700, near) - 0.8 * (1 - ease(30, 130, near));   // 灯跟前压低一点，让给那片草
  return floor + rise * (100 + 3600 * wild ** 1.2) + ease(PASS + 2500, PASS - 2500, z) * ease(100, 2600, away) * 900;
};

/** 每一盏在哪：大多数沿着路，一拨一拨的，挤的地方挤、散的地方散；有的歇在路边；还有几条小路从两边山沟里汇进来。first 是跟前那盏灯 */
export const lightSpot = (groundAt: (x: number, z: number) => number, first: V3) => (i: number, random: () => number): OneLight => {
  if (!i) return {at: first, bright: 1, wait: 40};
  const bell = () => (random() + random() + random() - 1.5) * 1.15, kind = random();
  let z: number, x: number;
  if (kind < 0.13) {        // 歇脚的
    const camp = Math.floor(random() * 23), wide = 30 + 150 * lot(camp + 40) ** 2, at = 700 - 640 * camp - 400 * lot(camp);
    z = at + bell() * wide * 1.6; x = roadAt(at) + wander(camp * 7.7) * 520 + bell() * wide * 1.6;
  } else if (kind < 0.21) {  // 山沟里汇进来的
    const way = Math.floor(random() * 3), along = random() ** 1.5, from = [-2100, -5300, -7900][way]!, side = [1, -1, 1][way]!;
    z = from - [500, -300, 900][way]! * along + 330 * wander(along * 5 + way * 9) + 90 * wander(along * 19 + way); x = roadAt(from) + side * along * [1500, 1900, 1200][way]! + 70 * wander(along * 13) + bell() * (6 + 30 * along);
  } else {
    do z = 5200 - 20700 * random() ** 0.92; while (random() > 0.2 + 0.8 * ease(-0.7, 0.6, wander(z / 210 + 50) + 0.5 * wander(z / 47)));
    const wide = 3 + 24 * ease(-0.1, 1, wander(z / 330 + 20)) ** 1.5; x = roadAt(z) + bell() * (kind < 0.9 ? wide : wide * 4 + 30);
  }
  if (Math.hypot(x, z) < 19) { z -= 38; x = roadAt(z) + bell() * 3; }
  const walks = kind >= 0.21;
  return {at: [x, groundAt(x, z) + 1.15, z], bright: random() ** 2.6, wait: Math.hypot(x, z), going: walks ? [(roadAt(z - 1) - roadAt(z)) * 1.1, 0, -1.1] : undefined};
};
