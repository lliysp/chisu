#!/usr/bin/env node
/**
 * 尺素 · 把 app/src/reader/ 下的分段源码按文件名顺序拼接成
 * app/src/main/assets/reader.js（供 APK 与无头测试直接加载）。
 *
 * 用法：
 *   node tools/build-reader.mjs           # 生成 reader.js
 *   node tools/build-reader.mjs --check   # 只检查生成物是否与源码一致（不一致退出 1）
 *
 * 约定：分段文件都是同一个 IIFE 内部的片段，按文件名排序拼接；
 * 不要直接改 assets/reader.js（它是生成物），要改 app/src/reader/*.js。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'app', 'src', 'reader');
const OUT = path.join(PROJECT, 'app', 'src', 'main', 'assets', 'reader.js');
const APP_VERSION = fs.readFileSync(path.join(PROJECT, 'VERSION'), 'utf8').trim();

const files = fs.readdirSync(SRC).filter(f => f.endsWith('.js')).sort();
if (!files.length) throw new Error('找不到分段源码：' + SRC);
const banner = [
    '/* 尺素（srBook Reader）· 纯本地离线阅读（IndexedDB + localStorage）',
    ' * ⚠ 生成物：由 tools/build-reader.mjs 从 app/src/reader/*.js 拼接，别直接改这个文件。',
    ' */',
].join('\n');
let out = '';
for (const f of files) {
    let text = fs.readFileSync(path.join(SRC, f), 'utf8');
    if (!text.endsWith('\n')) text += '\n';
    if (!out) {
        // 00-head.js 开头自带原始注释，把生成物提示插在它前面
        out += banner + '\n';
    }
    out += text;
    if (!out.endsWith('\n')) out += '\n';
}
if (!out.includes("'__SRBOOK_VERSION__'")) throw new Error('00-head.js 缺少版本占位符');
out = out.replace("'__SRBOOK_VERSION__'", JSON.stringify(APP_VERSION));
if (process.argv.includes('--check')) {
    const current = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
    if (current !== out) {
        console.error('reader.js 与分段源码不一致，请运行 node tools/build-reader.mjs');
        process.exit(1);
    }
    console.log('reader.js 与分段源码一致（' + files.length + ' 段）');
} else {
    fs.writeFileSync(OUT, out, 'utf8');
    console.log('已生成 reader.js：' + files.length + ' 段，' + out.split('\n').length + ' 行');
}
