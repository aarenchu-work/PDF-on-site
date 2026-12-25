# ArchPDF — Google Banana (Nano Banana) UI 質感升級概念圖 Prompt 套組

本文件針對 **ArchPDF（iPad Blueprint Studio）** 的三個設計升級方案，各提供一套可直接貼給 **Google Banana（Nano Banana / Gemini Image Generation）** 使用的 Prompt。

> **使用建議（Google Banana / Nano Banana 最佳實踐）**
> - **畫幅比例（Aspect Ratio）**：建議選 **`4:3`**（貼近 iPad Pro 橫向螢幕比例）或 **`16:9`**。
> - **語言**：主 Prompt 採用精準英文描述 UI 元件、材質、光影與 HEX 色碼，出圖穩定度與英文介面標籤清晰度最高；若想讓圖面文字顯示繁體中文，可將引號內的英文 UI 標籤替換為對應中文（如 `"圖層"`、`"另存新檔"`、`"比例尺 1:100"`）。
> - **建議一次生成兩張／一套**：每個方案皆包含 **A. 編輯器主工作區（Editor Workspace）** 與 **B. 書架首頁（Bookshelf）**，維持整套 App 的設計連貫性。

---

## 方案一：Apple Liquid Glass（iPadOS 懸浮液態玻璃工作台）

### 設計重點
- 滿版無邊界藍圖畫布（Edge-to-edge architectural floor plan），工具列與側欄皆化為懸浮的液態玻璃膠囊與圓角面板。
- 半透明深海玻璃（`rgba(14, 24, 48, 0.58)`）＋ 高折射模糊 ＋ 頂部 `1px` 鏡面高光內描邊（Specular Rim）＋ 柔和環境陰影。
- 虛擬透明比例尺呈現真實壓克力折射質感；右側抽屜為懸浮圓角玻璃卡片。

### 1A. Editor Workspace（編輯器主畫面）
```text
High-resolution UI design mockup of an iPadOS 26 architectural PDF blueprint editor app named "ArchPDF", displayed flat as a clean crisp 4:3 iPad Pro landscape screen capture in Apple Liquid Glass design language.

Full-bleed edge-to-edge crisp white architectural CAD floor plan PDF filling the entire canvas background, showing precise black structural wall lines, door swings, grid axes, and crisp vector markups in electric blue (#2665fd), coral red (#ef4444), and amber (#facc15), including a dimension measurement line labeled "3,250 mm", numbered circular blue count pins ("1", "2", "3"), and a subtle revision cloud.

Floating above the blueprint with generous 14px screen-edge margins are translucent dark-navy Liquid Glass UI modules (rgba(14, 24, 48, 0.58), heavy frosted glass backdrop blur, specular 1px top-lit white rim highlight rgba(255,255,255,0.22), soft ambient drop shadows), subtly refracting the architectural lines passing underneath:
1. Top floating bar split into three rounded-full glass capsules: left capsule with back arrow and "Level_02_Plan.pdf"; center capsule with undo/redo, "P.1 / 12", "100%", and a glowing glass scale pill "1:100 · mm"; right capsule with ortho snap, Apple Pencil toggle, and a vibrant cobalt blue (#2665fd) pill CTA button "Save As".
2. Left floating vertical rounded-full glass tool dock containing 12 crisp white vector tool icons (pan, pen, highlighter, eraser, select, measure, count, text, arrow, rectangle, ellipse, cloud), a glowing active glass selection orb around the pen tool, a virtual ruler icon, 6 circular color swatches, and stroke width pills.
3. Right floating glass inspector sheet (24px concentric corner radius) with 5 segmented pill tabs ("Layers", "Measure", "Time", "Pages", "Versions"), displaying custom markup layer cards with eye/lock toggles, opacity slider, and CAD OCG layers.
4. Center canvas overlay: a realistic translucent Liquid Glass virtual drafting ruler angled slightly at 0.0° with engraved millimeter ticks, dual rounded rotation handles, and a subtle circular glass loupe magnifier near a wall corner.

Typography in SF Pro / Inter with tabular-nums, ultra-clean Apple flagship app polish, crisp vector UI, no hardware bezel, no watermark.
```

### 1B. Bookshelf（書架首頁）
```text
High-resolution UI design mockup of an iPadOS 26 architectural PDF app bookshelf home screen named "ArchPDF", clean flat 4:3 iPad Pro landscape screen capture in Apple Liquid Glass aesthetic.

Deep midnight navy studio background (#0b1326) with subtle soft radial atmospheric ambient light behind translucent Liquid Glass surfaces.
Floating top rounded-full glass header bar with app blueprint icon, title "ArchPDF", subtle "WASM Ready" status pill, search glass pill input, language toggle, and primary cobalt blue (#2665fd) capsule button "Import PDF".
Main area displays a 3-column grid of rounded-2xl translucent Liquid Glass project cards (frosted navy glass, 1px specular top rim highlight, soft elevation shadow), each card featuring a crisp white architectural blueprint thumbnail preview at the top, project title ("Tower_B_L02.pdf", "MEP_Coordination_R3.pdf"), page count glass chip ("18 Pages"), file size, last opened page, and minimal duplicate/delete icon buttons.

Apple SF Pro typography, ultra-refined luxury iPadOS productivity UI, clean flat UI presentation, no clutter, no illegible gibberish text.
```

---

## 方案二：Industrial Drafting Deck（德系精密儀錶風 — 消光石墨 × 訊號橘）

### 設計重點
- 靈感來自 **Braun / Dieter Rams / Teenage Engineering / Shapr3D**：徹底跳脫冷藍軟體後台感，以「消光陽極石墨鋁（`#181a1f`）＋ 內凹儀錶視窗（`#101216`）＋ 訊號工程橘（`#ff5a1f`）」打造硬體級精密工具觸感。
- **暗房光桌畫布**：畫布底色為深曜石黑（`#0d0e11`），白底 PDF 圖紙邊緣帶極微弱的光桌背光暈，主體感極強。
- **鍵帽微凸觸感與 LED 狀態燈**：工具列按鈕具微妙的頂部高光＋底部暗緣立體鍵帽感；啟用狀態不靠整塊填色，而是點亮一顆 **訊號橘 LED 指示燈**；頁碼、縮放與比例尺整合進猶如 OLED 儀錶視窗的凹槽讀數欄。

### 2A. Editor Workspace（編輯器主畫面）
```text
High-resolution UI design mockup of an industrial-precision architectural PDF & CAD markup app named "ArchPDF" on iPad Pro, clean flat 4:3 landscape screen capture inspired by Braun, Dieter Rams, Teenage Engineering, and Shapr3D.

Matte anodized dark graphite surfaces (#181a1f) with recessed dark instrument wells (#101216), tactile keycap-like buttons (#22252c with subtle 1px top highlight rgba(255,255,255,0.08) and crisp dark bottom edge), crisp bone-white typography (#f1f3f5), cool silver-gray labels (#8e95a2), and a signature signal vermilion orange (#ff5a1f) accent:
- Top modular instrument rack bar (#181a1f): left nameplate module with back button and "Level_02_Plan.pdf"; center recessed OLED-style dark readout well (#101216) showing crisp monospace numerals "P.01/12", "100%", and an emerald-lit (#10b981) scale badge "1:100 · mm"; right tactile toggle switches (Ortho, Apple Pencil) and one solid signal orange (#ff5a1f) primary action button "Save As".
- Left tactile tool deck (#181a1f, 68px wide): 12 precision square-bevel keycap tool buttons (pan, pen, highlighter, eraser, select, measure, count, text, arrow, rectangle, ellipse, cloud) where the active pen key features a crisp glowing signal orange (#ff5a1f) indicator LED dot, plus ruler key, 6 crisp circular color swatches, and compact stroke width steps ("1.5", "3", "5", "8").
- Center darkroom lightbox viewport (#0d0e11): a sharp white architectural floor plan PDF sheet with a subtle backlit lightbox edge glow, displaying crisp black CAD lines, blue and vermilion markups, a dimension callout "3,250 mm", numbered count markers, and an anodized matte-black aluminum virtual drafting ruler overlay with crisp laser-etched white millimeter ticks and signal-orange rotation handles at 0.0°.
- Right docked instrument console (#181a1f, 320px wide): 5 clean hardware-tab switches ("Layers", "Measure", "Time", "Pages", "Versions"), recessed layer list cards (#101216) with precision rocker toggles, fine calibrated opacity slider tracks with orange thumb, and CAD OCG layer controls.

DIN / Inter + technical monospace numerals, museum-grade industrial design aesthetic, zero frosted glass blur, zero clutter, flat crisp UI screen capture, no hardware bezel, no illegible gibberish text.
```

### 2B. Bookshelf（書架首頁）
```text
High-resolution UI design mockup of an industrial-precision architectural PDF studio bookshelf screen named "ArchPDF", clean flat 4:3 iPad Pro landscape screen capture in Braun / Teenage Engineering matte graphite aesthetic.

Deep obsidian background (#0d0e11) with a matte anodized graphite top bar (#181a1f): left precision emblem, "ArchPDF", green LED dot "WASM READY"; right recessed search well (#101216), language switch, and a bold signal vermilion orange (#ff5a1f) "Import PDF" button.
Centered 3-column grid of tactile graphite portfolio cards (#181a1f, 6px architectural corner radius, subtle top-edge highlight, recessed header tag): each card features a clean drawing number badge ("A-102"), title ("Structural_Grid_A1.pdf"), monospace specs ("24 PAGES · 14.2 MB · P.4"), crisp small blueprint preview strip, and minimal duplicate/delete keycap icon buttons.

Technical monospace + Inter typography, tactile industrial hardware UI polish, sharp matte surfaces, no hardware bezel, no illegible gibberish text.
```

---

## 方案三：Tactile Drafting Studio（觸感製圖桌 ＋ 日夜現場雙模）

### 設計重點
- 針對室內外雙場域使用情境，打造 **「日光圖紙淺色模式（Daylight Drafting）」**（亦保留夜間模式切換按鈕）。
- 暖灰圖紙桌面底色（`#edf0f5`）配純白 `#ffffff` 面板、炭墨文字 `#0f172a`、沉穩建築藍 `#1d4ed8`。
- 工具列具備實體筆刷／螢光筆色彩視覺回饋，書架卡片採用 **建築工程圖籤（Title Block）＋ 藍圖縮圖** 風格。

### 3A. Editor Workspace（編輯器主畫面 — 日光現場淺色版）
```text
High-resolution UI design mockup of a tactile daylight-mode architectural blueprint & PDF drafting app named "ArchPDF" on iPad Pro, clean flat 4:3 landscape screen capture designed for bright outdoor construction site visibility.

Warm architectural drafting-paper gray workspace background (#edf0f5) paired with crisp matte white floating panels (#ffffff), fine cool-gray 1px borders (#cbd5e1), soft paper-like elevation shadows, deep charcoal ink typography (#0f172a), and authoritative blueprint royal blue accent (#1d4ed8):
- Top clean toolbar (#ffffff) with back button, "Site_Plan_Rev04.pdf", compact undo/redo, page indicator "P.2 / 8", zoom "125%", calibrated scale badge "1:50 · mm", a Sun/Moon theme toggle pill, and primary blueprint blue (#1d4ed8) "Save As" button.
- Left tactile tool dock (#ffffff) inspired by Apple Freeform and Concepts app: realistic vector stylus/pen/highlighter icons subtly tinted with the active ink color, 6 tactile circular color wells, and crisp stroke thickness previews.
- Center daylight canvas: a crisp white architectural blueprint sheet resting on the #edf0f5 drafting mat with subtle paper shadow, displaying detailed structural walls, blue and red site-inspection markups, a measurement callout "4,800 mm", and a tactile anodized-aluminum & frosted-acrylic virtual drafting ruler overlay with crisp dark etched millimeter ticks and 45.0° angle badge.
- Right inspector panel (#ffffff) with clean 5-tab header ("Layers", "Measure", "Time", "Pages", "Versions"), showing architectural markup layers, time-period highlight chips ("AM / PM"), and base PDF dimming slider.

High-contrast sunlight-readable daylight UI, crisp Inter typography, clean flat screen mockup, realistic tactile drafting instrument aesthetic.
```

### 3B. Bookshelf（書架首頁 — 工程圖籤卡片風）
```text
High-resolution UI design mockup of a tactile daylight-mode architectural PDF library screen named "ArchPDF", clean flat 4:3 iPad Pro landscape screen capture.

Light drafting-paper gray background (#edf0f5) with crisp white header (#ffffff) and 1px border (#cbd5e1): app emblem, "ArchPDF — Blueprint Studio", Sun/Moon theme switcher pill, search bar, and blueprint-blue (#1d4ed8) "Import PDF" button.
3-column grid of architectural portfolio cards (#ffffff, 10px rounded corners, subtle paper shadow): each card features a clean top blueprint thumbnail preview of a floor plan with red/blue markups, followed by a structured architectural title-block footer showing drawing name ("Foundation_Detail_R2.pdf"), scale pill ("1:50"), annotation count ("34 markups"), page count ("12 Pages"), and neat duplicate/delete icons.

Clean Scandinavian-Japanese architectural studio aesthetic, ultra-legible in bright daylight, crisp typography, no clutter.
```

---

## 負面提示詞（Negative Prompt — 如工具支援可一併填入）

```text
blurry text, gibberish UI labels, sci-fi hologram, cyberpunk neon glow, cluttered 3D isometric angle, hand holding tablet, messy background desk, low resolution, distorted icons, watermarks, stock photo frame
```
