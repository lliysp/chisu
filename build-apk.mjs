#!/usr/bin/env node
/**
 * 尺素（srBook Reader）· 不依赖 Gradle 的手工 APK 构建脚本
 * 只用 Android SDK build-tools（aapt2 / d8 / apksigner / zipalign）+ JDK（javac / jar / keytool）
 *
 * 用法：
 *   node build-apk.mjs                 # 构建 dist/ChiSu-v<VERSION>.apk
 *   node build-apk.mjs --bump         # 版本号 +1（写入 VERSION 文件）
 * 环境变量：ANDROID_HOME / ANDROID_SDK_ROOT、SRBOOK_JDK、ANDROID_BUILD_TOOLS、ANDROID_PLATFORM_JAR 可覆盖本机 SDK/JDK 路径；
 *           SRBOOK_KEY_PASS（或 keystore/signing.json 的 password）为签名口令，SRBOOK_KEYSTORE / SRBOOK_KEY_ALIAS 可覆盖 keystore/alias。
 *           签名材料与 keystore/ 已被 .gitignore 忽略，不要提交。
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const PROJECT = path.dirname(fileURLToPath(import.meta.url));
const ANDROID_HOME = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || 'E:/AndroidSdk';
// 注意：不优先读环境里的 JAVA_HOME（这台机器上是 JDK 8），默认使用已装好的 JDK 21；可显式用 SRBOOK_JDK 覆盖
const JAVA_HOME = process.env.SRBOOK_JDK || 'E:/jdk21';
const BUILD_TOOLS = process.env.ANDROID_BUILD_TOOLS || path.join(ANDROID_HOME, 'build-tools', '36.0.0');
const ANDROID_JAR = process.env.ANDROID_PLATFORM_JAR || path.join(ANDROID_HOME, 'platforms', 'android-36', 'android.jar');
const JAVA = path.join(JAVA_HOME, 'bin', process.platform === 'win32' ? 'java.exe' : 'java');
const JAVAC = path.join(JAVA_HOME, 'bin', process.platform === 'win32' ? 'javac.exe' : 'javac');
const JAR = path.join(JAVA_HOME, 'bin', process.platform === 'win32' ? 'jar.exe' : 'jar');
const KEYTOOL = path.join(JAVA_HOME, 'bin', process.platform === 'win32' ? 'keytool.exe' : 'keytool');
const AAPT2 = path.join(BUILD_TOOLS, process.platform === 'win32' ? 'aapt2.exe' : 'aapt2');
const ZIPALIGN = path.join(BUILD_TOOLS, process.platform === 'win32' ? 'zipalign.exe' : 'zipalign');
const D8_JAR = path.join(BUILD_TOOLS, 'lib', 'd8.jar');
const APKSIGNER_JAR = path.join(BUILD_TOOLS, 'lib', 'apksigner.jar');

const APP = path.join(PROJECT, 'app', 'src', 'main');
const BUILD = path.join(PROJECT, 'build');
const DIST = path.join(PROJECT, 'dist');
const VERSION_FILE = path.join(PROJECT, 'VERSION');
const KEYSTORE_DIR = path.join(PROJECT, 'keystore');
let signing = {};
try { signing = JSON.parse(fs.readFileSync(path.join(KEYSTORE_DIR, 'signing.json'), 'utf8')) || {}; } catch (e) { /* 可选的本机签名配置 */ }
const KEYSTORE = process.env.SRBOOK_KEYSTORE || path.join(KEYSTORE_DIR, signing.keystore || 'srbook-reader.p12');
const KEY_ALIAS = process.env.SRBOOK_KEY_ALIAS || signing.alias || 'srbook';
const KEY_PASS = process.env.SRBOOK_KEY_PASS || signing.password || '';
const MIN_SDK = 24;
const TARGET_SDK = 34;

if (!KEY_PASS) {
    throw new Error('缺少签名口令：请设置环境变量 SRBOOK_KEY_PASS，或在 keystore/signing.json 写入 { "alias": "…", "password": "…" }（keystore/ 已被 .gitignore 忽略，不要提交）。');
}

const args = process.argv.slice(2);
const bump = args.includes('--bump');
const env = { ...process.env, JAVA_HOME, ANDROID_HOME };

for (const [label, file] of [['aapt2', AAPT2], ['zipalign', ZIPALIGN], ['android.jar', ANDROID_JAR], ['d8.jar', D8_JAR], ['apksigner.jar', APKSIGNER_JAR], ['javac', JAVAC], ['keytool', KEYTOOL]]) {
    if (!fs.existsSync(file)) throw new Error(`找不到 ${label}: ${file}`);
}

function run(cmd, cmdArgs, { quiet = false, allowFail = false } = {}) {
    if (!quiet) console.log('> ' + path.basename(cmd) + ' ' + cmdArgs.map(a => (/[\s"]/.test(a) ? JSON.stringify(a) : a)).join(' '));
    const r = spawnSync(cmd, cmdArgs, { stdio: quiet ? ['ignore', 'pipe', 'pipe'] : 'inherit', env, encoding: 'utf8' });
    if (r.error) throw r.error;
    if (r.status !== 0 && !allowFail) {
        throw new Error(`${path.basename(cmd)} 失败（exit ${r.status}）`);
    }
    return r;
}

// ── 版本号 ──────────────────────────────────────────────────────────
if (!fs.existsSync(VERSION_FILE)) fs.writeFileSync(VERSION_FILE, '1.0.0\n', 'utf8');
const oldVersion = fs.readFileSync(VERSION_FILE, 'utf8').trim();
const versionMatch = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(oldVersion);
if (!versionMatch) throw new Error(`VERSION 版本格式不正确: ${oldVersion}（示例 1.2.10 或 1.2.10-beta）`);
const parts = [Number(versionMatch[1]), Number(versionMatch[2]), Number(versionMatch[3])];
const versionSuffix = versionMatch[4] ? '-' + versionMatch[4] : '';
if (bump) {
    parts[2] = (parts[2] || 0) + 1;
    fs.writeFileSync(VERSION_FILE, parts.join('.') + versionSuffix + '\n', 'utf8');
}
const VERSION_NAME = parts.join('.') + versionSuffix;
const VERSION_CODE = parts[0] * 10000 + (parts[1] || 0) * 100 + (parts[2] || 0);

// ── 清理构建目录 ────────────────────────────────────────────────────
fs.rmSync(BUILD, { recursive: true, force: true });
fs.mkdirSync(BUILD, { recursive: true });
fs.mkdirSync(DIST, { recursive: true });
for (const d of ['gen', 'classes', 'dex']) fs.mkdirSync(path.join(BUILD, d), { recursive: true });

// ── 签名 keystore（口令来自 SRBOOK_KEY_PASS 或本机 keystore/signing.json；首次可自动生成）────
fs.mkdirSync(KEYSTORE_DIR, { recursive: true });
if (!fs.existsSync(KEYSTORE)) {
    console.log('首次构建：生成长期签名 keystore …');
    run(KEYTOOL, [
        '-genkeypair', '-v',
        '-keystore', KEYSTORE, '-storetype', 'PKCS12',
        '-storepass', KEY_PASS, '-keypass', KEY_PASS,
        '-alias', KEY_ALIAS, '-keyalg', 'RSA', '-keysize', '2048', '-validity', '10000',
        '-dname', 'CN=srBook Reader, OU=srBook, O=srBook, L=Local, ST=Local, C=CN',
    ], { quiet: true });
}

// ── 1) 资源编译 + 链接（含 assets/www）────────────────────────────────
console.log('⓪ 拼接分段源码 → assets/reader.js…');
run(process.execPath, [path.join(PROJECT, 'tools', 'build-reader.mjs')]);

console.log('① aapt2 编译资源与清单…');
run(AAPT2, ['compile', '--dir', path.join(APP, 'res'), '-o', path.join(BUILD, 'res.zip')]);
const baseApk = path.join(BUILD, 'base-unsigned.apk');
run(AAPT2, [
    'link',
    '-o', baseApk,
    '-I', ANDROID_JAR,
    '--manifest', path.join(APP, 'AndroidManifest.xml'),
    '-R', path.join(BUILD, 'res.zip'),
    '--auto-add-overlay',
    '--java', path.join(BUILD, 'gen'),
    '-A', path.join(APP, 'assets'),
    '--min-sdk-version', String(MIN_SDK),
    '--target-sdk-version', String(TARGET_SDK),
    '--version-code', String(VERSION_CODE),
    '--version-name', VERSION_NAME,
]);

// ── 2) 编译 Java ────────────────────────────────────────────────────
console.log('② javac 编译 Java 源码…');
function collect(dir, ext) {
    const out = [];
    if (!fs.existsSync(dir)) return out;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, entry.name);
        if (entry.isDirectory()) out.push(...collect(p, ext));
        else if (p.endsWith(ext)) out.push(p);
    }
    return out;
}
const javaSources = [...collect(path.join(APP, 'java'), '.java'), ...collect(path.join(BUILD, 'gen'), '.java')];
run(JAVAC, [
    '-encoding', 'UTF-8', '-source', '8', '-target', '8',
    '-bootclasspath', ANDROID_JAR, '-classpath', ANDROID_JAR,
    '-d', path.join(BUILD, 'classes'), ...javaSources,
]);

// ── 3) d8 → classes.dex ─────────────────────────────────────────────
console.log('③ d8 生成 classes.dex…');
const classFiles = collect(path.join(BUILD, 'classes'), '.class');
run(JAVA, [
    '-cp', D8_JAR, 'com.android.tools.r8.D8', '--release', '--min-api', String(MIN_SDK),
    '--lib', ANDROID_JAR, '--output', path.join(BUILD, 'dex'), ...classFiles,
]);
const dexFiles = fs.readdirSync(path.join(BUILD, 'dex')).filter(f => /^classes\d*\.dex$/.test(f)).sort();
if (!dexFiles.length) throw new Error('d8 没有产出 classes.dex');

// ── 4) 把 dex 放进 APK ──────────────────────────────────────────────
console.log('④ 打包 classes.dex…');
run(JAR, ['uf', baseApk, '-C', path.join(BUILD, 'dex'), ...dexFiles]);

// ── 5) zipalign ─────────────────────────────────────────────────────
console.log('⑤ zipalign 对齐…');
const alignedApk = path.join(BUILD, 'app-aligned.apk');
run(ZIPALIGN, ['-f', '-p', '4', baseApk, alignedApk]);

// ── 6) apksigner 签名 ───────────────────────────────────────────────
console.log('⑥ apksigner 签名…');
const outApk = path.join(DIST, `ChiSu-v${VERSION_NAME}.apk`);
fs.rmSync(outApk, { force: true });
run(JAVA, [
    '-jar', APKSIGNER_JAR, 'sign',
    '--ks', KEYSTORE, '--ks-type', 'PKCS12', '--ks-key-alias', KEY_ALIAS,
    '--ks-pass', `pass:${KEY_PASS}`, '--key-pass', `pass:${KEY_PASS}`,
    '--v1-signing-enabled', 'true', '--v2-signing-enabled', 'true', '--v3-signing-enabled', 'true',
    '--out', outApk, alignedApk,
], { quiet: true });

// ── 7) 校验 ─────────────────────────────────────────────────────────
console.log('⑦ 校验签名与 APK 信息…');
const verify = run(JAVA, ['-jar', APKSIGNER_JAR, 'verify', '--verbose', '--print-certs', outApk], { quiet: true });
if (verify.status !== 0) {
    console.error(verify.stdout, verify.stderr);
    throw new Error('apksigner verify 失败');
}
console.log(verify.stdout.split('\n').filter(l => /Verifies|Verified using|Signer #1 certificate DN|Signer #1 certificate SHA-256/i.test(l)).map(l => '   ' + l.trim()).join('\n'));
const badging = run(AAPT2, ['dump', 'badging', outApk], { quiet: true });
if (badging.status !== 0) {
    console.error(badging.stderr);
    throw new Error('aapt2 dump badging 失败');
}
console.log(badging.stdout.split('\n').filter(l => /^package:|^sdkVersion:|^targetSdkVersion:|^application-label:|^launchable-activity:|^uses-permission:/.test(l)).map(l => '   ' + l.trim()).join('\n'));
const size = fs.statSync(outApk).size;
console.log(`\n✅ 完成：${outApk}`);
console.log(`   版本 ${VERSION_NAME}（code ${VERSION_CODE}） · ${(size / 1024).toFixed(1)} KB`);
console.log('   注意：keystore/ 目录不要公开；以后升级要用同一份 keystore 才能覆盖安装。');
