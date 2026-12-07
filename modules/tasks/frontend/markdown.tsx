import { Fragment } from 'react'
import type { ReactNode } from 'react'

function href(value: string) {
  try {
    const url = new URL(value)
    if ((url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password) return url.href
  } catch { /* Display an invalid link as text. */ }
}

const markers = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]\n]+\]\([^\s)]+\))/g
function inline(text: string): ReactNode {
  return text.split(markers).map((part, index) => {
    if (index % 2 === 0) return part
    if (part.startsWith('`')) return <code key={index}>{part.slice(1, -1)}</code>
    if (part.startsWith('**')) return <strong key={index}>{part.slice(2, -2)}</strong>
    if (part.startsWith('*')) return <em key={index}>{part.slice(1, -1)}</em>
    const link = /^\[([^\]]+)\]\((.*)\)$/.exec(part)
    const url = link && href(link[2])
    return link && url ? <a key={index} href={url} target="_blank" rel="noreferrer">{link[1]}</a> : part
  })
}

export function Markdown({ source }: { source: string }) {
  const output: ReactNode[] = []
  const lines = source.replace(/\r\n/g, '\n').split('\n')
  for (let i = 0; i < lines.length;) {
    const start = i
    const line = lines[i++]
    if (!line.trim()) continue
    if (/^```/.test(line)) {
      const block: string[] = []
      while (i < lines.length && !/^```/.test(lines[i])) block.push(lines[i++])
      if (i < lines.length) i++
      output.push(<pre key={start}><code>{block.join('\n')}</code></pre>)
      continue
    }
    const heading = /^(#{1,6}) +(.+)$/.exec(line)
    if (heading) {
      const Heading = (`h${Math.min(6, heading[1].length + 2)}`) as 'h3' | 'h4' | 'h5' | 'h6'
      output.push(<Heading key={start}>{inline(heading[2])}</Heading>)
      continue
    }
    const unordered = /^\s*[-*+] (.+)$/
    const ordered = /^\s*\d+\. (.+)$/
    const list = unordered.test(line) ? unordered : ordered.test(line) ? ordered : null
    if (list) {
      const List = list === unordered ? 'ul' : 'ol'
      const items = [list.exec(line)![1]]
      while (i < lines.length && list.test(lines[i])) items.push(list.exec(lines[i++])![1])
      output.push(<List key={start}>{items.map((item, index) => <li key={index}>{inline(item)}</li>)}</List>)
      continue
    }
    if (line.startsWith('> ')) {
      output.push(<blockquote key={start}>{inline(line.slice(2))}</blockquote>)
      continue
    }
    output.push(<Fragment key={start}>{inline(line)}<br /></Fragment>)
  }
  return <div className="tasks-markdown">{output}</div>
}
