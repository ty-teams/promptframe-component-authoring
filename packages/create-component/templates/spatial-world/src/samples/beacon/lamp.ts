/**
 * 窗台上的信号灯：老船上打灯语用的那种，黄铜的筒，前面一排百叶，一扳就全开。底下一圈刻度盘，一格一度。
 *
 *   const lamp = createSignal(stage, LENS);      // LENS 是灯口正中，光朝 -z 出去
 *   lamp.update(open, power);                    // 百叶开了几成、灯多亮
 */
import {hex, seededRandom, type V3} from '../../stage/maths';
import {createSolids, type Solids} from '../../stage/solids';
import type {Stage} from '../../stage/types';
import {createWorkshop, skins} from '../../stage/workshop';

export function createSignal(stage: Stage, [x, y, z]: V3) {
  const {three} = stage, random = seededRandom(stage.seed + 41), brass = skins.brass(hex('#c98f3a')), dull = skins.brass(hex('#8d6428')), black = skins.paint(hex('#16191a')), wood = skins.wood(hex('#4a2412'));
  const shop = createWorkshop(stage, {size: 0.34}), R = 0.09;
  // ---- 灯筒：前口一圈宽边带螺钉，后头收圆，顶上一只散热的小烟囱
  shop.within({at: [0, 0, 0], up: [0, 0, 1]}, () => {
    shop.turned([[R - 0.003, 0.15], [R - 0.003, -0.012], [R + 0.004, -0.018], [R + 0.016, -0.02], [R + 0.018, -0.012], [R + 0.018, 0.006], [R + 0.006, 0.01], [R + 0.004, 0.05], [R + 0.009, 0.053], [R + 0.009, 0.061], [R + 0.004, 0.064], [R + 0.002, 0.13], [R + 0.008, 0.134], [R + 0.008, 0.142], [R - 0.004, 0.146], [0.075, 0.172], [0.045, 0.19], [0.02, 0.196], [0.02, 0.21], [0.026, 0.213], [0.022, 0.226], [0.004, 0.23], [0.004, 0.15], [R - 0.003, 0.15]], brass);
    shop.turned([[R - 0.001, 0.0], [R - 0.012, 0.004], [R - 0.012, 0.008], [R - 0.001, 0.008], [R - 0.001, 0.0]], black);
  });
  for (let i = 0; i < 8; i += 1) { const a = ((i + 0.5) / 8) * Math.PI * 2; shop.turned([[0.0052, 0], [0.0052, 0.002], [0.003, 0.0036], [0, 0.0038]], dull, {at: [Math.cos(a) * (R + 0.0105), Math.sin(a) * (R + 0.0105), -0.0195], up: [0, 0, -1]}); }
  shop.turned([[0.034, 0], [0.034, 0.03], [0.04, 0.032], [0.04, 0.038], [0.028, 0.04], [0.028, 0.056], [0.046, 0.06], [0.044, 0.068], [0.012, 0.082], [0, 0.083]], brass, {at: [0, R - 0.004, 0.1]});
  // ---- 叉架：两边的大旋钮拧住，下面一根立柱插在刻度盘上
  shop.tube([[-0.122, 0, 0.07], [-0.122, -0.09, 0.07], [-0.09, -0.125, 0.07], [0, -0.128, 0.07], [0.09, -0.125, 0.07], [0.122, -0.09, 0.07], [0.122, 0, 0.07]], 0.0095, dull, {bend: 0.03});
  for (const k of [-1, 1]) shop.turned([[0.016, 0], [0.016, 0.012], [0.024, 0.014], [0.026, 0.018], [0.026, 0.03], [0.022, 0.034], [0.008, 0.036], [0, 0.037]], brass, {at: [k * 0.112, 0, 0.07], up: [k, 0, 0]});
  shop.turned([[0.02, -0.158], [0.017, -0.15], [0.014, -0.128], [0.018, -0.12]], brass, {at: [0, 0, 0.07]});
  // 一侧的扳手，百叶靠它开；后头一只木把
  shop.tube([[0.096, 0.02, 0.012], [0.118, 0.045, 0.012], [0.124, 0.095, 0.012]], 0.0042, dull); shop.turned([[0, 0], [0.007, 0.002], [0.0095, 0.009], [0.007, 0.016], [0, 0.018]], black, {at: [0.124, 0.09, 0.012]});
  shop.tube([[0, -0.05, 0.19], [0, -0.075, 0.215], [0, -0.12, 0.225]], [0.0125, 0.0105], wood);
  // 顶上的瞄准管
  shop.tube([[-0.048, 0.104, -0.012], [-0.048, 0.104, 0.05]], 0.0095, black); shop.tube([[-0.048, 0.09, 0.02], [-0.048, 0.104, 0.02]], 0.004, dull);
  const body = shop.build({wear: 0.45, grime: 0.55, dust: 0.08});
  body.place(0, [x, y, z]); body.commit();
  // ---- 刻度盘：一圈细刻线，五度一长、十度更长，正中一道红
  const dial = createSolids(stage, {geometry: new three.LatheGeometry([[0, -0.022], [0.112, -0.022], [0.115, -0.019], [0.115, -0.004], [0.111, 0], [0.074, 0], [0.071, 0.004], [0.03, 0.006], [0, 0.006]].map(([r, h]) => new three.Vector2(r!, h!)), 160), color: hex('#b98232'), roughness: 0.32, metal: 1, detail: 0.5, surface: /* glsl */ `{
    float r = length(vLocal.xz), a = degrees(atan(vLocal.x, -vLocal.z)), one = abs(fract(a + .5) - .5)*r*.01745, five = abs(fract(a/5. + .5) - .5)*5.*r*.01745, ten = abs(fract(a/10. + .5) - .5)*10.*r*.01745, w = max(fwidth(a)*r*.01745, .0002), top = step(.0, vLocal.y + .001)*step(r, .1112);
    float cut_ = max(max(smoothstep(w + .00018, .00018, one)*step(.103, r), smoothstep(w + .00026, .00026, five)*step(.097, r)), smoothstep(w + .00036, .00036, ten)*step(.09, r))*top;
    vec4 g = ownNoise(18.); rough = mix(.22, .5, g.g); albedo *= .75 + .5*g.r; albedo = mix(albedo, vec3(.02, .016, .01), cut_); metal = mix(metal, 0., cut_);
    float red = smoothstep(.0016, .0011, abs(vLocal.x))*step(vLocal.z, -.078)*top; albedo = mix(albedo, vec3(.6, .03, .015), red); metal = mix(metal, 0., red);
  }`});
  dial.place(0, [x, y - 0.158, z + 0.07]); dial.commit();
  // ---- 百叶、玻璃、里头的灯
  const SLATS = 7, high = (2 * R) / SLATS, slats = createSolids(stage, {geometry: new three.BoxGeometry(1, 1, 1).toNonIndexed(), count: SLATS, color: hex('#6e4d20'), roughness: 0.4, metal: 1, detail: 0.6, surface: '{ vec4 g = ownNoise(26.), f = texture2D(uNoise, vec2(vWorld.x*3., vWorld.y*90.)); albedo *= .6 + .3*g.r + .5*f.g; albedo = mix(albedo, vec3(.05, .035, .02), smoothstep(.55, .85, g.g)*.25); albedo *= 1. - .55*smoothstep(.4, .5, abs(vLocal.y)); rough = mix(.28, .6, g.b); }'});
  const uPower = {value: 0}, glass = createSolids(stage, {geometry: new three.SphereGeometry(0.24, 96, 24, 0, Math.PI * 2, 0, 0.385).rotateX(-Math.PI / 2).translate(0, 0, 0.226), color: [0.03, 0.035, 0.04], roughness: 0.05, uniforms: {uPower}, declare: 'uniform float uPower;', surface: /* glsl */ `{
    float r = length(vLocal.xy)/${R.toFixed(3)}, step_ = fract(r*7.), ridge = smoothstep(.0, .12, step_)*smoothstep(1., .8, step_); vec3 view = normalize(cameraPosition - vWorld);
    n = normalize(n + vec3(vLocal.xy/max(r*${R.toFixed(3)}, 1e-3), 0.)*(step_ - .5)*.5);
    glow += uPower*mix(vec3(1., .72, .4), vec3(1., .95, .86), exp(-r*r*3.))*(.5 + 5.*exp(-r*r*12.) + 1.3*ridge*(1. - r))*(.35 + .65*pow(max(dot(view, vec3(0., 0., -1.)), 0.), 3.));
  }`});
  glass.place(0, [x, y, z + 0.004]); glass.commit();

  // ---- 窗台、窗框、刷白的石墙，屋里点着一盏灯
  const sill = createWorkshop(stage, {size: 2.4}), plaster = skins.plain(hex('#a89a80'), 0.92), inside = skins.plain(hex('#4a3322'), 0.9), green = skins.wood(hex('#2f4c3f')), stone = skins.plain(hex('#8d8574'), 0.85), low = y - 0.182;
  sill.box([1.5, 0.09, 0.62], stone, {at: [x, low - 0.045, z + 0.16]});
  for (const k of [-1, 1]) {
    sill.box([0.09, 1.5, 0.1], green, {at: [x + k * 0.6, low + 0.75, z + 0.2]});
    for (let i = 0; i < 14; i += 1) sill.box([0.42, 0.012, 0.085], green, {at: [x + k * 0.93, low + 0.14 + i * 0.094, z + 0.0], turn: [0.6, 0, 0]});
    for (const j of [-1, 1]) sill.box([0.05, 1.46, 0.045], green, {at: [x + k * 0.93 + j * 0.235, low + 0.75, z]});
    for (const h of [0.045, 0.75, 1.455]) sill.box([0.42, 0.06, 0.04], green, {at: [x + k * 0.93, low + h, z]});
    sill.box([2.6, 4.6, 0.3], plaster, {at: [x + k * 1.93, low + 0.6, z + 0.22]});
  }
  sill.box([1.3, 0.09, 0.1], green, {at: [x, low + 1.5, z + 0.2]}); sill.box([1.3, 1.6, 0.3], plaster, {at: [x, low + 2.32, z + 0.22]}); sill.box([1.3, 1.7, 0.3], plaster, {at: [x, low - 0.93, z + 0.22]});
  // 屋里：后墙、两边、天花板，一架子书
  sill.box([3.4, 3.4, 0.1], inside, {at: [x, low + 0.6, z + 3.2]}); sill.box([3.4, 0.1, 3], inside, {at: [x, low + 2.2, z + 1.8]});
  for (const k of [-1, 1]) sill.box([0.1, 3.4, 3], inside, {at: [x + k * 1.7, low + 0.6, z + 1.8]});
  for (let i = 0; i < 26; i += 1) sill.box([0.035 + 0.03 * random(), 0.2 + 0.08 * random(), 0.16], skins.cloth(hex(['#7a2f22', '#2f4a58', '#8a6a34', '#3f5236', '#5a3550'][i % 5]!)), {at: [x - 1.1 + (i % 13) * 0.075, low + 0.62 + Math.floor(i / 13) * 0.42, z + 3.05]});
  for (const h of [0.48, 0.9]) sill.box([1.1, 0.03, 0.2], skins.wood(hex('#5a3820')), {at: [x - 0.62, low + h, z + 3.05]});
  sill.box([6.8, 0.16, 0.7], skins.wood(hex('#3a2415')), {at: [x, low + 2.95, z - 0.02]});
  const wall = sill.build({wear: 0.35, grime: 0.6, dust: 0.1});
  wall.place(0, [0, 0, 0]); wall.commit();
  // 墙根一排花盆，屋里的灯和书架，都只当远近用
  const pots = createSolids(stage, {geometry: new three.LatheGeometry([[0, 0], [0.05, 0], [0.066, 0.1], [0.075, 0.1], [0.075, 0.122], [0.062, 0.122], [0.058, 0.1], [0, 0.098]].map(([r, h]) => new three.Vector2(r!, h!)), 48), count: 2, color: hex('#a4522c'), roughness: 0.85, surface: 'vec4 g = ownNoise(7.); albedo *= .7 + .6*g.g; albedo = mix(albedo, vec3(.6, .55, .48), smoothstep(.55, .75, g.r)*.4);'});
  const potAt: V3[] = [[x - 0.4, low, z + 0.02], [x + 0.43, low, z + 0.06]];
  potAt.forEach((at, i) => pots.place(i, at, [1, 1, 1], [0, i * 2, 0])); pots.commit();
  const LEAVES = 130, leaf = new three.PlaneGeometry(1, 2, 4, 6), lp = leaf.getAttribute('position');
  for (let i = 0; i < lp.count; i += 1) { const v = lp.getY(i); lp.setXYZ(i, lp.getX(i) * Math.max(0.04, Math.cos((v * Math.PI) / 2) ** 0.8), v + 1, 0.35 * lp.getX(i) ** 2 - 0.12 * (v + 1) ** 2); }
  leaf.computeVertexNormals();
  const plants = createSolids(stage, {geometry: leaf, count: LEAVES, thin: true, through: [0.16, 0.24, 0.04], color: hex('#4d6b34'), roughness: 0.5, pick: () => [random(), 0, 0, 0], surface: 'albedo *= .6 + .8*vPick.x; albedo *= 1. - .3*smoothstep(.05, .0, abs(vLocal.x));'});
  for (let i = 0; i < LEAVES; i += 1) { const at = potAt[i % 2]!, a = random() * 6.28, r = 0.045 * Math.sqrt(random()), up = random(); plants.place(i, [at[0] + Math.cos(a) * r, at[1] + 0.1 + 0.13 * up * (1 - r * 8), at[2] + Math.sin(a) * r], [0.014, 0.022 + 0.012 * random(), 0.014], [0.3 + 0.9 * random(), -a + Math.PI / 2, 0]); }
  plants.commit();
  const room = createSolids(stage, {geometry: new three.SphereGeometry(1, 24, 18), count: 4, color: [0.02, 0.015, 0.01], roughness: 0.5, surface: 'glow = vec3(1., .5, .17)*(1.6 + 3.*vPick.x);', pick: i => [[1, 0.4, 0.3, 0.2][i]!, 0, 0, 0]});
  ([[[0.34, 1.05, 1.9], 0.09], [[-0.5, 0.55, 2.4], 0.035], [[-0.2, 0.75, 2.6], 0.03], [[0.1, 0.5, 2.5], 0.03]] as [V3, number][]).forEach(([p, r], i) => room.place(i, [x + p[0], low + p[1], z + p[2]], [r, r, r])); room.commit();
  const solids: Solids[] = [body, dial, slats, glass, wall, pots, plants, room];
  return {
    solids, casters: [body, dial, slats, wall, pots, plants], objects: solids.map(one => one.mesh),
    update(open: number, power: number, seen = true) {
      for (const one of solids) one.mesh.visible = seen;
      if (!seen) return;
      for (let i = 0; i < SLATS; i += 1) { const h = (i - (SLATS - 1) / 2) * high, w = 2 * Math.sqrt(Math.max(0, (R + 0.001) ** 2 - (Math.abs(h) - high * 0.2) ** 2)); slats.place(i, [x, y + h, z - 0.008], [w, high * 1.04, 0.0016], [0.14 + open * 1.36, 0, 0]); }
      slats.commit();
      uPower.value = power;
    },
    dispose() { for (const one of solids) one.dispose(); },
  };
}
