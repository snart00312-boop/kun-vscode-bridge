/**
 * tests/markdown.test.js – Markdown rendering unit tests.
 * Uses Node.js built-in test runner (node:test).
 * 
 * We load the markdown module with a minimal environment shim so
 * the render functions have the globals they expect.
 */

const test = require('node:test')
const assert = require('node:assert')

// Shim the globals that markdown.js and utils.js expect in the browser.
// These functions are pure, just declared as function statements.
const fs = require('fs')
const path = require('path')

// Load utils.js first (provides escapeHtml, escapeAttr, t)
const utilsSrc = fs.readFileSync(
  path.join(__dirname, '..', 'media', 'js', 'utils.js'),
  'utf8'
)
// Load markdown.js second
const markdownSrc = fs.readFileSync(
  path.join(__dirname, '..', 'media', 'js', 'markdown.js'),
  'utf8'
)

// Combined eval in order
eval(utilsSrc)
eval(markdownSrc)

// ---- heading tests ----

test('md headings h1', () => {
  const result = renderMarkdown('# Hello')
  assert.ok(result.includes('<h1>'), 'should contain h1')
  assert.ok(result.includes('Hello'), 'should contain heading text')
  assert.ok(!result.includes('<h2>'), 'should not contain h2')
})

test('md headings h2', () => {
  const result = renderMarkdown('## Sub heading')
  assert.ok(result.includes('<h2>'), 'should contain h2')
})

test('md headings h4 max', () => {
  const result = renderMarkdown('###### deep')
  assert.ok(result.includes('<h4>'), '###### should render as h4 (capped)')
})

test('md heading and paragraph', () => {
  const result = renderMarkdown('# Hi\n\nBody text.')
  assert.ok(result.includes('<h1>'), 'should contain h1')
  assert.ok(result.includes('<p>Body text.</p>'), 'should contain paragraph')
})

// ---- paragraph tests ----

test('md single paragraph', () => {
  const result = renderMarkdown('Hello world')
  assert.ok(result.includes('<p>Hello world</p>'))
})

test('md multiple paragraphs', () => {
  const result = renderMarkdown('First.\n\nSecond.')
  assert.ok(result.includes('<p>First.</p>'))
  assert.ok(result.includes('<p>Second.</p>'))
})

// ---- inline formatting ----

test('md inline bold', () => {
  const result = renderMarkdown('**bold** text')
  assert.ok(result.includes('<strong>bold</strong>'))
})

test('md inline italic', () => {
  const result = renderMarkdown('*italic* text')
  assert.ok(result.includes('<em>italic</em>'))
})

test('md inline code', () => {
  const result = renderMarkdown('use `const` here')
  assert.ok(result.includes('<code>const</code>'))
})

test('md inline link', () => {
  const result = renderMarkdown('[click](https://example.com)')
  assert.ok(result.includes('<a href="https://example.com">click</a>'))
})

// ---- code block tests ----

test('md fenced code block', () => {
  const result = renderMarkdown('```js\nconsole.log(1)\n```')
  assert.ok(result.includes('code-block'), 'should contain code-block')
  assert.ok(result.includes('console.log(1)'), 'should contain code content')
  assert.ok(result.includes('js'), 'should contain language label')
})

test('md code block without closing fence renders anyway', () => {
  const result = renderMarkdown('```\nunclosed')
  assert.ok(result.includes('code-block'), 'unclosed fence should still render')
  assert.ok(result.includes('unclosed'))
})

// ---- list tests ----

test('md unordered list', () => {
  const result = renderMarkdown('- item1\n- item2')
  assert.ok(result.includes('<ul>'), 'should contain ul')
  assert.ok(result.includes('<li>item1</li>'))
  assert.ok(result.includes('<li>item2</li>'))
})

test('md ordered list', () => {
  const result = renderMarkdown('1. first\n2. second')
  assert.ok(result.includes('<ol>'), 'should contain ol')
  assert.ok(result.includes('<li>first</li>'))
})

test('md list with asterisk', () => {
  const result = renderMarkdown('* alpha\n* beta')
  assert.ok(result.includes('<ul>'))
  assert.ok(result.includes('<li>alpha</li>'))
})

// ---- horizontal rule ----

test('md horizontal rule', () => {
  const result = renderMarkdown('before\n---\nafter')
  assert.ok(result.includes('<hr>'), 'should contain hr')
})

// ---- empty / edge cases ----

test('md empty string', () => {
  const result = renderMarkdown('')
  assert.ok(result.includes('<p></p>') || result.includes('<p>') || result.length > 0,
    'empty string should not throw')
})

test('md whitespace only', () => {
  const result = renderMarkdown('   \n\n  ')
  // Should not throw
  assert.ok(typeof result === 'string')
})

// ---- escape safety ----

test('md escapes HTML in text', () => {
  const result = renderMarkdown('<script>alert(1)</script>')
  assert.ok(!result.includes('<script>'), 'script tags should be escaped')
  assert.ok(result.includes('&lt;script&gt;'), 'should contain escaped script')
})

test('md escapes HTML in code block', () => {
  const result = renderMarkdown('```\n<div>hi</div>\n```')
  assert.ok(result.includes('&lt;div&gt;'), 'HTML in code should be escaped')
})
