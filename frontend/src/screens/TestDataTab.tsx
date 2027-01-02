import { useState, type FormEvent } from 'react'
import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ApiError } from '../api/client'
import { api } from '../api/endpoints'
import type { TestData } from '../api/types'
import { forgetPlayed } from '../app/ghosts'
import { useSession } from '../app/session'
import { errorText } from '../ui/format'
import { Modal } from '../ui/Modal'
import { usePasswordConfirm } from '../ui/PasswordConfirm'
import { Block, Button, ErrorState, Field, LoadingState, Section, Setting, TextInput, Toggle } from '../ui/primitives'
import { useToast } from '../ui/Toast'
import { useFinalAction } from './PlayerData'

const KEY = ['admin', 'test-data']

/** `null` while the password is missing. Not an error: a query that failed starts over when it is asked again, and the form with it. */
const readTestData = (): Promise<TestData | null> =>
  api.admin.testData().catch((err: unknown) => {
    if (err instanceof ApiError && err.code === 'password_confirmation_required') return null
    throw err
  })

/** Behind the password: filling DartStats with invented matches, and emptying it again. */
export function TestDataTab() {
  const query = useQuery({ queryKey: KEY, queryFn: readTestData, retry: false })
  if (query.isError) return <ErrorState message={errorText(query.error)} onRetry={() => void query.refetch()} />
  if (query.data === undefined) return <LoadingState />
  if (query.data === null) return <Locked onOpen={() => query.refetch()} />
  return (
    <>
      <Invented data={query.data} />
      <Emptying />
    </>
  )
}

function Locked({ onOpen }: { onOpen: () => Promise<unknown> }) {
  const { t } = useTranslation()
  const [password, setPassword] = useState('')
  const open = useMutation({
    networkMode: 'always',
    mutationFn: () => api.confirmPassword(password),
    onSuccess: onOpen,
  })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (password) open.mutate()
  }
  return (
    <Section title={t('admin.tabTestData')}>
      <Block>
        <form className="stack admin-locked" onSubmit={submit}>
          <Field label={t('common.passwordLabel')} htmlFor="test-data-password" error={open.isError ? errorText(open.error) : null}>
            <TextInput
              id="test-data-password"
              type="password"
              autoComplete="current-password"
              value={password}
              disabled={open.isPending}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
          <Button type="submit" variant="primary" disabled={!password || open.isPending}>
            {t('admin.unlock')}
          </Button>
        </form>
      </Block>
    </Section>
  )
}

/** One request each. All of it at once would take the host too long. */
const PARTS = ['matches', 'matches', 'matches', 'matches', 'knockout', 'league'] as const

function Invented({ data }: { data: TestData }) {
  const { t } = useTranslation()
  const toast = useToast()
  const queries = useQueryClient()
  const { retry: reloadAccount } = useSession()
  const { withPasswordConfirm } = usePasswordConfirm()
  const [done, setDone] = useState(0)
  const [asking, setAsking] = useState(false)

  const invent = useMutation({
    mutationKey: KEY,
    networkMode: 'always',
    mutationFn: async () => {
      setDone(0)
      for (const [i, part] of PARTS.entries()) {
        const body = part === 'matches' ? { part } : { part, name: t(part === 'league' ? 'admin.testLeague' : 'admin.testKnockout') }
        queries.setQueryData<TestData>(KEY, await withPasswordConfirm(() => api.admin.inventTestData(body)))
        setDone(i + 1)
      }
    },
    onSuccess: () => toast.show(t('admin.testDone'), 'primary'),
    onError: (err) => toast.show(errorText(err), 'danger'),
    // What was made before something went wrong is there all the same.
    onSettled: () => {
      forgetPlayed(queries)
      void queries.invalidateQueries()
      reloadAccount()
    },
  })
  // It goes on when the page is left, and would fill again what is deleted in between.
  const busy = useIsMutating({ mutationKey: KEY }) > 0
  const progress = invent.isPending ? t('admin.testBusy', { done, all: PARTS.length }) : busy ? t('admin.testRunning') : null
  const clear = useFinalAction(() => api.admin.clearTestData(), t('admin.testCleared'), () => setAsking(false))
  const some = data.matches + data.tournaments > 0
  const amount = [t('admin.testMatches', { count: data.matches }), t('admin.testTournaments', { count: data.tournaments })].join(', ')

  return (
    <Section title={t('admin.tabTestData')} hint={t('admin.testHint')} aside={some ? <span className="small muted">{amount}</span> : null}>
      <Block className="block-rows">
        <Setting label={t('admin.testInvent')}>
          <Button disabled={busy || clear.isPending} onClick={() => invent.mutate()}>
            {progress ?? t(some ? 'admin.testMore' : 'admin.testMake')}
          </Button>
        </Setting>
        {some && !busy ? (
          <Setting label={t('admin.testClear')}>
            <Button variant="danger-soft" onClick={() => setAsking(true)}>
              {t('common.delete')}
            </Button>
          </Setting>
        ) : null}
      </Block>
      <p className="sr-only" role="status">
        {progress}
      </p>
      <Modal
        open={asking}
        title={t('admin.testClearTitle')}
        dismissible={!clear.isPending}
        onClose={() => setAsking(false)}
        footer={
          <>
            <Button variant="ghost" disabled={clear.isPending} onClick={() => setAsking(false)}>
              {t('common.cancel')}
            </Button>
            <Button variant="danger" disabled={clear.isPending} onClick={() => clear.mutate(undefined)}>
              {t('common.delete')}
            </Button>
          </>
        }
      >
        <p>{amount}</p>
        <p className="muted">{t('admin.testClearDesc')}</p>
      </Modal>
    </Section>
  )
}

/** For administrators: back to an empty DartStats, with or without the players. */
function Emptying() {
  const { t } = useTranslation()
  const [what, setWhat] = useState<'values' | 'all' | null>(null)
  const [accounts, setAccounts] = useState(false)
  const reset = useFinalAction(
    (all: boolean) => api.admin.resetAll(all ? { guests: true, accounts } : { guests: false }),
    t('admin.resetAllDone'),
    () => setWhat(null),
  )
  const all = what === 'all'
  // What is still being created would come after it.
  const filling = useIsMutating({ mutationKey: KEY }) > 0
  return (
    <Section title={t('admin.resetSection')}>
      <Block className="block-rows">
        <Setting label={t('admin.resetValues')} hint={t('admin.resetValuesHint')}>
          <Button variant="danger-soft" disabled={filling} onClick={() => setWhat('values')}>
            {t('players.resetConfirm')}
          </Button>
        </Setting>
        <Setting label={t('admin.resetAll')} hint={t('admin.resetAllHint')}>
          <Button
            variant="danger-soft"
            disabled={filling}
            onClick={() => {
              setAccounts(false)
              setWhat('all')
            }}
          >
            {t('players.resetConfirm')}
          </Button>
        </Setting>
      </Block>
      <Modal
        open={what !== null}
        title={t(all ? 'admin.resetAllTitle' : 'admin.resetValuesTitle')}
        dismissible={!reset.isPending}
        onClose={() => setWhat(null)}
        footer={
          <>
            <Button variant="ghost" disabled={reset.isPending} onClick={() => setWhat(null)}>
              {t('common.cancel')}
            </Button>
            <Button variant="danger" disabled={reset.isPending} onClick={() => reset.mutate(all)}>
              {reset.isPending ? t('admin.resetAllBusy') : t(all ? 'admin.resetAllConfirm' : 'admin.resetValuesConfirm')}
            </Button>
          </>
        }
      >
        <div className="stack">
          <p>{t(all ? 'admin.resetAllGone' : 'admin.resetValuesGone')}</p>
          {all ? (
            <Block className="block-rows">
              <Toggle
                id="reset-accounts"
                label={t('admin.resetAllAccounts')}
                checked={accounts}
                disabled={reset.isPending}
                onChange={setAccounts}
              />
            </Block>
          ) : null}
          <p className="muted">{t(all ? 'admin.resetAllStays' : 'admin.resetValuesStays')}</p>
        </div>
      </Modal>
    </Section>
  )
}
