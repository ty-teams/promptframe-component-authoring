/**
 * 一部片由什么组成。只有 Story 和 World 是必须的，长什么样、怎么拍都由片子自己定：
 * 机位可以连续走，也可以硬切；成像可以是电影感，也可以就是平的颜色。
 */
import type * as THREE from 'three';
import type {CreateHdrPass} from '@promptframe/component-kit/spatial-program';
import type {ComponentProps} from '../schema';
import type {V3} from './maths';
import type {Air} from './air';
import type {Frame} from './frame';
import type {Timeline} from './timeline';
import type {Enter, Joining} from './enter';
import type {Road} from './road';

export type {V3};

/**
 * 一个时刻，机位、光、动作、声音这些表里都是这两种写法：
 *   beat: 'stay', at: 0.3             「stay」这一段走到三成
 *   beat: 3, at: '碎了', later: -0.2   第 3 句旁白念到「碎」的那一刻，再早 0.2 秒。at 写 1 是这一句念完；这一句里第二处「碎了」写 '碎了#2'
 * 句子从 1 数。配好音之前照字数估，存下逐字时间以后照录音，见 README 的「跟着旁白的字走」。
 */
export type When = {beat: string | number; at: number | string; /** 再晚几秒，负数是提前 */ later?: number};

/** 一段。seconds 改了，后面的镜头、动作、光线、旁白和声音都会自己顺延。 */
export type Beat = {id: string; seconds: number; label: string};

/**
 * 连续镜头的一个机位：在哪一段的百分之几，眼睛和视线相对「主角」偏多少，视角多大。
 * 机位之间速度连续，写了 hold 的一行到了就停下。配 timeline.ts 的 createRig 用。
 */
export type CameraKey = When & Hold & {eye: V3; /** 看着哪、视角多大。不写就照上一行；头一行也不写，是看着主角、35 度 */ look?: V3; fov?: number; /** 机身往右压多少度，不写是 0 */ roll?: number};
/** 停和收，几张机位表都能写。停的是镜头，不是画面：这几秒里主角接着动，字在这时候出 */
export type Hold = {/** 停几秒，要紧话在这时候说，常用 4 到 6 */ hold?: number; /** 停下来之前几秒刹住。不写就是顺的：在一个地方里走，后六成慢慢收；过门、分镜头，最后 1.6 秒才刹。.8 是猛地收住 */ land?: number};

/**
 * 镜头表的一条：从哪一刻换进来，一直用到下一条。写了 to 就从 from 匀速走到 to，不写就是锁死；再写 hold: 3，就是早三秒走到，停住。
 * enter 是怎么换进来：'whip' 甩、'crash' 撞、'into' 钻进去、'out' 退出来，都在 enter.ts。不写是硬切。
 * 配 timeline.ts 的 createShots 用。
 */
export type Framing = {eye: V3; look: V3; fov: number; /** 画面的上方朝哪，不写就是正上方 */ up?: V3; /** 机身往右压多少度 */ roll?: number; /** 最近、最远能看到哪，照 from 的 */ near?: number; far?: number};
export type Shot = When & Hold & {from: Framing; to?: Framing; /** 画面的上方朝哪，正俯视时要写 */ up?: V3; /** 怎么换进来，不写是硬切 */ enter?: Enter; /** 起步和收尾放软几成，0 是匀速，1 是全程缓入缓出 */ soft?: number};

/** 某一刻的天光，中间平滑过渡。颜色是线性值，可以大于 1。 */
export type LightKey = When & {
  /** 主光的高度角，度 */
  sun: number;
  sunColor: V3;
  /** 头顶、远处、主光周围的颜色 */
  zenith: V3;
  horizon: V3;
  glow: V3;
  /** 贴地雾的浓度 */
  fog: number;
};

/** 一盏灯，写法和各项的意思在 lamps.ts 开头 */
export type Lamp = {at: V3; /** 不写就是四面都照 */ aim?: V3; color: V3; power: number; size: number; beam?: number};

/** cinema.ts 的调色 */
export interface Grade {
  exposure: number;
  bloom: number;
  /** 四角比正中暗几成，照看得见的亮度算：0.16 是暗一成六。棚拍 0.08 就够，白天 0.16，夜里、海上 0.34 */
  vignette: number;
  grain: number;
  saturation: number;
  /** 运动模糊的快门开合，0.5 是电影常用值，镜头很快时收小 */
  shutter: number;
  /** 物体缝隙和接触处的暗，0 是不算。实体多的世界用 0.8 左右 */
  contact: number;
  /**
   * 最深的缝里还剩多少光，红绿蓝各几成。不写时只有影子里的缝会暗，太阳晒着的地方照旧，像真的街和田。
   * 写了，晒着的缝也一样暗下去，楼和街就像摆在桌上的模型，小东西也贴得住地面。
   * 纸和木头写 [.2, .15, .13]：缝里的光要在两边的面上弹好几次，只剩一两成，每弹一次又染上一点纸的暖色，所以红留得最多。
   * 灯箱、火苗这些自己发光的，glow 写到 14 以上就不受它影响
   */
  crevice?: V3;
  /** 主光穿过空隙时的光束，0 是没有 */
  rays: number;
  /** 暗部偏蓝绿、亮部偏暖的程度。不写是 1，0 是不偏色 */
  tone?: number;
  /** 多亮才发光，场景里的线性亮度，1 到 3。写了就只有亮处泛光，暗处保持干净，bloom 可以开到 0.3 以上；不写是整幅一起柔化 */
  bloomFrom?: number;
  /** 亮处怎么收。不写是 soft：白的东西照得再亮也带着光的颜色，亮面暖、影子冷才看得出来；film 早早压平、泛白，更像老胶片；plain 几乎不动颜色，只把最亮的一截收一收，纸面、印刷品、平着打光的东西用它，白就是写的那个白 */
  curve?: 'soft' | 'film' | 'plain';
  /** 一大片都过亮时（晒着的白墙、雪地、白漆）自己收多少曝光，里面的明暗和纹理才留得住。只管太阳直接照着的实物，灯、发光的、文字页的底不动。不写是 0.5，0 是不收 */
  hold?: number;
  /** 反差。不写是 1，1.1 到 1.3 更硬朗 */
  contrast?: number;
  /** 暗部、亮部各乘一个颜色，[1, 1, 1] 是不偏 */
  shadows?: V3;
  highlights?: V3;
}

/** 声音表里的时刻：['stay', 0.3]，或者 [3, '碎了', -0.2]，意思和上面的 When 一样 */
export type Moment = readonly [beat: string | number, at: number | string, later?: number];
/**
 * 声音响在哪里，只换直达声后面垫的回声：
 *   under  水下。不光是回声，整条声音一下子闷下去，换到别处再亮回来。写镜头进水、出水的那一刻
 *   ear    贴着耳朵，一点回声没有。凑近看、屏住气、心里话
 *   cabin  铁皮小屋、车厢，半秒，发亮
 *   tube   长筒、楼梯井、隧道，五秒，低低地哼。短声排得密就会糊，留给一下一下的声音
 *   field  旷野，很闷，回声晚到将近 0.1 秒
 *   hall   大屋子，一秒半。不写就是它
 */
export type Space = 'under' | 'ear' | 'cabin' | 'tube' | 'field' | 'hall';
/** 一群东西一直在动，都是真录音：gallop 马群奔跑，march 一队人的脚步，armour 铠甲和皮带的碎响。fade 只有它们认，along 里的 gain 真录音的 layers 都认：越响越亮，风和海一浪一浪靠它 */
type Crowd = {
  kind: 'gallop' | 'march' | 'armour';
  /** 沿途几刻离镜头多远、偏哪边，中间自己过渡。far 0 是跟前，1 是远得只剩闷响；pan -1 左 1 右；gain 再乘多少 */
  along?: {at: Moment; far?: number; pan?: number; gain?: number}[];
  /** 用几秒收尾，不写是 0.8。写 0.05 就是戛然而止 */
  fade?: number;
};
/** 声音表。sound/make_sound.py 照着它合成一条，只有 recordings 例外：那是现成的声音，tools/plan.mjs 直接排进 spec.json */
export type Sound = {
  /** 从某一刻起人在哪里，到下一行为止。已经响起的声音在原来的地方拖完；pads 是配乐，不跟着变 */
  spaces?: {from: Moment; kind: Space}[];
  /** 持续的底噪。gain 写两个数，就从前一个慢慢变到后一个；follow 大于 0 时，镜头越快声音越大 */
  layers: ({kind: 'wind' | 'stream' | 'waves' | 'rumble' | 'hum' | 'rain' | 'air' | /** 大事要来的那种不安：画面还是晴天，声音先紧张。0.2 只有一条很低的音垫着；七八秒里涨到 1，几条差半音的音冒出来互相打架，越响越拧。到 to 那一刻一下子断，对准撞上的那一刻最空 */ 'dread' | /** 玻璃珠滚过木头，真录音。越响滚得越快 */ 'roll' | /** 真录的风，比 wind 自然 */ 'breeze' | /** 旷野、山谷里的长风，又低又匀，没有叶子响 */ 'valley' | /** 真录的海浪 */ 'sea' | /** 水听器录的水下 */ 'deep' | /** 真的气泡，咕噜噜往上冒 */ 'gurgle' | /** 活塞飞机的发动机，真录音。用 pitch 让它跟着飞：俯冲往上拔，改平落回来，拉起时加油门 */ 'engine' | /** 真的急流：瀑布、船身犁开水、浮筒擦水，pitch 小于 1 是远处的大瀑布，大于 1 是贴着耳朵的水花 */ 'rapids' | /** 笔尖写在纸上，写写停停 */ 'pen' | /** 夜里安静的屋子，窗外很远有一点风 */ 'room' | /** 风从高草里过，整条铺到底，一浪一浪写在 along 的 gain 里，和 grass.ts 的 gusts 对上时刻 */ 'grass' | /** 风从树冠里过，满树叶子响。用法同 grass；光枝的时候没有它，叶子长出来才慢慢有 */ 'leaves' | /** 远处几只鸟，晴天、清早、野外 */ 'birds' | /** 一张纸、一面旗在风里扑扇。风多大写多响 */ 'flutter' | /** 纸、帆、篷布被风绷紧了，一秒抖十几下。pitch 往上走就是越绷越紧 */ 'taut' | /** 缝纫机一直走，真录音，十二秒才重来，每秒 7 下，两下一针。走走停停、远近都用 along 写，别切成一小截一小截地放，像玩具 */ 'sewing' | /** 一大群翅膀，扑棱棱的一片。镜头钻进去写响，pitch 往下走就是慢下来 */ 'wings' | /** 几百只椋鸟远远地叫成一片 */ 'starlings' | /** 汤锅开了，咕嘟咕嘟，铺多长都行。远看 0.3，凑近锅边 1 */ 'boil' | /** 下油锅、煎东西，滋啦一片。from 就是下锅那一下，gain 从大往小写才像刚下去 */ 'sizzle' | Crowd['kind']; from: Moment; to: Moment; gain: number | [from: number, to: number]; follow?: number; /** 真录音才有（roll 除外）：几个时刻各放快几倍，1 是原来的调子 */ pitch?: [at: Moment, times: number][]} & Omit<Crowd, 'kind'>)[];
  /** 落在某个动作上的短声 */
  hits: {kind: 'splash' | 'drop' | 'thud' | /** 一沉，胸口一空的低音，拖两秒多。放在最大那一下之前三秒，中间什么都别放 */ 'sub' | 'chime' | 'click' | 'whoosh' | 'knock' | 'slide' | 'drum' | 'paper' | /** 木夹子弹开，短短一声 */ 'peg' | /** 一只鸟贴着脸飞过去，扑扑几下 */ 'flit' | /** 大木头慢慢吃劲，低低一声：木船、桅杆、老房梁。三条真录音长短不同，隔两三秒一声就够 */ 'groan' | /** 一个浪头哗地拍在硬面上，淌下来 */ 'surge' | 'rip' | 'fold' | 'crease' | /** 一张薄纸折过去、压平，完整的一声，约一秒。折厚了用 paper 加 fold */ 'smooth' | /** 热汤、热茶浇进碗里，两秒多，自己收住 */ 'pour' | /** 连着切四刀，一整串 3.85 秒，at 是开头。刀落到砧板在 at 之后 0.31、1.54、2.56、3.64 秒，画面里的刀照着落；刀刃碰到菜各早 0.2 秒 */ 'chop' | /** 碗、杯子轻轻搁到木桌上 */ 'dish' | /** 一叠厚纸、硬纸板使劲压，压不动，闷闷地响 */ 'squeeze' | /** 手扯一下布、放下来，布蹭布，不到一秒 */ 'cloth' | /** 竖琴，真录音，用 note 写音高 */ 'pluck' | /** 轻触三角钢琴，真录音，用 note 写音高，和弦写成几条 */ 'piano' | 'tine' | /** 轻轻弹一下酒杯，真录音，用 note 写音高 */ 'glass' | /** 大家伙扎进水里，咕咚 */ 'plunge' | /** 破水而出，哗的一片 */ 'breach' | /** 平平地拍一下水面又弹起来，打水漂、浮筒擦水 */ 'skip' | /** 在水里划一下、摆一下尾巴，很软 */ 'swish' | /** 银币落在木桌上，转几圈停住 */ 'coin' | /** 一枚币搁到另一枚上，叮 */ 'clink' | /** 旧钟走一下，一秒排一个 */ 'clock' | /** 提灯、招牌在铁钩上晃一下，磨一声 */ 'hook' | /** 呼地喷一口气 */ 'breath' | /** 骨牌、木牌，脆而短 */ 'tile' | /** 一本书拍下去，闷 */ 'book' | /** 木门、木板，空腔里咚一声，门框再吱一下 */ 'door' | /** 石头、水泥硬碰硬，带碎渣 */ 'stone' | /** 很重的东西陷进沙土，低音慢慢散掉，沙石落一阵 */ 'slump' | /** 砸下来，带滚动和碎屑 */ 'boom' | /** 要倒没倒的吱呀 */ 'creak' | /** 往上拔，到 at 那一刻收住。写了 size，越大拔得越久，六十米的 2.3 秒 */ 'riser' | /** 一块小牌、一页纸轻轻翻过去，很小，要几十声连起来 */ 'flick' | /** 一整队人踏上一步 */ 'tramp' | /** 马喷鼻 */ 'snort' | /** 马嘶 */ 'neigh'; at: Moment; gain: number; /** 多高的东西在响，米。不写当它是手边的小东西，door、stone、slump 照平常见到的大小来；门 2，石碑 12，楼 30，越大越低、越闷、拖得越长 */ size?: number; /** 只有 pluck（弦）、tine（钢片）、glass（酒杯）用：音高，Hz */ note?: number; /** 只有 flick 用：偏哪边，-1 左到 1 右 */ pan?: number; /** 这一声响在别处，例如人在走廊，门在楼梯井那头关上 */ space?: Space}[];
  /** 一段时间里细碎的声音 */
  sprinkles: {kind: /** 风吹着沙子跑，perSecond 十来粒 */ 'sand' | 'sparkle' | 'bubbles' | 'ticks' | /** 撕纸的一粒一粒，要自己定快慢时用，perSecond 二三十到七十；只要一声撕，hits 里排一个 rip */ 'rip'; from: Moment; to: Moment; perSecond: number; gain: number}[];
  /** 很淡的长音，把各段连成一口气。notes 是音高，单位 Hz */
  pads: {from: Moment; to: Moment; notes: number[]; gain: number}[];
  /**
   * 现成的录音和配乐，asset 写素材地址，gain 最大是 1。
   * 短的一声写 at。onset 是「那一下」在录音里的第几秒，写了，它就正好落在 at 上，前面的起势照样听得到。
   * 一直铺着的写 from、to，不够长会循环，两头各用 fade 秒淡入淡出（不写是 0.5）。skip 是从录音的第几秒放起；duck 是念旁白时压到几成，不写是 0.35，写 1 就不让。
   */
  recordings?: ({asset: string; gain: number} & ({at: Moment; onset?: number} | {from: Moment; to: Moment; fade?: number; skip?: number; loop?: boolean; duck?: number}))[];
};
/** 一句旁白的录音，由 tools/plan.mjs 写在 film/voice.ts 里：多长，每个字从第几秒念起 */
export type Voice = {text: string; seconds: number; words: [word: string, at: number][]};

export type Story = {
  title: string;
  description: string;
  /** 画幅，不写是横屏。改了要跑一次 tools/plan.mjs */
  frame?: Frame;
  beats: Beat[];
  /** 画面里的字。键名随意，在作品 props 的 words 里可以改 */
  words: Record<string, string>;
  /** seconds 先写预估。voice 里有这一句的录音就照录音，不用回来改；没有的，照抄配音返回的 durationSeconds，别四舍五入 */
  narration: {beat: string; offset: number; seconds: number; text: string}[];
  /** 配好的旁白，照文字和 narration 对上 */
  voice?: Voice[];
  sound: Sound;
};

/** shot 是第几个镜头。两帧的 shot 不同就是硬切，运动模糊和 plan.mjs 都靠它分辨有意的切 */
export type CameraPose = {eye: V3; look: V3; up: V3; fov: number; shot?: number; /** 最近、最远能看到哪，不写是 0.05 和 2600 */ near?: number; far?: number; /** 甩得多猛，0 到 1，糊跟着拉长。joins.ts 自己会写 */ whip?: number;
  /** 过曝几倍，成像自己乘上去 */ over?: number; /** 正在换画面，怎么合成。镜头表的 enter 会写 */ join?: Joining; /** 这个镜头是怎么进来的，plan.mjs 照它写时间表 */ enter?: string};
export type Light = {sun: V3; sunColor: V3; zenith: V3; horizon: V3; glow: V3; fog: number;
  /** 太阳照亮的地面、桌面映到旁边东西背光面和底下的颜色。createFloor 写进 shadow.cover 就自动有，用它的 color；地上另画了别的颜色时填平均色，雪地 [.8, .85, .9]，草地 [.12, .2, .05] */ bounce?: V3;
  /** 影子里、背光的地方是什么颜色、多亮，照一块朝天的白板说。晴天室外偏蓝 [.34, .48, .8]，屋里 [.5, .5, .56]。亮面暖、影子冷就靠它；不写照天的颜色算 */ shade?: V3;
  /** 天边往上十度那条浅带，晴天是浅蓝 [.52, .7, .9]。写了，天就照 horizon、mid、zenith 三段画，zenith 直接写头顶看到的蓝 [.13, .31, .66]，shade 不写就取头顶和浅带的中间色 */ mid?: V3;
  /** 太阳先穿过一层东西再照进来，画面里不用真摆树和窗 */ gobo?: Gobo;
  /** 空气也能一刻一个样：雾起了、散了，或者这个镜头比别的浑。只写要变的，别的照 world.air */ air?: Partial<AirSettings>};

/** leaves 是树叶漏下来的碎光斑，会自己轻轻晃；window 是窗格的方影。一大块干净的面加上它，立刻有远近、有时辰 */
export type Gobo = {by: 'leaves' | 'window'; /** 一个光斑、一格窗多大，世界单位 */ size: number; /** 挡掉几成光，不写 .7 */ much?: number; /** 边有多软，按 size 的几成算 */ soft?: number; /** 顺着光看过去往右、往上挪多少。跟着时间变，影子就慢慢爬 */ at?: [number, number]; /** 转多少度 */ turn?: number; /** window 用：两扇窗之间几格宽的墙，不写 1.6；写 0 是一整面玻璃，只有窗棂的细影 */ wall?: number; /** window 用：窗开在哪面墙上，写墙朝哪边，屋里的后墙是 [0, 0, 1]。影子照真窗落：和墙平行的面上窗格方方正正，地上拉成长条，at 就是窗在墙上的位置。不写是正对着光的一扇窗，光斜了窗格会歪 */ face?: V3};

/** 由时间算出来的一切。必须是时间的纯函数，不能记住上一帧。 */
export type Path = {
  timeline: Timeline;
  /** seenFrom 有两处用得到。世界自己在缩放时（见 zoom.ts）：t 时刻的机位，换成 seenFrom 那一刻的坐标来写；换画面时（见 joins.ts）：照 seenFrom 那一刻的镜头来算。运动模糊靠它才不会错位、不会断 */
  cameraAt(t: number, seenFrom?: number): CameraPose;
  /** 用到带光的零件（solids、floor、water、sky）时才要给 */
  lightAt?(t: number): Light;
  /** 桌面、室内、夜里的灯，最多四盏，前两盏有影子，见 lamps.ts */
  lampsAt?(t: number): Lamp[];
  /** 主角在哪。平台上可以拿它来对齐，没有就不写 */
  subjectAt?(t: number): V3;
  /** 镜头走的是一条路时把它一起交出来，门里那一边才画得出来，见 road.ts */
  road?: Pick<Road, 'openings' | 'stand' | 'cornersOf' | 'crossings'>;
  /** 幕与幕接着换过去的那几处，scenes.ts 自己会写，plan.mjs 照它列时刻 */
  changes?: {by: string; at: number}[];
};

export type Stage = {
  three: typeof THREE;
  seed: number;
  words: Record<string, string>;
  air: Air;
  /** 四通道无缝噪声：r 大块、g 中块、b 细碎、a 柔和 */
  noise: THREE.Texture;
  /** 噪声 g 通道的坡度，bumped 用它 */
  slope: THREE.Texture;
  /** world.pictures 里写的图，按名字取。做成像的 extras 里是空的 */
  pictures: Record<string, THREE.Texture>;
  /** world.clips 里写的视频，画面自己跟着时间走。开拍前读不到宽高，别按它定尺寸 */
  clips: Record<string, THREE.Texture>;
  /** world.models 里写的模型，按名字取，交给 createModel */
  models: Record<string, Model>;
};
export type Model = {scene: THREE.Object3D; clips: THREE.AnimationClip[]};

/** 体积：云、烟、雾团。glsl 里要写 vec4 marchVolume(vec3 eye, vec3 ray, float stop, float jitter)，返回颜色和透过率 */
export type Volume<P extends Path> = {
  glsl: string;
  uniforms: Record<string, {value: unknown}>;
  /** 镜头玻璃上沾着的东西，比如停在水线上那一道水边。要写 vec2 throughGlass(vec2 uv, out vec4 skin)：返回这一点改去看画面的哪里；skin 前三个数是加上去的颜色，第四个是后面的画面留几成 */
  glass?: string;
  /** 返回这一刻要不要画 */
  update(path: P, t: number): boolean;
  dispose?(): void;
};
/** 透镜：水滴、玻璃珠。会折射背后的真实画面。light 是它自己的光色，不写就借太阳光的颜色 */
export type Lens<P extends Path> = (path: P, t: number) => {position: V3; radii: V3; glint: number; light?: V3} | undefined;

/**
 * 空气：haze 是每单位距离变灰多少，能看多远就写几分之一；veil 是薄云，disc 是日轮，stars 是星星，都是 0 到 1。
 * thick 是这层霾有多厚：写了，越高的地方空气越透，远处的海和天化成一片。镜头要升到高处时写，按米算是 1500 左右，贴着水面的薄雾写几十；不写就是处处一样灰。
 * clouds 是大朵的云有多满，0 到 1 是一朵朵，2 是满天，朝太阳的一面亮，背面灰，会慢慢飘。太阳贴着天边时云压成一层，只有天边那道缝是亮的。
 * 它只画在天上，镜头要钻进云里用 billow.ts。
 */
export type AirSettings = {haze: number; veil: number; disc: number; stars: number; thick?: number; clouds?: number};
/** 成像：场景画完之后怎么变成最后的画面。现成的有 plain.ts（不加任何东西）和 cinema.ts（电影感），也可以自己写一个 */
type Pass = CreateHdrPass<ComponentProps>;
export type Look<P extends Path> = ((world: World<P>) => (...input: Parameters<Pass>) => Awaited<ReturnType<Pass>>) & {/** 贴在镜头上的版面由它最后盖上去，字才清楚、颜色才准。cinema、plain 都是；自己写的成像调一次 layPages（page.ts）再写上，不写，版面就和世界里的东西一起画 */ pages?: boolean};

export type World<P extends Path = Path> = {
  story: Story;
  /** 要用的图片、视频和模型（.glb），写 public/ 里的文件名。取用时的名字是去掉扩展名的部分 */
  pictures?: string[];
  clips?: string[];
  models?: string[];
  /** 片子自带的字体（.woff2、.ttf、.otf），createText 的 family 写它的名字 */
  fonts?: string[];
  /** 不写就是没有空气的影响，适合台面、图表、剖面 */
  air?: AirSettings;
  createPath(timeline: Timeline): P;
  build(stage: Stage): {
    /** 正常画的物体 */
    objects: THREE.Object3D[];
    /** 在云、透镜和运动模糊之后才画：光点，还有跟着镜头走、不能被抹糊的东西 */
    front?: THREE.Object3D[];
    /** 每帧更新。height 是画面高度，光点大小按它算 */
    update(path: P, t: number, height: number): void;
    resize?(width: number, height: number): void;
    dispose(): void;
  };
  look: Look<P>;
};
