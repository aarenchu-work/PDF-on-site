# ArchPDF — iPad Blueprint Viewer & Markup Studio (PWA)

Offline-first iPadOS PWA built with **React + TypeScript + Vite + Rust/WebAssembly (`cad-core`) + PDF.js + pdf-lib**, styled strictly with the `DevFocus Dark` tokens in `Design.md`.

## Key Features
- **High-Precision Blueprint Viewer**: Memory-safe viewport-bounded PDF.js rendering, Apple Pencil Pro Hover preview, Pencil/touch separation, and embedded PDF CAD (OCG) layer visibility toggles.
- **Scale Calibration**: **6-Point (3-line) least-squares solver** with deviation warnings, 2-point quick calibration, preset ratios (`1:10`–`1:500`), per-page scale or apply-to-all, Loupe magnifier, and 45° Ortho snap.
- **Virtual Transparent Ruler**: Free rotation via dual end handles, angle readout editing, magnetic 45° snap toggle, two-finger touch rotate/drag, dynamic calibrated scale ticks, and straight-line edge snapping.
- **Dual Layer & Time Highlight System**: Custom markup layers (Shared vs Page-only, visibility, lock protection, Z-order, opacity) + date/manual AM-PM spotlighting and isolation.
- **Engineering Markup & Takeoff**: Pen, Highlighter, Eraser, Select (move, transfer layers, copy & Paste in Place), Distance Measurement, Count Groups, Text Box (Scribble compatible), Arrow, Rect, Ellipse, and Revision Cloud.
- **Versioning & Save As**: Branching Time Version Tree (checkpoints + auto-branching from past nodes), Cross-Page / Cross-PDF layer copy with 1/2-point sheet alignment, Base PDF replacement, Annotated PDF export, and portable `.ipdfproj` packages.

## Local Development (Windows)
```powershell
npm.cmd run wasm:test
npm.cmd run wasm:build
npm.cmd run test
npm.cmd run build
npm.cmd run dev
```

## Deploying to iPad ("Add to Home Screen")
Because iPadOS Safari requires **HTTPS** for Service Worker offline caching and persistent IndexedDB storage:
1. Push this repository to GitHub (includes `.github/workflows/deploy-pages.yml`), or deploy `dist/` to **Cloudflare Pages** / **Vercel**.
2. Open the HTTPS URL once in iPad Safari.
3. Tap **Share -> Add to Home Screen** (`加入主畫面`). All blueprints, markups, and Rust/WASM tools run offline thereafter.
