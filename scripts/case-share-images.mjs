import CanvasKitInit from 'canvaskit-wasm';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const width = 1200;
const height = 630;
let assets;
const loadAssets = () => assets ??= Promise.all([
  CanvasKitInit(),
  readFile(new URL('../public/social-cover.webp', import.meta.url)),
  readFile(new URL('../public/fonts/InterTight-Variable.ttf', import.meta.url)),
]);


export async function renderCaseShare(title, subtitle) {
  const [kit, base, font] = await loadAssets();
  const surface = kit.MakeCanvas(width, height);
  try {
    const ctx = surface.getContext('2d');
    if (!ctx) throw new Error('Cannot initialize case share canvas');
    surface.loadFont(font, { family: 'YapilCover' });
    const image = surface.decodeImage(base);
    ctx.drawImage(image, 0, 0);
    // The wordmark is baked into the homepage bitmap on a flat #0a0a0a
    // strip. Leave every pixel of the gradient outside this strip alone.
    ctx.fillStyle = '#0a0a0a';
    ctx.fillRect(526, 62, 148, 53);
    ctx.fillStyle = '#f4ece9';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    const fit = (value, initial) => {
      for (let size = initial; size >= 14; size--) {
        ctx.font = `${size}px YapilCover`;
        if (ctx.measureText(value).width <= 1040) break;
      }
    };

    const drawLine = (value, size, baseline) => {
      fit(value, size);
      const lineWidth = Math.min(ctx.measureText(value).width, 1040);
      ctx.fillText(value, (width - lineWidth) / 2, baseline, 1040);
    };
    drawLine(title, 48, 84);
    if (subtitle) drawLine(subtitle, 24, 130);

    const data = surface.toDataURL('image/png').split(',')[1];
    if (!data) throw new Error('Failed to encode case share image');
    return Buffer.from(data, 'base64');
  } finally {
    surface.dispose();
  }
}

/** Keep this as a Node build hook so Cloudflare sees ordinary static PNGs. */
export default function caseShareImages() {
  return {
    name: 'yapil-case-share-images',
    hooks: {
      'astro:build:done': async ({ dir, pages, logger }) => {
        const root = fileURLToPath(dir);
        const paths = pages
          .map(({ pathname }) => pathname.replace(/^\/+|\/+$/g, ''))
          .filter((path) => /^case\/[^/]+$/.test(path));
        if (!paths.length) throw new Error('No built case pages found for share images');
        for (const path of paths) {
          let source;
          let assetsRoot;
          for (const candidate of [root, resolve(root, 'client')]) {
            for (const file of [join(candidate, path, 'index.html'), join(candidate, path + '.html')]) {
              source = await readFile(file, 'utf8').catch((error) => {
                if (error.code !== 'ENOENT') throw error;
                return undefined;
              });
              if (source) break;
            }
            if (source) { assetsRoot = candidate; break; }
          }
          if (!source || !assetsRoot) throw new Error(`Built case page missing: ${path}`);
          const blocks = [...source.matchAll(/<script\b[^>]*\btype=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
          const work = blocks.map(([, value]) => JSON.parse(value))
            .flatMap((block) => block['@graph'] ?? [block])
            .find((item) => item['@type'] === 'CreativeWork');
          if (!work?.name) throw new Error(`Case data missing: ${path}`);
          const outputDir = join(assetsRoot, 'open-graph', 'case-v2');
          await mkdir(outputDir, { recursive: true });
          await writeFile(join(outputDir, path.slice(5) + '.png'), await renderCaseShare(
            work.name,
            [work.dateCreated, work.description].filter(Boolean).join(' · '),
          ));
        }
        logger.info(`Rendered ${paths.length} case share images`);
      },
    },
  };
}
