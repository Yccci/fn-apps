# hello-fnos

飞牛 fnOS **Native** 最小示例：通过统一网关提供一个静态页面。

实现对照官方文档 [创建应用](https://developer.fnnas.com/docs/quick-started/create-application/)。开发时请同时阅读仓库根目录 [README](../README.md) 和 [AI 辅助开发指南](https://developer.fnnas.com/docs/ai-guide/)。

## 应用信息

| 项 | 值 |
| --- | --- |
| 包名 `appname` | `HelloFnos` |
| 显示名 | Hello fnOS |
| 运行方式 | Native（Python 静态文件服务 + Unix Socket） |
| 访问入口 | 统一网关 `/app/HelloFnos` |
| 运行时依赖 | `python312` |
| 最低系统 | `1.1.3100` |

## 目录

```text
hello-fnos/
├── app/
│   ├── server.py          # 在 app.sock 上提供 www/
│   ├── www/index.html
│   └── ui/
│       ├── config
│       └── images/
├── cmd/main
├── config/privilege
├── config/resource
├── wizard/
├── manifest
├── ICON.PNG
└── ICON_256.PNG
```

## 打包

```bash
cd hello-fnos
fnpack build --nosign
```

将生成的 `.fpk` 安装到测试设备后，从桌面打开 **Hello fnOS**，页面应显示「Hello fnOS 应用正在运行。」
