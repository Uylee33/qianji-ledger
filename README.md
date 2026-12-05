# 钱迹 · 个人财务看板

云端版已上线，可使用 ChatGPT 账号登录，同一账号跨设备同步交易、资产、预算与分类。

[打开云端版](https://qianji-cloud-ledger.yaoqinyu7533.chatgpt.site/)

旧版 GitHub Pages 仍使用本地账本。请在原来记账的浏览器打开账本设置，导出个人账本 JSON，再在云端版「账号与同步 → 导入完整账本」检查并确认合并。

云端实现位于 cloud/，生产数据库与登录由 Sites 提供。参见 cloud/README.md。云端源码复用根目录 ocr/ 中的本地识别组件。

## 本地账本预览

在仓库根目录运行 python3 -m http.server 3000，然后打开 http://localhost:3000/ 。

OCR 组件的许可文件保留在 ocr/ 目录。
