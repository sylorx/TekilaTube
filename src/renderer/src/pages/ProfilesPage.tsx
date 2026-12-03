import { useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { CircleCheck, Copy, EllipsisVertical, FolderInput, Pencil, ShieldCheck, Trash2, UserPlus, Users } from 'lucide-react'
import type { Profile } from '@shared/types'
import { useLibraryT } from '../components/library/useLibraryT'
import { useLibrary } from '../store/library'
import { useSetting } from '../store/settings'
import { confirmDialog, openContextMenu, openContextMenuAt, toast, type MenuItem } from '../store/ui'
import { formatNumber } from '../lib/format'
import PageHeader from '../components/PageHeader'
import Avatar from '../components/Avatar'
import { GridSkeleton } from '../components/states/Skeletons'
import Button from '../components/ui/Button'
import IconButton from '../components/ui/IconButton'
import ProfileAvatar from '../components/library/ProfileAvatar'
import ProfileFormModal from '../components/library/ProfileFormModal'
import SubscriptionTransferModal, { type SubTransferMode } from '../components/library/SubscriptionTransferModal'
import { copySubscriptions, moveSubscriptions, restoreProfiles, snapshotProfiles } from '../components/library/libraryOps'
import styles from './ProfilesPage.module.css'

type Editing = { mode: 'create' } | { mode: 'edit'; profile: Profile } | null
const STACK = 6
const ICON = 16

export default function ProfilesPage(): ReactNode {
  const t = useLibraryT()
  const lang = useSetting('language')
  const navigate = useNavigate()
  const loaded = useLibrary((s) => s.loaded)
  const profiles = useLibrary((s) => s.data.profiles)
  const activeId = useLibrary((s) => s.data.activeProfileId)

  const [editing, setEditing] = useState<Editing>(null)
  const [transfer, setTransfer] = useState<{ sourceId: string; mode: SubTransferMode } | null>(null)

  const uniqueSubs = (() => {
    const ids = new Set<string>()
    for (const p of profiles) for (const s of p.subscriptions) ids.add(s.id)
    return ids.size
  })()

  // ---- actions --------------------------------------------------------------------------
  const activate = (p: Profile): void => {
    if (p.id === activeId) return
    useLibrary.getState().setActiveProfile(p.id)
    toast(t('library.profiles.activated', { name: p.name }), {
      type: 'success',
      duration: 3000,
      action: { label: t('library.profiles.viewFeed'), onClick: () => navigate('/subscriptions') }
    })
  }

  const submit = (name: string, color: string): void => {
    const lib = useLibrary.getState()
    if (editing?.mode === 'edit') {
      lib.renameProfile(editing.profile.id, name, color)
      toast(t('library.saved'), { type: 'success', duration: 2000 })
    } else {
      const id = lib.addProfile(name, color)
      toast(t('library.profiles.created', { name }), {
        type: 'success',
        action: { label: t('library.profiles.activate'), onClick: () => useLibrary.getState().setActiveProfile(id) }
      })
    }
    setEditing(null)
  }

  const remove = async (p: Profile): Promise<void> => {
    if (profiles.length <= 1) return
    const ok = await confirmDialog({
      title: t('library.profiles.deleteTitle', { name: p.name }),
      message: p.subscriptions.length
        ? t('library.profiles.deleteMessage', { count: p.subscriptions.length })
        : t('library.profiles.deleteMessageEmpty'),
      confirmLabel: t('common.delete'),
      danger: true
    })
    if (!ok) return
    const snapshot = snapshotProfiles()
    const prevActive = useLibrary.getState().data.activeProfileId
    useLibrary.getState().deleteProfile(p.id)
    toast(t('library.profiles.deleted', { name: p.name }), {
      action: { label: t('common.undo'), onClick: () => restoreProfiles(snapshot, prevActive) }
    })
  }

  const doTransfer = (sourceId: string, targetId: string, mode: SubTransferMode): void => {
    const lib = useLibrary.getState().data
    const source = lib.profiles.find((p) => p.id === sourceId)
    const target = lib.profiles.find((p) => p.id === targetId)
    if (!source || !target) return
    const snapshot = snapshotProfiles()
    const added = mode === 'move' ? moveSubscriptions(sourceId, targetId) : copySubscriptions(sourceId, targetId)
    setTransfer(null)
    toast(
      t(mode === 'move' ? 'library.profiles.moved' : 'library.profiles.copied', {
        count: added,
        from: source.name,
        to: target.name
      }),
      { type: 'success', action: { label: t('common.undo'), onClick: () => restoreProfiles(snapshot) } }
    )
  }

  const menu = (p: Profile): MenuItem[] => {
    const hasSubs = p.subscriptions.length > 0
    const multi = profiles.length > 1
    const items: MenuItem[] = [
      { label: t('library.profiles.activate'), icon: <CircleCheck size={ICON} />, disabled: p.id === activeId, onClick: () => activate(p) },
      { label: t('library.profiles.edit'), icon: <Pencil size={ICON} />, onClick: () => setEditing({ mode: 'edit', profile: p }) },
      {
        label: t('library.profiles.copySubs'),
        icon: <Copy size={ICON} />,
        divider: true,
        disabled: !hasSubs || !multi,
        onClick: () => setTransfer({ sourceId: p.id, mode: 'copy' })
      },
      {
        label: t('library.profiles.moveSubs'),
        icon: <FolderInput size={ICON} />,
        disabled: !hasSubs || !multi,
        onClick: () => setTransfer({ sourceId: p.id, mode: 'move' })
      }
    ]
    if (multi) {
      items.push({ label: t('common.delete'), icon: <Trash2 size={ICON} />, danger: true, divider: true, onClick: () => void remove(p) })
    }
    return items
  }

  // ---- render ----------------------------------------------------------------------------------
  return (
    <div className={styles.page}>
      <PageHeader
        icon={<Users />}
        title={t('library.profiles.title')}
        subtitle={t('library.profiles.summary', {
          profiles: formatNumber(profiles.length, lang),
          subs: formatNumber(uniqueSubs, lang)
        })}
        actions={
          <Button variant="primary" icon={<UserPlus size={16} />} onClick={() => setEditing({ mode: 'create' })}>
            {t('library.profiles.new')}
          </Button>
        }
      />

      <div className={styles.note}>
        <ShieldCheck size={18} className={styles.noteIcon} />
        <p>{t('library.profiles.note')}</p>
      </div>

      {!loaded ? (
        <GridSkeleton count={3} variant="channel" />
      ) : (
        <div className={styles.grid}>
          {profiles.map((p) => {
            const active = p.id === activeId
            const stack = p.subscriptions.slice(0, STACK)
            const extra = p.subscriptions.length - stack.length
            return (
              <article
                key={p.id}
                className={`${styles.card} ${active ? styles.active : ''}`}
                style={{ ['--profile-color' as string]: p.color }}
                onContextMenu={(e) => openContextMenu(e, menu(p))}
              >
                <span className={styles.glow} aria-hidden="true" />
                <div className={styles.cardTop}>
                  <button
                    type="button"
                    className={styles.avatarBtn}
                    onClick={() => activate(p)}
                    aria-label={active ? t('library.profiles.activeLabel', { name: p.name }) : t('library.profiles.activateNamed', { name: p.name })}
                    aria-pressed={active}
                  >
                    <ProfileAvatar name={p.name} color={p.color} size={64} ring={active} />
                  </button>
                  <IconButton
                    label={t('library.moreActions')}
                    icon={<EllipsisVertical />}
                    size="sm"
                    tooltip={false}
                    aria-haspopup="menu"
                    className={styles.menuBtn}
                    onClick={(e) => openContextMenuAt(e.currentTarget, menu(p))}
                  />
                </div>

                <div className={styles.cardBody}>
                  <h2 className={styles.name} title={p.name}>
                    {p.name}
                  </h2>
                  <p className={styles.meta}>{t('library.profiles.subCount', { count: formatNumber(p.subscriptions.length, lang) })}</p>
                </div>

                <div className={styles.stack} aria-hidden="true">
                  {stack.length === 0 ? (
                    <span className={styles.stackEmpty}>{t('library.profiles.noSubs')}</span>
                  ) : (
                    <>
                      {stack.map((s) => (
                        <span key={s.id} className={styles.stackItem} title={s.name}>
                          <Avatar src={s.avatar} name={s.name} size={28} />
                        </span>
                      ))}
                      {extra > 0 && <span className={styles.stackMore}>+{formatNumber(extra, lang)}</span>}
                    </>
                  )}
                </div>

                <div className={styles.cardActions}>
                  {active ? (
                    <span className={styles.activeBadge}>
                      <CircleCheck size={14} />
                      {t('library.profiles.active')}
                    </span>
                  ) : (
                    <Button size="sm" variant="soft" onClick={() => activate(p)}>
                      {t('library.profiles.activate')}
                    </Button>
                  )}
                  <IconButton
                    label={t('library.profiles.edit')}
                    icon={<Pencil />}
                    size="sm"
                    onClick={() => setEditing({ mode: 'edit', profile: p })}
                  />
                </div>
              </article>
            )
          })}

          <button type="button" className={styles.newTile} onClick={() => setEditing({ mode: 'create' })}>
            <span className={styles.newIcon}>
              <UserPlus size={24} />
            </span>
            <span className={styles.newTitle}>{t('library.profiles.new')}</span>
            <span className={styles.newHint}>{t('library.profiles.newHint')}</span>
          </button>
        </div>
      )}

      <ProfileFormModal
        open={!!editing}
        mode={editing?.mode ?? 'create'}
        initialName={editing?.mode === 'edit' ? editing.profile.name : ''}
        initialColor={editing?.mode === 'edit' ? editing.profile.color : undefined}
        takenNames={profiles.filter((p) => editing?.mode !== 'edit' || p.id !== editing.profile.id).map((p) => p.name)}
        usedColors={profiles.map((p) => p.color)}
        onClose={() => setEditing(null)}
        onSubmit={submit}
      />

      <SubscriptionTransferModal
        sourceId={transfer?.sourceId ?? null}
        initialMode={transfer?.mode ?? 'copy'}
        onClose={() => setTransfer(null)}
        onConfirm={doTransfer}
      />
    </div>
  )
}
