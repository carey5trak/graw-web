# GRAW Web — Over-the-Internet Multiplayer Guide

This game supports **three ways** to play with friends anywhere on the internet:

---

## Option 1: Direct Internet P2P (WebRTC) — Zero Setup, Zero Server Needed
Works behind home routers without port forwarding, even from static hosting (GitHub Pages / Netlify / Vercel) or two laptops running locally!

1. Open the game and click **MULTIPLAYER (CO-OP / TDM / FFA)**.
2. Keep **INTERNET P2P (WEBRTC · GLOBAL)** selected.
3. Click **CREATE MULTIPLAYER ROOM** to get a 4-character Room Code (e.g. `4K9M`).
4. Click **COPY INVITE LINK** (or give your friend the 4-character Room Code).
5. Your friend enters the code and clicks **JOIN CODE** — connected directly over encrypted WebRTC DataChannels!

---

## Option 2: Instant Public Internet Link From Your PC (`npm run share`)
Want friends to click a single `https://...` URL with nothing installed on their machine?

```powershell
cd "c:\Users\carey\Music\unkown\graw-web"
npm run build
npm run share
```

This starts the bundled HTTP + WebSocket multiplayer server and opens an instant public HTTPS/WSS tunnel via OpenSSH (`localhost.run`). Share the printed `https://*.lhr.life` URL with friends anywhere in the world — everyone shares the Live Room Browser and Invite Links automatically!

---

## Option 3: Permanent Free Cloud Deployment (24/7 Public Server)
Ready-to-deploy configs are included in this directory:

- **Render (Free tier):** Push `graw-web/` to GitHub -> New Blueprint -> uses [`render.yaml`](./render.yaml) automatically.
- **Railway:** Connect repo -> uses [`railway.json`](./railway.json) automatically.
- **Fly.io:** Run `fly launch --no-deploy && fly deploy` using [`fly.toml`](./fly.toml) and [`Dockerfile`](./Dockerfile).
- **Docker / VPS:**
  ```bash
  docker build -t graw-web .
  docker run -p 5173:5173 graw-web
  ```

Once deployed, open your public `https://...` URL — **SERVER RELAY (WS / CLOUD / LAN)** automatically connects over `wss://<your-domain>/mp`, or any player can paste your server URL into the **Server URL** input box!
