import { useEffect, useState } from 'react'

/**
 * 两步确认按钮：第一下「arm」，第二下才真删，4 秒不动自动撤销。
 * 为什么不 use window.confirm：原生弹窗会冻住渲染进程（自动化测试与截图全挂在它上面），
 * 而且样式不可控、不能撤销。
 */
export function ConfirmButton({
  onConfirm,
  children = '×',
  confirmText = '确认删除',
  title,
  itemName,
  detail,
  className = '',
  confirmClassName = '',
}: {
  onConfirm: () => void | Promise<void>
  children?: React.ReactNode
  confirmText?: string
  title?: string
  /** 读屏用：一页十几个「×」念出来是一样的，必须带上条目名（P1-B3） */
  itemName?: string
  /** 第二下点下去之前摆出的后果（删这个人会牵动什么）；只在已 arm 时显示 */
  detail?: string
  className?: string
  confirmClassName?: string
}) {
  const [armed, setArmed] = useState(false)

  useEffect(() => {
    if (!armed) return
    const t = window.setTimeout(() => setArmed(false), 4000)
    return () => window.clearTimeout(t)
  }, [armed])

  if (!armed) {
    return (
      <button
        type="button"
        title={title}
        aria-label={itemName ? `删除「${itemName}」` : undefined}
        onClick={(e) => {
          e.stopPropagation()
          setArmed(true)
        }}
        className={className}
      >
        {children}
      </button>
    )
  }

  return (
    <span className="inline-flex items-center gap-2">
      {detail && (
        <span className="max-w-72 text-small leading-relaxed text-danger-ink/90">{detail}</span>
      )}
    <button
      type="button"
      title={detail ? `再点一次即删除 —— ${detail}` : '再点一次即删除'}
      // 两次确认是同一个名字：念出来是「确认删除 ××」，不是「确认删除 按钮」
      aria-label={itemName ? `确认删除「${itemName}」` : undefined}
      onClick={async (e) => {
        e.stopPropagation()
        setArmed(false)
        await onConfirm()
      }}
      className={
        confirmClassName ||
        'rounded-md border border-danger-line-strong bg-danger-bg px-1.5 py-0.5 text-small font-medium text-danger-ink hover:bg-danger-bg-strong'
      }
    >
      {confirmText}
    </button>
    </span>
  )
}
