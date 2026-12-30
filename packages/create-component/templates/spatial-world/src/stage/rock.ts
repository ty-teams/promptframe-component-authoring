/**
 * 石头的形状。片子里常拿 three 的二十面体、十二面体当石头，就几块大三角面，镜头一近像折纸。
 * createSolids 见到粗糙、没挑材质的多面体，会用 rockFrom 照它的每个面磨出一块真的：大面还在，棱角磨圆，另外崩掉几片，面上有高低。要保留折纸的样子写 detail: 0。
 */
import type * as THREE from 'three';
import {seededRandom, type V3} from './maths';

/** 空间里连着的起伏，大约在 -1 到 1 之间 */
function lumps(random: () => number) {
  const side = 64, many = side * 3, ways = Array.from({length: many}, () => { const z = random() * 2 - 1, a = random() * 6.2832, r = Math.sqrt(1 - z * z); return [r * Math.cos(a), r * Math.sin(a), z] as const; }), order = Array.from({length: 256}, () => Math.floor(random() * many)), smooth = (v: number) => v * v * v * (v * (v * 6 - 15) + 10);
  return (x: number, y: number, z: number) => {
    const [i, j, k] = [Math.floor(x), Math.floor(y), Math.floor(z)], [u, v, w] = [x - i, y - j, z - k], [a, b, c] = [smooth(u), smooth(v), smooth(w)]; let sum = 0;
    for (let n = 0; n < 8; n += 1) { const [dx, dy, dz] = [n & 1, (n >> 1) & 1, n >> 2], way = ways[(order[((i + dx) * 73 + (j + dy) * 151 + (k + dz) * 199) & 255]! + (i + dx) * 7 + (k + dz) * 13 + 1e5) % many]!; sum += (way[0] * (u - dx) + way[1] * (v - dy) + way[2] * (w - dz)) * (dx ? a : 1 - a) * (dy ? b : 1 - b) * (dz ? c : 1 - c); }
    return sum * 1.6;
  };
}

/** count 是一组里有多少个：个数多就少分几块，合起来不超过三十万个三角形。不是简单多面体、或者已经够细的，返回 undefined，照原样画 */
export function rockFrom(three: typeof THREE, from: THREE.BufferGeometry, count: number, seed: number) {
  const at = from.getAttribute('position'), index = from.getIndex(), corners = index ? index.count : at?.count ?? 0;
  if (!/(Icosa|Dodeca|Octa|Tetra|Poly)hedron/.test(from.type) || corners > 450) return undefined;
  const pieces = Math.floor(Math.sqrt(Math.min(5120, 3e5 / count) / 20)); if (pieces < 4 || pieces * pieces * 20 < (corners / 3) * 2) return undefined;
  const random = seededRandom(seed + corners), box = from.boundingBox ?? (from.computeBoundingBox(), from.boundingBox!), mid = box.getCenter(new three.Vector3()), [a, b, c] = [new three.Vector3(), new three.Vector3(), new three.Vector3()], read = (one: THREE.Vector3, i: number) => one.fromBufferAttribute(at, index ? index.getX(i) : i).sub(mid);
  // 每个面朝哪、离中心多远。同一个平面只算一次
  const walls: {way: V3; far: number}[] = [];
  for (let i = 0; i < corners; i += 3) { read(a, i); read(b, i + 1); read(c, i + 2); const way = b.sub(a).cross(c.sub(a)).normalize(), far = way.dot(a); if (far > 1e-6 && !walls.some(one => way.x * one.way[0] + way.y * one.way[1] + way.z * one.way[2] > 0.999)) walls.push({way: [way.x, way.y, way.z], far}); }
  if (walls.length < 4) return undefined;
  const whole = walls.length, mean = walls.reduce((sum, one) => sum + one.far, 0) / whole;
  for (let i = 0; i < 5; i += 1) { const z = random() * 2 - 1, turn = random() * 6.2832, r = Math.sqrt(1 - z * z); walls.push({way: [r * Math.cos(turn), z, r * Math.sin(turn)], far: mean * (0.86 + 0.16 * random())}); }   // 崩掉的几片
  // 一个细分得匀的球，共用顶点
  const ball = new three.IcosahedronGeometry(1, pieces - 1), dots = ball.getAttribute('position'), seen = new Map<string, number>(), ways: V3[] = [], faces: number[] = [];
  for (let i = 0; i < dots.count; i += 1) { const p: V3 = [dots.getX(i), dots.getY(i), dots.getZ(i)], key = p.map(v => Math.round(v * 1e4)).join(); let n = seen.get(key); if (n === undefined) { n = ways.length; seen.set(key, n); ways.push(p); } faces.push(n); }
  ball.dispose();
  const noise = lumps(random), spot = new Float32Array(ways.length * 3); let [before, after] = [0, 0]; const far = ways.map(([x, y, z]) => {
    let [sum, most] = [0, 0]; walls.forEach(({way, far: off}, i) => { const v = (way[0] * x + way[1] * y + way[2] * z) / off; if (v <= 0) return; sum += v ** 16; if (i < whole) most = Math.max(most, v); });   // 十六次方：棱上磨圆一点，面还是面
    const r = sum ** (-1 / 16) * (1 + 0.05 * noise(x * 1.6 + 9, y * 1.6, z * 1.6) + 0.035 * noise(x * 4 + 3, y * 4, z * 4) + 0.018 * noise(x * 9, y * 9 + 5, z * 9) + 0.008 * noise(x * 19, y * 19, z * 19 + 7)); before += 1 / most; after += r; return r;
  });
  ways.forEach((way, i) => { for (const k of [0, 1, 2] as const) spot[i * 3 + k] = way[k] * far[i]! * (before / after) + mid.getComponent(k); });   // 个头和原来一样大
  const rock = new three.BufferGeometry(); rock.setAttribute('position', new three.BufferAttribute(spot, 3)); rock.setIndex(faces); rock.computeVertexNormals();
  return rock;
}
