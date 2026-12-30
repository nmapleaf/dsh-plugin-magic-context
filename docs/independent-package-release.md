# 独立包名与发布

> Status: current — updated for the 0.19.2 release.
> Scope: package rename, user migration, and release procedure.

本仓库的包名演进：

- `0.12.0`–`0.12.3`：`@elvisw/dsh-plugin-magic-context`
- `0.13.0`–`0.18.x`：`@elvisw/dsh-magic-context`、`@nmapleaf/dsh-magic-context`
- `0.19.0` 起：`@nmapleaf/dsh-magic-context`（0.19.0 曾短暂改为无 scope 的 `dsh-plugin-magic-context`，现已改回）

本仓库 fork 自 [`wk544863858/dsh-plugin-magic-context`](https://github.com/wk544863858/dsh-plugin-magic-context)。npm 上的 `dsh-plugin-magic-context` 属于上游维护者，与本仓库的发布无关；本仓库不向 npm 发布该名称。当前 scoped 包 `@nmapleaf/dsh-magic-context` 通过 GitHub Actions Trusted Publishing 发布到 npm，同时通过 GitHub Releases 分发预构建 tarball（`nmapleaf-dsh-magic-context-<version>.tgz`）。

## 用户迁移

这些包（旧 fork 包与上游同名包）使用同一个 Cordis loader row id `magic-context-dsh`。共装不受支持：loader
不会拒绝重复 row id，而是保留一条并可能隐藏重复设置行，结果是静默错配。安装新包前先移除旧包与上游同名包：

```bash
dsh plugin --profile web remove @elvisw/dsh-magic-context
dsh plugin --profile web remove @elvisw/dsh-plugin-magic-context
dsh plugin --profile web remove dsh-plugin-magic-context
dsh plugin --profile web add https://github.com/nmapleaf/dsh-plugin-magic-context/releases/download/0.19.2/nmapleaf-dsh-magic-context-0.19.2.tgz
```

从旧包升级还必须迁移 profile patch 的 `name` 行。loader 同时匹配 `id` 与 `name`，旧行不会自动改写；
不迁移时整行被跳过，`config`、自定义 `dataDir` 和设置看起来像丢了。新包自带
`tools/migrate-profile-package-name.mjs`，在安装目录或 hand-out 的 `tools/` 下：

```bash
node "<profile>/node_modules/@nmapleaf/dsh-magic-context/tools/migrate-profile-package-name.mjs" --patch "<profile>/cordis.patch.yml"
```

`--patch` 是必填；同一脚本也可用于 `%DSH_HOME%\cordis.patch.yml` 和 overlay 的 `cordis.patch.yml`。
脚本只改目标 id 行的 `name`，把 `dsh-plugin-magic-context`、`@elvisw/dsh-magic-context`、
`@elvisw/dsh-plugin-magic-context` 改写为 `@nmapleaf/dsh-magic-context`，保留 `config`/`dataDir`/`disabled`/注释/CRLF，
修改前写时间戳备份，第二次运行报 already migrated。

插件数据目录仍是 `~/.local/share/cortexkit/magic-context-dsh-poc/`，settings namespace 仍是
`magic-context-dsh`，schema 仍是 v11；已有记忆、journal 与会话数据的路径不变，包名迁移不移动或重写它们。

## 包名与安装脚本

- 当前包名：`@nmapleaf/dsh-magic-context`
- tarball 文件名：`nmapleaf-dsh-magic-context-<version>.tgz`
- `tools/install-magic-context.bat` 用 `PKG` 做 `dsh plugin add/remove` 的 specifier，用 `TGZ_PREFIX`
  查找 tarball；scoped 包名的 `PKG` 是 `@nmapleaf/dsh-magic-context`，`TGZ_PREFIX` 是 `nmapleaf-dsh-magic-context`，旧包移除列表覆盖上述 scoped 与无 scope 包名。
- Desktop 应用请用其自带命令运行时管理 `desktop` profile；npm CLI 的示例统一使用 `--profile web`。

## 发布步骤

### npm 发布（Trusted Publishing）

1. 更新 `package.json` 的版本与 `CHANGELOG.md`，运行 `npm run typecheck`、`npx vitest run`、
   `npm run check:i18n`、`npm run build` 与 `npm pack --dry-run`。
2. 提交并推送 `main`。
3. 推送带 `v` 前缀的版本 tag，例如：

   ```bash
   git tag v0.19.2
   git push origin v0.19.2
   ```

   `.github/workflows/release.yml` 会校验 tag 与 `package.json` 版本一致、tag 提交在 `main` 上、目标版本尚未发布，然后运行类型检查、测试、构建、i18n 与 `npm pack --dry-run`，最后以 `--access public --provenance` 发布到 npm。
4. 首次发布某个新包名（例如 `@nmapleaf/dsh-magic-context`）前，需要先在 npmjs.com 完成一次 bootstrap 发布（web/OTP 或临时 token），并为仓库与 `release.yml` 配置 Trusted Publisher；否则 OIDC 发布无法鉴权。

### GitHub Release（无 `v` tag，预构建 tarball）

1. 更新 `package.json` 的版本与 `CHANGELOG.md`，运行 `npm run typecheck`、`npx vitest run`、
   `npm run check:i18n` 与 `npm run build`。
2. 打包（脚本会同时准备 installer 与迁移脚本）：

   ```bash
   npm run pack:dist -- --out dist
   ```

   产物是 `dist/nmapleaf-dsh-magic-context-<version>.tgz`。
3. 提交并推送 `main`。
4. 打无 `v` 前缀的版本 tag 并推送，例如：

   ```bash
   git tag 0.19.1
   git push origin 0.19.1
   ```

5. 创建 GitHub Release 并上传 tarball：

   ```bash
   gh release create 0.19.1 dist/nmapleaf-dsh-magic-context-0.19.1.tgz --title v0.19.1 --notes "..."
   ```

`.github/workflows/release.yml` 只监听 `v*` tag 并尝试 npm publish；本仓库的 GitHub Release 使用无前缀
版本 tag，避免触发该 workflow。

## 不改变的东西

- loader row id：`magic-context-dsh`
- settings namespace：`magic-context-dsh`
- 插件数据目录：`~/.local/share/cortexkit/magic-context-dsh-poc/`
- schema：v11（`pending_drops.flush_requested`）
- 存储格式与 T2–T5 行为

包名之外的这些标识是数据连续性和宿主兼容性的一部分，不随包名迁移。
