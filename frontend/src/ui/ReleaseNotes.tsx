type Part = { kind: 'heading'; text: string } | { kind: 'text'; text: string } | { kind: 'list'; items: string[] }

/** The changelog section of a release: headings, lists and paragraphs, everything else stays text. */
export function ReleaseNotes({ text }: { text: string }) {
  const parts: Part[] = []
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    const last = parts.at(-1)
    if (line === '') continue
    if (/^#+\s/.test(line)) {
      parts.push({ kind: 'heading', text: line.replace(/^#+\s+/, '') })
    } else if (/^[-*]\s/.test(line)) {
      const item = line.slice(2).trim()
      if (last?.kind === 'list') last.items.push(item)
      else parts.push({ kind: 'list', items: [item] })
    } else {
      parts.push({ kind: 'text', text: line })
    }
  }
  return (
    <div className="release-notes">
      {parts.map((part, i) =>
        part.kind === 'heading' ? (
          <h3 key={i}>{part.text}</h3>
        ) : part.kind === 'text' ? (
          <p key={i}>{part.text}</p>
        ) : (
          <ul key={i}>
            {part.items.map((item, n) => (
              <li key={n}>{item}</li>
            ))}
          </ul>
        ),
      )}
    </div>
  )
}
