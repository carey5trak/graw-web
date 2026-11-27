import { spawn } from 'node:child_process';
import net from 'node:net';

const PORT = Number(process.env.PORT) || 5173;

function isPortListening(port) {
  return new Promise((resolve) => {
    const sock = net.createConnection({ host: '127.0.0.1', port });
    sock.once('connect', () => {
      sock.destroy();
      resolve(true);
    });
    sock.once('error', () => {
      resolve(false);
    });
  });
}

async function main() {
  const alreadyUp = await isPortListening(PORT);
  let serverProc = null;

  if (!alreadyUp) {
    console.log(`[GRAW SHARE] Starting local GRAW multiplayer server on port ${PORT}...`);
    serverProc = spawn(process.execPath, ['server/mp-server.mjs'], {
      stdio: 'inherit',
      env: { ...process.env, PORT: String(PORT) },
    });
    await new Promise((r) => setTimeout(r, 1200));
  } else {
    console.log(`[GRAW SHARE] Using running GRAW server on localhost:${PORT}`);
  }

  console.log('[GRAW SHARE] Opening public HTTPS/WSS internet tunnel via localhost.run (OpenSSH)...');
  console.log('[GRAW SHARE] Share the https://*.lhr.life link printed below with friends anywhere on the internet!');
  console.log('[GRAW SHARE] Press Ctrl+C to stop sharing.\n');

  const tunnel = spawn(
    'ssh',
    [
      '-o',
      'StrictHostKeyChecking=no',
      '-o',
      'ServerAliveInterval=30',
      '-R',
      `80:127.0.0.1:${PORT}`,
      'nokey@localhost.run',
    ],
    { stdio: 'inherit' }
  );

  const cleanup = () => {
    tunnel.kill();
    if (serverProc) serverProc.kill();
    process.exit(0);
  };
  process.on('SIGINT', cleanup);
  process.on('SIGTERM', cleanup);
  tunnel.on('exit', () => {
    if (serverProc) serverProc.kill();
    process.exit(0);
  });
}

main();
