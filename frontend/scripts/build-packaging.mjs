import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const defaultPackagingProject = fileURLToPath(new URL('../../packaging-frontend/', import.meta.url));
const packagingProject = resolve(process.env.IEMP_PACKAGING_DIR || defaultPackagingProject);
const output = fileURLToPath(new URL('../public/assets/packaging', import.meta.url));

if (!existsSync(resolve(packagingProject, 'package.json'))) {
  throw new Error(`找不到包装方案设计项目：${packagingProject}。请确认 packaging-frontend 目录存在，或通过 IEMP_PACKAGING_DIR 指定源码目录。`);
}
if (!existsSync(resolve(packagingProject, 'node_modules/vite/package.json'))) {
  throw new Error(`请先运行 npm --prefix "${packagingProject}" ci 安装包装项目依赖。`);
}

const npmExec = process.env.npm_execpath;
const result = npmExec
  ? spawnSync(process.execPath, [
      npmExec, 'run', 'build', '--',
      '--base=/assets/packaging/', '--outDir', output, '--emptyOutDir',
    ], { cwd: packagingProject, stdio: 'inherit' })
  : spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', [
      'run', 'build', '--',
      '--base=/assets/packaging/', '--outDir', output, '--emptyOutDir',
    ], { cwd: packagingProject, stdio: 'inherit' });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
