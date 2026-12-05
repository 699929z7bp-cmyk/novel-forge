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
  className = '',
  confirmClassName = '',
}: {
  onConfirm: () => void | Promise<void>
  children?: React.ReactNode
  confirmText?: string
  title?: string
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
    <button
      type="button"
      title="再点一次即删除"
      onClick={async (e) => {
        e.stopPropagation()
        setArmed(false)
        await onConfirm()
      }}
      className={
        confirmClassName ||
        'rounded-md border border-red-300 bg-red-50 px-1.5 py-0.5 text-[10px] font-medium text-red-700 hover:bg-red-100'
      }
    >
      {confirmText}
    </button>
  )
}
