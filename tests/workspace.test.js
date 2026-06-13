/**
 * tests/workspace.test.js – Workspace & plan path validation tests.
 * Tests the pure functions from workspace-service.js that don't need VS Code.
 */

const test = require('node:test')
const assert = require('node:assert')
const path = require('path')

// Mock the vscode module since we only test pure functions here.
const Module = require('module')
const origRequire = Module.prototype.require
Module.prototype.require = function (id) {
  if (id === 'vscode') {
    return {
      window: { activeTextEditor: undefined },
      workspace: { workspaceFolders: undefined, getWorkspaceFolder: () => undefined },
      Uri: { file: (p) => ({ fsPath: p, scheme: 'file' }) }
    }
  }
  return origRequire.apply(this, arguments)
}

const ws = require('../lib/workspace-service')

// ---- isGuiPlanRelativePath ----

test('isGuiPlanRelativePath - valid .kunsdd plan', () => {
  assert.strictEqual(ws.isGuiPlanRelativePath('.kunsdd/plan/feature.md'), true)
})

test('isGuiPlanRelativePath - valid .deepseekgui plan', () => {
  assert.strictEqual(ws.isGuiPlanRelativePath('.deepseekgui/plan/feature.md'), true)
})

test('isGuiPlanRelativePath - with ./ prefix', () => {
  assert.strictEqual(ws.isGuiPlanRelativePath('./.kunsdd/plan/feature.md'), true)
})

test('isGuiPlanRelativePath - windows backslash', () => {
  assert.strictEqual(ws.isGuiPlanRelativePath('.kunsdd\\plan\\feature.md'), true)
})

test('isGuiPlanRelativePath - rejects non-.md', () => {
  assert.strictEqual(ws.isGuiPlanRelativePath('.kunsdd/plan/notes.txt'), false)
})

test('isGuiPlanRelativePath - rejects path traversal', () => {
  assert.strictEqual(ws.isGuiPlanRelativePath('.kunsdd/plan/../outside.md'), false)
})

test('isGuiPlanRelativePath - rejects nested subdir', () => {
  assert.strictEqual(ws.isGuiPlanRelativePath('.kunsdd/plan/sub/feature.md'), false)
})

test('isGuiPlanRelativePath - rejects other dirs', () => {
  assert.strictEqual(ws.isGuiPlanRelativePath('some/other/plan.md'), false)
})

test('isGuiPlanRelativePath - rejects empty', () => {
  assert.strictEqual(ws.isGuiPlanRelativePath(''), false)
})

test('isGuiPlanRelativePath - rejects null/undefined', () => {
  assert.strictEqual(ws.isGuiPlanRelativePath(null), false)
  assert.strictEqual(ws.isGuiPlanRelativePath(undefined), false)
})

// ---- isInsidePath ----

test('isInsidePath - file inside root', () => {
  assert.strictEqual(ws.isInsidePath('/root/sub/file.txt', '/root'), true)
})

test('isInsidePath - root itself', () => {
  assert.strictEqual(ws.isInsidePath('/root', '/root'), true)
})

test('isInsidePath - file outside root', () => {
  assert.strictEqual(ws.isInsidePath('/etc/passwd', '/root'), false)
})

test('isInsidePath - parent traversal', () => {
  assert.strictEqual(ws.isInsidePath('/root/../etc', '/root'), false)
})

test('isInsidePath - windows paths', () => {
  assert.strictEqual(ws.isInsidePath('C:\\Users\\me\\file.txt', 'C:\\Users\\me'), true)
  assert.strictEqual(ws.isInsidePath('C:\\Windows\\file.txt', 'C:\\Users\\me'), false)
})

// ---- file type detection ----

test('isImagePath - png', () => {
  assert.strictEqual(ws.isImagePath('photo.png'), true)
})

test('isImagePath - jpg', () => {
  assert.strictEqual(ws.isImagePath('photo.jpg'), true)
  assert.strictEqual(ws.isImagePath('photo.jpeg'), true)
})

test('isImagePath - webp', () => {
  assert.strictEqual(ws.isImagePath('photo.webp'), true)
})

test('isImagePath - rejects txt', () => {
  assert.strictEqual(ws.isImagePath('readme.txt'), false)
})

test('isTextLikePath - common text extensions', () => {
  const exts = ['.txt', '.md', '.json', '.js', '.ts', '.py', '.css', '.html', '.yaml', '.yml', '.toml', '.xml', '.sh', '.ps1', '.env', '.sql']
  for (const ext of exts) {
    assert.strictEqual(ws.isTextLikePath('file' + ext), true, 'should accept ' + ext)
  }
})

test('isTextLikePath - dotenv files', () => {
  assert.strictEqual(ws.isTextLikePath('.env'), true)
  assert.strictEqual(ws.isTextLikePath('.env.production'), true)
})

test('isTextLikePath - rejects image', () => {
  assert.strictEqual(ws.isTextLikePath('photo.png'), false)
})

// ---- languageForPath ----

test('languageForPath - common mappings', () => {
  assert.strictEqual(ws.languageForPath('app.js'), 'javascript')
  assert.strictEqual(ws.languageForPath('app.jsx'), 'javascript')
  assert.strictEqual(ws.languageForPath('app.ts'), 'typescript')
  assert.strictEqual(ws.languageForPath('app.tsx'), 'typescript')
  assert.strictEqual(ws.languageForPath('readme.md'), 'markdown')
  assert.strictEqual(ws.languageForPath('script.ps1'), 'powershell')
  assert.strictEqual(ws.languageForPath('config.yml'), 'yaml')
  assert.strictEqual(ws.languageForPath('.env'), 'dotenv')
  assert.strictEqual(ws.languageForPath('.env.local'), 'dotenv')
  assert.strictEqual(ws.languageForPath('Dockerfile'), 'text')
})

// ---- mimeTypeForPath ----

test('mimeTypeForPath', () => {
  assert.strictEqual(ws.mimeTypeForPath('img.png'), 'image/png')
  assert.strictEqual(ws.mimeTypeForPath('img.webp'), 'image/webp')
  assert.strictEqual(ws.mimeTypeForPath('img.jpg'), 'image/jpeg')
  assert.strictEqual(ws.mimeTypeForPath('img.jpeg'), 'image/jpeg')
})
