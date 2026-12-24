# WebDock 网页工作台 · 0.2.0

fnOS 原生应用预览版：Go + HTML/CSS/JS；书签 CRUD、分类、搜索、主题和 HEAD 检测。从 fnOS 桌面或应用中心点击 WebDock，在独立浏览器标签页打开（入口 type: url），仍通过 NAS 统一网关访问。应用内部通过 iframe 加载目标网页，不做反向代理。

左侧书签分类支持点击展开/折叠，显示分类书签数量，并在当前浏览器保存折叠状态。搜索期间自动展开匹配分类，清空搜索后恢复之前的状态；首页书签卡片及检测不受折叠影响。地址栏最左侧的面板按钮可收起或展开整个左侧书签面板，收起后扩大网页显示区域，当前 iframe 不会重新加载；面板状态保存在当前浏览器。

## 自定义桌面（D+A）

新版主页采用沉浸式背景与 Bento 六列网格。进入编辑布局后可拖拽组件，或通过齿轮设置精确的列、行及尺寸；冲突组件自动移至空位。可隐藏、恢复时钟、搜索、状态、分组，亦可添加独立书签。书签支持组内排序及拖动到其他分组（跨组更改需确认并立即保存书签分类）。编辑布局中的位置、外观和图标通过保存布局提交，可取消。窄屏自动按顺序重排为三列或两列，不改变保存的桌面位置。

支持预设渐变、纯色、HTTPS 图片、本地 PNG/JPEG 壁纸（2 MB 内），遮罩、模糊、卡片不透明度、圆角、图标大小、间距、名称/状态开关。书签选项支持自定义图标（HTTPS 或 PNG/JPEG 128 KB 内）及 iframe/新标签页打开。可选站点 favicon 默认关闭，启用后由浏览器直接请求。远程图片不会由 NAS 后端代理。布局配置与书签分开按 UID 原子保存，上传图片最大 4096×4096，布局 JSON 最大 6 MiB；同账号跨设备读取保存的配置。原书签数据不迁移、不覆盖。

## 更新检测

服务启动和页面打开时各触发一次检查（15 秒内合并请求），另有手动检查，不进行周期检查。仅筛选 Yccci/fn-apps 的 webdock-v 正式 Release，比较数字版本，匹配运行架构。管理员可下载临时 FPK 并校验 SHA256SUMS 及 GitHub 提供的摘要（如存在），校验结束清理文件。当前未确认公开、可保留数据的 fnOS 自升级接口，因此不执行安装、不提权、不提供手动安装回退。校验不等于官方签名认证。

## 构建

GitHub Actions 页面选择 Build WebDock FPK，支持手动构建、main 提交和 webdock-v* 标签。AMD64 / ARM64 均构建成功后，main 或版本标签构建自动读取 manifest version，创建或更新 [Release](https://github.com/Yccci/fn-apps/releases)，包含两份 FPK 和 SHA256SUMS。相同版本覆盖安装包但不移动已有 Tag，Release 说明从 [CHANGELOG.md](CHANGELOG.md) 中提取与 Manifest 版本号一致的章节，并记录本次构建的实际源码 commit。每次功能变更须同步更新该版本的日志，缺少日志时构建测试失败；正式版本建议递增版本号。PR 仅构建测试，不发布。也可从 Actions 下载 Artifacts。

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
