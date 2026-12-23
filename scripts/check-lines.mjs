// Falla si un archivo de código supera el máximo de líneas (restricción 10 de plan.md).
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';

const MAX_LINES = 1000;
// Tampoco cuentan los skills de agentes: son herramientas de terceros, no código de la app.
const EXCLUDED = [/\.md$/i, /(^|\/)pnpm-lock\.yaml$/, /^\.(agents|claude|codex|kiro)\//];

const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
  encoding: 'utf8',
})
  .split('\0')
  .filter((file) => file && statSync(file, { throwIfNoEntry: false })?.isFile() && !EXCLUDED.some((pattern) => pattern.test(file)));

const tooLong = files
  .map((file) => ({ file, content: readFileSync(file) }))
  .filter(({ content }) => !content.includes(0)) // binarios
  .map(({ file, content }) => {
    const text = content.toString('utf8');
    return { file, lines: text.split('\n').length - (text.endsWith('\n') ? 1 : 0) };
  })
  .filter(({ lines }) => lines > MAX_LINES);

for (const { file, lines } of tooLong) console.error(`${file}: ${lines} líneas (máximo ${MAX_LINES})`);
if (tooLong.length > 0) process.exit(1);
console.log(`check:lines: ${files.length} archivos dentro del límite de ${MAX_LINES} líneas`);
