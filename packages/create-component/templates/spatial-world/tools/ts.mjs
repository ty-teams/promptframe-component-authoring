/** 让 Node 直接读 src/ 里的 TypeScript：源码里的引用不写扩展名，这里补上。用法见 plan.mjs。 */
import {existsSync} from 'node:fs';
import {registerHooks} from 'node:module';

registerHooks({
  resolve(specifier, context, next) {
    if (!specifier.startsWith('.') || /\.[cm]?[jt]sx?$|\.json$/.test(specifier)) return next(specifier, context);
    const base = new URL(specifier, context.parentURL);
    const file = [`${base.href}.ts`, `${base.href}/index.ts`].find(one => existsSync(new URL(one)));
    return next(file ?? specifier, context);
  },
});
