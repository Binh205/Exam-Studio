import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, mkdirSync, copyFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const [platform, ...options] = process.argv.slice(2);
const signed = options.includes('--signed');
const targetIndex = options.indexOf('--target');
const target = targetIndex >= 0 ? options[targetIndex + 1] : platform === 'linux'
  ? 'x86_64-unknown-linux-gnu'
  : process.arch === 'arm64' ? 'aarch64-apple-darwin' : 'x86_64-apple-darwin';
const allowed = new Set(['--signed', '--target', target]);
if (options.some(option => !allowed.has(option)) || (targetIndex >= 0 && !options[targetIndex + 1])) {
  throw new Error('Usage: npm run package:linux | npm run package:mac -- [--target <triple>] [--signed]');
}
if ((platform === 'linux' && process.platform !== 'linux') || (platform === 'macos' && process.platform !== 'darwin') || !['linux', 'macos'].includes(platform)) {
  throw new Error('Build Ubuntu packages on Ubuntu and macOS packages on macOS. See docs/RELEASING.md.');
}
if ((platform === 'linux' && target !== 'x86_64-unknown-linux-gnu') || (platform === 'macos' && !['aarch64-apple-darwin', 'x86_64-apple-darwin'].includes(target))) {
  throw new Error(`Unsupported release target: ${target}`);
}
if (signed && platform !== 'macos') throw new Error('--signed is reserved for Apple signed and notarized macOS packages.');
if (platform === 'linux') {
  const os = readFileSync('/etc/os-release', 'utf8');
  if (!/^ID="?ubuntu"?$/m.test(os) || !/^VERSION_ID="?24\.04"?$/m.test(os)) {
    throw new Error('The published .deb baseline is Ubuntu 24.04. Build on that release to avoid mislabelling library compatibility.');
  }
}

function run(command, args, capture = false) {
  const result = spawnSync(command, args, { cwd: root, env: process.env, encoding: 'utf8', stdio: capture ? 'pipe' : 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} failed (${result.status}). ${capture ? result.stderr : ''}`);
  return result.stdout?.trim();
}

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const config = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8'));
const cargo = readFileSync('src-tauri/Cargo.toml', 'utf8').match(/^version\s*=\s*"([^"]+)"/m)?.[1];
if (config.version !== pkg.version || cargo !== pkg.version) throw new Error('Synchronize package.json, Cargo.toml and tauri.conf.json versions first.');
const host = run('rustc', ['-vV'], true).match(/^host: (.+)$/m)?.[1];
if (host !== target) throw new Error(`Use the native ${target} build runner. Current Rust host is ${host}.`);

const args = [fileURLToPath(new URL('../node_modules/@tauri-apps/cli/tauri.js', import.meta.url)), 'build', '--ci', '--target', target, '--bundles', platform === 'linux' ? 'deb' : 'dmg', '--config', `src-tauri/tauri.${platform}.conf.json`];
if (signed) {
  if (!process.env.APPLE_SIGNING_IDENTITY?.startsWith('Developer ID Application:')) throw new Error('Set APPLE_SIGNING_IDENTITY to your Developer ID Application identity.');
  const apiCredentials = process.env.APPLE_API_ISSUER && process.env.APPLE_API_KEY && process.env.APPLE_API_KEY_PATH;
  const appleIdCredentials = process.env.APPLE_ID && process.env.APPLE_PASSWORD && process.env.APPLE_TEAM_ID;
  if (!apiCredentials && !appleIdCredentials) throw new Error('Set Apple notarization credentials before building a signed release.');
  args.push('--config', JSON.stringify({ bundle: { macOS: { signingIdentity: process.env.APPLE_SIGNING_IDENTITY } } }));
} else if (platform === 'macos') {
  if (process.env.APPLE_SIGNING_IDENTITY || process.env.APPLE_CERTIFICATE || process.env.APPLE_ID || process.env.APPLE_API_KEY) {
    throw new Error('Apple signing credentials are present. Pass --signed for a distribution build, or clear these variables for a development build.');
  }
}
args.push('--', '--locked');
run(process.execPath, args);

const metadata = JSON.parse(run('cargo', ['metadata', '--manifest-path', 'src-tauri/Cargo.toml', '--format-version', '1', '--no-deps', '--locked'], true));
const kind = platform === 'linux' ? 'deb' : 'dmg';
const bundleDir = join(metadata.target_directory, target, 'release', 'bundle', kind);
const artifacts = readdirSync(bundleDir).filter(name => name.endsWith(`.${kind}`) && name.includes(`_${pkg.version}_`));
if (artifacts.length !== 1) throw new Error(`Expected one ${kind} artifact for ${pkg.version} in ${bundleDir}, got ${artifacts.length}.`);
const arch = target.startsWith('aarch64') ? 'arm64' : 'x64';
const output = resolve('release', `${platform}-${arch}`);
mkdirSync(output, { recursive: true });
const filename = `Exam-Studio-${pkg.version}-${platform === 'linux' ? 'Ubuntu-24.04-amd64' : `macOS-${arch}`}.${kind}`;
const destination = join(output, filename);
copyFileSync(join(bundleDir, artifacts[0]), destination);
const sha256 = createHash('sha256').update(readFileSync(destination)).digest('hex');
writeFileSync(join(output, 'SHA256SUMS'), `${sha256}  ${filename}\n`);
writeFileSync(join(output, 'release-info.json'), JSON.stringify({
  version: pkg.version, platform, target, filename, sha256,
  signing: platform === 'macos' ? signed ? 'developer-id-and-notarization-requested' : 'ad-hoc-development' : 'debian-package',
  builtAt: new Date().toISOString(),
}, null, 2) + '\n');
console.log(`Packaged ${destination}`);
