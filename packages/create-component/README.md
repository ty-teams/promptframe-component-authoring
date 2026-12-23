# create-promptframe-component

Create a PromptFrame-compatible video component project from the standard React template.

The generated project has no Git remote by default. It is meant to be validated and uploaded through `@promptframe/cli`.

```bash
npx create-promptframe-component ./my-component --name my-component --display-name "My Component"
```

### 连续空间舞台组件

生成器用 `--spatial-entry` 选择作者入口。

| 参数 | 生成内容 |
| --- | --- |
| `world` | 整片工程：自带镜头、光线、成像、排版和声音的零件，默认是一个打好光线、材质和镜头的三维起点，另附三部风格不同的样片作参考。先定片子的样子，再挑零件，做法在生成目录的 `README.md`。 |
| `scene_object` | 由 `createSpatial` 创建 Three 物件、逐帧更新姿态和可选锚点。在支持空间入口 v2 的平台使用 `authored_object` 图层。 |
| `frame_effect` | 按命名视图读取画面的帧效果。 |
| `scene_transition` | 读取前后两个幕面的交接。 |
| `motion` | 物件动作，或通过 `--motion-target camera` 生成相机轨迹。 |

独立工程在生成目录安装。

```bash
npx create-promptframe-component ./tower --spatial-entry scene_object
cd tower
npm install
npx promptframe check .
```

多组件仓库在根目录安装一次。追加组件沿同一根目录生成，运行 `pnpm install` 更新根 `pnpm-lock.yaml` 的各组件 importer。在根目录用 `promptframe check . --workspace-component <id>` 校验目标组件。空间物件的 `geometry` 接受 1 到 32 个几何部分。

Advanced teams can scaffold an explicit multi-component workspace:

```bash
npx create-promptframe-component ./component-workspace \
  --workspace \
  --component image-particle-remotion \
  --display-name "Image Particle Remotion"
cd component-workspace
pnpm install
npx promptframe workspace validate . --json
npx promptframe check . --workspace-component @marketplace/image-particle-remotion --json
npx promptframe setup-ci . --provider github --workspace
```

The generated workspace writes `promptframe-workspace.json`, a root `package.json`, and `pnpm-workspace.yaml`. Run `pnpm install` at the workspace root before `check` or `upload` so the shared pnpm lockfile is available as dependency evidence. Use this mode only when the repository intentionally owns multiple independent components; otherwise keep one component per repository.

Running the same `--workspace` command against an existing workspace appends the new component and merges root files. It preserves existing component registrations and root package scripts, and CI workflows stay managed from the repository root through `promptframe setup-ci . --provider github --workspace`.

`--component-path` 支持将组件放在作品或能力域目录下。脚手架把该目录登记到 `pnpm-workspace.yaml`，根锁文件即可记录组件依赖。参见[仓库目录示例](https://github.com/ty-teams/promptframe-component-authoring/tree/main/examples/component-repository-layouts)。

Use `--force` only when intentionally refreshing template files in an existing target directory.
