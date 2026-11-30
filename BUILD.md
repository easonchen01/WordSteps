# 构建说明

## Windows x64

在 Windows 上使用完整安装的 x64 CPython 和系统的 .NET Framework 64 位 C# 编译器，运行 `python work/build_release.py`。程序输出到 `release/WordSteps.exe`。本次发行使用 CPython 3.13.2，随附的[运行时声明](work/windows-runtime-notices.rst)来自该版本。使用其他版本发行时，需同步附上对应版本的运行时声明。

## Android

在 Windows 上安装 JDK 和 Android SDK，在 `work/android-tools/` 下放置 SDK Platform 35 的 `android.jar` 和 Android Build Tools 35 的工具（`aapt2.exe`、`zipalign.exe`、`d8.jar`、`apksigner.jar`），可保留工具原有目录结构。

将 `JAVA_HOME` 或 `WORDSTEPS_JDK` 设为 JDK 安装目录，再运行 `python android/build_apk.py`。程序输出到 `release/WordSteps-Android.apk`。首次构建会生成本地签名文件，后续提供覆盖升级时需使用同一签名。请妥善保存自己的签名文件。
