/**
 * 示例数据：虚构的 100 个人，两年的月薪（元），从低到高排好。换成真实数据时要写明出处。
 * 画面里的每个数字都从这里算，改了数据，柱子和字会一起变；旁白是念出来的，要自己跟着改。
 */

/** 前 95 个人按一条常见的收入曲线排开，最后 5 个人单独写 */
const middle = Array.from({length: 95}, (_, i) => {
  const u = (i + 0.5) / 100;
  // 正态分布的反函数（Acklam 的中段近似），再取指数，就是「多数人挤在中间偏低处」的样子
  const q = u - 0.5;
  const r = q * q;
  const z = u < 0.02425 || u > 0.97575 ? Math.sign(q) * 2.2
    : ((((((-39.69683 * r + 220.9461) * r - 275.9285) * r + 138.3578) * r - 30.66480) * r + 2.506628) * q)
      / (((((-54.47610 * r + 161.5858) * r - 155.6990) * r + 66.80131) * r - 13.28068) * r + 1);
  return Math.round((6800 * Math.exp(z * 0.42)) / 50) * 50;
});

export const before = [...middle, 26000, 34000, 48000, 72000, 118000];
/** 绝大多数人涨了一两百元，涨得多的都在最右边 */
export const after = before.map((pay, i) => i < 95 ? pay + (i % 3 === 0 ? 50 : 100) : [31000, 43000, 64000, 98000, 166000][i - 95]!);

const mean = (list: number[]) => Math.round(list.reduce((sum, one) => sum + one, 0) / list.length);
/** 正中间的那个人：100 个人里取第 50 个 */
export const MIDDLE = 49;
export const facts = {
  meanBefore: mean(before),
  meanAfter: mean(after),
  /** 平均数涨了百分之几 */
  growth: Math.round((mean(after) / mean(before) - 1) * 100),
  /** 今年有几个人高过平均数 */
  above: after.filter(pay => pay > mean(after)).length,
  middleBefore: before[MIDDLE]!,
  middleAfter: after[MIDDLE]!,
  top: after[99]!,
  /** 全部涨幅里，最高的 5 个人占了百分之几 */
  topShare: Math.round((after.slice(95).reduce((sum, pay, i) => sum + pay - before[95 + i]!, 0) / after.reduce((sum, pay, i) => sum + pay - before[i]!, 0)) * 100),
};
export const yuan = (value: number) => value.toLocaleString('en-US');
