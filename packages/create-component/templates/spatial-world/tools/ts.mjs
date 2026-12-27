/**
 * 让 Node 直接读 src/ 里的 TypeScript：源码里的引用不写扩展名，这里补上。用法见 plan.mjs。
 * Node 22.18 起自己会读 TypeScript，不用装依赖。旧一些的（20.19 起）借工程里的 typescript 来读，先 npm install。
 */
import {existsSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import * as nodeModule from 'node:module';

export const resolve = (specifier, context, next) => {
  if (!specifier.startsWith('.') || /\.[cm]?[jt]sx?$|\.json$/.test(specifier)) return next(specifier, context);
  const base = new URL(specifier, context.parentURL);
  const file = [`${base.href}.ts`, `${base.href}/index.ts`].find(one => existsSync(new URL(one)));
  return next(file ?? specifier, context);
};

/** 只有旧版 Node 用得到 */
export const load = async (url, context, next) => {
  if (!url.startsWith('file:') || !url.endsWith('.ts')) return next(url, context);
  const {default: ts} = await import('typescript');
  const compilerOptions = {module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, inlineSourceMap: true};
  return {format: 'module', shortCircuit: true, source: ts.transpileModule(await readFile(new URL(url), 'utf8'), {compilerOptions, fileName: url}).outputText};
};

// 旧版 Node 在另一个线程里再读一遍这个文件，只取上面两个函数，网址带 ?hooks
if (!import.meta.url.endsWith('?hooks')) {
  if (process.features.typescript && nodeModule.registerHooks) nodeModule.registerHooks({resolve});
  else if (existsSync(new URL('../node_modules/typescript/package.json', import.meta.url))) nodeModule.register(`${import.meta.url}?hooks`);
  else {
    console.error(`现在是 Node ${process.versions.node}，还不会自己读 TypeScript。先 npm install 再运行，或者换 Node 22.18 以上。`);
    process.exit(1);
  }
}
