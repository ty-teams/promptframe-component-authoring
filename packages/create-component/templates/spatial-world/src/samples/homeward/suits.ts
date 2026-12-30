/**
 * 十身衣服都画在一面墙上：同一个词，换一种东西把它做出来。每一身是一个函数，进去的是墙上的一点，出来的是这一点有多亮、什么颜色。
 * 前八身自己带灯（夜里、车厢里、傍晚各不相同），最后两身用片子的太阳，红纸屑的影子才落得上去。
 *
 * 想单独拿走一身：把 HELP 和那个函数抄走，uWord 是 strokes.ts 算的那张图。想换一身：照着写一个 vec3 某某(vec2 p)，在 WEAR 里排上号。
 * 要让它像真的，靠的是三样：起伏是真的（视线顺着深浅走一段再落下去，不是只改明暗）；有一盏说得清从哪来的灯；有用过的痕迹，锈、划痕、线头、歪了一点的那一盏。
 */
const HELP = /* glsl */ `
uniform sampler2D uWord, uSteps, uNoteA, uNoteB; uniform vec2 uPage, uNoteSize, uAges; uniform vec4 uBig; uniform ivec2 uSuits; uniform float uWipe, uTall; uniform vec4 uDrips[9];
float px, age; vec3 V; vec2 K;      // 一个像素在墙上多宽，这一身换上几秒了；朝镜头的方向；离墙面高 1，看过去错开多少
float sq(float x){ return x*x; }
vec4 nz(vec2 p, float s){ return textureLod(uNoise, p*s, max(0., log2(px*s*256.))); }
vec2 rise(vec2 p, float s){ return (textureLod(uSlope, p*s, max(0., log2(px*s*256.))).rg - .5)*2.; }
vec4 word(vec2 p){ vec2 q = clamp(p, -uPage*.5, uPage*.5); vec4 w = textureLod(uWord, q/uPage + .5, 0.); w.rgb += length(p - q); return w; }
vec2 slope(vec2 p, vec4 which){ float e = max(.005, px); return vec2(dot(word(p + vec2(e, 0.)) - word(p - vec2(e, 0.)), which), dot(word(p + vec2(0., e)) - word(p - vec2(0., e)), which))/(2.*e); }
float inkOf(sampler2D from, vec2 p, vec3 which){ vec2 q = p/uNoteSize + .5; if (any(lessThan(q, vec2(0.))) || any(greaterThan(q, vec2(1.)))) return 0.; return dot(textureLod(from, q, max(0., log2(px*440.) - .3)).rgb, which); }
/** 贴边的线：x 落在整数上是 1，w 是半宽，e 是一个像素合多少 */
float thread(float x, float w, float e){ return (1. - smoothstep(max(w - e, 0.), w + e, abs(fract(x - .5) - .5)))*clamp(1.2 - e*2., 0., 1.); }
float box(vec2 p, vec2 half_, float r){ vec2 q = abs(p) - half_ + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }
float edge(float d){ return smoothstep(px*.8, -px*.8, d); }
/** 反光里看到的屋子：上亮下暗，左上方有一扇窗 */
vec3 roomy(vec3 r, float rough, vec3 hi, vec3 lo){
  float s = .15 + rough; vec2 q = abs(r.xy/max(r.z, .08) - vec2(-.7, .8)) - vec2(.4, .25);
  return mix(lo, hi, smoothstep(-s, s, r.y)) + hi*2.2*(1. - rough)*smoothstep(.05 + rough*.8, -.05 - rough*.4, max(q.x, q.y));
}
vec3 lit(vec3 alb, vec3 n, float rough, vec3 L, vec3 lc, vec3 hi, vec3 lo){
  vec3 h = normalize(V + L); float nl = max(dot(n, L), 0.), nv = max(dot(n, V), .03), nh = max(dot(n, h), 0.), a = rough*rough, a2 = a*a, q = nh*nh*(a2 - 1.) + 1.;
  float d = a2/(3.1416*q*q), g = .5/mix(2.*nl*nv + 1e-3, nl + nv, a), f = .04 + .96*pow(1. - max(dot(h, V), 0.), 5.), fr = .04 + (1. - rough)*.96*pow(1. - nv, 5.);
  return alb*(lc*nl + mix(lo, hi, .5 + .5*n.y)) + lc*nl*min(d*g*f, 30.) + roomy(reflect(-V, n), rough, hi, lo)*fr*(1. - rough*.5)*1.4;
}
`;

/** 1 车票。浅蓝里透粉的薄卡纸，底纹是两组波浪细线；字是热敏头一行一行扫出来的，墨会往纸里洇一点 */
const TICKET = /* glsl */ `
vec3 ticket(vec2 p, float when){
  vec4 fibre = nz(p, 4.3), fine = nz(p, 13.);
  float wave = p.y*30. + 1.7*sin(p.x*2.3 + 1.2*sin(p.y*1.3)) + .7*sin(p.x*5.3 + p.y), cross_ = p.y*30. - 1.7*sin(p.x*2.1 + .8) - .7*sin(p.x*4.7 - p.y*1.4), e = px*46.;
  vec3 paper = mix(vec3(.40, .67, .83), vec3(.88, .55, .60), smoothstep(-1.5, 1.6, p.x*.8 - p.y*.5))*(.93 + .1*fibre.b);
  paper *= 1. - .26*thread(wave, .07, e)*vec3(1., .75, .55) - .2*thread(cross_, .05, e)*vec3(.6, .8, 1.);
  float lane = floor(p.y*52.), s = uTall > .5 ? ((p.y > 0. ? 0. : 1.) + (p.x + .62)/1.24)*.5 : (p.x + 1.2)/2.4, head = when/.82 - .06;
  float d = word(p + (rise(p, 9.))*.0035).g + (fibre.g - .5)*.006, dry = nz(vec2(p.x*.12 + lane*.37, lane*.013), 3.).r;
  float ink = smoothstep(px, -px, d)*step(s, head + .012*sin(lane*2.4));
  float small = inkOf(uNoteA, p, vec3(1., 0., 0.))*smoothstep(0., .1, when);
  vec3 alb = mix(paper, vec3(.022, .024, .034)*(1.5 - .6*smoothstep(.3, .55, dry) + .5*(fine.b - .5)), max(ink, small*.9));
  vec3 n = normalize(vec3(-rise(p, 5.)*.12 - rise(p, 17.)*.05*(1. - ink) - vec2(.10*sin(p.x*1.1 + .4), .07*sin(p.y*1.7)), 1.)), L = normalize(vec3(-.62, .55, .62));
  float bar = abs(fract(dot(p, vec2(.28, .8))*.62 + .27) - .5), shade_ = smoothstep(.10, .17, bar);      // 百叶窗漏进来的光
  vec3 color = lit(alb, n, mix(.62, .55, ink), L, vec3(2.5, 2.2, 1.8)*mix(.12, 1., shade_), vec3(.40, .47, .6), vec3(.22, .2, .18));
  return color*mix(1., .5, exp(-sq((s - head - .035)/.05))*step(when, 1.)*mix(1., smoothstep(0., .14, abs(p.y)), uTall));       // 打印头压过去的影子
}
`;

/** 2 车站翻牌。每一格是上下两片，转轴在中间，上一片真的翻下来。大格翻三次才翻到，小格一次 */
const FLAPS = /* glsl */ `
vec3 flapFace(int which, bool big, vec2 q, vec2 c, vec2 hs, vec3 n, float tone){
  vec2 at = c + q; float m = big ? (which == 1 ? inkOf(uNoteB, at, vec3(1., 0., 0.)) : which == 2 ? inkOf(uNoteB, at, vec3(0., 1., 0.)) : edge(word(at).r)) : inkOf(uNoteA, at, vec3(0., 1., 0.));
  vec4 worn = nz(at, 3.7);
  vec3 alb = mix(vec3(.017, .018, .021)*tone, vec3(.80, .78, .70)*(.88 + .2*worn.b), m);
  n = normalize(n + vec3(-rise(at, 6.)*.03 - vec2(q.x*.05, 0.), 0.));
  return lit(alb, n, .42 + .1*worn.g, normalize(vec3(-.25, .85, .5)), vec3(2.5, 2.5, 2.6), vec3(.62, .68, .78), vec3(.07, .07, .08));
}
vec3 flaps(vec2 p){
  bool big = abs(p.x) < uBig.x && abs(p.y) < uBig.y;
  vec2 cell = big ? uBig.zw*2. : vec2(.3733, .4133), from = big ? vec2(0.) : uBig.xy, id = floor((p - from)/cell), c = from + (id + .5)*cell, hs = cell*.5, q = p - c;
  if (big && uBig.x < cell.x*.75) { id.x = 0.; c.x = 0.; q.x = p.x; }
  if (big && uBig.y < cell.y*.75) { id.y = 0.; c.y = 0.; q.y = p.y; }
  vec3 dim = dice(id + 3.); float rim = big ? .022 : .016, wall_ = box(q, hs - rim, .018);
  vec3 L = normalize(vec3(-.25, .85, .5));
  if (wall_ > 0.) { vec4 g = nz(p, 2.3); float lip = smoothstep(.012, 0., wall_); return lit(vec3(.05, .052, .058)*(.8 + .4*g.b), normalize(vec3(-rise(p, 7.)*.05 + normalize(q + 1e-4)*-lip*.7, 1.)), .38, L, vec3(2.4), vec3(.55, .6, .7), vec3(.06)); }
  float late = big ? .14*(uTall > .5 ? step(id.y, -.5) : step(-.5, id.x)) : .05 + .42*dim.x, each = big ? .23 : .24, u = clamp((age - late)/each, 0., big ? 3. : 1.);
  int stage = int(min(floor(u), big ? 2. : 0.)); float f = clamp(u - float(stage), 0., 1.); f = f*f*(.4 + .6*f);
  float turn = f*3.1416, tone = .8 + .5*dim.y, notch = box(vec2(abs(q.x) - hs.x + rim + .012, q.y), vec2(.014, .035), .008);
  vec3 up_ = normalize(vec3(0., -.05 + .05*dim.z, 1.)), dn = normalize(vec3(0., .05*dim.y, 1.));
  float s = q.y/(cos(turn) - K.y*sin(turn)); bool hit = f > .002 && f < .998 && s > .004 && s < hs.y - rim;
  vec2 on = vec2(q.x + K.x*s*sin(turn), s); if (abs(on.x) > hs.x - rim) hit = false;
  vec3 color;
  if (hit) {
    bool front = turn < 1.5708 + atan(K.y); vec3 n = vec3(0., -sin(turn), cos(turn)); if (!front) { n = -n; on.y = -s; }
    int which = front ? stage : stage + 1;
    color = which == 0 ? ticket(c + on, 9.)*mix(1., .35, sin(turn)) : flapFace(which, big, on, c, hs, n, tone);
    return color*(.75 + .25*smoothstep(0., .02, s));
  }
  int which = q.y > 0. ? stage + 1 : stage; if (f >= .998) which = stage + 1; if (f <= .002) which = stage;
  color = which == 0 ? ticket(p, 9.) : flapFace(which, big, q, c, hs, q.y > 0. ? up_ : dn, tone);
  float fall = f > .002 && f < .998 ? 1. - .75*(q.y > 0. ? smoothstep(.5, 0., f)*step(abs(q.y), hs.y*cos(min(turn, 1.57)) + .1) : smoothstep(.25, .8, f)*smoothstep(1., .85, f)) : 1.;
  color *= fall*mix(.12, 1., smoothstep(.002, .011, abs(q.y)))*mix(.1, 1., smoothstep(-px, px + .002, notch))*mix(.45, 1., smoothstep(0., -.03, wall_))*(q.y < 0. ? mix(.62, 1., smoothstep(0., -.09, q.y)) : 1.);
  return color;
}
`;

/** 3 车厢里的点阵屏。一颗一颗的灯，灭的也看得见，每一颗亮得不一样 */
const DOTS = /* glsl */ `
const float PITCH = .0445;
vec3 dots(vec2 p){
  vec2 q = p + K*.012, id = floor(q/PITCH), c = (id + .5)*PITCH, r = (q - c)/PITCH; vec3 d3 = dice(id); vec4 w = word(c);
  float on = step(w.r, .003)*(.72 + .5*d3.x)*(d3.y > .994 ? .1 : 1.), far = length(r), e = px/PITCH, lens = smoothstep(.36 + e, .36 - e, far);
  vec3 n = normalize(vec3(r/.42 + d3.yz*.1 - .05, sqrt(max(1. - sq(far/.42), .05)))), board = vec3(.010, .011, .013)*(.8 + .5*nz(p, 6.).b);
  float eave = smoothstep(.12, 0., abs(fract(q.y/PITCH) - .93));            // 每一行上头一道遮光的檐
  vec3 dark = lit(board + .012*eave, normalize(vec3(rise(p, 9.)*.1 + vec2(0., eave*.8), 1.)), .5, normalize(vec3(.2, .9, .5)), vec3(.9, 1., 1.1), vec3(.16, .19, .22), vec3(.02));
  vec3 off = lit(vec3(.06, .014, .012), n, .16, normalize(vec3(.2, .9, .5)), vec3(.9, 1., 1.1), vec3(.3, .34, .4), vec3(.03));
  vec3 hot = mix(vec3(7., .26, .07), vec3(16., 3.6, 1.1), exp(-far*far*22.));
  float spill = exp(-max(w.r, 0.)/.05);
  vec3 color = mix(dark + vec3(1., .07, .03)*(.10*spill + .55*on*exp(-far*far*5.)), mix(off + vec3(.5, .02, .01)*spill*.35, hot*.6, on), lens);
  return color + vec3(.05, .06, .075)*smoothstep(.0, .5, nz(p*vec2(.3, .15) + .2, 1.).r - .42);
}
`;

/** 4 起雾的车窗，手指写的。雾后面是一路退过去的灯；写过的地方擦干净了，水聚在边上，往下淌 */
const WINDOW = /* glsl */ `
vec3 outside(vec2 q, float blur){
  float y = q.y + .12; vec3 color = mix(vec3(.02, .035, .07), mix(vec3(1.25, .42, .16), mix(vec3(.24, .2, .42), vec3(.022, .055, .19), smoothstep(.2, 1.1, y)), smoothstep(-.18, .42, y)), smoothstep(-.32 - blur*.6, -.16 + blur*.6, y));
  for (int i = 0; i < 18; i++) {
    vec3 a = dice(vec2(float(i), 7.)), b = dice(vec2(float(i), 19.));
    float near = .35 + .65*a.z, r = (.045 + .11*near)*(.35 + blur*2.6); vec2 at = vec2(mod(a.x*5.2 - uTime*(.5 + 1.3*near) - near, 5.2) - 2.6, -.5 + .62*a.y*a.y + .3*b.z*near);
    float d = length((q - at)*vec2(1., 1. - .15*b.y));
    vec3 tint = b.x < .5 ? vec3(1., .56, .2) : b.x < .68 ? vec3(1., .16, .1) : b.x < .84 ? vec3(.62, .82, 1.) : vec3(.95, .85, .6);
    color += tint*smoothstep(r, r*(.86 - blur*.6), d)*(.55 + .6*smoothstep(r*.55, r, d))*(.018/(r*r + .006))*(.5 + .8*b.y);
  }
  return color;
}
vec3 window_(vec2 p){
  vec4 w = word(p + rise(p, 1.7)*.007), haze = nz(p, .7), grain = nz(p, 21.);
  float wrote = age/.64, r = .046 + .012*(nz(p, 2.1).r - .5)*2., d = w.b - r + .4*smoothstep(-.02, .02, w.a - wrote);
  float drop = 9.; vec2 lens = vec2(0.);
  for (int i = 0; i < 9; i++) {
    vec4 k = uDrips[i]; float run = k.z*smoothstep(.12, 1.25, age - k.w*.64), x = p.x - k.x - .007*sin(p.y*31. + float(i)); if (run < .012) continue;
    float line_ = max(abs(x) - .0085, max(p.y - k.y, k.y - run - p.y)); vec2 b = p - vec2(k.x + .007*sin((k.y - run)*31. + float(i)), k.y - run); float bead = length(b*vec2(1.12, .86)) - .0175;
    d = min(d, line_); if (bead < drop) { drop = bead; lens = b/.0175; }
  }
  vec2 g = p/.105, id = floor(g); vec3 h = dice(id + 40.); vec2 at = (id + .25 + .5*h.xy)*.105; float size = .005 + .013*h.z*h.z, bead = length((p - at)*vec2(1.08, .92)) - size*step(.45, h.y);
  if (bead < drop) { drop = bead; lens = (p - at)/size; }
  vec3 deep = outside(p*1.05 + K*.1, .17), fog = deep*.42 + vec3(.27, .31, .37)*(.62 + .7*haze.g) + .06*(grain.b - .5);
  fog *= 1. - .22*smoothstep(.62, .3, nz(p + vec2(0., uTime*.004), 1.2).r);
  float clear = edge(d), lip = exp(-sq((d - .005)/.0065));                    // 擦开的边上聚着一圈水
  vec3 sharp = outside(p*1.02 + K*.1 + (grain.rg - .5)*.02, .03)*.94 + .02*smoothstep(.45, .7, nz(p*vec2(1., 1.) + w.b*3., 9.).b);
  vec3 color = mix(fog, sharp, clear); vec3 wet = outside(p + slope(p, vec4(0., 0., 1., 0.))*.5, .06);
  color = mix(color, wet*.8 + vec3(.10, .12, .15), lip*.6*(1. - .4*clear)); color += vec3(.7, .8, .95)*.32*pow(lip, 3.)*smoothstep(.1, .9, dot(slope(p, vec4(0., 0., 1., 0.)), vec2(-.5, .8)));
  if (drop < px) { float z = sqrt(max(1. - dot(lens, lens), 0.)); vec3 bent = outside(p - lens*.75, .05)*(.55 + .6*z) + vec3(1.5, 1.7, 2.)*smoothstep(.34, .12, length(lens - vec2(-.35, .42))); color = mix(color, bent, edge(drop)); }
  return color;
}
`;

/** 5 蓝底搪瓷路牌。白釉比蓝釉厚一层，边上鼓着；螺丝周围磕掉了，锈水往下流 */
const SIGN = /* glsl */ `
vec3 sign_(vec2 p){
  vec2 plate = uPage*.5 + vec2(.17, .10), q = p; float out_ = box(p, plate, .13);
  if (out_ > 0.) { vec3 leaf = textureLod(uNoise, p*.19 + K*.35 + .3, 4.6).rgb, more = textureLod(uNoise, p*.5 + K*.8, 3.4).rgb; vec3 far_ = mix(vec3(.035, .11, .02), vec3(.55, .82, .30), smoothstep(.40, .66, leaf.r + .10*p.y))*(.5 + .9*more.g); return mix(far_, vec3(.7), smoothstep(.012, .004, out_)); }
  float sd = word(p).r, line_ = abs(box(p, plate - .075, .075)) - .013, note = inkOf(uNoteA, p, vec3(0., 0., 1.)), white = max(max(edge(sd), edge(line_)), note);
  vec2 screw = abs(p) - plate + vec2(.19, .16); float bolt = length(screw), chips = 9.;
  vec4 wear_ = nz(p, 1.9), fine = nz(p, 7.);
  float gone = min(bolt - .034 - .045*wear_.r*wear_.r - .02*fine.r, -out_ - .002 - .03*smoothstep(.5, .8, nz(p, .7).g) + .012*fine.r);
  gone = min(gone, length((p - plate*vec2(-.80, .30))*vec2(1., .7)) - .035 - .06*(wear_.r - .5) - .02*fine.r); gone = min(gone, length((p - plate*vec2(.86, -.36))*vec2(.8, 1.)) - .028 - .07*(wear_.g - .5) - .02*fine.r); gone = min(gone, length(p - plate*vec2(.10, .74)) - .012 - .05*(wear_.b - .5));
  vec2 g = -slope(p, vec4(1., 0., 0., 0.))*exp(-sq(sd/.013))*.75 - rise(p, 1.1)*.035 - rise(p, 4.)*.012;
  vec3 alb = mix(vec3(.010, .072, .36), vec3(.86, .87, .84), white)*(.94 + .1*fine.b);
  float rust = smoothstep(.05, 0., gone - .012), run = 0.;
  for (int i = 1; i < 5; i++) { float up = float(i)*.055; vec2 a = p + vec2(.004*sin(p.y*40.), up); vec2 s2 = abs(a) - plate + vec2(.19, .16); run += smoothstep(.045, .0, length(s2) - .035)*(1. - float(i)*.2)*.5; }
  alb = mix(alb, vec3(.33, .13, .035)*(.7 + .6*fine.r), clamp(rust*.65 + run*.38*(.5 + fine.g), 0., .85));
  float bare = edge(gone), rough = mix(.13 + .06*wear_.b, .85, max(bare, rust*.35)); vec3 iron = mix(vec3(.055, .035, .028), vec3(.24, .085, .025), smoothstep(.35, .7, fine.g));
  alb = mix(alb, iron, bare); g = mix(g, rise(p, 8.)*.35, bare);
  if (bolt < .036) { alb = vec3(.36, .35, .33)*(.6 + .6*fine.b); rough = .35; vec2 s3 = screw*sign(p); g = s3/.036*.9; if (abs(s3.x*.8 + s3.y*.6) < .005) alb *= .12; }
  float leafy = smoothstep(.44, .56, textureLod(uNoise, p*vec2(.33, .27) + vec2(uTime*.006, .13), 2.6).r*.75 + .25*textureLod(uNoise, p*.9 + vec2(-uTime*.01, 0.), 2.).g);
  vec3 L = normalize(vec3(.55, .62, .56)), n = normalize(vec3(g, 1.));
  vec3 color = lit(alb, n, rough, L, vec3(3.9, 3.5, 2.9)*mix(.14, 1., leafy), vec3(.55, .72, 1.02), vec3(.28, .3, .2));
  vec3 r = reflect(-V, n); float cloud = smoothstep(.45, .7, textureLod(uNoise, r.xy*.55 + .2, 3.).r); color += mix(vec3(.10, .17, .33), vec3(1.1), cloud)*(.05 + .5*pow(1. - max(dot(n, V), 0.), 4.))*(1. - max(bare, rust*.5));
  return color*mix(.35, 1., smoothstep(0., -.022, out_));
}
`;

/** 6 雪地里踩出来的。雪面真的有高低，视线一步步走下去，踩下去的坑自己有影子 */
const SNOW = /* glsl */ `
float drift(vec2 p, float when){
  float h = (nz(p, .21).g - .5)*.10 + (nz(p, 1.1).g - .5)*.009 + (nz(p, 8.).b - .5)*.0021;
  vec2 q = clamp(p, -uPage*.5, uPage*.5); vec4 s = textureLod(uSteps, q/uPage + .5, 0.); float d = s.r + length(p - q) + (nz(p, 11.).r - .5)*.005;
  if (s.g > when) return h;
  float down = smoothstep(.007, -.009, d);
  return mix(h + .011*exp(-sq((d - .013)/.010)), h*.7 - .06 + .006*smoothstep(-.25, .25, sin(s.b*230.))*smoothstep(0., -.007, d), down);
}
vec3 snow(vec2 p){
  float when = age/.62, top = .085, high = top, step_ = .15/26.; vec2 q = p + K*high;
  for (int i = 0; i < 26; i++) { if (drift(q, when) > high) break; high -= step_; q = p + K*high; }
  for (int i = 0; i < 4; i++) { step_ *= .5; high += drift(q, when) > high ? step_ : -step_; q = p + K*high; }
  float e = max(.0035, px), h = drift(q, when); vec3 n = normalize(vec3(-(drift(q + vec2(e, 0.), when) - h)/e, -(drift(q + vec2(0., e), when) - h)/e, 1.)), L = normalize(vec3(-.80, .34, .37));
  float shade_ = 1.; for (int i = 1; i < 13; i++) { float s = float(i)*.011; vec2 a = q + L.xy/L.z*s*1.0; shade_ = min(shade_, 1. - smoothstep(0., .007, drift(a, when) - h - s)); }
  vec3 sun = vec3(4.3, 3., 1.9), hi = vec3(.34, .52, .98), lo = vec3(.26, .36, .62);
  float wrap_ = max((dot(n, L) + .22)/1.22, 0.); vec3 color = vec3(.88, .91, .95)*(sun*mix(wrap_*.55, dot(n, L) > 0. ? wrap_ : 0., shade_)*mix(.12, 1., shade_) + mix(lo, hi, .5 + .5*n.y)*mix(.62, 1., smoothstep(-.05, -.0, h)));
  vec2 cell = q/.0042; vec3 g = dice(floor(cell)); float glint = step(.988, g.x)*pow(max(dot(normalize(n + (g.yzx - .5)*1.3), normalize(V + L)), 0.), 28.)*smoothstep(.5, .1, length(fract(cell) - .5))*shade_;
  return color + glint*vec3(26., 22., 17.);
}
`;

/** 7 霓虹灯。管子离墙有一段，墙上的砖被它照亮，砖缝朝着灯的那边亮 */
const NEON = /* glsl */ `
vec3 neon(vec2 p){
  float on = age < .05 ? .0 : age < .11 ? 1.2 : age < .17 ? .06 : age < .23 ? .8 : age < .27 ? .15 : 1. + .03*sin(uTime*90.), on2 = smoothstep(.3, .34, age);
  vec2 b = p/vec2(.262, .098); b.x += .5*step(.5, fract(b.y*.5)); vec2 id = floor(b), f = (fract(b) - .5)*vec2(.262, .098); vec3 h = dice(id); vec4 g = nz(p, 2.7), fine = nz(p, 9.);
  float d = box(f, vec2(.131, .049) - .006 - .003*g.g, .007) + (fine.r - .5)*.004, face = smoothstep(.001, -.006, d);
  vec3 alb = mix(vec3(.17, .16, .15)*(.7 + .5*fine.b), mix(vec3(.22, .075, .05), vec3(.115, .05, .042), h.x)*(.65 + .8*g.b)*(.8 + .4*h.y), face);
  vec2 up = f/length(f + 1e-5)*smoothstep(-.010, 0., d)*face*1.1 + rise(p, 5.)*.35 + rise(p, 14.)*.2; vec3 n = normalize(vec3(up + (h.yz - .5)*.09, 1.));
  vec4 w = word(p); vec2 to1 = -slope(p, vec4(0., 0., 1., 0.)), to2 = -slope(p, vec4(1., 0., 0., 0.))*sign(w.r - .085); float d2 = abs(w.r - .085);
  vec3 pink = vec3(1., .10, .20), cyan = vec3(.08, .55, 1.); float gap = .10;
  vec3 L1 = normalize(vec3(to1*w.b, gap)), L2 = normalize(vec3(to2*d2, gap)), color = vec3(0.);
  color += lit(alb, n, .52, L1, pink*5.2*on/(1. + sq(w.b/.095)), vec3(.012, .016, .035), vec3(.008)); color += lit(alb, n, .52, L2, cyan*2.1*on2/(1. + sq(d2/.075)), vec3(0.), vec3(0.));
  color += alb*(pink*.42*on*exp(-max(w.r, 0.)/.35) + cyan*.12*on2*exp(-abs(w.r)/.5));
  vec2 q = p + K*gap; vec4 v = word(q); float r = .0205, r2 = .0105, t2 = abs(v.r - .085);
  color *= mix(.55, 1., smoothstep(r*.6, r*2.4, word(p + vec2(.02, .03)).b));
  if (t2 < r2 + px) { float z = sqrt(max(1. - sq(t2/r2), 0.)); color = mix(color, mix(vec3(.03, .04, .05), mix(cyan*2.6, vec3(3.6, 6.2, 7.5), z*z)*(on2 + .02), .97), edge(t2 - r2)); }
  if (v.b < r + px) { float z = sqrt(max(1. - sq(v.b/r), 0.)); vec2 g3 = slope(q, vec4(0., 0., 1., 0.)); vec3 nn = normalize(vec3(g3*v.b/r, z + .02)); vec3 tube = mix(pink*3.6, vec3(11., 4.6, 5.6), z*z*z)*on + vec3(.05, .045, .05) + vec3(.9)*smoothstep(.93, .99, dot(nn, normalize(vec3(-.3, .75, .6))))*.6; color = mix(color, tube, edge(v.b - r)); }
  return color;
}
`;

/** 8 夜里的楼。亮着灯的窗户拼成字，每扇窗后面真有一间屋子，走动时看得见里面的墙 */
const HOMES = /* glsl */ `
vec3 homes(vec2 p){
  const vec2 size = vec2(.083, .097); vec2 id = floor(p/size), c = (id + .5)*size, q = p - c; vec3 h = dice(id + 11.), k = dice(id + 71.);
  float in_ = step(word(c).r, -.007), warm = max(in_*step(h.x*.62, age - .02), step(.982, h.y)*.32); vec2 hole = vec2(.0285, .034), a = q + K*-.010;
  float frame = box(q, hole, .002), pane = box(a, hole - .0025, .0015); vec4 g = nz(p, 1.3), fine = nz(p, 8.);
  vec3 wall_ = vec3(.10, .105, .125)*(.6 + .5*g.g + .25*fine.b); float ledge = smoothstep(.006, .0, abs(q.y + .0405))*step(abs(q.x), .036), seam = smoothstep(.0025, .0, abs(abs(q.y) - size.y*.5 + .001));
  vec3 n = normalize(vec3(-rise(p, 6.)*.18 + vec2(0., ledge*.9 - seam*.4), 1.)); vec3 moon = normalize(vec3(.5, .7, .5));
  vec3 color = lit(wall_*(1. + ledge*.8), n, .7, moon, vec3(.16, .23, .42), vec3(.030, .045, .095), vec3(.018, .014, .016));
  vec3 glow_ = mix(vec3(1., .52, .17), vec3(1., .74, .40), h.z); float near = max(edge(word(p).r - .02), 0.);
  color += wall_*glow_*(.9*warm*exp(-max(frame, 0.)/.010) + .30*smoothstep(.12, -.05, word(p).r)*min(age*2.5, 1.)) + vec3(.55, .62, .8)*.10*ledge*smoothstep(.35, .7, g.r);
  if (frame < px) {
    vec3 inner = vec3(.045, .05, .06)*(.4 + 1.*smoothstep(-.03, .03, q.x + q.y)) + glow_*.55*warm; vec3 room_;
    if (pane < 0.) {
      // 一间屋子：视线往里走，先碰到后墙、侧墙还是天花板
      vec2 dir = -K*.09, way = vec2(dir.x < 0. ? -1. : 1., dir.y < 0. ? -1. : 1.), hit = (way*hole - a)/(way*max(abs(dir), 1e-4)); float t = min(min(abs(hit.x), abs(hit.y)), 1.); vec2 at = a + dir*t; bool back_ = t > .999;
      vec3 paint = mix(vec3(.9, .8, .62), k.x < .25 ? vec3(.62, .8, .78) : k.x < .4 ? vec3(.95, .62, .5) : vec3(.95, .86, .7), .8);
      float lamp = exp(-dot(at - vec2(.004, .020), at - vec2(.004, .020))/.0011); room_ = paint*glow_*(back_ ? 1.5 + 2.2*lamp : 1.1 - .5*t)*2.3;
      if (back_) { room_ *= 1. - .75*edge(box(at - vec2((k.y - .5)*.03, -.026), vec2(.013, .012), .002)); room_ *= 1. - .6*edge(box(at - vec2((k.z - .5)*.03, .004), vec2(.006, .008), .0)); }
      if (k.z > .62) { vec2 m = a - vec2((k.x - .5)*.03, -.017); room_ *= 1. - .93*edge(min(length(m - vec2(0., .013)) - .0062, box(m + vec2(0., .010), vec2(.0098, .016), .008))); }        // 有人站在窗前
      float drape = k.y < .45 ? smoothstep(.0, .002, abs(a.x) - .016 - .004*k.x) : k.y < .6 ? smoothstep(0., .002, a.y - .004) : 0.; room_ = mix(room_, glow_*mix(vec3(1., .5, .35), vec3(.9, .85, .7), k.x)*1.5*(.75 + .35*sin(a.x*900.)), drape*.9);
      if (h.y > .55 && in_ > .5) { float flower = length(a + vec2(0., -.006)), petal = .0085 + .0022*cos(atan(a.y - .006, a.x)*8.); room_ = mix(room_, vec3(1.5, .06, .04), edge(flower - petal)*step(.0025, abs(flower - .0045))); }   // 红窗花
      vec3 sky_ = vec3(.030, .042, .080)*(.6 + 1.2*smoothstep(.2, .7, textureLod(uNoise, p*.5 + K*.2 + h.xy*.05, 2.).r)); room_ = room_*warm + sky_*mix(1., .5, warm);
      float bars = min(abs(a.x + .006*(h.z > .5 ? 1. : -1.)), abs(a.y - .012)); room_ = mix(vec3(.03, .032, .04) + glow_*.10*warm, room_, smoothstep(.0011 - px*.5, .0011 + px*.7, bars));
    } else room_ = inner;
    color = mix(color, room_, edge(frame));
  }
  return color;
}
`;

/** 9 十字绣。白布上一格一针，两道线叠成一个叉，线是几股拧起来的。这一身和下一身用片子的太阳 */
const STITCH = /* glsl */ `
const float CELL = .0335;
void strand(vec2 r, vec2 dir, inout float high, inout vec2 lean, inout float twist){
  vec2 side = vec2(-dir.y, dir.x); float along = dot(r, dir), over = dot(r, side), wide = .20; float d = max(abs(over), abs(along) - .56 + abs(over)*.6);
  if (d < wide) { float z = sqrt(1. - sq(over/wide)), h = .30*z + .30*(1. - sq(along/.62)); if (h > high) { high = h; lean = side*(over/wide)*.95 + dir*along*.9; twist = along*5.5 + over*4.; } }
}
void stitch(vec2 p, float grown, inout vec3 alb, inout vec3 n, inout float rough){
  vec2 g = p/CELL, id = floor(g), r = fract(g) - .5; vec3 h = dice(id); vec4 fuzz = nz(p, 15.); float e = px/CELL;
  // 布：横竖两股线一上一下，四格交角上有小眼
  vec2 w = p/CELL*4.; float over = mod(floor(w.x) + floor(w.y), 2.); vec2 f = fract(w) - .5; float show = clamp(1.3 - e*4.*1.6, 0., 1.);
  vec2 bend = over < .5 ? vec2(f.x*.6, f.y*1.6) : vec2(f.x*1.6, f.y*.6); float dip = 1. - .38*smoothstep(.25, .5, max(abs(f.x), abs(f.y)))*show;
  float eyelet = length(fract(g + .5) - .5); alb = vec3(.80, .765, .69)*(.94 + .1*fuzz.b)*dip*mix(.35, 1., smoothstep(.07, .16 + e, eyelet)); vec2 tilt = bend*.55*show;
  rough = .95;
  vec2 c = (id + .5)*CELL; float sd = word(c).r, in_ = step(sd, .0), order = (id.x*.6 - id.y)*CELL/3.2 + .5 + .05*h.x; vec2 frame_ = abs(c) - uPage*.5 - vec2(.02, -.055); float line_ = max(frame_.x, frame_.y);
  bool border = line_ > -CELL*.5 && line_ < CELL*.5 && mod(id.x + id.y, 4.) > .5, bud = line_ > CELL*.5 && line_ < CELL*1.5 && mod(id.x + id.y, 4.) < 1.;
  if ((in_ > .5 || border || bud) && order < grown*1.25) {
    float high = 0., twist = 0.; vec2 lean = vec2(0.); r += (h.yz - .5)*.07; strand(r, vec2(.7071, .7071), high, lean, twist); high = max(high - .16, high > 0. ? .02 : 0.); strand(r, vec2(.7071, -.7071)*1., high, lean, twist);
    if (high > 0.) {
      vec3 dye = border ? vec3(.05, .19, .16) : bud ? vec3(.62, .33, .06) : vec3(.40, .004, .010); float ply = abs(fract(twist) - .5)*2.;
      alb = dye*(.72 + .5*h.x)*(.62 + .5*ply)*(.85 + .35*fuzz.b)*mix(.45, 1., smoothstep(.02, .3, high)); tilt = lean*.95 + (ply - .5)*vec2(.35, .2); rough = .62;
    } else alb *= .62;
  } else if (sd < .05 && order < grown*1.25) alb *= mix(.8, 1., smoothstep(0., .05, sd));
  n = normalize(vec3(tilt - rise(p, 1.1)*.16 - rise(p, 23.)*.1, 1.));
}
`;

/** 新的一身从哪露出来。每一种都有来由：灯一列列点亮、哈气漫开、雨刮扫过去、雪堆上来、天黑下来、窗一扇扇亮、针一行行绣 */
const WEAR = /* glsl */ `
bool fresh(vec2 p){
  float u = uWipe; int to = uSuits.y;
  if (u >= 1. || to == 2) return true;
  if (to == 3) return (floor(p.x/PITCH) + .5)*PITCH < mix(-2.2, 2.2, u);
  if (to == 4) return length(p*vec2(.62, .9)) + (nz(p, .55).r - .5)*1.1 < u*2.5 - .35;
  if (to == 5) return atan(p.x, p.y + 2.7) > mix(.75, -.75, u);
  if (to == 6) return (p.y + 1.3)/2.6 + (nz(p, .9).r - .5)*.7 + (nz(p, 9.).b - .5)*.12 < u*1.7 - .35;
  if (to == 7) return dot(p, vec2(.5, -.86))*.3 + .5 + (nz(p, .5).r - .5)*.12 < u*1.4 - .2;
  if (to == 8) return dice(floor(p/vec2(.083, .097)) + 5.).x < u*1.05;
  if (to == 9) return length(p*vec2(.7, 1.)) + (nz(p, 2.5).g - .5)*.25 < u*2.3 - .1;
  return length(p*vec2(.8, 1.)) + (nz(p, 1.5).g - .5)*.5 < u*2.6 - .25;
}
vec3 wear(int k, vec2 p){ return k == 1 ? ticket(p, age) : k == 2 ? flaps(p) : k == 3 ? dots(p) : k == 4 ? window_(p) : k == 5 ? sign_(p) : k == 6 ? snow(p) : k == 7 ? neon(p) : homes(p); }
`;

export const WALL_DECLARE = HELP + TICKET + FLAPS + DOTS + WINDOW + SIGN + SNOW + NEON + HOMES + STITCH + WEAR;
export const WALL_SURFACE = /* glsl */ `{
  vec2 p = vWorld.xy; px = max(length(dFdx(p)), length(dFdy(p)))*.8; V = normalize(cameraPosition - vWorld); K = V.xy/max(V.z, .25);
  bool now = fresh(p); int k = now ? uSuits.y : uSuits.x; age = now ? uAges.y : uAges.x;
  if (k > 8) {
    if (k == 9) stitch(p, age/.55, albedo, n, rough);
    else { vec4 g = nz(p, .8), f = nz(p, 6.); albedo = vec3(.86, .87, .885)*(.95 + .07*f.b); n = normalize(vec3(-rise(p, .55)*.16 - rise(p, 2.4)*.10 - rise(p, 9.)*.10, 1.)); rough = .9; }
  } else { albedo = vec3(0.); rough = 1.; glow = wear(k, p); }
  if (uSuits.y == 5 && uWipe < 1.) { float a = atan(p.x, p.y + 2.7) - mix(.75, -.75, uWipe), d = a*length(p + vec2(0., 2.7)); if (abs(d + .012) < .02) { albedo = vec3(0.); glow = vec3(.012, .013, .015) + vec3(.55, .62, .7)*smoothstep(.004, .0, abs(d + .004)); } }     // 雨刮的胶条
}`;
