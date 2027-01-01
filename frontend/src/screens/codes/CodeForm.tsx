import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Field, TextInput } from '../../ui/primitives'
import { plainCode } from './code'
import './Codes.css'

export function CodeForm({ submit, length, onCode }: { submit: string; length: number; onCode: (code: string) => void }) {
  const { t } = useTranslation()
  const [text, setText] = useState('')
  const code = plainCode(text)
  return (
    <form
      className="stack code-form"
      onSubmit={(e) => {
        e.preventDefault()
        if (code.length === length) onCode(code)
      }}
    >
      <Field label={t('codes.code')} htmlFor="code-input">
        <TextInput
          id="code-input"
          className="code-input fig"
          autoFocus
          autoComplete="off"
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          // Gaps and hyphens that somebody types along do no harm.
          maxLength={length + 4}
          value={text}
          onChange={(e) => setText(e.target.value.toUpperCase())}
        />
      </Field>
      <Button type="submit" variant="primary" size="lg" full disabled={code.length !== length}>
        {submit}
      </Button>
    </form>
  )
}
