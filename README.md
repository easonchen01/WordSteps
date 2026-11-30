# 词间 WordSteps

一个适用于 Windows 和安卓的英语词汇学习工具。导入自己的词表，按项目管理词汇和学习进度，也可以从示例词表开始。

## 下载安装

在 [Releases](https://github.com/easonchen01/WordSteps/releases/latest) 下载对应安装包。

| 平台 | 文件 | 使用方法 |
|---|---|---|
| Windows x64 | `WordSteps.exe` | 双击启动，学习页面会在默认浏览器打开。也提供带说明的 ZIP。 |
| Android 8.0 或以上 | `WordSteps-Android-1.0.3.apk` | 在手机上打开 APK 安装。已有同签名旧版可直接覆盖安装。 |

## 功能

- 导入 XLSX、DOCX、CSV、TSV 和 TXT 词表，导出可编辑的 Word 词汇表。
- 拆分大词表、批量重命名子项目、查看全部星标词汇。
- 查看今日和累计学习进度，区分从未浏览和今日未浏览。
- 可选用 DeepSeek 校正词表、补全释义和双语例句，或用选中的词汇生成英中对照短文。发起 AI 请求前会显示费用估算。

词库和学习记录保存在本机。使用 AI 功能时，选中的词汇或短文会发送给 DeepSeek，由配置的密钥所属账户计费。Android 在应用内设置密钥，Windows 在启动窗口设置。

## 从源码运行

安装 Python 3.10 或以上，在仓库根目录执行 `python outputs/wordsteps_server.py`。程序会打开本机学习页面。AI 功能可通过当前会话的 `DEEPSEEK_API_KEY` 环境变量配置。

从源码打包需要额外工具，见 [构建说明](BUILD.md)。
