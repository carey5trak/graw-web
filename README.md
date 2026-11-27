# Ghost Recon: Advanced Warfighter — Browser 3D Tactical Edition

A 3D WebGL tactical FPS browser rebuild inspired by **Tom Clancy's Ghost Recon: Advanced Warfighter (2006 PC)**, featuring 4 Mexico City operations, Cross-Com 1.0 live Picture-in-Picture HUD, AI squad command, and **Over-the-Internet Multiplayer** (Co-op Ops, Team Deathmatch, and Free-For-All over WebSockets + WebRTC P2P).

## 1-Click Deploy to Render (Free 24/7 WebSocket Server)

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/carey5trak/graw-web)

Or open directly: `https://render.com/deploy?repo=https://github.com/carey5trak/graw-web`

Once Render finishes building (~1–2 minutes), open your `https://graw-web-multiplayer.onrender.com` URL and click **MULTIPLAYER** — it automatically connects over `wss://` with a Live Room Browser, 4-character Room Codes, and one-click Invite Links!

## Local Development

```bash
npm install
npm run dev
```

Open `http://localhost:5173/`.

## Production Build & Server

```bash
npm run build
npm start
```

## Controls
- **Move / Aim / Fire / ADS:** `W A S D` · `Mouse` · `LMB` · `RMB`
- **Sprint / Crouch / Lean / Jump:** `Shift` · `Ctrl` or `C` · `Q / E` · `Space`
- **Weapons / Reload / Fire Mode / Frag / Medkit:** `1–4` or `Scroll` · `R` · `B` · `G` · `H`
- **Squad Command (SP):** `F` (Context Move/Attack) · `F1–F4` (Select Ghost) · `5–8` (Move/Regroup/Attack/Cover)
- **Cross-Com & MP:** `V` (UAV Drone) · `X` (155mm Artillery) · `T` (Cycle PiP Cam) · `N` (Night Vision) · `M` / `Tab` (Tactical Map & Scoreboard) · `Enter` (MP Radio Chat)
