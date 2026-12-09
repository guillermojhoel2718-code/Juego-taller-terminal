import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const appDir = path.resolve(__dirname, '..');
const distDir = path.join(appDir, 'dist');

const TEXT_EXTENSIONS = new Set([
  '.html',
  '.js',
  '.mjs',
  '.cjs',
  '.css',
  '.json',
  '.svg',
]);

const ALLOWED_URL_PATTERNS = [
  /^https?:\/\/www\.w3\.org\//i,
  /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i,
  /^https?:\/\/odml\.pa\.googleapis\.com\/v1\/log/i,
];

const URL_REGEX = /https?:\/\/[^\s"'`<>()\\]+/gi;

function walkFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(fullPath, out);
    } else if (entry.isFile()) {
      out.push(fullPath);
    }
  }
  return out;
}

function isAllowedUrl(url) {
  return ALLOWED_URL_PATTERNS.some((pattern) => pattern.test(url));
}

function isCommentOnlyLine(ext, line) {
  if (ext === '.html' || ext === '.svg' || ext === '.json') {
    return false;
  }
  const trimmed = line.trim();
  return trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*');
}

function stripNonUrlLineComment(ext, line) {
  if (ext === '.html' || ext === '.svg' || ext === '.json') {
    return line;
  }
  // Elimina comentarios de línea (// ...) que no forman parte de http:// o https://
  return line.replace(/(^|\s)\/\/.*$/, '');
}

function main() {
  if (!fs.existsSync(distDir)) {
    console.error(`[check:offline] Error: no existe ${distDir}. Ejecuta "npm run build" primero.`);
    process.exit(1);
  }

  const allFiles = walkFiles(distDir);
  const textFiles = allFiles.filter((filePath) =>
    TEXT_EXTENSIONS.has(path.extname(filePath).toLowerCase()),
  );

  const violations = [];
  let allowedCount = 0;
  let skippedCommentUrls = 0;

  for (const filePath of textFiles) {
    const ext = path.extname(filePath).toLowerCase();
    const relPath = path.relative(appDir, filePath);
    const content = fs.readFileSync(filePath, 'utf8');
    const lines = content.split(/\r?\n/);

    for (let idx = 0; idx < lines.length; idx++) {
      const rawLine = lines[idx];
      if (isCommentOnlyLine(ext, rawLine)) {
        const commentMatches = rawLine.match(URL_REGEX);
        if (commentMatches) skippedCommentUrls += commentMatches.length;
        continue;
      }

      const line = stripNonUrlLineComment(ext, rawLine);
      const matches = line.match(URL_REGEX);
      if (!matches) continue;

      for (const rawUrl of matches) {
        const url = rawUrl.replace(/[.,;:\]}]+$/, '');
        if (isAllowedUrl(url)) {
          allowedCount++;
        } else {
          violations.push({ file: relPath, line: idx + 1, url });
        }
      }
    }
  }

  if (violations.length > 0) {
    console.error(
      `[check:offline] FALLÓ: se encontraron ${violations.length} URL(s) externa(s) no permitida(s) en dist/:`,
    );
    for (const v of violations.slice(0, 40)) {
      console.error(`  - ${v.file}:${v.line} -> ${v.url}`);
    }
    if (violations.length > 40) {
      console.error(`  ... y ${violations.length - 40} más.`);
    }
    process.exit(1);
  }

  console.log(
    `[check:offline] OK: ${textFiles.length} archivos revisados en dist/, 0 URLs externas funcionales (${allowedCount} referencias inocuas permitidas, ${skippedCommentUrls} URLs solo en comentarios).`,
  );
}

main();
