import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  base: './',
  plugins: [
    tailwindcss(),
    {
      name: 'singlefile-exclude-public',
      config({ plugins }) {
        if (plugins?.some(plugin => plugin && 'name' in plugin && plugin.name === 'vite:singlefile')) {
          return { publicDir: false };
        }
      },
    },
  ],
});
