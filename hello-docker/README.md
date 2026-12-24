# hello-docker

飞牛 fnOS **Docker** 最小示例：用 `nginx:alpine` 提供一个静态页面。

实现对照官方文档 [Docker 应用案例](https://developer.fnnas.com/docs/examples/docker/)。开发时请同时阅读仓库根目录 [README](../README.md) 和 [AI 辅助开发指南](https://developer.fnnas.com/docs/ai-guide/)。

## 应用信息

| 项 | 值 |
| --- | --- |
| 包名 `appname` | `hello-docker` |
| 显示名 | Hello Docker |
| 运行方式 | Docker Compose |
| 镜像 | `nginx:alpine` |
| 服务端口 | `8080` |
| 访问入口 | 端口入口 `http://<设备>:8080/` |

## 目录

```text
hello-docker/
├── app/
│   ├── docker/
│   │   ├── docker-compose.yaml
│   │   └── html/index.html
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

Docker 应用的启动和停止由飞牛 fnOS 根据 `docker-project` 资源处理。`cmd/main` 的 `start` / `stop` 保持空操作，`status` 检查容器 `hello-docker-web` 是否在运行。

## 打包

```bash
cd hello-docker
fnpack build --nosign
```

安装后请确认：镜像能拉取、容器能启停、`cmd/main status` 返回正确、桌面卡片能打开页面。镜像需要支持目标设备架构（x86 / ARM）。
