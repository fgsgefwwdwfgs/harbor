# 第三方组件与数据说明

本项目包含或分发以下第三方软件。各组件的版权归其原作者所有，许可文本位于所列目录；GPL-3.0-or-later 适用于 Harbor Viewer 自身代码，不会更改这些组件原有的许可。

| 组件 | 版本 | 许可 | 来源及用途 |
| --- | --- | --- | --- |
| Three.js | 0.160.1 / r160 | MIT | <https://github.com/mrdoob/three.js/tree/r160>；三维渲染与 OrbitControls |
| fflate | 0.8.2 | MIT | <https://github.com/101arrowz/fflate/tree/v0.8.2>；ZIP 读写 |
| meshoptimizer | 0.22.0 | MIT | <https://github.com/zeux/meshoptimizer/tree/v0.22>；网格解码 |
| tex-decoder | 2.0.0 | MIT | <https://github.com/hearhellacopters/tex-decoder/tree/30634ba>；仅使用 BC7 解码器，构建时以精简位读取函数替换 BiReader |
| ooz-wasm | 2.0.0 | GPL-3.0-or-later | <https://github.com/SnosMe/ooz-wasm>；Oodle 解压的 WebAssembly/Emscripten 封装，上游算法来自 <https://github.com/powzix/ooz>。构建时将模块封装为嵌入式脚本 |
| oozextract | 0.5.4 | MIT | <https://github.com/lvlvllvlvllvlvl/oozextract>；Rust 版解压器，在 ooz-wasm 失败时作为后备。WASM 以 base64 内嵌于 `oozextract/package/oozextract.js`，取自 npmmirror 镜像 |
| Microsoft Edge WebView2 SDK | 随源码目录内 DLL | Microsoft 软件许可条款 | `webview2/` 中的托管 DLL、加载器；许可与声明随附于该目录。系统上的 WebView2 Runtime 不包含在项目中 |

## 对应源码与许可文本

- Three.js：`three/LICENSE`。
- fflate：`fflate/LICENSE`。
- meshoptimizer：`meshopt/LICENSE.md`。
- tex-decoder：`tex/LICENSE`。
- ooz-wasm：`ooz/LICENSE`。对应 C++ 源码和 `CMakeLists.txt` 随项目放在 `ooz/`，来自 SnosMe/ooz-wasm 提交 `ebed82851988add824e092dc4db320c8fa39aaca`。常规构建直接使用随附的 `ooz/build/ooz.js`，不需要重新编译。需要重编时，在装有 Emscripten 的 `ooz/` 目录执行：

  ```text
  emcmake cmake -B build -DCMAKE_BUILD_TYPE=Release
  cmake --build build
  ```

- oozextract：`oozextract/LICENSE`。0.5.4 包在 `package.json` 中声明 MIT，但上游包未附单独的许可文件；`oozextract/LICENSE` 按该声明补列 MIT 通用文本，版权归原项目贡献者。
- WebView2 SDK：`webview2/LICENSE.txt`、`webview2/NOTICE.txt`。

## 格式参考资料

模型格式的公开说明仅用于理解与验证，项目不包含下列项目的代码或素材：

- <https://github.com/landaire/wows-toolkit/blob/main/docs/MODELS.md>
- <https://github.com/wows-tools/wows-model-exporter/blob/main/MODEL.md>

实际装配、UV、压缩方式与贴图解析基于本机游戏版本及用户提供 ZIP 的校验结果。

## 游戏兼容数据

`gameparams-mount-specs.json` 与 `gameparams-all-mounts.json` 是从本地游戏的 GameParams 整理出的舰体、挂点与武器资源对应表，用于还原原版和涂装附加设备；其中不包含原始 GameParams 文件。它们属于游戏兼容数据，不是上游程序库的一部分，不因本仓库的 GPL 声明而被重新许可。公开分发或再利用前，请确认相关游戏数据的使用权限。

## 不包含的游戏素材

本项目及公开归档不含舰船模型、DDS 贴图、涂装皮肤、PSD 文件、游戏安装包或用户工程。运行时从用户的本地游戏目录只读获取资源。游戏资产不会因为软件使用开源许可证而变为开源资产。
