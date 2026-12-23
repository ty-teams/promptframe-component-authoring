/** 100 根柱子、几条线和一页一页的版面。 */
import {hex, mix3, type V3} from '../../stage/maths';
import {createPage} from '../../stage/page';
import {plain} from '../../stage/plain';
import {createText} from '../../stage/text';
import type {World} from '../../stage/types';
import {after, before, facts, MIDDLE, yuan} from './data';
import {barX, createPath, PIXELS, YUAN, type AveragePath} from './path';
import {COLOR, story} from './story';

const C = Object.fromEntries(Object.entries(COLOR).map(([name, value]) => [name, hex(value)])) as Record<keyof typeof COLOR, V3>;
/** 每一页的底色 */
const PAPER: Record<string, V3> = {ask: C.yellow, people: C.white, mean: C.white, tail: C.white, turn: C.black, middle: C.white, rule: C.yellow};
/** 正文的左边线，所有字都对齐到它 */
const LEFT = 84;

export const world: World<AveragePath> = {
  story, createPath, look: plain(),

  build({three, words}) {
    const parts: {dispose(): void}[] = [];
    const own = <T extends {dispose(): void}>(part: T): T => (parts.push(part), part);
    const chart = new three.Group();

    /** 一排柱子。平着看是一片纯色，转过去才看得到侧面和顶面 */
    const createBars = (count: number, top?: V3) => {
      const geometry = own(new three.BoxGeometry(1, 1, 1).translate(0, 0.5, 0));
      const uniforms = {uSolid: {value: 0}, uTop: {value: new three.Vector4(...(top ?? [0, 0, 0] as V3), top ? 1 : 0)}};
      const material = own(new three.ShaderMaterial({
        uniforms,
        vertexShader: `varying vec3 vColor; varying vec3 vSide;
          void main(){ vColor = instanceColor; vSide = normal; gl_Position = projectionMatrix*viewMatrix*modelMatrix*instanceMatrix*vec4(position, 1.); }`,
        fragmentShader: `uniform float uSolid; uniform vec4 uTop; varying vec3 vColor; varying vec3 vSide;
          void main(){ vec3 c = mix(vColor, uTop.rgb, uTop.a*step(.5, vSide.y)); float shade = 1. - uSolid*(abs(vSide.z)*.45 - max(vSide.y, 0.)*.35); gl_FragColor = vec4(c*shade, 1.); }`,
      }));
      const mesh = own(new three.InstancedMesh(geometry, material, count));
      mesh.frustumCulled = false;
      const matrix = new three.Matrix4();
      const color = new three.Color();
      for (let i = 0; i < count; i += 1) mesh.setColorAt(i, color.set(0, 0, 0));
      chart.add(mesh);
      return {
        mesh, uniforms,
        set(i: number, x: number, bottom: number, height: number, width: number, depth: number, paint: V3) {
          mesh.setMatrixAt(i, matrix.makeScale(height > 0 ? width : 0, Math.max(height, 1e-4), depth).setPosition(x, bottom, -depth / 2));
          mesh.setColorAt(i, color.setRGB(...paint, three.LinearSRGBColorSpace));
        },
        commit() { mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor!.needsUpdate = true; },
      };
    };
    const bars = createBars(100);
    // 只有高度是黄的，顶面是灰的：斜着看时，涨一百元和涨一万元的顶面一样大，涂黄会让人以为人人都涨了很多
    const raises = createBars(100, C.past);

    /** 图表里的线和色块，和柱子在同一个世界里 */
    const rule = (color: V3) => {
      const mesh = new three.Mesh(own(new three.PlaneGeometry(1, 1).translate(0.5, 0.5, 0)), own(new three.MeshBasicMaterial({color: new three.Color(...color), toneMapped: false})));
      mesh.frustumCulled = false;
      chart.add(mesh);
      return {mesh, set(x: number, y: number, z: number, width: number, height: number) { mesh.position.set(x, y, z); mesh.scale.set(Math.max(width, 1e-4), height, 1); }};
    };
    /** 印在图表里的字，跟着图表一起走。字号仍按像素写 */
    const label = (text: string, size: number, color: V3, x: number, y: number, align: 'left' | 'right' = 'left', weight = 500) => {
      const one = own(createText(three, {text, size, color, weight, align}));
      one.mesh.scale.setScalar(1 / PIXELS);
      one.mesh.position.set(x, y, 0.4);
      one.mesh.renderOrder = 20;
      chart.add(one.mesh);
      return one;
    };
    const floor = rule(C.ink);
    const band = rule(C.yellow);
    const average = rule(C.ink);
    const averageLabel = label(words.meanLine ?? '', 30, C.ink, barX(0) - 0.4, facts.meanAfter / YUAN + 0.9, 'left', 700);
    const first = label('第 1 人', 22, C.note, barX(0) - 0.4, -2.7);
    const last = label('第 100 人', 22, C.note, barX(99) + 0.4, -2.7, 'right');
    /** 往上找的时候，从眼前过去的刻度 */
    const ticks = Array.from({length: 8}, (_, i) => (i + 1) * 20000).map(value => ({
      line: rule(C.line), text: label(`${yuan(value)}`, 54, C.quiet, barX(99) - 58, value / YUAN + 0.8, 'left', 700), y: value / YUAN,
    }));

    // ------------------------------------------------------------ 版面
    const back = createPage(three, {behind: true});
    const papers = Object.fromEntries(Object.entries(PAPER).map(([id, color]) => [id, back.block(color, -20, -20, 1320, 760)]));
    const page = createPage(three);
    const lines: {id: string; at: number; show(opacity: number): void}[] = [];
    const print = (id: string, at: number, text: string, size: number, y: number, options: {weight?: number; color?: V3; x?: number; lineHeight?: number; spacing?: number} = {}) =>
      lines.push({id, at, show: page.add(createText(three, {
        text, size, color: options.color ?? C.ink, weight: options.weight ?? 700, lineHeight: options.lineHeight, spacing: options.spacing, fit: 1112,
      }), options.x ?? LEFT, y).show});
    print('ask', 0, words.askTitle ?? '', 72, 158);
    print('ask', 0, words.askNumber ?? '', 330, 446, {weight: 900, x: LEFT - 14, spacing: -8});
    print('ask', 0, words.askDetail ?? '', 34, 522, {weight: 500});
    print('ask', 0.65, words.askTurn ?? '', 60, 624);
    print('people', 0, words.peopleTitle ?? '', 54, 122);
    print('mean', 0.26, words.meanTitle ?? '', 54, 122);
    print('tail', 0.74, words.tailName ?? '', 54, 250);
    print('tail', 0.74, words.tailNumber ?? '', 172, 432, {weight: 900, x: LEFT - 8, spacing: -4});
    print('tail', 0.74, words.tailUnit ?? '', 40, 500, {weight: 500});
    print('turn', 0, words.turnTitle ?? '', 54, 122, {color: C.white});
    print('middle', 0, words.middleTitle ?? '', 54, 122);
    print('middle', 0.24, words.middleNumber ?? '', 150, 280, {weight: 900, x: LEFT - 6, spacing: -3});
    print('middle', 0.24, words.middleDetail ?? '', 32, 338, {weight: 500});
    print('rule', 0, words.ruleTitle ?? '', 168, 300, {weight: 900, lineHeight: 1.28, x: LEFT - 10});
    // 往上找的那一页右边全是柱子，标注改放左边
    const source = (['ink', 'note', 'noteOnBlack', 'note'] as const).map((color, i) =>
      page.add(createText(three, {text: words.source ?? '', size: 22, color: C[color], align: i === 3 ? 'left' : 'right'}), i === 3 ? LEFT : 1196, 690));
    parts.push(back, page);

    return {
      objects: [back.group, chart, page.group],
      update(path, t) {
        const pose = path.cameraAt(t);
        back.follow(pose);
        page.follow(pose);
        const {id} = path.pageAt(t);
        for (const [name, paper] of Object.entries(papers)) paper.mesh.visible = name === id;
        for (const line of lines) line.show(line.id === id ? path.after(id, line.at, t) : 0);
        const tone = id === 'tail' ? 3 : id === 'turn' ? 2 : PAPER[id] === C.yellow ? 0 : 1;
        source.forEach((one, i) => one.show(i === tone ? 1 : 0));

        const drawn = id !== 'ask' && id !== 'rule';
        chart.visible = drawn;
        if (!drawn) return;
        const onBlack = id === 'turn';
        const width = 0.7;
        const depth = Math.max(0.001, path.depth(t) * 9); // 转过去以后是一块一块的板，远处那几块才看得清
        const kept = 1 - path.strip(t);
        bars.uniforms.uSolid.value = raises.uniforms.uSolid.value = path.depth(t);
        for (let i = 0; i < 100; i += 1) {
          const now = after[i]! / YUAN;
          const was = before[i]! / YUAN;
          let height = now * path.grown(i, t);
          let paint = C.ink;
          if (id === 'mean' || id === 'tail') paint = after[i]! > facts.meanAfter ? C.ink : mix3(C.ink, C.quiet, path.sort(t));
          if (id === 'middle') paint = i === MIDDLE ? C.ink : C.quiet;
          if (onBlack) { height = was * kept; paint = C.past; }
          bars.set(i, barX(i), 0, height, width, depth, paint);
          // 最右边 5 块前后叠在一起，越靠前压得越暗，才数得出是五个人
          raises.set(i, barX(i), was * kept, onBlack ? now - was : 0, width, depth, mix3(C.yellow, C.ink, i < 95 ? 0 : (99 - i) * 0.1 * path.depth(t)));
        }
        bars.commit();
        raises.commit();
        raises.mesh.visible = onBlack;

        floor.set(barX(0) - 0.4, -0.22, -0.5, 99.8, 0.22);
        floor.mesh.visible = !onBlack;
        const line = path.line(t);
        const withLine = id === 'mean' || id === 'tail';
        average.mesh.visible = withLine && line > 0;
        average.set(barX(0) - 0.4, facts.meanAfter / YUAN - 0.14, 0.2, 99.8 * line, 0.28);
        averageLabel.show(withLine && line >= 1 ? 1 : 0);
        // 黄色只用来圈出「现在说的是谁」
        const sorted = path.sort(t);
        band.mesh.visible = id === 'middle' || (withLine && sorted > 0);
        if (id === 'middle') band.set(barX(MIDDLE) - 1.1, 0, -1, 2.2, 60);
        else band.set(barX(100 - facts.above) - 0.5, 0, -1, facts.above + 0.05, 460 * sorted);
        first.show(onBlack ? 0 : path.after('people', 0.06, t));
        last.show(onBlack ? 0 : path.after('people', 0.44, t));
        for (const tick of ticks) {
          const shown = id === 'tail';
          tick.line.mesh.visible = shown && !path.after('tail', 0.74, t);
          tick.line.set(barX(99) - 58, tick.y - 0.07, -2, 70, 0.14);
          tick.text.show(shown && tick.y > pose.eye[1] - 17 ? 1 - path.after('tail', 0.74, t) : 0); // 快滑出下边时收掉，不压到标注
        }
      },
      dispose() { for (const part of parts) part.dispose(); },
    };
  },
};
