# WebDock 网页工作台 · 0.4.1

fnOS 原生应用预览版：Go + HTML/CSS/JS；书签 CRUD、分类、搜索、主题和 HEAD 检测。从 fnOS 桌面或应用中心点击 WebDock，在独立浏览器标签页打开（入口 type: url），仍通过 NAS 统一网关访问。应用内部通过 iframe 加载目标网页，不做反向代理。

首页与网页浏览界面均取消固定顶部栏、侧边栏和底部状态栏。默认显示全屏沉浸式桌面；右上角可直接添加书签、检测全部、调整设置、编辑布局和切换主题。点击三横杠菜单、桌面空白处右键或 Ctrl/⌘+K 唤出命令面板，提供书签搜索、输入网址、外部打开、添加书签、外观、主题、一键检测和软件更新。内嵌网页通过底部悬浮控制器返回主页、返回上一 WebDock 网址、刷新、搜索、收藏和外部打开；控制器默认自动隐藏，底部手柄始终可唤出，支持触屏点击。Alt+H 返回主页、Alt+E 编辑桌面、Alt+R 刷新，/ 聚焦桌面搜索；跨域 iframe 获取焦点时快捷键可能无效。WebDock 界面文字禁止选中，输入框及 iframe 网页保持原有文字选择能力。

## 自定义桌面（D+A）

新版主页采用全屏沉浸式背景与 Bento 六列网格，默认透明时钟和搜索组件，保留原有桌面布局数据。分类支持展开/折叠，书签右键进入选项。桌面外观中可设置居中紧凑排列、动画及控制器自动隐藏/始终显示，这三项为当前浏览器本地设置；布局编辑完成后保存。进入编辑布局后可拖拽组件，或通过齿轮设置精确的列、行及尺寸；冲突组件自动移至空位。可隐藏、恢复时钟、搜索、分组，亦可添加独立书签。书签支持组内排序及拖动到其他分组（跨组更改需确认并立即保存书签分类）。编辑布局中的位置、外观和图标通过保存布局提交，可取消。窄屏自动按顺序重排为三列或两列，不改变保存的桌面位置。

支持预设渐变、纯色、HTTPS 图片、本地 PNG/JPEG 壁纸（2 MB 内），遮罩、模糊、卡片不透明度、圆角、图标大小、间距、名称/状态开关。书签选项支持自定义图标（HTTPS 或 PNG/JPEG 128 KB 内）及 iframe/新标签页打开。书签默认由浏览器直接请求站点 /favicon.ico，优先使用自定义图标，失败回退文字图标；外观设置可关闭自动请求。旧版未记录明确图标模式的配置首次读取时默认启用，之后保留用户选择。服务状态卡片不再显示，旧布局的状态组件自动忽略，一键检测仍在菜单内。远程图片不会由 NAS 后端代理。布局配置与书签分开按 UID 原子保存，上传图片最大 4096×4096，布局 JSON 最大 6 MiB；同账号跨设备读取保存的配置。原书签数据不迁移、不覆盖。

## 应用内二进制更新（v0.2.1 起）

首次需安装 v0.2.1 或更新的完整 FPK，以获得运行管理器。之后服务启动及页面打开时检查更新（15 秒内合并请求），另有手动检查，不进行周期检查。仅筛选 Yccci/fn-apps 的 webdock-v 正式 Release，比较数字版本并匹配架构。管理员确认后下载独立 Linux 二进制，要求 GitHub API 返回的 SHA256 摘要与 SHA256SUMS 一致，并验证文件大小、实际 SHA256 及 ELF 架构。版本信息和可信摘要直接读取 GitHub API。更新二进制和 SHA256SUMS 优先通过 gh-proxy.org 下载，允许跳转至 gh-proxy.com 和指定 GitHub 下载域名。加速请求共限时 30 秒，失败后清空临时文件并直连 GitHub 重试。

FPK 自带的 webdock 以 supervisor 模式运行，保持安装目录中的文件不变；更新二进制与版本选择记录保存在 TRIM_PKGVAR/webdock/runtime（0700）。管理器验证候选文件、停止旧 worker、启动新版并验证 Unix Socket HTTP 健康接口、实际版本及 ABI 1。新版持续健康 3 秒后原子提交选择记录；启动失败则自动恢复上一可用版本。重启应用时继续使用比 FPK 基础版本更新且通过校验的运行版本，否则回到 FPK 版本。书签、桌面配置和壁纸所在的数据目录不替换；回滚仅回滚程序，不回滚用户数据，后续二进制更新必须保证数据格式向后兼容。

fnOS 应用中心显示的是 FPK 安装版本，WebDock 内显示实际运行版本。涉及应用入口、权限、生命周期、管理器 ABI 变更时必须升级完整 FPK，不可通过普通二进制更新实现。若运行目录所在文件系统禁止执行，更新会失败并回滚，不提供手动安装回退。

更新信任边界是 GitHub 仓库发布权限、HTTPS 与 GitHub 提供的摘要；目前没有配置独立签名密钥，不是独立数字签名或 fnOS 官方签名认证。请保护仓库发布权限。CI 使用真实 Linux 进程进行成功切换、失败回滚、重启后版本保持及书签文件保留测试；fnOS 真机仍需验证。

## 构建

GitHub Actions 页面选择 Build WebDock FPK，支持手动构建、main 提交和 webdock-v* 标签。AMD64 / ARM64 均构建成功后，main 或版本标签构建自动读取 manifest version，创建或更新 [Release](https://github.com/Yccci/fn-apps/releases)，包含两份 FPK、两份独立 Linux 二进制和 SHA256SUMS。相同版本覆盖安装包但不移动已有 Tag，Release 说明从 [CHANGELOG.md](CHANGELOG.md) 中提取与 Manifest 版本号一致的章节，并记录本次构建的实际源码 commit。每次功能变更须同步更新该版本的日志，缺少日志时构建测试失败；正式版本建议递增版本号。PR 仅构建测试，不发布。也可从 Actions 下载 Artifacts。

本地需要 Go 1.22+ 和官方 fnpack：
    go test ./...
    go run . -dev -data ./local-data
    bash scripts/build.sh amd64
    bash scripts/build.sh arm64

本地预览 http://127.0.0.1:8787/app/webdock 。-dev 只用于本地开发。

## 安全及限制

生产只监听 TRIM_APPDEST/app.sock，Socket 权限 0660；使用网关 X-Trim-Userid / X-Trim-Isadmin，按 UID 原子写入书签。需真机核实网关覆盖身份头、路由前缀、Socket 属组及访问权限。不得向网络暴露 Socket。

仅 HTTP/HTTPS，无凭据。HEAD 检测不转发 Cookie、Authorization 或使用环境代理；验证 DNS 候选地址并连接验证后的 IP。私网默认禁止，NAS 管理员可在 TRIM_PKGETC/webdock-allowlist.txt 逐行明确允许私有 IP；回环和链路本地仍禁止。应配合网络级出站控制。

iframe 使用 sandbox，仅允许脚本和表单，禁止直接加载 fnOS 同源地址。第三方 Cookie、混合内容、CSP/XFO 可能导致不兼容；请外部打开，不绕过站点安全头。HEAD 结果不是 iframe 加载成功的证明。

升级保留应用数据；卸载前备份，不承诺系统卸载后保留。应用不申请 root、文件授权或额外用户组。

## 参考及状态

官方文档索引 https://developer.fnnas.com/llms.txt 在原开发环境无法直接读取；参考同步镜像 https://github.com/ckcoding/fnnas-docs 和 https://github.com/FNOSP/fnos-developer-skill 。Native 统一网关兼容基线暂为 1.1.3100。CI 使用固定版本 fnpack 1.2.1（社区项目使用的官方二进制）；产物是测试包，非官方签名认证包。真实安装、升级、卸载及签名规则需进一步验证。
