/**
 * media/js/markdown.js – lightweight Markdown renderer.
 * Pure functions: no dependency on state or DOM, only escapeHtml / escapeAttr.
 */

function renderMarkdown(text) {
  var raw = String(text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  var lines = raw.split('\n')
  var blocks = []
  var paragraph = []
  var list = undefined
  var inFence = false
  var fenceLang = ''
  var fenceLines = []

  function flushParagraph() {
    if (paragraph.length === 0) return
    blocks.push('<p>' + renderInline(paragraph.join(' ')) + '</p>')
    paragraph = []
  }

  function flushList() {
    if (!list || list.items.length === 0) return
    blocks.push('<' + list.type + '>' + list.items.map(function (item) {
      return '<li>' + renderInline(item) + '</li>'
    }).join('') + '</' + list.type + '>')
    list = undefined
  }

  function pushListItem(type, value) {
    flushParagraph()
    if (!list || list.type !== type) {
      flushList()
      list = { type: type, items: [] }
    }
    list.items.push(value.trim())
  }

  function flushCode() {
    blocks.push(renderCodeBlock(fenceLang, fenceLines.join('\n')))
    fenceLang = ''
    fenceLines = []
  }

  for (var i = 0; i < lines.length; i++) {
    var line = lines[i]
    var fence = line.match(/^\s*```([A-Za-z0-9_+.#-]*)\s*$/)
    if (fence) {
      if (inFence) {
        flushCode()
        inFence = false
      } else {
        flushParagraph()
        flushList()
        inFence = true
        fenceLang = fence[1] || ''
        fenceLines = []
      }
      continue
    }
    if (inFence) {
      fenceLines.push(line)
      continue
    }
    if (/^\s*$/.test(line)) {
      flushParagraph()
      flushList()
      continue
    }
    var heading = line.match(/^(#{1,6})\s+(.+)$/)
    if (heading) {
      flushParagraph()
      flushList()
      var level = Math.min(heading[1].length, 4)
      blocks.push('<h' + level + '>' + renderInline(heading[2].trim()) + '</h' + level + '>')
      continue
    }
    if (/^\s*[-*_]{3,}\s*$/.test(line)) {
      flushParagraph()
      flushList()
      blocks.push('<hr>')
      continue
    }
    var unordered = line.match(/^\s*[-*+]\s+(.+)$/)
    if (unordered) {
      pushListItem('ul', unordered[1])
      continue
    }
    var ordered = line.match(/^\s*\d+[.)]\s+(.+)$/)
    if (ordered) {
      pushListItem('ol', ordered[1])
      continue
    }
    flushList()
    paragraph.push(line.trim())
  }

  if (inFence) flushCode()
  flushParagraph()
  flushList()
  return blocks.join('') || '<p></p>'
}

function renderCodeBlock(lang, code) {
  var label = lang || 'text'
  return '<div class="code-block"><div class="code-head"><span>' + escapeHtml(label) +
    '</span><button type="button" data-action="copyCode" title="' + t('copy') +
    '" aria-label="' + t('copy') + '">\u29C9</button></div><pre><code>' +
    escapeHtml(code.replace(/\n$/, '')) + '</code></pre></div>'
}

function renderInline(text) {
  return String(text || '').split(/(`[^`]*`)/g).map(function (part) {
    if (part.length >= 2 && part.charAt(0) === '`' && part.charAt(part.length - 1) === '`') {
      return '<code>' + escapeHtml(part.slice(1, -1)) + '</code>'
    }
    return renderInlineText(part)
  }).join('')
}

function renderInlineText(text) {
  var html = escapeHtml(text)
  html = html.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2">$1</a>')
  html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  html = html.replace(/__([^_]+)__/g, '<strong>$1</strong>')
  html = html.replace(/\*([^*\n]+)\*/g, '<em>$1</em>')
  return html
}
