/** 桌子、地图、木块、纸条和铅笔印。 */
import type * as THREE from 'three';
import type {V3} from '../../stage/maths';
import {createShadow, createSolids} from '../../stage/solids';
import {createText} from '../../stage/text';
import {createTimeline} from '../../stage/timeline';
import type {World} from '../../stage/types';
import {createPath, createUnits, placeOf, type BattlePath} from './battle';
import {look} from './look';
import {createMap, SHEET} from './map';
import {air, FIELD, PAINT, story} from './story';

/** 灯照出的一圈亮，外面很快暗下去 */
const POOL = /* glsl */ `float pool(vec2 p){ return mix(.03, 1., smoothstep(13.5, 2.5, length((p - vec2(-.9, -.2))*vec2(.95, 1.3)))); }`;
const BLOCK: V3 = [0.315, 0.17, 0.185];

export const world: World<BattlePath> = {
  story, air, createPath, look,

  build(stage) {
    const {three} = stage;
    const words = stage.words;
    const parts: {dispose(): void}[] = [];
    const own = <T extends {dispose(): void}>(part: T): T => (parts.push(part), part);
    const vec = (color: V3) => ({value: new three.Vector3(...color)});

    const table = own(createSolids(stage, {
      geometry: new three.BoxGeometry(60, 0.1, 40), color: PAINT.table, roughness: 0.55, declare: POOL,
      surface: /* glsl */ `
        float plank = floor(vWorld.z/2.3);
        vec4 g = noiseOn(vec3(vWorld.x*.05 + plank*.37, vWorld.y, vWorld.z*.6), n);
        albedo *= (.6 + .8*g.b)*(.85 + .3*fract(plank*.618))*pool(vWorld.xz);
        albedo *= 1. - .8*smoothstep(.03, .0, abs(fract(vWorld.z/2.3) - .5)*2.3 - 1.12);`,
    }));
    table.place(0, [0, -0.06, 0]);

    const map = createMap(three, words);
    const paper = own(createSolids(stage, {
      geometry: new three.BoxGeometry(SHEET.width, 0.02, SHEET.height), color: PAINT.paper, roughness: 1,
      uniforms: {uMap: {value: map}, uInk: vec(PAINT.ink)},
      declare: `${POOL} uniform sampler2D uMap; uniform vec3 uInk;`,
      surface: /* glsl */ `
        vec2 at = vWorld.xz/vec2(${SHEET.width.toFixed(2)}, ${SHEET.height.toFixed(2)}) + .5;
        vec4 g = noiseOn(vWorld*.09, n), f = noiseOn(vWorld*.9, n);
        // 对折过的痕迹：竖三道、横一道，光从侧面来，一边亮一边暗
        vec2 fold = vec2(abs(mod(vWorld.x + 2.5, 5.) - 2.5), abs(vWorld.z + .05));
        vec2 side = vec2(sign(mod(vWorld.x + 2.5, 5.) - 2.5), sign(vWorld.z + .05));
        n = normalize(n + vec3(side.x*.13*exp(-fold.x*9.), 0., side.y*.12*exp(-fold.y*9.)));
        n = bumped(n, vWorld*.22, .035);
        albedo *= .84 + .22*g.r + .08*(f.b - .5);
        albedo = mix(albedo, albedo*vec3(.78, .66, .5), smoothstep(.62, .9, g.g)*.5);          // 潮过的地方发黄
        float edge = min(min(at.x, 1. - at.x)*${SHEET.width.toFixed(2)}, min(at.y, 1. - at.y)*${SHEET.height.toFixed(2)});
        albedo *= mix(.72, 1., smoothstep(0., .5, edge + (f.g - .5)*.25));
        float worn = max(exp(-fold.x*60.), exp(-fold.y*60.));
        float ink = texture2D(uMap, at).r*(.8 + .25*f.g)*(1. - .7*worn);
        albedo = mix(albedo + worn*.05, uInk, clamp(ink, 0., 1.)*.93)*pool(vWorld.xz);`,
    }));
    paper.place(0, [0, -0.01, 0]);

    // ------------------------------------------------------------ 木块：步兵整面上漆，骑兵只漆对角一半，这是老地图的记法
    const units = createUnits(createTimeline(story)); // 只取阵营和兵种，位置每帧从 path 取
    const [w, h, d] = BLOCK;
    const bevel = 0.012;
    const outline = new three.Shape();
    outline.moveTo(-w / 2 + bevel, -d / 2 + bevel);
    outline.lineTo(w / 2 - bevel, -d / 2 + bevel);
    outline.lineTo(w / 2 - bevel, d / 2 - bevel);
    outline.lineTo(-w / 2 + bevel, d / 2 - bevel);
    outline.closePath();
    const block = new three.ExtrudeGeometry(outline, {depth: h - bevel * 2, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2})
      .translate(0, 0, bevel - h / 2).rotateX(-Math.PI / 2);
    const blocks = own(createSolids(stage, {
      geometry: block, count: units.length, color: PAINT.wood, roughness: 0.6,
      pick: i => [units[i]!.side === 'red' ? 1 : 0, units[i]!.horse ? 1 : 0, (i * 0.618) % 1, (i * 0.382) % 1],
      uniforms: {uRed: vec(PAINT.red), uBlack: vec(PAINT.black)},
      declare: `${POOL} uniform vec3 uRed; uniform vec3 uBlack;`,
      surface: /* glsl */ `
        vec3 p = vLocal + vPick.zwz*7.;
        vec4 g = noiseOn(vec3(p.x*.7, p.y*3., p.z*3.), n), f = noiseOn(p*4., n);
        vec3 wood = albedo*(.86 + .25*g.b)*(.85 + .3*vPick.w);
        vec3 paint = mix(uBlack, uRed, vPick.x)*(.8 + .4*f.g)*(.85 + .3*vPick.z);
        vec3 room = vec3(${(w / 2).toFixed(4)}, ${(h / 2).toFixed(4)}, ${(d / 2).toFixed(4)}) - abs(vLocal);
        float second = room.x + room.y + room.z - min(room.x, min(room.y, room.z)) - max(room.x, max(room.y, room.z));
        float painted = smoothstep(.001, .006, second + (f.g - .5)*.013);                        // 棱角的漆磨掉了，露出木头
        if (vPick.y > .5) painted *= smoothstep(-.002, .002, vLocal.x*${(d / w).toFixed(4)} + vLocal.z);
        albedo = mix(wood, paint, painted)*pool(vWorld.xz);
        rough = mix(.75, .42, painted);
        n = bumped(n, vec3(p.x*.7, p.y*3., p.z*3.), .003);`,
    }));

    // ------------------------------------------------------------ 压在地图上的纸条
    const slips: {beats: string[]; group: THREE.Group; index: number}[] = [];
    const card = own(createSolids(stage, {
      geometry: new three.BoxGeometry(1, 0.012, 1), count: 3, color: [0.62, 0.57, 0.46], roughness: 0.95, declare: POOL,
      surface: `vec4 g = noiseOn(vWorld*.5, n); albedo *= (.9 + .14*g.b)*pool(vWorld.xz); n = bumped(n, vWorld*.3, .02);`,
    }));
    const flat: [V3, V3, V3][] = [];
    const slip = (beats: string[], x: number, z: number, width: number, tall: number, turn: number,
      lines: {text: string; size: number; y: number; x?: number; weight?: number; color?: V3}[]) => {
      const group = new three.Group();
      group.position.set(x, 0.016, z);
      group.rotation.y = turn;
      for (const line of lines) {
        const text = own(createText(three, {
          text: line.text, size: line.size, weight: line.weight ?? 500, family: 'serif', color: line.color ?? PAINT.ink,
          fit: (width - 0.4) * 100 - (line.x ?? 0), sharp: 2.4,
        }));
        text.mesh.rotation.x = -Math.PI / 2;
        text.mesh.scale.setScalar(0.01);
        text.mesh.position.set(-width / 2 + 0.2 + (line.x ?? 0) / 100, 0, -tall / 2 + line.y);
        text.mesh.renderOrder = 5;
        group.add(text.mesh);
      }
      flat.push([[x, 0.007, z], [width, 1, tall], [0, turn, 0]]);
      slips.push({beats, group, index: flat.length - 1});
    };
    const deployed = ['order', 'closed'];
    slip(deployed, -7.35, -0.62, 3.7, 1.75, 0.012, [
      {text: words.romeName ?? '', size: 46, weight: 700, y: 0.56, color: [0.33, 0.03, 0.02]},
      {text: words.romeFoot ?? '', size: 40, weight: 600, y: 1.05}, {text: words.romeHorse ?? '', size: 40, weight: 600, y: 1.52},
    ]);
    slip(deployed, -7.3, 1.62, 3.7, 2.2, -0.016, [
      {text: words.carthageName ?? '', size: 46, weight: 700, y: 0.56},
      {text: words.carthageFoot ?? '', size: 40, weight: 600, y: 1.05}, {text: words.carthageHorse ?? '', size: 40, weight: 600, y: 1.52},
      {text: words.scale ?? '', size: 27, weight: 600, y: 2.0},
    ]);
    slip(['empty'], -7.2, 1.1, 4.1, 4.5, 0.01, [
      {text: words.lossName ?? '', size: 34, weight: 600, y: 0.6},
      {text: words.lossA ?? '', size: 74, weight: 700, y: 1.5, color: [0.33, 0.03, 0.02]},
      {text: words.sourceA ?? '', size: 27, weight: 600, y: 1.95},
      {text: words.lossB ?? '', size: 74, weight: 700, y: 3.0, color: [0.33, 0.03, 0.02]},
      {text: words.sourceB ?? '', size: 27, weight: 600, y: 3.45},
      {text: words.lossNote ?? '', size: 27, weight: 600, y: 4.1},
    ]);

    // ------------------------------------------------------------ 铅笔：拿走木块后留下的空格，和两笔走向
    const pencil = (vertex: string, fragment: string, uniforms: Record<string, {value: unknown}>) => own(new three.ShaderMaterial({
      transparent: true, depthWrite: false, side: three.DoubleSide, uniforms: {uNoise: {value: stage.noise}, ...uniforms},
      vertexShader: vertex, fragmentShader: `uniform sampler2D uNoise; ${fragment}`,
    }));
    const outlineGeometry = own(new three.PlaneGeometry(w + 0.05, d + 0.05).rotateX(-Math.PI / 2));
    const outlines = new three.InstancedMesh(outlineGeometry, pencil(
      'varying vec2 vAt; varying vec2 vWorld; void main(){ vAt = position.xz; vec4 p = modelMatrix*instanceMatrix*vec4(position, 1.); vWorld = p.xz; gl_Position = projectionMatrix*viewMatrix*p; }',
      `varying vec2 vAt; varying vec2 vWorld; void main(){
        vec4 f = texture2D(uNoise, vWorld*1.7);
        vec2 room = vec2(${(w / 2).toFixed(4)}, ${(d / 2).toFixed(4)}) - abs(vAt + (f.rg - .5)*.012);
        float line = 1. - smoothstep(.006, .014, abs(min(room.x, room.y)));
        gl_FragColor = vec4(.30, .05, .035, line*(.45 + .5*f.b)); }`, {}), units.length);
    outlines.frustumCulled = false;
    outlines.renderOrder = 3;

    /** 沿一条曲线画一笔带箭头的粗铅笔，progress 是画到哪里 */
    const stroke = (points: [number, number][], width: number) => {
      const curve = new three.CatmullRomCurve3(points.map(([x, z]) => new three.Vector3(x, 0.012, z)));
      const length = curve.getLength();
      const count = 160;
      const position: number[] = [];
      const along: number[] = [];
      const index: number[] = [];
      for (let i = 0; i <= count; i += 1) {
        const p = curve.getPointAt(i / count);
        const dir = curve.getTangentAt(i / count);
        for (const side of [-1, 1]) {
          position.push(p.x - dir.z * side * width * 2.4, p.y, p.z + dir.x * side * width * 2.4);
          along.push((i / count) * length, side * width * 2.4);
        }
        if (i < count) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
      }
      const geometry = own(new three.BufferGeometry());
      geometry.setAttribute('position', new three.Float32BufferAttribute(position, 3));
      geometry.setAttribute('aAlong', new three.Float32BufferAttribute(along, 2));
      geometry.setIndex(index);
      const uniforms = {uTo: {value: 0}, uWidth: {value: width}};
      const mesh = new three.Mesh(geometry, pencil(
        'attribute vec2 aAlong; varying vec2 vAlong; varying vec2 vWorld; void main(){ vAlong = aAlong; vWorld = position.xz; gl_Position = projectionMatrix*viewMatrix*modelMatrix*vec4(position, 1.); }',
        `uniform float uTo; uniform float uWidth; varying vec2 vAlong; varying vec2 vWorld; void main(){
          float left = uTo - vAlong.x, head = uWidth*5.;
          float half_ = left < head ? left/head*uWidth*2.3 : uWidth*.5;
          vec4 f = texture2D(uNoise, vWorld*2.3);
          float a = step(0., left)*(1. - smoothstep(-.012, .008, abs(vAlong.y) - half_ + (f.g - .5)*.03));
          gl_FragColor = vec4(.03, .03, .035, a*(.62 + .4*f.b)); }`, uniforms));
      mesh.frustumCulled = false;
      mesh.renderOrder = 4;
      return {mesh, draw(progress: number) { uniforms.uTo.value = progress * length; mesh.visible = progress > 0.01; }};
    };
    const sweep = stroke([[-3.45, 0.5], [-3.45, -1.3], [-2.7, -2.75], [-0.6, -3.55], [2.4, -3.6], [4.7, -3.0], [5.5, -2.0]], 0.1);
    const closing = [-1, 1].map(side => stroke([[FIELD + side * 4.0, 2.75], [FIELD + side * 4.45, 1.9], [FIELD + side * 4.35, 1.05], [FIELD + side * 3.95, 0.72]], 0.075));

    const shadow = own(createShadow(stage, [blocks, card], {center: [0, 0, 0], reach: 9.5, size: 3072}));
    shadow.cover(table, paper, blocks, card);
    parts.push({dispose: () => map.dispose()}, {dispose: () => outlines.dispose()});
    const matrix = new three.Matrix4();
    const hidden = new three.Matrix4().makeScale(0, 0, 0);

    return {
      objects: [shadow.mesh, table.mesh, paper.mesh, card.mesh, blocks.mesh, outlines, sweep.mesh, ...closing.map(one => one.mesh), ...slips.map(one => one.group)],
      update(path, t) {
        const taken = path.taken(t);
        path.units.forEach((unit, i) => {
          const {at, rotation, shown} = placeOf(unit, t);
          const here = shown && !(taken && unit.side === 'red');
          blocks.place(i, at, here ? [1, 1, 1] : [0, 0, 0], rotation);
          outlines.setMatrixAt(i, taken && unit.side === 'red' ? matrix.makeRotationY(rotation[1]).setPosition(at[0], 0.004, at[2]) : hidden);
        });
        blocks.commit();
        outlines.instanceMatrix.needsUpdate = true;
        outlines.visible = taken;
        for (const one of slips) {
          const shown = path.shown(one.beats, t);
          const [at, size, rotation] = flat[one.index]!;
          one.group.visible = shown;
          card.place(one.index, at, shown ? size : [0, 0, 0], rotation);
        }
        card.commit();
        const drawn = path.taken(t) ? 0 : 1; // 清场以后只剩空格
        sweep.draw(path.sweep(t) * drawn);
        for (const one of closing) one.draw(path.close(t) * drawn);
        shadow.refresh();
      },
      dispose() { for (const part of parts) part.dispose(); },
    };
  },
};
