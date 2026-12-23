/** 印在纸上的旧地图：河、丘陵的晕滃线、道路、地名、图框。只画墨，纸的颜色和褶皱在 index.ts 里。 */
import type * as THREE from 'three';
import {seededRandom} from '../../stage/maths';

export const SHEET = {width: 20, height: 11.25};
const WIDTH = 4096;
const UNIT = WIDTH / SHEET.width;
const HEIGHT = Math.round(SHEET.height * UNIT);
const SERIF = '"Noto Serif CJK SC","Noto Serif SC","Songti SC","SimSun",serif';

/** 奥菲都斯河，从西南流向东北 */
const RIVER: [number, number][] = [[-7.4, 6.2], [-6.5, 4.7], [-5.3, 3.9], [-5.2, 2.6], [-4.6, 1.5], [-4.95, 0.2], [-4.6, -1.1], [-3.7, -2.1], [-3.5, -3.3], [-2.2, -4.2], [-1.3, -4.7], [-0.6, -6.2]];
/** 丘陵：位置、半径、高 */
const HILLS: [number, number, number, number][] = [
  [-8.2, 3.6, 1.6, 1], [-7.2, 1.0, 1.1, 0.6], [-9.3, 0.6, 1.0, 0.7], [-2.6, 4.7, 1.0, 1], [-1.3, 4.95, 0.7, 0.6],
  [4.4, 5.0, 1.2, 0.7], [7.0, 4.6, 1.5, 1], [9.2, 3.4, 1.3, 0.8], [8.9, -0.4, 0.9, 0.45], [2.0, -5.2, 0.9, 0.5],
];
const height = (x: number, z: number) => HILLS.reduce((sum, [hx, hz, r, h]) => sum + h * Math.exp(-(((x - hx) / r) ** 2) - ((z - hz) / (r * 0.8)) ** 2), 0);

export function createMap(three: typeof THREE, words: Record<string, string>) {
  const canvas = new OffscreenCanvas(WIDTH, HEIGHT);
  const pen = canvas.getContext('2d', {willReadFrequently: true})!;
  const random = seededRandom(1851);
  pen.scale(UNIT, UNIT);
  pen.translate(SHEET.width / 2, SHEET.height / 2);
  pen.strokeStyle = pen.fillStyle = '#fff';
  pen.lineCap = pen.lineJoin = 'round';
  const smooth = (points: [number, number][]) => {
    pen.beginPath();
    pen.moveTo(...points[0]!);
    for (let i = 1; i < points.length - 1; i += 1) {
      const [x, y] = points[i]!;
      const [nx, ny] = points[i + 1]!;
      pen.quadraticCurveTo(x, y, (x + nx) / 2, (y + ny) / 2);
    }
  };

  // 晕滃线：沿着坡往下的短线，越陡越粗越密。十九世纪的军用地图就是这样画山的
  for (let i = 0; i < 26000; i += 1) {
    const x = (random() - 0.5) * 19;
    const z = (random() - 0.5) * 10.3;
    const gx = (height(x + 0.02, z) - height(x - 0.02, z)) / 0.04;
    const gz = (height(x, z + 0.02) - height(x, z - 0.02)) / 0.04;
    const steep = Math.hypot(gx, gz);
    if (steep < 0.16 || random() > steep * 1.5) continue;
    if (x > -2.5 && x < -1.25 && z > 4.02 && z < 4.52) continue; // 给「坎尼」两个字留白
    const length = 0.06 + 0.12 * Math.min(1, steep);
    const shade = 0.55 + 0.45 * ((-gx * 0.6 - gz * 0.8) / steep) * -1; // 背光的一面更重
    pen.lineWidth = 0.011 + 0.02 * Math.min(1, steep) * shade;
    pen.globalAlpha = 0.5 + 0.4 * shade;
    pen.beginPath();
    pen.moveTo(x, z);
    pen.lineTo(x - (gx / steep) * length, z - (gz / steep) * length);
    pen.stroke();
  }
  pen.globalAlpha = 1;

  // 河：岸线往里一圈一圈的水线，越靠河心越细
  pen.globalCompositeOperation = 'destination-out';
  smooth(RIVER);
  pen.lineWidth = 0.78;
  pen.stroke();
  for (const [width, line, alpha] of [[0.62, 0.04, 1], [0.49, 0.018, 0.95], [0.38, 0.016, 0.85], [0.26, 0.014, 0.75], [0.13, 0.012, 0.65]] as const) {
    pen.globalCompositeOperation = 'source-over';
    pen.globalAlpha = alpha;
    pen.lineWidth = width;
    pen.stroke();
    pen.globalCompositeOperation = 'destination-out';
    pen.globalAlpha = 1;
    pen.lineWidth = width - line * 2;
    pen.stroke();
  }
  pen.globalCompositeOperation = 'source-over';

  // 道路：两条细线
  for (const road of [[[-2.4, 4.1], [-1.4, 3.3], [1.5, 3.5], [5, 3.2], [9.6, 2.0]], [[-3.0, -3.6], [0.5, -3.9], [4.0, -4.6], [6, -5.4]]] as [number, number][][]) {
    smooth(road);
    pen.lineWidth = 0.085;
    pen.stroke();
    pen.globalCompositeOperation = 'destination-out';
    pen.lineWidth = 0.045;
    pen.stroke();
    pen.globalCompositeOperation = 'source-over';
  }
  // 平原上零星的草点
  pen.globalAlpha = 0.5;
  for (let i = 0; i < 900; i += 1) {
    const x = (random() - 0.5) * 18.8;
    const z = (random() - 0.5) * 10;
    if (height(x, z) > 0.12 || x < -4) continue;
    pen.fillRect(x, z, 0.02, 0.02);
    pen.fillRect(x + 0.03, z - 0.012, 0.016, 0.016);
  }
  pen.globalAlpha = 1;

  const write = (text: string, x: number, z: number, size: number, options: {weight?: number; spacing?: number; turn?: number; align?: CanvasTextAlign; clear?: boolean} = {}) => {
    pen.save();
    pen.translate(x, z);
    pen.rotate(options.turn ?? 0);
    pen.scale(0.01, 0.01); // 字号按百分之一写，太小的字号浏览器会不认
    pen.font = `${options.weight ?? 400} ${size * 100}px ${SERIF}`;
    pen.letterSpacing = `${(options.spacing ?? 0) * 100}px`;
    pen.textAlign = options.align ?? 'left';
    if (options.clear !== false) { // 字周围留白，不和线打架
      pen.globalCompositeOperation = 'destination-out';
      pen.lineWidth = size * 26;
      pen.strokeText(text, 0, 0);
      pen.globalCompositeOperation = 'source-over';
    }
    pen.fillText(text, 0, 0);
    pen.restore();
  };
  const town = (x: number, z: number) => {
    pen.fillRect(x - 0.05, z - 0.05, 0.1, 0.1);
    pen.lineWidth = 0.014;
    pen.strokeRect(x - 0.09, z - 0.09, 0.18, 0.18);
  };
  town(-2.3, 4.3);
  write('坎尼', -2.1, 4.4, 0.31, {weight: 600, spacing: 0.06});
  // 河名沿着河排
  [['奥', -2.55, -4.5], ['菲', -3.35, -4.0], ['都', -4.0, -3.4], ['斯', -4.2, -2.7], ['河', -4.4, -2.0]].forEach(([one, x, z]) => write(one as string, (x as number) - 0.32, z as number, 0.29, {weight: 600}));
  write('往亚得里亚海', -0.2, -4.75, 0.24, {weight: 600, spacing: 0.05});

  // 标题
  write(words.title ?? '', -9.25, -3.25, 1.5, {weight: 700, spacing: 0.12});
  write(words.place ?? '', -9.15, -2.72, 0.32, {weight: 600, spacing: 0.25});
  write(words.year ?? '', -9.17, -2.2, 0.4, {weight: 700, spacing: 0.04});
  pen.lineWidth = 0.02;
  pen.beginPath();
  pen.moveTo(-9.15, -1.98);
  pen.lineTo(-5.6, -1.98);
  pen.stroke();

  // 指北针
  pen.beginPath();
  pen.moveTo(8.4, -4.9);
  pen.lineTo(8.53, -4.0);
  pen.lineTo(8.4, -4.12);
  pen.closePath();
  pen.fill();
  pen.lineWidth = 0.014;
  pen.beginPath();
  pen.moveTo(8.4, -4.9);
  pen.lineTo(8.27, -4.0);
  pen.lineTo(8.4, -4.12);
  pen.stroke();
  write('北', 8.4, -3.7, 0.24, {align: 'center'});

  // 图框和图廓外的小字
  const {width, height: tall} = SHEET;
  pen.lineWidth = 0.06;
  pen.strokeRect(-width / 2 + 0.32, -tall / 2 + 0.32, width - 0.64, tall - 0.64);
  pen.lineWidth = 0.02;
  pen.strokeRect(-width / 2 + 0.42, -tall / 2 + 0.42, width - 0.84, tall - 0.84);
  write('示意图，不按比例；战场位置各家说法不一', 8.9, 4.86, 0.23, {align: 'right', weight: 600});

  const pixels = pen.getImageData(0, 0, WIDTH, HEIGHT).data;
  const ink = new Uint8Array(WIDTH * HEIGHT);
  for (let i = 0; i < ink.length; i += 1) ink[i] = pixels[i * 4 + 3]!;
  const texture = new three.DataTexture(ink, WIDTH, HEIGHT, three.RedFormat); // 第一行是北边，取样时按 z 直接算
  texture.unpackAlignment = 1;
  texture.magFilter = three.LinearFilter;
  texture.minFilter = three.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}
