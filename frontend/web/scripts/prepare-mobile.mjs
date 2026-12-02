import { spawnSync } from 'node:child_process';
import { cp, mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv } from 'vite';

const web = fileURLToPath(new URL('../', import.meta.url));
const app = fileURLToPath(new URL('../../app/', import.meta.url));
const production = process.argv.includes('--production');
const target = join(web, production ? 'dist' : 'public', 'mobile');
const env = loadEnv(production ? 'production' : 'development', web, 'VITE_');
const output = await mkdtemp(join(tmpdir(), 'tts-mobile-web-'));

try {
  const result = spawnSync(process.execPath, ['node_modules/expo/bin/cli', 'export', '--platform', 'web', '--output-dir', output], {
    cwd: app,
    stdio: 'inherit',
    env: {
      PATH: process.env.PATH,
      EXPO_NO_DOTENV: '1',
      EXPO_NO_TELEMETRY: '1',
      TTS_EMBEDDED_WEB: '1',
      EXPO_PUBLIC_API_BASE_URL: env.VITE_API_BASE_URL ?? '',
    },
  });
  if (result.error || result.status !== 0) throw result.error ?? new Error('Chưa xuất được bản web của Expo.');
  await rm(target, { recursive: true, force: true });
  await mkdir(target, { recursive: true });
  // S3 serves the explicit file, while Expo Router resolves the directory as its home route.
  const html = await readFile(join(output, 'index.html'), 'utf8');
  await writeFile(join(target, 'index.html'), html.replace('<html lang="en">', '<html lang="vi" data-tts-mobile>')
    .replace('<head>', '<head><script>if(location.pathname.endsWith("/index.html"))history.replaceState(null,"","./"+location.search)</script>'));
  for (const name of await readdir(output)) {
    if (!['index.html', 'metadata.json', 'ocr', 'pdf'].includes(name))
      await cp(join(output, name), join(target, name), { recursive: true });
  }
} finally {
  await rm(output, { recursive: true, force: true });
}
