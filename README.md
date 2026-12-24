# 飞牛 fnOS 应用合集

本仓库是多个 **飞牛 fnOS 应用** 的合集：根目录下每个独立文件夹对应一个应用。在飞牛设备上开发、打包、测试和上架时，**必须以官方开发文档为准**，不要凭经验或未公开接口实现。

## 必须参考的官方文档

开发飞牛应用前，请先阅读飞牛应用开放平台文档：

| 用途 | 地址 |
| --- | --- |
| 开发者平台首页 | [https://developer.fnnas.com/docs/guide/](https://developer.fnnas.com/docs/guide/) |
| 准备工作 | [https://developer.fnnas.com/docs/quick-started/prerequisites/](https://developer.fnnas.com/docs/quick-started/prerequisites/) |
| 创建应用 | [https://developer.fnnas.com/docs/quick-started/create-application/](https://developer.fnnas.com/docs/quick-started/create-application/) |
| 测试应用 | [https://developer.fnnas.com/docs/quick-started/test-application/](https://developer.fnnas.com/docs/quick-started/test-application/) |
| 应用签名 | [https://developer.fnnas.com/docs/quick-started/app-signing/](https://developer.fnnas.com/docs/quick-started/app-signing/) |
| 上架应用 | [https://developer.fnnas.com/docs/quick-started/publish-application/](https://developer.fnnas.com/docs/quick-started/publish-application/) |
| 应用框架 | [https://developer.fnnas.com/docs/core-concepts/framework/](https://developer.fnnas.com/docs/core-concepts/framework/) |
| Manifest | [https://developer.fnnas.com/docs/core-concepts/manifest/](https://developer.fnnas.com/docs/core-concepts/manifest/) |
| fnpack | [https://developer.fnnas.com/docs/cli/fnpack/](https://developer.fnnas.com/docs/cli/fnpack/) |
| Native 案例 | [https://developer.fnnas.com/docs/examples/native/](https://developer.fnnas.com/docs/examples/native/) |
| Docker 案例 | [https://developer.fnnas.com/docs/examples/docker/](https://developer.fnnas.com/docs/examples/docker/) |
| 开放 API | [https://developer.fnnas.com/api/overview/](https://developer.fnnas.com/api/overview/) |

文档会随系统版本更新。实现细节、字段含义、生命周期和权限模型，一律以 [developer.fnnas.com](https://developer.fnnas.com/docs/guide/) 当前页面为准。

## 飞牛 AI 辅助开发参考资料

使用 Cursor、Grok 或其他 AI 编程助手开发飞牛应用时，请把官方 AI 指南和文档索引作为上下文：

**参考资料地址： [https://developer.fnnas.com/docs/ai-guide/](https://developer.fnnas.com/docs/ai-guide/)**

配套索引：

- [https://developer.fnnas.com/llms.txt](https://developer.fnnas.com/llms.txt) — 文档索引，覆盖开发文档和开放 API，适合先按问题查找相关页面
- [https://developer.fnnas.com/llms-full.txt](https://developer.fnnas.com/llms-full.txt) — 完整文档内容，文件较大，请按工具的上下文容量选择使用

每个开发文档和开放 API 页面上方都有「复制给 AI」按钮，可复制当前页 Markdown、代码示例和来源链接。

仓库内的 [AGENTS.md](./AGENTS.md) 也写了同样的约定，方便 AI 助手直接读取。

官方推荐的提问方式（请按实际应用改写后发送）：

```text
我要开发一个飞牛 fnOS 应用。
应用目标：[描述核心功能]
系统版本：[填写实际版本]
运行方式：[原生应用 / Docker 应用]
技术栈：[填写语言和框架]
当前问题：[描述问题及预期结果]

请先从文档索引找到相关规范，再给出实现：
文档索引：https://developer.fnnas.com/llms.txt

请依据文档中的接口、权限和生命周期规则回答。
不要假设未公开的接口可用；缺少信息时请指出需要确认的内容。
```

AI 生成的代码仍需在飞牛 fnOS 测试设备上验证，尤其应检查文件权限、数据清理和生命周期脚本行为。

## 仓库结构

含有 `manifest` 的文件夹视为一个飞牛应用。根目录的文档、许可证和编辑器配置不是应用。

```text
.
├── README.md              # 本说明
├── AGENTS.md              # 给 AI 编程助手的开发约定
├── LICENSE
├── hello-fnos/            # Native 最小示例（统一网关 + 静态页）
└── hello-docker/          # Docker 最小示例（nginx:alpine）
```

当前应用：

| 文件夹 | 类型 | 说明 | 官方依据 |
| --- | --- | --- | --- |
| [`hello-fnos/`](./hello-fnos/) | Native | 通过统一网关提供静态「Hello fnOS」页面 | [创建应用](https://developer.fnnas.com/docs/quick-started/create-application/) |
| [`hello-docker/`](./hello-docker/) | Docker | 用 nginx 容器提供「Hello Docker」页面 | [Docker 应用案例](https://developer.fnnas.com/docs/examples/docker/) |

每个应用包的常见结构（以官方 `fnpack create` 为准）：

```text
myapp/
├── app/                   # 运行文件、UI、Docker 编排
│   ├── ui/
│   │   ├── config
│   │   └── images/
│   └── docker/            # Docker 应用才需要
│       └── docker-compose.yaml
├── cmd/                   # 生命周期脚本
├── config/
│   ├── privilege
│   └── resource
├── wizard/
├── manifest
├── ICON.PNG               # 64×64
└── ICON_256.PNG           # 256×256
```

安装后的系统目录、环境变量和脚本职责见 [应用框架](https://developer.fnnas.com/docs/core-concepts/framework/) 与 [环境变量](https://developer.fnnas.com/docs/core-concepts/environment-variables/)。

## 新增一个飞牛应用

1. 安装 [fnpack](https://developer.fnnas.com/docs/cli/fnpack/)。
2. 在本仓库根目录创建应用（文件夹名建议使用小写与连字符）：

   ```bash
   # Native 应用
   fnpack create my-app

   # 无桌面入口的服务
   fnpack create my-app --without-ui true

   # Docker 应用
   fnpack create my-app --template docker

   # 无桌面入口的 Docker 服务
   fnpack create my-app --template docker --without-ui true
   ```

3. 按官方文档填写 `manifest`、`config/privilege`、`config/resource`、入口和生命周期脚本。
4. 在该文件夹内增加自己的 `README.md`，写清应用目标、运行方式和测试要点。

也可以把 `hello-fnos` 或 `hello-docker` 复制一份再改，但仍须对照当前官方文档核对字段和脚本。

## 开发与打包

准备一台飞牛 fnOS 测试设备，以及能访问该设备的开发电脑。清单见 [准备工作](https://developer.fnnas.com/docs/quick-started/prerequisites/)。

在某个应用目录中打包：

```bash
cd hello-fnos
fnpack build --nosign          # 仅用于本地调试，不能提交上架
# fnpack build                 # 正式包：先完成应用签名并导入证书
```

也可指定目录：

```bash
fnpack build --directory ./hello-fnos --nosign
```

安装到测试设备：

```bash
appcenter-cli install-fpk hello-fnos.fpk
```

也可以在飞牛应用中心使用手动安装。测试步骤见 [测试应用](https://developer.fnnas.com/docs/quick-started/test-application/)。

## 开发约定

- 一个文件夹只放一个应用包，`appname` 在飞牛生态中保持唯一。
- 不要提交 `.fpk`、开发者私钥或证书。
- 不要硬编码 `/var/apps/{appname}`，使用 `TRIM_APPDEST`、`TRIM_PKGETC`、`TRIM_PKGVAR` 等变量。
- 生命周期脚本应可重复执行。
- 默认使用 `run-as=package`，只声明实际需要的资源。
- 上架前按 [应用签名](https://developer.fnnas.com/docs/quick-started/app-signing/) 签名，再走 [上架应用](https://developer.fnnas.com/docs/quick-started/publish-application/)。

## 许可证

源码默认使用 [MIT License](./LICENSE)。上架到飞牛应用中心时，还须遵守飞牛开发者平台的相关条款。
