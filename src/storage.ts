import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
export async function save(
  dir: string,
  files: Record<string, string | Buffer>,
) {
  await mkdir(dir, { recursive: true });
  for (const [name, content] of Object.entries(files))
    await writeFile(join(dir, name), content, { mode: 0o600 });
}
