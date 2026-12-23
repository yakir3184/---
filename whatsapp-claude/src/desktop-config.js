import { copyFileSync, existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

/** Folders where Claude Desktop keeps its settings on this computer. */
export function desktopDirs({ platform = process.platform, home = homedir(), env = process.env } = {}) {
  const dirs = [];
  if (platform === 'darwin') dirs.push(join(home, 'Library', 'Application Support', 'Claude'));
  else if (platform === 'win32') {
    dirs.push(join(env.APPDATA || join(home, 'AppData', 'Roaming'), 'Claude'));
    // The Microsoft Store style install keeps a private copy of AppData.
    const packages = join(env.LOCALAPPDATA || join(home, 'AppData', 'Local'), 'Packages');
    if (existsSync(packages)) {
      for (const p of readdirSync(packages)) {
        if (p.startsWith('Claude_')) dirs.push(join(packages, p, 'LocalCache', 'Roaming', 'Claude'));
      }
    }
  } else dirs.push(join(home, '.config', 'Claude'));
  return dirs.filter(existsSync);
}

/** Add this server to a Claude Desktop settings file, leaving everything else in it as it was. */
export function addToDesktop(dir, entry) {
  const file = join(dir, 'claude_desktop_config.json');
  let config = {};
  if (existsSync(file)) {
    const text = readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
    if (text.trim()) config = JSON.parse(text);
    copyFileSync(file, `${file}.before-whatsapp`);
  }
  config.mcpServers = { ...config.mcpServers, whatsapp: entry };
  writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`);
  return file;
}
