import { useCallback, useMemo, type ReactNode } from 'react'
import { Compass, Film, Gauge, Keyboard, ListVideo, RotateCcw, TriangleAlert, Volume2, X } from 'lucide-react'
import { DEFAULT_SHORTCUTS } from '@shared/settings'
import { useT } from '../../../i18n'
import { getSettings, useSetting } from '../../../store/settings'
import { toast } from '../../../store/ui'
import IconButton from '../../ui/IconButton'
import SettingRow from '../SettingRow'
import SettingSection, { SectionShell } from '../SettingSection'
import ShortcutRecorder, { ComboKeys, normalizeCombo } from '../ShortcutRecorder'
import { setSetting } from '../live'
import styles from './sections.module.css'

interface Group {
  id: string
  icon: ReactNode
  actions: string[]
}

const GROUPS: Group[] = [
  { id: 'playback', icon: <Film size={16} />, actions: ['playPause', 'playPauseAlt', 'seekBack', 'seekForward', 'seekBackLong', 'seekForwardLong', 'frameBack', 'frameForward', 'loop', 'abMarkA', 'abMarkB', 'abClear', 'skipSegment'] },
  { id: 'audioSpeed', icon: <Volume2 size={16} />, actions: ['volumeUp', 'volumeDown', 'mute', 'speedUp', 'speedDown'] },
  { id: 'view', icon: <Gauge size={16} />, actions: ['fullscreen', 'theater', 'miniPlayer', 'pip', 'captions', 'screenshot', 'stats'] },
  { id: 'queue', icon: <ListVideo size={16} />, actions: ['nextVideo', 'prevVideo', 'nextChapter', 'prevChapter'] },
  { id: 'navigation', icon: <Compass size={16} />, actions: ['focusSearch', 'goHome', 'goBack', 'goForward', 'openSettings'] }
]

/** Actions that work anywhere in the app (the rest only on the player). */
const GLOBAL_ACTIONS = new Set(['focusSearch', 'goHome', 'goBack', 'goForward', 'openSettings'])

function visibleGroups(): Group[] {
  const grouped = new Set(GROUPS.flatMap((g) => g.actions))
  const extra = Object.keys(DEFAULT_SHORTCUTS).filter((a) => !grouped.has(a))
  return extra.length > 0 ? [...GROUPS, { id: 'other', icon: <Keyboard size={16} />, actions: extra }] : GROUPS
}

function allActions(): string[] {
  const grouped = new Set(GROUPS.flatMap((g) => g.actions))
  const extra = Object.keys(DEFAULT_SHORTCUTS).filter((a) => !grouped.has(a))
  return [...GROUPS.flatMap((g) => g.actions).filter((a) => a in DEFAULT_SHORTCUTS), ...extra]
}

function effectiveShortcuts(saved: Record<string, string>): Record<string, string> {
  return { ...DEFAULT_SHORTCUTS, ...saved }
}

export default function ShortcutsSection(): ReactNode {
  const t = useT()
  const saved = useSetting('shortcuts')
  const shortcuts = useMemo(() => effectiveShortcuts(saved), [saved])

  // combo -> actions using it (only bound combos)
  const conflicts = useMemo(() => {
    const map = new Map<string, string[]>()
    for (const a of allActions()) {
      const n = normalizeCombo(shortcuts[a])
      if (!n) continue
      map.set(n, [...(map.get(n) ?? []), a])
    }
    return map
  }, [shortcuts])

  const label = useCallback((action: string) => {
    const key = `settings.shortcut.${action}`
    const v = t(key)
    return v === key ? action : v
  }, [t])

  const write = (action: string, combo: string): void => {
    const current = effectiveShortcuts(getSettings().shortcuts)
    void setSetting({ shortcuts: { ...current, [action]: combo } })
  }

  const record = (action: string, combo: string): void => {
    const n = normalizeCombo(combo)
    const current = effectiveShortcuts(getSettings().shortcuts)
    const others = allActions().filter((a) => a !== action && normalizeCombo(current[a]) === n)
    write(action, combo)
    if (others.length > 0) {
      const other = others[0]
      toast(t('settings.shortcuts.conflictToast', { action: label(other) }), {
        type: 'warning',
        action: {
          label: t('settings.shortcuts.unbindOther'),
          onClick: () => {
            const latest = effectiveShortcuts(getSettings().shortcuts)
            const next = { ...latest }
            for (const o of others) next[o] = ''
            void setSetting({ shortcuts: next })
          }
        }
      })
    }
  }

  const conflictCount = [...conflicts.values()].filter((v) => v.length > 1).length

  return (
    <SectionShell
      id="shortcuts"
      title={t('settings.section.shortcuts')}
      description={t('settings.section.shortcutsDesc')}
      icon={<Keyboard size={20} />}
      keys={['shortcuts']}
      keywords="shortcuts kısayollar klavye"
    >
      {conflictCount > 0 && (
        <SettingSection>
          <SettingRow label={t('settings.shortcuts.conflictsTitle')} keywords="conflict çakışma" layout="bare">
            <div className={styles.banner} data-tone="warning" role="status">
              <TriangleAlert size={16} />
              <span className={styles.bannerText}>{t('settings.shortcuts.conflicts', { count: conflictCount })}</span>
            </div>
          </SettingRow>
        </SettingSection>
      )}
      {visibleGroups().map((g) => (
        <SettingSection key={g.id} title={t(`settings.shortcutGroup.${g.id}`)} icon={g.icon}>
          {g.actions
            .filter((a) => a in DEFAULT_SHORTCUTS)
            .map((action) => {
              const combo = shortcuts[action] ?? ''
              const def = DEFAULT_SHORTCUTS[action]
              const modified = normalizeCombo(combo) !== normalizeCombo(def)
              const clash = (conflicts.get(normalizeCombo(combo)) ?? []).filter((a) => a !== action)
              const name = label(action)
              return (
                <SettingRow
                  key={action}
                  label={name}
                  description={
                    clash.length > 0 ? (
                      <span className={styles.clash}>
                        <TriangleAlert size={13} /> {t('settings.shortcuts.clashWith', { action: clash.map(label).join(', ') })}
                      </span>
                    ) : GLOBAL_ACTIONS.has(action) ? (
                      t('settings.shortcuts.global')
                    ) : (
                      t('settings.shortcuts.playerOnly')
                    )
                  }
                  searchText={clash.length > 0 ? t('settings.shortcuts.conflictsTitle') : undefined}
                  keywords={`${action} ${combo} ${def}`}
                >
                  <div className={styles.shortcutControls}>
                    {modified && (
                      <span className={styles.defaultHint} title={t('settings.shortcuts.default')}>
                        <ComboKeys combo={def} empty="—" />
                      </span>
                    )}
                    <ShortcutRecorder value={combo} label={name} onRecord={(c) => record(action, c)} conflict={clash.length > 0} modified={modified} />
                    <IconButton
                      size="sm"
                      icon={<X size={15} />}
                      label={t('settings.shortcuts.unbind')}
                      disabled={!combo}
                      onClick={() => write(action, '')}
                    />
                    <IconButton
                      size="sm"
                      icon={<RotateCcw size={14} />}
                      label={t('settings.shortcuts.resetOne')}
                      disabled={!modified}
                      onClick={() => write(action, def)}
                    />
                  </div>
                </SettingRow>
              )
            })}
        </SettingSection>
      ))}
    </SectionShell>
  )
}
