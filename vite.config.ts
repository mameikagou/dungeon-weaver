import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';

let singleFile = false;

export default defineConfig({
  base: './',
  plugins: [
    tailwindcss(),
    {
      name: 'web-app-manifest',
      config({ plugins }) {
        singleFile = !!plugins?.some(plugin => plugin && 'name' in plugin && plugin.name === 'vite:singlefile');
        if (singleFile) return { publicDir: false };
      },
      transformIndexHtml() {
        if (singleFile) return;
        return [{ tag: 'link', attrs: { rel: 'manifest', href: './manifest.webmanifest' } }];
      },
    },
  ],
});
