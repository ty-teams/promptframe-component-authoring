/** 让 Node 直接读 src/ 里的 TypeScript：源码里的引用不写扩展名，这里补上。用法见 plan.mjs。 */
import {existsSync} from 'node:fs';
import * as nodeModule from 'node:module';

// 旧版 Node 缺这两样，不拦下来的话，报出来的是看不懂的语法错误
if (!process.features.typescript || !nodeModule.registerHooks) {
  console.error(`tools/plan.mjs 要 Node 22.18 以上，现在是 ${process.versions.node}。换新版 Node 后再运行。`);
  process.exit(1);
}

nodeModule.registerHooks({
  resolve(specifier, context, next) {
    if (!specifier.startsWith('.') || /\.[cm]?[jt]sx?$|\.json$/.test(specifier)) return next(specifier, context);
    const base = new URL(specifier, context.parentURL);
    const file = [`${base.href}.ts`, `${base.href}/index.ts`].find(one => existsSync(new URL(one)));
    return next(file ?? specifier, context);
  },
});
