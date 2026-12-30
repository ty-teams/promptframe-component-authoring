#!/usr/bin/env python3
"""照片子的 sound 表合成一条环境与音效轨：48kHz 立体声，只用 Python 自带的库。大多是现算的，折纸撕纸用 paper/ 里的真录音，骨牌、书、门、石头的碰撞，珠子滚过木头、风和玻璃、水花、大鼓、钟琴、竖琴、钢琴的单音用 knocks/ 里的，马群、队伍、铠甲用 battle/ 里的。

  node --import ./tools/ts.mjs tools/plan.mjs                                  # 先算出 dist/cues.json
  python3 sound/make_sound.py dist/cues.json dist/sound.wav

时间都从 cues.json 读，和画面是同一份节拍，改了停留时长，声音跟着顺延。
旁白说话时自动压低约 8 分贝，和人声撞在一起的那段频率再多让一点，说完再回来。随机数固定了种子，同一份时间表每次结果一样。
想换声音，改片子的 sound 表；这里只有「每种声音怎么发出来」。
"""
import json
import math
import random
import sys
import wave
from array import array
from pathlib import Path

RATE = 48000
cues = json.load(open(sys.argv[1], encoding='utf-8'))
SOUND = cues['sound']
TOTAL = cues['seconds']
N = round(TOTAL * RATE)
BEAT = {b['id']: b for b in cues['beats']}
rng = random.Random(20261223)


def at(moment):
    if not isinstance(moment, list):  # 写成某句旁白某个字的，plan.mjs 已经换成第几秒
        return moment
    beat, part = moment
    return BEAT[beat]['start'] + BEAT[beat]['seconds'] * part


def smooth(a, b, t):
    if b <= a:
        return 1.0 if t >= a else 0.0
    u = min(1.0, max(0.0, (t - a) / (b - a)))
    return u * u * (3 - 2 * u)


def window(a, b, t, rise=0.8, fall=0.8):
    """从 a 到 b，两头缓进缓出"""
    room = (b - a) / 2
    return smooth(a, a + min(rise, room), t) * (1 - smooth(b - min(fall, room), b, t))


# ---------------------------------------------------------------- 镜头快慢：0 是停住，1 是全片里很快的时候
SPEED = cues['speed']
FAST = sorted(SPEED)[int(len(SPEED) * 0.9)] or 1.0


def pace(t):
    i = min(len(SPEED) - 1.001, max(0, t * cues['fps']))
    k = int(i)
    return min(1.6, (SPEED[k] + (SPEED[k + 1] - SPEED[k]) * (i - k)) / FAST)


def controls(function, step=240):
    """每 5 毫秒取一次值，中间直线过渡，听不出台阶"""
    points = [function(i * step / RATE) for i in range(N // step + 2)]
    out = array('f', bytes(4 * N))
    for i in range(N):
        k, r = divmod(i, step)
        out[i] = points[k] + (points[k + 1] - points[k]) * r / step
    return out


def silence():
    return array('f', bytes(4 * N))


dry = [silence(), silence()]
wet = [silence(), silence()]  # 送进混响的部分


# ---------------------------------------------------------------- 声音响在哪里。没写 spaces 就全在 hall，下面这些都用不上
# 每个空间：回声拖几秒、高频留多少（越小越闷）、多响、晚到几秒、回声隔多少个采样、打散、自己会哼的音（Hz、几秒、多响）
SPACES = {
    'cabin': (0.55, 0.85, 1.8, 0.0, (431, 557, 691, 823), (149, 53), ((94, 0.5, 0.3), (139, 0.4, 0.2), (322, 0.3, 0.1))),
    'tube': (5.6, 0.5, 1.8, 0.0, (1427, 1877, 2411, 3011), (401, 131), ((47, 5.0, 0.7), (71, 4.4, 0.6), (118, 3.4, 0.4), (163, 2.6, 0.28), (241, 2.0, 0.16))),
    'field': (2.2, 0.2, 1.2, 0.05, (1993, 2339, 2741, 3163), (523, 179), ()),
}
EVEN = 0.35  # 同一间屋子里，每种短声送进回声的一样多；只有 hall 里每种声音自带多少
moves = sorted((at(one['from']), one['kind']) for one in SOUND.get('spaces', []))
used = {kind for _, kind in moves} | {hit.get('space', 'hall') for hit in SOUND['hits']}
rooms = {kind: [silence(), silence()] for kind in SPACES if kind in used}
rooms['hall'] = wet
DRY = 0.35  # knocks/ 里的录音自带一点屋子的回声，再照样送一遍就重影，听着像鼓，只送这么多
bed = [silence(), silence()] if moves else wet  # 底噪一直在响，先放在一起，再按时间分给各个空间
here = None  # 正在排的这个短声自己写了 space
lean = 0  # 正在排的这个短声偏哪边，-1 左到 1 右


def place(t):
    return next((kind for start, kind in reversed(moves) if t >= start), 'hall')


def room(start, send):
    """从 start 响起的一声：回声进哪一路，送多少。整声都算在它响起时的地方，换了地方，尾巴照旧拖完"""
    kind = here or place(start)
    return (rooms[kind], EVEN) if kind in SPACES else (wet, send if kind == 'hall' else 0.0)


# ---------------------------------------------------------------- 底噪：滤过的噪声
def noise_layer(begin, end, gain, cutoff, resonance, seed, send=0.0):
    """gain 和 cutoff 是时间的函数。左右声道用不同的噪声，听起来才开阔。"""
    level = controls(gain)
    pitch = controls(lambda t: 2 * math.sin(math.pi * min(cutoff(t), 7000) / RATE))
    first, last = max(0, int(begin * RATE)), min(N, int(end * RATE))
    for side in (0, 1):
        draw = random.Random(seed + side).random
        low = band = 0.0
        out, tail = dry[side], bed[side]
        for i in range(first, last):
            f = pitch[i]
            low += f * band
            band += f * (draw() * 2 - 1 - low - resonance * band)
            v = band * level[i]
            out[i] += v
            if send:
                tail[i] += v * send


def gust(t, seed):
    return 0.5 + 0.5 * math.sin(t * 0.9 + seed) * math.sin(t * 0.37 + seed * 2.1)


def swell(t):
    """海浪一起一落，涌上来快、退下去慢"""
    u = (t / 4.3) % 1.0
    return smooth(0, 0.32, u) * (1 - smooth(0.32, 1.0, u))


# 每种底噪：响度、音色（截止频率）、共振、混响
LAYERS = {
    'wind': (lambda t, p: 0.10 + 0.05 * gust(t, 1.0) + 0.42 * p ** 1.2, lambda t, p: 260 + 620 * p + 90 * gust(t, 3.0), 0.75, 0.0),
    'stream': (lambda t, p: 0.13 + 0.05 * gust(t * 5, 1.7), lambda t, p: 900 + 500 * gust(t * 4, 0.4), 0.8, 0.12),
    'waves': (lambda t, p: 0.07 + 0.24 * swell(t), lambda t, p: 420 + 1100 * swell(t), 1.1, 0.2),
    'rumble': (lambda t, p: 0.6, lambda t, p: 66 + 18 * gust(t, 0.6), 0.7, 0.15),
    'hum': (lambda t, p: 0.10 + 0.03 * gust(t, 2.2), lambda t, p: 130 + 30 * gust(t, 1.1), 0.35, 0.1),
    'rain': (lambda t, p: 0.09, lambda t, p: 5200, 1.1, 0.0),
    'air': (lambda t, p: 0.05 * (0.5 + gust(t, 5.0)), lambda t, p: 2300 + 600 * gust(t, 2.0), 0.9, 0.5),
}
def growing(gain, a, b):
    """一个数就一直这么响；两个数是从前一个匀匀地涨到（落到）后一个"""
    if not isinstance(gain, list):
        return lambda t: gain
    low, high = (max(one, 1e-3) for one in gain)
    return lambda t: low * (high / low) ** min(1, max(0, (t - a) / (b - a)))


for number, layer in enumerate(SOUND['layers']):
    if layer['kind'] not in LAYERS:
        continue
    level, color, resonance, send = LAYERS[layer['kind']]
    a, b, follow = at(layer['from']), at(layer['to']), layer.get('follow', 0)
    loud = growing(layer['gain'], a, b)

    def moving(t, follow=follow):
        return pace(t) * follow if follow else 0.35

    noise_layer(a, b, lambda t: level(t, moving(t)) * loud(t) * window(a, b, t), lambda t: color(t, moving(t)), resonance, 11 + number * 10, send)
TAPES, LAST = {}, {}


def recorded(name):
    if name not in TAPES:
        path = next(Path(__file__).parent.glob(f'*/{name}.wav'))
        with wave.open(str(path)) as source:
            TAPES[name] = source.getframerate(), array('h', source.readframes(source.getnframes())), DRY if path.parent.name == 'knocks' else 1
    return TAPES[name]


def tape_layer(name, begin, end, gain, speed, skips, send, cutoff=None, pan=None):
    """一条首尾相接的录音一直放下去。gain 和 speed 是时间的函数，skips 是左右声道各从第几秒放起，错开才开阔。cutoff 是高过多少 Hz 就滤掉，pan 是 -1 左到 1 右"""
    rate, data, _ = recorded(name)
    level, quick, size = controls(gain), controls(speed), len(data)
    for side in (0, 1):
        p, out, tail = skips[side] * rate % size, dry[side], bed[side]
        lean = controls(lambda t: math.sqrt(max(0, 1 + (2 * side - 1) * pan(t)))) if pan else None
        dull = controls(lambda t: 1 - math.exp(-2 * math.pi * cutoff(t) / RATE)) if cutoff else None
        soft = soft2 = 0.0
        for i in range(max(0, int(begin * RATE)), min(N, int(end * RATE))):
            k = int(p)
            v = (data[k] + (data[k + 1 if k + 1 < size else 0] - data[k]) * (p - k)) / 32768 * level[i]
            if lean:
                v *= lean[i]
            if dull:
                soft += dull[i] * (v - soft)
                soft2 += dull[i] * (soft - soft2)
                v = soft2
            out[i] += v
            tail[i] += v * send
            p = (p + quick[i] * rate / RATE) % size


def roll(a, b, gain, follow, pitch):
    """玻璃珠滚过木头：越响滚得越快，调子跟着高；每转一圈咕噜一下"""
    loud, most, turned = growing(gain, a, b), max(gain) if isinstance(gain, list) else gain, [0.0]
    speed = lambda t: 0.62 + 0.5 * (loud(t) / most) ** 0.5
    for _ in range(N // 240 + 2):  # 每 5 毫秒记一次转到哪了
        turned.append(turned[-1] + 0.005 * 8 * speed(len(turned) * 0.005))
    spin = lambda t: 1 + 0.45 * math.sin(2 * math.pi * turned[min(len(turned) - 1, int(t * 200))])
    tape_layer('roll-1', a, b, lambda t: 0.3 * loud(t) * spin(t) * window(a, b, t), speed, (0, 0.004), 0.05)


def ease_along(rows, name, usual):
    """沿途几刻各是多少，中间平滑过渡"""
    points = [(at(row['at']), row.get(name, usual)) for row in rows]

    def value(t):
        k = sum(1 for start, _ in points if start <= t)
        if k in (0, len(points)):
            return points[min(k, len(points) - 1)][1]
        (a, low), (b, high) = points[k - 1], points[k]
        return low + (high - low) * smooth(a, b, t)
    return value


# 一群东西：同一条录音错开位置、换个快慢叠几层，听着才是一群，也听不出在重复。头一层放得最清楚，左右几乎同时到，后面的垫着。每层：录音、快慢、左右声道各从第几秒放起、多响
CROWDS = {
    'gallop': (('gallop-1', 1.0, (0, 0.011), 0.52), ('gallop-2', 1.07, (0.02, 0), 0.42), ('gallop-1', 0.82, (3.1, 5.6), 0.34)),
    'march': (('march-1', 1.0, (0, 0.013), 0.45), ('march-1', 0.88, (6.2, 2.3), 0.2)),
    'armour': (('armour-1', 1.0, (0, 2.7), 0.2),),
}


def crowd(kind, a, b, gain, along, fade):
    """离得远就轻、就闷，偏到哪边就从哪边来。along 一行都不写，就一直在眼前"""
    loud, rows = growing(gain, a, b), along or [{'at': a}]
    far, side, swell = ease_along(rows, 'far', 0), ease_along(rows, 'pan', 0), ease_along(rows, 'gain', 1)
    level = lambda t: loud(t) * swell(t) * 0.1 ** far(t) * smooth(a, a + 0.8, t) * (1 - smooth(b - fade, b, t))
    for name, quick, skips, share in CROWDS[kind]:
        # 快慢和轻重各自起伏，像过坡、换脚步：几层轮着领头，同一段再放到时节奏和高低都变了
        turn = lambda t: math.sin(0.83 * t / quick ** 2 + 17 * quick)
        tape_layer(name, a, b, lambda t: share * level(t) * (1 + 0.42 * turn(t)), lambda t: quick * (1 + 0.08 * math.sin(0.41 * t / quick + 9 * quick) + 0.05 * turn(t + 1)), skips, 0.02, cutoff=lambda t: 7000 * 0.07 ** far(t), pan=side)


def going(name, much, wide, own=0.85, rise=0.8):
    """一直响着的真录音。follow 大于 0 时，镜头越快越响，调子也往上走一点；写了 pitch，调子就照它走，越高也越响。
    写了 along，响度就照沿途那几刻的 gain 起伏，越响越亮、越轻越闷，风一浪一浪过来就靠它。wide 是左右耳错开几秒：水和风错开才开阔；发动机是一样东西，错开就糊，写 0"""
    def play(a, b, gain, follow, pitch, along=None):
        steady, push, cutoff = growing(gain, a, b), lambda t: pace(t) * follow, None
        loud = steady
        if along:
            swell, top = ease_along(along, 'gain', 1), max(one.get('gain', 1) for one in along)
            loud, cutoff = lambda t: steady(t) * swell(t), lambda t: 3200 + 6800 * (swell(t) / top) ** 1.4
        turn = ease_along([{'at': moment, 'pitch': times} for moment, times in pitch], 'pitch', 1) if pitch else lambda t: own + 0.25 * push(t)
        tape_layer(name, a, b, lambda t: much * loud(t) * (turn(t) if pitch else 1) * (1 - 0.6 * min(1, follow) + push(t)) * window(a, b, t, rise), turn, (a, a + wide), 0.05, cutoff)
    return play


def strings(name, pitch, many, dark):
    """现做一条能一直拖下去的长音，存成录音的样子：每个泛音都是挨得很近的五条，慢慢地互相错开，像一排琴在拉，不像蜂鸣器。六秒一圈，首尾接得上"""
    rate, long, draw = 8000, 6, random.Random(pitch).random
    rows = [(round(k * pitch * (1 + (n - 2) * 0.0035) * long) / long, 2 * math.pi * draw(), 0.35 ** abs(n - 2) * k ** -1.2 / (1 + (k * pitch / dark) ** 2)) for k in range(1, many + 1) for n in range(5)]
    line = [sum(loud * math.sin(2 * math.pi * f * i / rate + turn) for f, turn, loud in rows) for i in range(rate * long)]
    even = 5000 / math.sqrt(sum(v * v for v in line) / len(line))
    TAPES[name] = rate, array('h', (int(max(-32767, min(32767, v * even))) for v in line)), 1


def dread(a, b, gain, follow, pitch, along=None):
    """大事要来：轻的时候只有一条很低的音垫着；越响，差半音的那条低音和两条差半音的弦冒得越多，几条互相打架，听着就拧"""
    steady, swell = growing(gain, a, b), ease_along(along, 'gain', 1) if along else lambda t: 1
    loud = lambda t: steady(t) * swell(t)
    strings('dread-low', 36.7, 5, 90)
    strings('dread-high', 110.1, 9, 330)
    much = lambda share, more: lambda t: share * loud(t) * (loud(t) if more else 1) * window(a, b, t, 1.2, 0.12)  # 收得快：一直垫到撞上那一刻，断掉的那一下才空
    tape_layer('dread-low', a, b, much(1.3, False), lambda t: 1, (0, 0), 0.1)
    tape_layer('dread-low', a, b, much(0.7, True), lambda t: 16 / 15, (2.1, 2.1), 0.1)
    tape_layer('dread-high', a, b, much(0.5, True), lambda t: 1, (0, 2.7), 0.35)
    tape_layer('dread-high', a, b, lambda t: much(0.4, True)(t) * (0.55 + 0.45 * math.sin(0.31 * t)), lambda t: 1.06, (4.1, 1.3), 0.35)


REAL = {'roll': roll, 'dread': dread, 'breeze': going('breeze-1', 0.4, 3.3), 'sea': going('sea-1', 0.5, 2.3), 'deep': going('deep-1', 0.9, 2.5), 'gurgle': going('gurgle-1', 0.6, 1.9), 'engine': going('engine-1', 0.5, 0), 'rapids': going('rapids-1', 0.5, 1.5), 'pen': going('pen-1', 0.5, 0), 'room': going('room-1', 0.5, 1.5), 'grass': going('grass-1', 0.5, 2.6), 'valley': going('valley-1', 0.5, 2.7), 'leaves': going('leaves-1', 0.5, 2.2),
        'wings': going('wings-1', 0.6, 1.7), 'starlings': going('starlings-1', 0.5, 2.9), 'boil': going('boil-1', 0.42, 0, 1), 'sizzle': going('sizzle-1', 0.6, 0, 1, 0.05), 'birds': going('birds-1', 0.5, 0.012), 'flutter': going('flutter-1', 0.6, 0.02), 'taut': going('taut-1', 0.6, 0.012), 'sewing': going('sewing-1', 0.5, 0, 1)}
for layer in SOUND['layers']:
    if layer['kind'] in REAL:
        REAL[layer['kind']](at(layer['from']), at(layer['to']), layer['gain'], layer.get('follow', 0), layer.get('pitch'), *([layer['along']] if 'along' in layer else []))
    if layer['kind'] in CROWDS:
        crowd(layer['kind'], at(layer['from']), at(layer['to']), layer['gain'], layer.get('along'), layer.get('fade', 0.8))
for number, (start, kind) in enumerate([(-1.0, 'hall'), *moves] if moves else []):
    if kind in rooms:  # 换地方那一刻，用 0.06 秒从上一路挪到这一路，听不出接缝
        end = [*moves, (TOTAL + 1, None)][number][0]
        share = controls(lambda t: smooth(start, start + 0.06, t) * (1 - smooth(end, end + 0.06, t)))
        for side in (0, 1):
            source, target = bed[side], rooms[kind][side]
            for i in range(max(0, int(start * RATE)), min(N, int((end + 0.07) * RATE))):
                target[i] += source[i] * share[i]


# ---------------------------------------------------------------- 短声
HAND = 0.2  # 没写 size 的短声，听着都是手边这么高的东西
big = 1.0  # 正在排的这个短声，是手边东西的几倍大：10 是一扇门，100 是一栋楼


def tone(start, length, pitch, gain, attack=0.004, bend=0.0, pan=0.5, send=0.4, shape=5.0, overtone=0.0):
    """bend 大于 0 时音高往上翘，水滴的「叮咚」感来自这里"""
    # 东西大十倍，声音低将近一个八度，也响得更久、起得更慢。越往下越挪不动，42Hz 是底，再低喇叭放不出来
    if big != 1:
        pitch, length, attack = ((pitch * big ** -0.27) ** 4 + 42 ** 4) ** 0.25, length * big ** 0.22, attack * big ** 0.3
    grit = math.log10(big) if big > 1 else 0  # 大东西的低音带一点毛边，手机的小喇叭才听得见
    first = int(start * RATE)
    wet, send = room(start, send)
    left, right = math.cos(pan * math.pi / 2), math.sin(pan * math.pi / 2)
    phase = 0.0
    for k in range(max(0, -first), min(int(length * RATE), N - first)):
        t = k / RATE
        phase += 2 * math.pi * pitch * (1 + bend * (1 - math.exp(-t * 28))) / RATE
        v = math.sin(phase) + (overtone * math.sin(phase * 2.76) if overtone else 0)
        if grit:
            v = math.tanh(v * (1 + grit)) / math.tanh(1 + grit)
        v *= gain * min(1, t / attack) * math.exp(-shape * t / length)
        i = first + k
        dry[0][i] += v * left * (1 - send * 0.5)
        dry[1][i] += v * right * (1 - send * 0.5)
        wet[0][i] += v * left * send
        wet[1][i] += v * right * send


def burst(start, length, gain, bright, attack=0.003, decay=9.0, send=0.5):
    """一下噪声：水花、敲击、掠过"""
    dull = big ** -0.33  # 越大越闷，散得越慢
    bright, length, decay = min(1, bright * dull), length * big ** 0.25, decay * big ** -0.25
    first = int(start * RATE)
    wet, send = room(start, send)
    for side in (0, 1):
        hold = 0.0
        for k in range(max(0, -first), min(int(length * RATE), N - first)):
            t = k / RATE
            hold += (bright * math.exp(-t * 5) + 0.03 * dull) * (rng.random() * 2 - 1 - hold)
            v = hold * gain * min(1, t / attack) * math.exp(-t * decay)
            dry[side][first + k] += v
            wet[side][first + k] += v * send


SCALE = [293.66, 369.99, 440.0, 554.37, 659.26, 739.99, 880.0]  # 同一组音贯穿全片，听着才是一个世界


def splash(t, g):
    """石头落水：真录的水花三条轮着用"""
    tape(one_of('splash'), t, 1.05 * g, rng.uniform(0.9, 1.05), rng.uniform(0.42, 0.58), send=0.25)


def drop(t, g):
    """小东西落水：比 splash 小得多的一声，快收"""
    LAST['drop'] = 'plop-1' if LAST.get('drop') == 'splash-2' else 'splash-2'
    tape(LAST['drop'], t, 0.55 * g, rng.uniform(1.25, 1.45), rng.uniform(0.4, 0.55), send=0.6, edge=0.001, fade=4)


def knock(t, g):
    """木块落在桌上"""
    tape(one_of('wood'), t, 0.9 * g, rng.uniform(0.9, 1.06), rng.uniform(0.44, 0.54), send=0.12, edge=0.0005)


def slide(t, g):
    """一排木块在桌上推过去：沙的一声，到头轻轻磕两下"""
    pan = rng.uniform(0.42, 0.58)
    tape(one_of('push'), t, 0.29 * g, rng.uniform(0.92, 1.05), pan, edge=0.03)
    for i in (0, 1):
        tape(one_of('tock'), t + 0.42 + 0.09 * i + rng.uniform(0, 0.03), (0.12 - 0.05 * i) * g, rng.uniform(1.0, 1.2), pan, edge=0.001, fade=14)


def paper(t, g):
    """薄纸窸窣一声：手里一页纸蹭过去、抖一下"""
    tape(one_of('sheet'), t, 0.8 * g, rng.uniform(0.92, 1.08), rng.uniform(0.38, 0.62), send=0.1, edge=0.02)


def flit(t, g):
    """一只鸟从脸边上飞过去：扑扑扑几下，t 是最近的那一刻"""
    tape(one_of('flit'), t - 0.3, 0.8 * g, rng.uniform(1.15, 1.5), rng.choice([0.12, 0.88]), send=0.04, edge=0.22)


def peg(t, g):
    """木夹子弹开：短短一声木头响，夹嘴磕回去再轻轻一下"""
    pan = rng.uniform(0.4, 0.6)
    tape(one_of('peg'), t, 0.55 * g, rng.uniform(1.35, 1.5), pan, send=0.06, edge=0.0005, fade=22)
    tape(one_of('peg'), t + 0.045, 0.16 * g, rng.uniform(1.7, 1.85), pan, send=0.06, edge=0.0005, fade=30)


def tuned(family, t, gain, note, **more):
    """真乐器录的单音，照 note 变快变慢。family 里高低备了几条，拿最近的那条来变"""
    name, own = min(TUNED[family], key=lambda one: abs(math.log(note / one[1])))
    tape(name, t, gain, note / own, **more)


TUNED = {  # 录音和它本来的音高（Hz）。备得密，变调就少，高音不会又尖又短像玩具。自己写配乐脚本，也能直接拿这几样去放
    'bars': [('bars-1', 277.2), ('bars-4', 440.0), ('bars-2', 787.8), ('bars-5', 1053.9), ('bars-3', 1578.9), ('bars-6', 2111.8)],  # 钢片琴、颤音琴、软槌钟琴
    'harp': [('harp-4', 109.6), ('harp-1', 164.3), ('harp-2', 244.9), ('harp-5', 291.5), ('harp-6', 349.0), ('harp-7', 437.9), ('harp-8', 519.9), ('harp-3', 654.8), ('harp-9', 781.6), ('harp-10', 983.0), ('harp-11', 1170.0), ('harp-12', 1392.0), ('harp-13', 1740.8)],  # 竖琴
    'piano': [('piano-1', 92.4), ('piano-2', 146.9), ('piano-3', 232.5), ('piano-4', 292.8), ('piano-5', 369.2), ('piano-6', 465.6), ('piano-7', 585.9), ('piano-8', 739.0), ('piano-9', 930.8), ('piano-10', 1177.0)],  # 三角钢琴，轻轻按下去
}


def one_of(family):
    """同一样东西录了好几条，随便挑，只是不连着放同一条"""
    names = sorted(path.stem for path in Path(__file__).parent.glob(f'*/{family}-*.wav'))
    LAST[family] = rng.choice([name for name in names if name != LAST.get(family)])
    return LAST[family]


FELT = {}


def felt(name, speed):
    """这条录音照这个快慢放，耳朵听着有多响：只看头 0.15 秒，500Hz 以下的先滤掉"""
    key = name, round(speed, 2)
    if key not in FELT:
        rate, data, _ = recorded(name)
        step, soft, heard = speed * rate / RATE, 0.0, 1.0
        for k in range(min(int(0.15 * RATE), int(len(data) / step))):
            v = data[int(k * step)]
            soft += 0.065 * (v - soft)
            heard += (v - soft) ** 2
        FELT[key] = math.sqrt(heard)
    return FELT[key]


def even(name, speed):
    """要乘几倍，才和同一家的几条录音原速放时一样响"""
    family = name.split('-')[0]
    names = [path.stem for path in Path(__file__).parent.glob(f'*/{family}-*.wav')]
    usual = math.exp(sum(math.log(felt(one, 1)) for one in names) / len(names))
    return min(3.0, max(0.08, usual / felt(name, speed)))


def tape(name, start, gain, speed=1.0, pan=0.5, send=0.08, skip=0.0, length=9.0, edge=0.004, born=HAND, fade=0.0):
    """放一段 paper/ 或 knocks/ 里的录音。speed 小于 1 又慢又低，skip 是从录音的第几秒起，edge 是两头各用多久淡入淡出。
    born 是录的时候那件东西多高（米），要它演更大的就放慢；fade 越大，越往后收得越快"""
    rate, data, share = recorded(name)
    speed *= (big * HAND / born) ** -0.2  # 大一张纸，翻得慢、声音低
    if big != 1 and name.split('-')[0] in ('tile', 'book', 'door', 'crack'):  # 同是木牌，几条录音本来就差十几分贝，演一栋楼放得很慢时差得更多，一串撞过去就忽响忽轻。照耳朵听到的拉平，多响只听 gain 的
        gain *= even(name, speed)
    wet, send = room(start, send)
    send *= share
    step = speed * rate / RATE
    first, count = int(start * RATE), int(min(length, (len(data) / rate - skip) / speed) * RATE) - 2
    left, right = math.cos(pan * math.pi / 2), math.sin(pan * math.pi / 2)
    for k in range(max(0, -first), min(count, N - first)):
        p = skip * rate + k * step
        i = min(int(p), len(data) - 2)
        v = (data[i] + (data[i + 1] - data[i]) * (p - i)) / 32768 * gain * min(1, k / RATE / edge, (count - k) / RATE / edge)
        if fade:
            v *= math.exp(-fade * k / RATE)
        dry[0][first + k] += v * left
        dry[1][first + k] += v * right
        wet[0][first + k] += v * left * send
        wet[1][first + k] += v * right * send


def fold(t, g):
    """厚纸翻过去：纸弓起来，低低地沙一声。薄纸的脆响用 paper"""
    name, speed, pan = f'fold-{rng.randint(1, 3)}', rng.uniform(0.88, 1.08), rng.uniform(0.38, 0.62)
    tape(name, t, 0.34 * g, speed, pan, edge=0.06)
    tape(name, t, 0.11 * g, speed * 0.55, 1 - pan, length=0.5, edge=0.12)  # 同一段再放慢，轻轻垫在底下，纸就厚了


def crease(t, g):
    """压实一道折痕：闷而有弹性的一下"""
    tape(f'crease-{rng.randint(1, 3)}', t, 0.62 * g, rng.uniform(0.9, 1.08), rng.uniform(0.42, 0.58))
    tone(t, 0.16, 150, 0.09 * g, attack=0.012, bend=-0.3, send=0.08, shape=8)


def shred(t, u, g):
    """撕开一粒。u 是这一撕走到几成：两头慢，一粒一粒分得开；中间快，每粒更短，调子也往上走"""
    quick, pan = math.sin(math.pi * min(1.0, u)), rng.uniform(0.35, 0.65)
    speed = 0.74 + quick * 0.28 + rng.uniform(-0.06, 0.06)
    tape('rip', t + rng.uniform(0, 0.008), g * rng.uniform(0.5, 1.3), speed, pan, skip=rng.uniform(0.1, 1.3), length=rng.uniform(0.8, 1.2) * (0.06 - 0.03 * quick), edge=0.009)
    tape('rip', t, g * 0.18, speed * 0.55, 1 - pan, skip=rng.uniform(0.1, 1.2), length=0.12, edge=0.05)  # 很轻的一层垫底，粒与粒之间不至于全空


def rip(t, g):
    """完整的一声撕，约 1.4 秒：起手慢，中间快，末尾收住。要跟着画面自己定快慢，用 sprinkles 里的 rip 一段一段排"""
    length, k = rng.uniform(1.25, 1.5), 0.0
    while k < length:
        u = k / length
        pull = math.sin(math.pi * min(1.0, 0.04 + u ** 1.25))
        shred(t + k, u, g * (0.35 + 0.65 * pull))
        k += rng.uniform(0.6, 1.4) / (9 + 46 * pull)


def heave(start, length, pitch, gain, attack=0.006, fade=4.0):
    """一团低音：噪声里只留 pitch 附近那一段，一直在乱动，没有准调子，听着才不像鼓。几个数都照十二米高的东西写，小的自己变高变短"""
    small = (big * HAND / 12) ** -0.25
    length, pitch, fade = length / small, pitch * small, fade * small
    first, (wet, send) = int(start * RATE), room(start, 0.3)
    f, low, band, soft, soft2 = 2 * math.sin(math.pi * pitch / RATE), 0.0, 0.0, 0.0, 0.0
    gain *= 0.8 / math.sqrt(math.pi * pitch / 2.7 / RATE)  # 频带越窄剩下的越少，补回来
    for k in range(max(0, -first), min(int(length * RATE), N - first)):
        t = k / RATE
        low += f * band
        band += f * (rng.random() * 2 - 1 - low - 0.9 * band)
        soft += f * 2 * (band - soft)  # 再滤两遍，嘶嘶的那点也去掉
        soft2 += f * 2 * (soft - soft2)
        v = soft2 * gain * min(1, t / attack, (length - t) / 0.1) * math.exp(-fade * t) * 0.707
        for side in (0, 1):
            dry[side][first + k] += v
            wet[side][first + k] += v * send * DRY


def crumbs(name, t, g, grain):
    """落下来的一小撮：从碎石、沙砾的录音里随手抓一段，长短快慢都不一样。渣子本来就小，不跟着大东西放慢"""
    length = rng.uniform(0.4, 1.6) * grain
    tape(name, t, g, rng.uniform(0.45, 1.1), rng.uniform(0.15, 0.85), skip=rng.uniform(0, 0.45), length=length, edge=0.01, born=big * HAND, fade=1.8 / length)


def tile(t, g):
    """骨牌、木牌、麻将：脆而短的一下，桌面跟着轻轻嗡一声，落稳时又磕一下"""
    g, pan = g * rng.uniform(0.83, 1.26), rng.uniform(0.42, 0.58)
    tape(one_of('tile'), t, g, rng.uniform(0.9, 1.12), pan, born=0.06)
    tape('desk-1', t, 0.12 * g, rng.uniform(0.88, 1.06), 1 - pan, born=0.12, fade=12)
    tape(one_of('tile'), t + rng.uniform(0.04, 0.09), rng.uniform(0.08, 0.26) * g, rng.uniform(1, 1.25), pan, born=0.06)


def flick(t, g):
    """一块小牌翻过去：带起一点点风，落下来轻轻一叩。单听很小，几十声接起来才是一浪"""
    pan = min(0.95, max(0.05, 0.5 + 0.42 * lean + rng.uniform(-0.06, 0.06)))
    tape(f'fold-{rng.randint(1, 3)}', t - 0.07, rng.uniform(0.3, 0.55) * g, rng.uniform(1.5, 2.1), pan, length=0.2, edge=0.05)
    tape(one_of('tile'), t, rng.uniform(0.3, 0.62) * g, rng.uniform(1.45, 2.0), pan, born=0.03, length=0.09, edge=0.002)


def book(t, g):
    """一本书拍下去：闷闷的一拍，书页跟着扑一下"""
    g, pan = g * rng.uniform(0.78, 1.1), rng.uniform(0.42, 0.58)
    tape(one_of('book'), t, g, rng.uniform(0.9, 1.1), pan, born=0.25)
    tape(f'fold-{rng.randint(1, 3)}', t, rng.uniform(0.12, 0.24) * g, rng.uniform(1, 1.3), 1 - pan, length=0.24, edge=0.02, born=0.25)


def door(t, g):
    """木门、木板拍上去：空腔里咚的一声，边角再磕一下，板子贴着地颤几下，门框吱地扭一声"""
    g, pan, slow = g * rng.uniform(1.18, 1.26), rng.uniform(0.42, 0.58), (big * HAND / 2) ** 0.25
    tape(one_of('door'), t, g, rng.uniform(0.9, 1.08), pan, born=2)
    k, gap, left = rng.uniform(0.06, 0.09), rng.uniform(0.045, 0.06), 0.55
    while left > 0.08:  # 一下比一下轻，一下比一下密，左一下右一下
        tape(one_of('door'), t + k * slow, left * g * rng.uniform(0.7, 1), rng.uniform(1, 1.25), rng.uniform(0.15, 0.85), length=0.2, edge=0.002, born=2, fade=14)
        k, gap, left = k + gap, gap * 0.82, left * 0.62
    tape(one_of('creak'), t + rng.uniform(0.07, 0.16), rng.uniform(0.12, 0.34) * g, rng.uniform(0.6, 0.86), 1 - pan, born=2)


def stone(t, g):
    """石头、水泥硬碰硬：沉沉的一磕，跟着裂开，碎渣蹦出去再落回来"""
    g, pan = g * rng.uniform(0.76, 0.8), rng.uniform(0.42, 0.58)
    tape(one_of('crack'), t, g, rng.uniform(0.85, 1.15), pan, born=0.1)
    for side in (0.12, 0.88):  # 左右各压一层，前后差一点点，听着才有那么宽
        tape(one_of('slab'), t + rng.uniform(0, 0.03), 0.5 * g, rng.uniform(0.8, 1.05), side, born=0.45)
        tape(one_of('crack'), t + rng.uniform(0.03, 0.09), 0.7 * g, rng.uniform(0.6, 0.8), side, born=0.1)
    tape('rubble-1', t + rng.uniform(0.02, 0.08), 0.4 * g, rng.uniform(0.85, 1.15), 1 - pan, born=0.1, fade=2.5)
    heave(t, 1.1, 54, 0.16 * g, fade=4)
    for _ in range(rng.randint(4, 9)):
        crumbs('rubble-1', t + 0.12 + rng.expovariate(3), rng.uniform(0.03, 0.18) * g, 0.16)


def slump(t, g):
    """很重的东西陷进沙土里：闷的一下就过去，接着往下压，沙往两边挤，低音拖着慢慢散掉，细沙落上好一阵"""
    tape('sink-2', t, 0.9 * g, 1, 0.46, born=0.5)
    tape('slab-1', t, 0.6 * g, 0.8, 0.54, born=0.5)
    tape('sink-1', t, 0.9 * g, 0.8, born=0.1)
    heave(t, 4.2, 44, 0.6 * g, attack=0.012, fade=1.1)
    heave(t, 3.2, 88, 0.4 * g, attack=0.02, fade=1.6)  # 手机喇叭放不出最低的，靠这两层听出分量
    heave(t, 0.9, 190, 0.4 * g, attack=0.008, fade=7)
    for side in (0.12, 0.88):
        tape('sand-1', t + 0.05, 0.45 * g, rng.uniform(0.36, 0.44), side, skip=rng.uniform(0, 0.5), edge=0.3, born=big * HAND, fade=0.8)
        tape('rubble-1', t + 0.05, 0.3 * g, rng.uniform(0.26, 0.34), side, edge=0.4, born=big * HAND, fade=0.5)
    k = 0.15
    while k < 4.5:
        crumbs('sand-1', t + k, rng.uniform(0.2, 0.8) ** 2 * g * math.exp(-0.7 * k), 0.4)
        if k < 1.2:  # 石子只在头一秒里落，后面全是细沙
            crumbs('rubble-1', t + k + rng.uniform(0, 0.2), rng.uniform(0.1, 0.5) ** 2 * g, 0.1)
        k += rng.expovariate(14 * math.exp(-0.9 * k) + 3)


def plunge(t, g):
    """大家伙扎进水里：拍开水面，咕咚一声往下沉，水再合上"""
    pan = rng.uniform(0.42, 0.58)
    tape('slap-1', t, 1.5 * g, rng.uniform(0.62, 0.84), pan, send=0.15)
    tape(one_of('gulp'), t, 0.8 * g, rng.uniform(0.7, 0.8), 1 - pan, send=0.15, skip=0.07)
    tape('spill-1', t + 0.2, 0.4 * g, rng.uniform(0.9, 1.1), pan, send=0.15)


def breach(t, g):
    """破水而出：水哗地被顶开、带起来，没有那声咕咚，随后一片水珠落回去"""
    tape('breach-1', t - 0.05, g, rng.uniform(0.8, 0.95), 0.4, send=0.15)
    tape('breach-1', t - 0.03, 0.5 * g, rng.uniform(1.05, 1.2), 0.75, send=0.15)
    for later in (0.4, 0.75, 1.15):
        tape('spill-1', t + later + rng.uniform(-0.08, 0.08), rng.uniform(0.3, 0.45) * g * (1.3 - later * 0.7), rng.uniform(1.0, 1.4), rng.uniform(0.15, 0.85), send=0.15)


def skip(t, g):
    """平平地拍一下水面，又弹起来：先是闷闷的一拍，水花跟着翻起来，不往下沉"""
    pan = rng.uniform(0.35, 0.65)
    tape(one_of('gulp'), t, 0.7 * g, rng.uniform(1.0, 1.2), pan, send=0.15, length=0.35, edge=0.012, fade=7)
    tape('slap-1', t, 1.2 * g, rng.uniform(0.9, 1.15), 1 - pan, send=0.15, edge=0.03)
    tape('breach-1', t, 0.7 * g, rng.uniform(1.0, 1.2), pan, send=0.15, length=0.6, edge=0.05, fade=5)


def swish(t, g):
    """在水里划一下、摆一下尾巴：一股水软软地涌过去，t 是最有劲的那一刻"""
    tape('rapids-1', t - 0.32, 0.5 * g, rng.uniform(0.34, 0.46), rng.uniform(0.3, 0.7), send=0.1, skip=rng.uniform(0, 2), length=0.8, edge=0.32)


def coin(t, g):
    """一枚银币落在木桌上，转着圈越贴越快，停住"""
    tape('coin-1', t, 0.6 * g, rng.uniform(0.94, 1.04), rng.uniform(0.4, 0.6), send=0.12)


def clink(t, g):
    """一枚币搁到另一枚上：叮，很短"""
    tape('coin-2', t, 0.6 * g, rng.uniform(0.92, 1.08), rng.uniform(0.35, 0.65), send=0.12)


def clock(t, g):
    """屋子那头的旧钟走一下。每一下轻重、远近都差一点"""
    near = rng.random()
    tape(one_of('tock'), t, 0.5 * g * (0.4 + 0.7 * near), rng.uniform(0.96, 1.03), rng.uniform(0.6, 0.74), send=0.6 - 0.45 * near)


def hook(t, g):
    """挂在钩子上的铁提手晃过去，吱地磨一下，很轻"""
    tape('hook-1', t, 0.5 * g, rng.uniform(0.56, 0.66), rng.uniform(0.5, 0.66), send=0.1)


def surge(t, g):
    """一个浪头拍上来，t 是盖满的那一刻：左右两边一前一后，然后哗地往下淌"""
    tape('surge-1', t - 0.92, 1.1 * g, rng.uniform(0.84, 0.92), 0.25, send=0.15)
    tape('surge-1', t - 0.78, 0.8 * g, rng.uniform(0.98, 1.08), 0.8, send=0.15)


def tramp(t, g):
    """一整队人踏上一步：脚步涌上来，铠甲跟着响"""
    for side in (0.2, 0.8):  # 左右各抓一截，涌得快、落得慢
        tape('march-1', t - 0.12, 0.62 * g, rng.uniform(0.85, 1), side, length=1.1, skip=rng.uniform(0, 7), edge=0.12, fade=2.2)
        tape('armour-1', t - 0.06, 0.26 * g, rng.uniform(0.85, 1.05), 1 - side, length=0.9, skip=rng.uniform(0, 4.5), edge=0.08, fade=3)


def boom(t, g):
    """砸下来：一声闷响，地面跟着滚一阵，碎屑最后才落完"""
    slow = big ** 0.22
    tone(t, 0.9, 104, 0.62 * g, bend=-0.42, send=0.3, shape=5.5)
    for _ in range(12):  # 一簇挨得很近的低音，手机喇叭也放得出来，分量靠它
        tone(t + rng.random() * 0.03, rng.uniform(0.2, 0.5), rng.uniform(190, 900), rng.uniform(0.07, 0.17) * g, attack=0.002, bend=-0.2, pan=rng.uniform(0.25, 0.75), send=0.3, shape=6)
    burst(t, 0.4, 0.8 * g, 0.26, attack=0.002, decay=13, send=0.35)
    for k in range(5):
        burst(t + (0.09 + 0.12 * k + rng.random() * 0.08) * slow, 0.5, 0.34 * g * 0.72 ** k, 0.05, attack=0.07, decay=6, send=0.4)
    for _ in range(11):
        burst(t + (0.12 + rng.expovariate(3.4)) * slow, 0.05, rng.uniform(0.03, 0.16) * g, 0.85, attack=0.001, decay=60, send=0.3)


def creak(t, g):
    """要倒没倒：木头吃住了劲，吱地扭一声，歇一下又扭一声。t 是开始吃劲的那一刻，越大的东西拖得越长，十二米的约响两秒"""
    tape('creak-4', t, 0.9 * g, 0.9, 0.45, born=0.06)
    tape('creak-2', t + rng.uniform(0.5, 0.8), 0.54 * g, 1, 0.6, born=0.06)
    if big * HAND > 3:  # 大到这个份上，底下跟着磨地
        tape('rubble-1', t + 0.1, 0.4 * g, edge=0.3, born=0.03)


def riser(t, g):
    """一口气往上拔，到 t 那一刻突然收住，紧接着就该是撞上的那一声。提前 1.3 秒起；写了 size，越大拔得越久（六十米的 2.3 秒），还带着几条一路往上爬的音"""
    global big
    long, steps = 1.3 * big ** 0.1, 26
    steps = round(steps * long / 1.3)
    rich, big = big > 1, 1  # 大小只管拔多久，不管声音多低：往上拔的声音一低就没劲了
    for k in range(steps):
        u = k / steps
        left = long * (1 - u)  # 到 t 就断，漏过去一点，撞上那一下就脆了
        burst(t - left, min(0.12, left), 0.5 * g * u ** 2.2, 0.05 + 0.5 * u * u, attack=0.05, decay=2, send=0.08 if rich else 0.3)
    if rich:  # 五条隔八度的音一起往上爬，爬到顶的淡出去、底下的接上来，听着就一直在升
        first, count, (wet, send) = int((t - long) * RATE), int(long * RATE), room(t - long, 0.35)
        for voice in range(5):
            phase = 0.0
            for k in range(max(0, -first), min(count, N - first)):
                u = k / count
                high = (voice + 1.2 * u) % 5
                phase += 2 * math.pi * 73.4 * 2 ** high / RATE
                v = math.sin(phase) * 0.17 * g * math.sin(math.pi * high / 5) ** 2 * u ** 1.7 * min(1, (1 - u) / 0.03) / (1 + 0.48 * high)
                for side in (0, 1):
                    dry[side][first + k] += v
                    wet[side][first + k] += v * send


def sub(t, g):
    """一沉：胸口一空的那种低音，从六十赫兹滑到三十七，拖两秒多。它后面留一段安静，比再来一声更响的还重"""
    tone(t, 2.8, 62, 0.8 * g, attack=0.015, bend=-0.4, send=0.15, shape=4)
    tone(t, 1.5, 124, 0.14 * g, attack=0.01, bend=-0.4, send=0.3, shape=5)  # 高八度带一点，手机喇叭才听得见


HITS = {
    'sub': sub,
    'splash': splash,
    'drop': drop,
    'thud': lambda t, g: (tone(t, 0.8, 74, 0.5 * g, attack=0.004, bend=-0.4, send=0.3, shape=7), burst(t, 0.25, 0.22 * g, 0.25, decay=16)),
    'chime': lambda t, g: [tuned('bars', t + i * 0.11, 0.235 * g, SCALE[n] * 2, pan=0.35 + 0.1 * i, send=0.9, edge=0.001) for i, n in enumerate((0, 2, 4))],
    'click': lambda t, g: (burst(t, 0.05, 0.5 * g, 0.9, attack=0.0005, decay=90, send=0.3), tone(t, 0.09, 1900, 0.06 * g, attack=0.001, send=0.3, shape=8)),
    'knock': knock,
    'slide': slide,
    'drum': lambda t, g: tape('mallet-1', t, 0.92 * g, send=1.0, edge=0.001),
    'paper': paper, 'peg': peg, 'flit': flit,
    'rip': rip,
    'fold': fold,
    'crease': crease,
    'pluck': lambda t, g, note=220.0: tuned('harp', t, 0.54 * g, note, send=0.3, fade=1.2, edge=0.001),
    'piano': lambda t, g, note=293.7: tuned('piano', t, 0.45 * g, note, send=0.6, edge=0.001),
    'tine': lambda t, g, note=880.0: tuned('bars', t, 0.46 * g, note, send=0.35, edge=0.001),  # 一头固定的钢片：八音盒、拇指琴
    'glass': lambda t, g, note=622.0: tape('glass-1', t, 0.5 * g, note / 622, rng.uniform(0.3, 0.7), send=0.9, edge=0.012),  # 指甲轻轻弹一下酒杯
    'plunge': plunge,
    'breach': breach, 'skip': skip, 'swish': swish, 'coin': coin, 'clink': clink, 'clock': clock, 'hook': hook, 'surge': surge,
    'breath': lambda t, g: tape('breath-1', t, 0.7 * g, rng.uniform(0.7, 0.8), send=0.2, edge=0.01),
    'whoosh': lambda t, g: burst(t - 0.35, 1.3, 0.5 * g, 0.16, attack=0.4, decay=2.6),
    'tile': tile,
    'book': book,
    'door': door,
    'stone': stone,
    'slump': slump,
    'boom': boom,
    'tramp': tramp,
    'snort': lambda t, g: tape(one_of('snort'), t, 0.4 * g, 1, 0.35),
    'neigh': lambda t, g: tape('neigh-1', t, 0.4 * g, 1, 0.4, send=0.3),
    'creak': creak,
    'pour': lambda t, g: tape('pour-1', t, 0.5 * g, 1, rng.uniform(0.44, 0.56), send=0.06, edge=0.02),  # 厨房这几样都原速放，一变调就像玩具
    'chop': lambda t, g: tape('chop-1', t, 0.65 * g, 1, 0.5, send=0.06),  # 连着四刀一整串。别拆成单刀：屋里的底声一开一关，就成了锯木头
    'dish': lambda t, g: tape('dish-1', t, 0.7 * g, 1, rng.uniform(0.44, 0.56), send=0.08, edge=0.001),
    'smooth': lambda t, g: tape(one_of('smooth'), t, g, 1, rng.uniform(0.42, 0.58), send=0.06),  # 一张薄纸折过去、压平。原速放，一变调就像玩具叫
    'cloth': lambda t, g: tape(one_of('cloth'), t, g, 1, rng.uniform(0.42, 0.58), send=0.06),  # 手扯一下布、放下来
    'squeeze': lambda t, g: tape('squeeze-1', t, 1.0 * g, rng.uniform(0.95, 1.05), rng.uniform(0.42, 0.58), send=0.06),  # 揉纸，放慢、压闷
    'groan': lambda t, g: tape(one_of('groan'), t, 0.8 * g, rng.uniform(0.94, 1.04), rng.uniform(0.35, 0.65), send=0.15, born=HAND),  # 老地板，放慢一半
    'riser': riser,
    'flick': flick,
}
USUAL = {'door': 2, 'stone': 1, 'slump': 3}  # 这几样没写 size，照平常见到的大小来
for hit in SOUND['hits']:
    lean, here, big = hit.get('pan', 0), hit.get('space'), hit.get('size', USUAL.get(hit['kind'], HAND)) / HAND
    HITS[hit['kind']](at(hit['at']), hit['gain'], *([hit['note']] if 'note' in hit else []))
here, big = None, 1


# ---------------------------------------------------------------- 细碎的声音：先疏后密再疏
def sparkle(t, u, g):
    note = SCALE[min(6, int(u * 5 + rng.random() * 2.5))] * (4 if rng.random() < 0.4 else 2)
    fade = 5 / rng.uniform(0.5, 1.3)
    tuned('harp', t, 0.21 * g, note / 2 if note > 1800 else note, pan=rng.random(), send=2.5, fade=fade)  # 竖琴最高的几根弦，再往上硬拉就尖了


def bubbles(t, u, g):
    tone(t, rng.uniform(0.04, 0.1), rng.uniform(380, 1500), 0.14 * g * rng.random(), bend=rng.uniform(0.2, 0.7), pan=rng.uniform(0.1, 0.9), send=0.25)


def ticks(t, u, g):
    tape(one_of('tock'), t, 0.28 * g * rng.uniform(0.4, 1), rng.uniform(1.9, 2.7), rng.random(), send=0.4, edge=0.0005, fade=30)  # 木头轻轻磕一下，放快、快收


def sand(t, u, g):
    crumbs('sand-1', t, rng.uniform(0.25, 1) ** 2 * g, 0.9)


SPRINKLES = {'sand': sand, 'sparkle': sparkle, 'bubbles': bubbles, 'ticks': ticks, 'rip': shred}
for one in SOUND['sprinkles']:
    a, b = at(one['from']), at(one['to'])
    t = a
    while t < b:
        u = (t - a) / (b - a)
        strength = math.sin(math.pi * min(0.97, u * 0.94 + 0.05))
        SPRINKLES[one['kind']](t, u, one['gain'] * strength)
        t += rng.expovariate(one['perSecond'] * strength + 0.8)


# ---------------------------------------------------------------- 很淡的长音，把各段连成一口气。它是配乐，不跟着空间变，一直在 hall
for pad in SOUND['pads']:
    a, b = at(pad['from']), at(pad['to'])
    level = controls(lambda t: 0.036 * pad['gain'] * window(a, b, t, 2.0, 1.8))
    for number, pitch in enumerate(pad['notes']):
        pan = 0.5 if number == 0 else (0.3 if number % 2 else 0.68)
        weight = 1.0 if number == 0 else 0.55
        left, right = math.cos(pan * math.pi / 2) * weight, math.sin(pan * math.pi / 2) * weight
        w = 2 * math.pi * pitch / RATE
        for i in range(max(0, int(a * RATE)), min(N, int(b * RATE))):
            v = (math.sin(w * i) + 0.3 * math.sin(w * 1.0028 * i)) * level[i]
            wet[0][i] += v * left
            wet[1][i] += v * right


# ---------------------------------------------------------------- 混响：几条不同长度的回声叠在一起
def reverb(source, combs, passes, keep=0.62, late=0, first=0, last=N):
    out, lose = silence(), 1 - keep
    for delay, back in combs:
        line = array('f', bytes(4 * delay))
        soft = 0.0
        p = 0
        for i in range(first, last):
            v = line[p]
            soft = v * keep + soft * lose  # 每绕一圈高频少一点，像真的空间
            line[p] = source[i - late] + soft * back
            out[i] += v * 0.25
            p = p + 1 if p + 1 < delay else 0
    for delay in passes:
        line = array('f', bytes(4 * delay))
        p = 0
        for i in range(first, last):
            v = line[p]
            x = out[i]
            y = v - 0.5 * x
            line[p] = x + 0.5 * y
            out[i] = y
            p = p + 1 if p + 1 < delay else 0
    return out


echo = [
    reverb(wet[0], [(1687, 0.86), (1951, 0.85), (2269, 0.84), (2503, 0.83)], [347, 113]),
    reverb(wet[1], [(1733, 0.86), (1997, 0.85), (2221, 0.84), (2557, 0.83)], [359, 127]),
]
for kind, (seconds, keep, level, late, combs, passes, hums) in SPACES.items():
    source = rooms.get(kind, [[], []])
    heard = lambda order: next((i for i in order if source[0][i] or source[1][i]), None)
    if heard(range(len(source[0]))) is None:
        continue
    late = int(late * RATE)
    first, last = heard(range(N)) + late, min(N, heard(reversed(range(N))) + late + int(seconds * 1.1 * RATE))  # 只算有回声的那一段，省时间
    for side in (0, 1):
        wider = 1 + side * 0.023  # 右耳的回声隔得宽一点，两边才不一样
        lines = [(int(d * wider), 10 ** (-3 * d * wider / RATE / seconds)) for d in combs]
        tail = reverb(source[side], lines, [int(d * wider) for d in passes], keep, late, first, last)
        for pitch, life, loud in hums:
            w, r = 2 * math.pi * pitch / RATE, 10 ** (-3 / life / RATE)
            a, b, c, y1, y2 = 2 * r * math.cos(w), r * r, loud * math.sin(w) * 0.0012, 0.0, 0.0
            for i in range(first, last):
                y1, y2 = source[side][i - late] * c + a * y1 - b * y2, y1
                tail[i] += y1
        for i in range(first, last):
            echo[side][i] += tail[i] * level


# ---------------------------------------------------------------- 给旁白让位、首尾淡入淡出、留峰值余量
SPEECH = []  # 隔得很近的两句并成一段，不然音乐会一抽一抽
for line in sorted(cues['narration'], key=lambda line: line['start']):
    a, b = line['start'], line['start'] + line['seconds']
    if SPEECH and a - SPEECH[-1][1] < 1.0:
        SPEECH[-1][1] = max(b, SPEECH[-1][1])
    else:
        SPEECH.append([a, b])


def speaking(t):
    return max((smooth(a - 0.35, a, t) * (1 - smooth(b, b + 0.6, t)) for a, b in SPEECH), default=0.0)


WATER = [(start, [*moves, (TOTAL + 1, None)][number + 1][0]) for number, (start, kind) in enumerate(moves) if kind == 'under']
sunk = controls(lambda t: max((smooth(a - 0.04, a + 0.1, t) * (1 - smooth(b - 0.05, b + 0.13, t)) for a, b in WATER), default=0.0))  # 没进水是 0，在水下是 1


def muffle(source):
    """进了水，整条声音只剩低的；头一冒出水面，高音一下全回来"""
    one = two = three = 0.0
    out = silence()
    for i in range(N):
        x, deep = source[i], sunk[i]
        k = 1 - math.exp(-2 * math.pi * 16000 * (1100 / 16000) ** deep / RATE)
        one += k * (x - one)
        two += k * (one - two)
        three += k * (two - three)
        out[i] = x + (three - x) * min(1.0, deep * 5)
    return out


if WATER:
    dry, echo = [muffle(one) for one in dry], [muffle(one) for one in echo]
talk = controls(speaking)
master = controls(lambda t: smooth(-0.05, 0.9, t) * (1 - smooth(TOTAL - 1.6, TOTAL - 0.03, t)))
VOICE = 2 * math.pi * 1850 / RATE  # 人声最要紧的 900 到 3800Hz
WIDE = math.sin(VOICE) / 1.28
B0, A1, A2 = WIDE / (1 + WIDE), -2 * math.cos(VOICE) / (1 + WIDE), (1 - WIDE) / (1 + WIDE)
mixed = []
for side in (0, 1):
    channel = array('f', bytes(4 * N))
    before = held = x1 = x2 = y1 = y2 = 0.0
    for i in range(N):  # 去掉 28Hz 以下听不见却占余量的部分
        x = dry[side][i] + echo[side][i] * 0.8
        y = B0 * (x - x2) - A1 * y1 - A2 * y2
        x1, x2, y1, y2 = x, x1, y, y1
        v = (x - 0.45 * talk[i] * y) * (1 - 0.58 * talk[i]) * master[i]
        held = 0.9963 * (held + v - before)
        before = v
        channel[i] = held
    mixed.append(channel)

peak = max(max(abs(v) for v in channel) for channel in mixed) or 1.0
CEILING = 10 ** (-3 / 20)  # 最高处停在 -3 分贝，给旁白和混音留余量
ALONE = -18  # 没有旁白的片子整条多响，LUFS
KNEE = 0.45  # 最响的一下用柔和的曲线收住，安静的地方才听得见
scaled = array('h', bytes(4 * N))
top = math.tanh(1.9 * KNEE)
shape = lambda v: math.tanh(v * 1.9 / peak * KNEE) / top * CEILING


def loudness():
    """整条有多响，LUFS：先照耳朵的灵敏度滤一遍，再去掉安静的片段求平均"""
    step, power = RATE // 10, [0.0] * (N // (RATE // 10))
    for channel in mixed:
        a1 = a2 = b1 = b2 = c1 = c2 = 0.0
        for i in range(step * len(power)):
            x = channel[i]
            y = 1.53512485958697 * x + a1
            a1, a2 = -2.69169618940638 * x + 1.69065929318241 * y + a2, 1.19839281085285 * x - 0.73248077421585 * y
            z = y + b1
            b1, b2 = -2 * y + 1.99004745483398 * z + b2, y - 0.99007225036621 * z
            power[i // step] += z * z / step
    blocks = [sum(power[k:k + 4]) / 4 for k in range(len(power) - 3)] or power or [0.0]
    for floor in (1e-7, None):  # 先去掉几乎没声的，再去掉比平均低 10 分贝的
        kept = [one for one in blocks if one > (floor or 0.1 * sum(blocks) / len(blocks))] or blocks
        blocks = kept
    return 10 * math.log10(sum(blocks) / len(blocks) + 1e-12) - 0.691


if not SPEECH:  # 没有旁白要让，整条抬到平常看片的响度；冒尖的几下圆着收住
    lift, knee = 10 ** ((ALONE - loudness()) / 20), CEILING * 0.5
    shape = lambda v: v * lift if abs(v * lift) < knee else math.copysign(knee + (CEILING - knee) * math.tanh((abs(v * lift) - knee) / (CEILING - knee)), v)
for i in range(N):
    for side in (0, 1):
        scaled[i * 2 + side] = round(shape(mixed[side][i]) * 32767)

with wave.open(sys.argv[2], 'wb') as output:
    output.setnchannels(2)
    output.setsampwidth(2)
    output.setframerate(RATE)
    output.writeframes(scaled.tobytes())

print(f'{sys.argv[2]}  {TOTAL:.2f} 秒，每段平均响度：')
for beat in cues['beats']:
    a, b = int(beat['start'] * RATE) * 2, int((beat['start'] + beat['seconds']) * RATE) * 2
    part = scaled[a:min(b, N * 2)]
    print(f"  {beat['id']:<10} {20 * math.log10(math.sqrt(sum(v * v for v in part) / len(part)) / 32767 + 1e-9):6.1f} dB")
