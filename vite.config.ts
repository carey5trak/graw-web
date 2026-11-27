import { defineConfig } from 'vite';
import { attachMultiplayerServer } from './server/mp-core.mjs';

function grawMultiplayerPlugin() {
  return {
    name: 'graw-multiplayer-ws',
    configureServer(server) {
      if (server.httpServer) {
        attachMultiplayerServer(server.httpServer, '/mp');
      }
    },
    configurePreviewServer(server) {
      if (server.httpServer) {
        attachMultiplayerServer(server.httpServer, '/mp');
      }
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [grawMultiplayerPlugin()],
  server: {
    port: 5173,
    strictPort: false,
  },
  build: {
    target: 'es2022',
    sourcemap: false,
  },
});
