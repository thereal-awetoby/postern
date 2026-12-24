import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Relative paths, so the build runs from any folder of a site.
export default defineConfig({ base: './', plugins: [react()] });
