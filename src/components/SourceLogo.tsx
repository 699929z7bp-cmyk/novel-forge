/**
 * 平台小图标：取自 DaoSearch 官网 sources 图，已下载到 public/sources 本地打包，
 * 不依赖外网；加载失败静默隐藏，不留裂图。
 */
export function SourceLogo({
  source,
  size = 18,
  className = '',
}: {
  source: string
  size?: number
  className?: string
}) {
  return (
    <img
      src={`/sources/${source}.png`}
      alt=""
      width={size}
      height={size}
      draggable={false}
      onError={(e) => {
        e.currentTarget.style.display = 'none'
      }}
      className={`shrink-0 rounded-[3px] object-contain ${className}`}
    />
  )
}
