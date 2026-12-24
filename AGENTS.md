# 飞牛应用开发：给 AI 编程助手的说明

本仓库用于开发飞牛 fnOS 应用。动手改代码前，先对照官方文档，不要凭记忆或未公开接口实现。

## 必读

- **AI 辅助开发参考资料**：[https://developer.fnnas.com/docs/ai-guide/](https://developer.fnnas.com/docs/ai-guide/)
- **文档索引（llms.txt）**：[https://developer.fnnas.com/llms.txt](https://developer.fnnas.com/llms.txt)
- **完整文档（体积较大）**：[https://developer.fnnas.com/llms-full.txt](https://developer.fnnas.com/llms-full.txt)
- **开发文档首页**：[https://developer.fnnas.com/docs/guide/](https://developer.fnnas.com/docs/guide/)

每个官方文档页和开放 API 页上方都有「复制给 AI」按钮，可把当前页 Markdown、示例和来源链接粘贴进对话。

## 回答规则

1. 先从 [llms.txt](https://developer.fnnas.com/llms.txt) 找到相关规范，再给出实现。
2. 依据文档中的接口、权限和生命周期规则回答。
3. **不要假设未公开的接口可用**；缺少信息时指出需要确认的内容。
4. 路径使用 `TRIM_APPDEST`、`TRIM_PKGETC`、`TRIM_PKGVAR` 等环境变量，不要硬编码 `/var/apps/...`。
5. 生命周期脚本应可重复执行。权限默认 `run-as=package`，只声明实际需要的资源。
6. AI 生成的代码仍需在飞牛 fnOS 测试设备上验证，重点检查文件权限、数据清理和生命周期脚本行为。

## 提问模板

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

## 仓库约定

根目录下，**含有 `manifest` 的文件夹**各自代表一个飞牛应用。新增应用时在根目录新建文件夹，不要把多个应用混在同一个包目录里。
