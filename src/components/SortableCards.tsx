import { useState, type DragEvent, type ReactNode } from 'react'

export interface SortableItem {
  key: string
  /** 网格跨度类，如 lg:col-span-12 / lg:col-span-7 */
  span: string
  node: ReactNode
}

/**
 * 总览可拖拽卡片容器：原生 HTML5 拖拽，无额外依赖。
 * 拖到目标卡片上即把拖动项插到目标之前；顺序通过 onReorder 交回 store 持久化。
 */
export function SortableCards({
  items,
  onReorder,
}: {
  items: SortableItem[]
  onReorder: (dragKey: string, overKey: string) => void
}) {
  const [dragKey, setDragKey] = useState<string | null>(null)

  const handleDragStart = (e: DragEvent<HTMLDivElement>, key: string) => {
    setDragKey(key)
    e.dataTransfer.effectAllowed = 'move'
  }
  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
  }
  const handleDrop = (e: DragEvent<HTMLDivElement>, overKey: string) => {
    e.preventDefault()
    if (dragKey && dragKey !== overKey) onReorder(dragKey, overKey)
    setDragKey(null)
  }
  const handleDragEnd = () => setDragKey(null)

  return (
    <div className="grid gap-3 lg:grid-cols-12">
      {items.map((item) => (
        <div
          key={item.key}
          draggable
          onDragStart={(e) => handleDragStart(e, item.key)}
          onDragOver={handleDragOver}
          onDrop={(e) => handleDrop(e, item.key)}
          onDragEnd={handleDragEnd}
          className={`group/sortable relative ${item.span} ${
            dragKey === item.key ? 'opacity-50' : ''
          }`}
        >
          <span
            aria-hidden
            title="拖拽调整顺序"
            className="absolute right-2 top-2 z-10 cursor-grab text-ink-soft/35 transition-colors hover:text-ink-soft active:cursor-grabbing"
          >
            <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="currentColor">
              <circle cx="5" cy="3.5" r="1.3" />
              <circle cx="11" cy="3.5" r="1.3" />
              <circle cx="5" cy="8" r="1.3" />
              <circle cx="11" cy="8" r="1.3" />
              <circle cx="5" cy="12.5" r="1.3" />
              <circle cx="11" cy="12.5" r="1.3" />
            </svg>
          </span>
          {item.node}
        </div>
      ))}
    </div>
  )
}
