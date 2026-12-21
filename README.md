# 尺素 · 把聊天读成书

**尺素（srBook Reader）** 是一个纯离线的 Android 阅读器：把 SillyTavern 导出的聊天记录（JSONL）整理成一本可以安静翻读的书。

不联网、不登录、不申请任何 Android 权限。书、进度、书签、划线、设置和规则全部只保存在手机本地。

> 当前版本：**v1.2.11**（versionCode 10211，minSdk 24 / targetSdk 34）。

---

## 下载

- [最新 APK（GitHub Releases）](https://github.com/lliysp/chisu/releases/latest)
- 也可以在本仓库的 Releases 中下载 `ChiSu-v1.2.11.apk`。
- 安装：传到手机点开安装（允许「安装未知应用」）；或 USB 连接后 `adb install -r ChiSu-v1.2.11.apk`。
- 升级会保留书架、进度、设置和规则。卸载/清除数据会清空本地数据，操作前请先备份。

---

## 功能

- **导入酒馆聊天**：支持 SillyTavern 导出的 `.jsonl` 聊天记录，兼容消息数组；自动提取书名，保留每条消息的全部 swipe 版本。
- **整理成书**：开场白单独成为序章，其余消息按楼分组章节；目录可合并章节、长按重命名章节；章节名可从标题或自定义正则提取。
- **三种阅读方式**：上下滑动、左右翻页、仿真卷页；支持进度记忆、四角信息、快捷手势、音量键翻页与保持亮屏。
- **划线、备注、书签**：长按选中文字可划线、写备注或编辑；支持编辑本页、恢复原文、删除整段（二次确认）；全文搜索、只搜当前章、搜索结果上下条导航。
- **排版与主题**：字号、行距、宋/黑/楷体与自定义 TTF/OTF/WOFF 字体；米纸/纯白/夜间主题；字体颜色、引号对白颜色、自定义阅读背景。
- **用户消息样式**：强调色、左边线颜色/粗细/线型、底色与不透明度、文字颜色；支持全局或逐条隐藏用户消息、隐藏用户名、显示正文分割线。
- **自定义渲染规则**：导入 SillyTavern 正则 JSON 或手动新增规则，分组管理、启用/停用、编辑与测试预览。规则在**阅读时动态应用**：关闭规则恢复原文，开启规则即时渲染；HTML 经白名单清洗，不执行脚本/事件。**应用不预置任何个人正则预设**——所有规则都由使用者自己准备、导入或编写并管理；没有对应规则时原始标记按普通文本显示，社交卡片也不会被默认解析。
- **书签/封面/分组**：单书导出 `.srbook`，整机备份/恢复（设置、书、进度、书签、批注、字体/背景/头像/封面等），导出划线备注 Markdown。
- **默认示例书**：内置《把聊天读成书》说明小册子，随版本重写；未修改过的旧示例书会在升级时自动更新。如果删掉了它，可以从 [`examples/把聊天读成书.json`](examples/把聊天读成书.json) 下载，再用应用的「导入」重新加回书架。
- **阅读设置分区**：阅读设置分为「排版与阅读、主题与颜色、显示与样式、手势与亮屏」四个可折叠分区，一组展开、其余收起。

### 关于旧书

v1.2.6 起导入的 JSONL 会保存清洗后的原文快照，动态渲染规则才能在不重导的情况下开关。**更早版本导入、没有原文快照的书需要重新导入一次原始 JSONL**，才能随渲染规则的开关恢复原文。已有普通书和已存卡片块仍可继续阅读。

---

## 从源码构建

> 仓库不包含签名 keystore、APK、内部调试数据或用户数据。APK 只作为 GitHub Release 附件提供。

环境：

- Node.js（构建脚本使用 ES modules，建议 Node 20+）
- JDK 21
- Android SDK Platform 36、Build-Tools 36.0.0（`aapt2`、`d8`、`apksigner`、`zipalign`）
- 可选：Python 3（重新生成图标时用 `tools/make-icons.py`）

```powershell
# 1) 把分段源码拼成 app/src/main/assets/reader.js
node tools/build-reader.mjs

# 2) 提供签名口令（二选一）
$env:SRBOOK_KEY_PASS = 'your-signing-password'
# 或在 keystore/signing.json 写 { "alias": "your-alias", "password": "your-password" }

# 3) 构建 APK；首次运行且没有 keystore 时会生成一个长期签名 keystore
node build-apk.mjs
```

环境变量（可选，覆盖默认路径）：

- `ANDROID_HOME` 或 `ANDROID_SDK_ROOT`（默认 `E:/AndroidSdk`）
- `SRBOOK_JDK`（默认 `E:/jdk21`）
- `ANDROID_BUILD_TOOLS`（默认 `<Android SDK>/build-tools/36.0.0`）
- `ANDROID_PLATFORM_JAR`（默认 `<Android SDK>/platforms/android-36/android.jar`）
- `SRBOOK_KEYSTORE`、`SRBOOK_KEY_ALIAS`、`SRBOOK_KEY_PASS`

`keystore/`、`build/`、`dist/`、`*.log` 已在 `.gitignore` 中忽略；不要把签名材料或构建产物提交到仓库。

### 源码结构

```text
app/src/reader/        reader.js 的分段源码（按文件名排序拼接）
app/src/main/assets/   手写 reader.html / reader.css / st-import.js / seed.js 与生成的 reader.js
app/src/main/java/     Android WebView 壳（MainActivity）
examples/              可重新导入的默认示例书 JSON
tools/                 build-reader.mjs、make-icons.py、品牌源图
build-apk.mjs          不依赖 Gradle 的 APK 打包脚本
VERSION                当前版本（1.2.11）
```

- `app/src/main/assets/reader.js` 是生成物：请改 `app/src/reader/*.js`，再运行 `node tools/build-reader.mjs`。
- Android 壳不申请权限，页面资源通过本地虚拟源映射，不会发起真实网络请求。

---

## 主要版本变化

- **v1.2.11**：应用、默认示例书和仓库不再附带或推荐任何个人社交卡片正则预设；默认示例书 `guideVersion=3`（未改动的旧指南会更新），并提供可重新导入的 `examples/把聊天读成书.json`。
- **v1.2.10**：重写内置示例书《把聊天读成书》；未修改过的旧示例书随升级自动更新（用户改过则保留不动）；构建脚本不再内置签名口令，并支持带预发布后缀的 VERSION（同时保持数字 versionCode）。
- **v1.2.9**：阅读设置改为 4 个可折叠分区。
- **v1.2.8**：滚动进度热路径 rAF 合并、四角标题缓存、章节渲染的批注索引等性能优化。
- **v1.2.7**：不再默认内置解析五类社交卡片（由使用者自己导入或编写渲染规则）；未显示用户名时，菜单唤起不再推挤正文。
- **v1.2.6**：自定义渲染规则改为阅读时动态应用并保存原文快照。
- **v1.2.5**：用户消息独立样式（颜色、左边线、底色/透明度、文字颜色）与正文排版统一。
- 更早：正文分割线、搜索导航、删除段落、逐条隐藏用户消息、多版本、备份/恢复、微信/微博等社交卡片……

---

## 隐私

- 不申请网络权限，不联网，不登录，不包含遥测。
- 所有书、设置、批注、规则、素材都在手机的 IndexedDB / 本地键值仓库中。
- 备份文件与单书导出文件由用户自己保存；移动到其他设备前请自行保管。
- 真机截图、用户聊天内容、签名密钥都不会放进本仓库。
