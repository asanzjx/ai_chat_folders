# AI_CHAT_Folders

本项目为 Chrome 插件，实现为 DeepSeek 和豆包网页版提供对话文件夹管理功能，基于 DeepSeek 开发。

目前支持功能：
- 文件夹管理：新建；删除
- 对话管理：实时搜索；新建对话且可选择文件夹；删除记录（不删除平台数据）；平台删除对话后自动同步移除记录（DeepSeek 目前需刷新页面）

## 使用
chrome://extensions/ 启用"开发者模式"

效果示例：
![示例图片](./result.png)

## 目录结构

ai-chat-folders/
├── manifest.json
├── background.js
├── shared.js
├── deepseek-content.js
├── doubao-content.js
└── icons/
    ├── icon16.png
    ├── icon48.png
    └── icon128.png