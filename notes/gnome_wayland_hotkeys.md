# Debian GNOME 全局快捷键配置指南（Pot）

目标：在 Debian GNOME（尤其是 Wayland 会话）下，通过系统自定义快捷键调用 Pot 的本地 HTTP 服务（默认端口 `60828`），替代应用内全局快捷键。

> 说明：本文档可直接交给目标机器上的 Agent 执行配置。执行前请先确认 Pot 已在后台运行，且 `curl` 已安装。

---

## 一、快捷键与命令清单

| 功能 | 快捷键 | GNOME 名称 | 绑定命令 |
| :--- | :--- | :--- | :--- |
| 划词翻译 | `Alt+1` | `Pot 划词翻译` | `curl -s http://127.0.0.1:60828/selection_translate` |
| 输入翻译 | `Alt+2` | `Pot 输入翻译` | `curl -s http://127.0.0.1:60828/input_translate` |
| 文字识别（OCR） | `Alt+3` | `Pot 文字识别` | `curl -s http://127.0.0.1:60828/ocr_recognize` |
| 划词朗读（TTS） | `Alt+4` | `Pot 划词朗读` | `curl -s http://127.0.0.1:60828/selection_tts` |
| 语音识别（ASR） | `Alt+5` | `Pot 语音识别` | `curl -s http://127.0.0.1:60828/asr` |

> 截图翻译当前未启用。若后续需要，接口为 `http://127.0.0.1:60828/ocr_translate`（使用外部截图工具时为 `http://127.0.0.1:60828/ocr_translate?screenshot=false`）。

---

## 二、前置检查

1. 安装 `curl`（如缺失）：
   ```bash
   sudo apt install -y curl
   ```
2. 验证 Pot 本地服务是否连通：
   ```bash
   curl -s http://127.0.0.1:60828/input_translate
   ```
   正常会返回 `ok` 并弹出输入翻译窗口。
   如果端口不是 `60828`，请在 Pot 设置中查看实际「服务端口」，并统一替换本文命令中的端口号。

---

## 三、Wayland 下「文字识别（Alt+3）」的外部截图替代命令

在纯 Wayland 会话下，如果 Pot 内置截图无法正常工作，请使用外部截图工具将区域截图保存到 `~/.cache/com.pot-app.desktop/pot_screenshot_cut.png`，再调用 `?screenshot=false` 接口。

GNOME 自定义快捷键不直接解析 `&&`，需使用 `sh -c '...'` 包裹。

### 选项 1：使用 `gnome-screenshot`
安装：
```bash
sudo apt install -y gnome-screenshot
```
命令：
```text
sh -c 'mkdir -p ~/.cache/com.pot-app.desktop && rm -f ~/.cache/com.pot-app.desktop/pot_screenshot_cut.png && gnome-screenshot -a -f ~/.cache/com.pot-app.desktop/pot_screenshot_cut.png && test -f ~/.cache/com.pot-app.desktop/pot_screenshot_cut.png && curl -s "http://127.0.0.1:60828/ocr_recognize?screenshot=false"'
```

### 选项 2：使用 `flameshot`
安装：
```bash
sudo apt install -y flameshot
```
命令：
```text
sh -c 'mkdir -p ~/.cache/com.pot-app.desktop && rm -f ~/.cache/com.pot-app.desktop/pot_screenshot_cut.png && flameshot gui -s -p ~/.cache/com.pot-app.desktop/pot_screenshot_cut.png && test -f ~/.cache/com.pot-app.desktop/pot_screenshot_cut.png && curl -s "http://127.0.0.1:60828/ocr_recognize?screenshot=false"'
```

---

## 四、配置方式

### 方式 A：通过 GNOME 设置界面手动添加
1. 打开 **设置（Settings）** → **键盘（Keyboard）** → **键盘快捷键（Keyboard Shortcuts）** → **查看及自定义快捷键（View and Customize Shortcuts）** → **自定义快捷键（Custom Shortcuts）**。
2. 点击 **+** 号，按第一节表格逐项填写 **名称**、**命令** 和 **快捷键**。

### 方式 B：通过 `gsettings` 命令行批量添加（适合 Agent 执行）
- 执行前先读取现有的 `custom-keybindings` 列表，避免覆盖用户已有的自定义快捷键：
  ```bash
  gsettings get org.gnome.settings-daemon.plugins.media-keys custom-keybindings
  ```
- 将新的 5 个路径（如 `/org/gnome/settings-daemon/plugins/media-keys/custom-keybindings/pot-selection-translate/` 等，避开已有路径）追加进该列表。
- 对每个路径分别设置 `name`、`command`、`binding`（GNOME 中 `Alt+1` 对应 `'<Alt>1'`，以此类推到 `'<Alt>5'`）。
- 配置示例（单个条目）：
  ```bash
  KEY_PATH="/org/gnome/settings-daemon/plugins/media-keys/custom-keybindings/pot-selection-translate/"
  gsettings set org.gnome.settings-daemon.plugins.media-keys.custom-keybinding:"$KEY_PATH" name "Pot 划词翻译"
  gsettings set org.gnome.settings-daemon.plugins.media-keys.custom-keybinding:"$KEY_PATH" command "curl -s http://127.0.0.1:60828/selection_translate"
  gsettings set org.gnome.settings-daemon.plugins.media-keys.custom-keybinding:"$KEY_PATH" binding "<Alt>1"
  ```

---

## 五、配置后检查与注意点

1. **快捷键冲突检查**：确认 `Alt+1` ~ `Alt+5` 未被其他 GNOME 系统快捷键占用；如有冲突，向用户确认是否替换为 `Super+1` ~ `Super+5` 或 `Ctrl+Alt+1` ~ `5`。
2. **避免重复触发**：在 X11 会话下，若同时保留 Pot 应用内快捷键和 GNOME 系统快捷键，可能会触发两次；建议清空 Pot 应用内对应快捷键。
3. **逐项验证**：确认 5 个自定义快捷键均已写入 `gsettings` 且可通过快捷键正常触发对应窗口/功能。
4. **OCR 依赖**：若使用系统离线 OCR，需确保已安装 `tesseract-ocr`。
