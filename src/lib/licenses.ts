/**
 * 本文件由 scripts/gen-licenses.mjs 生成，别手改（改了下次生成会被覆盖）。
 * 只列直接依赖，传递依赖的许可证在各包自己的 node_modules/<pkg>/LICENSE 里。
 * 商业化前请把这些许可证逐条过一遍：MIT / Apache-2.0 需要保留版权声明，
 * GPL / AGPL 类会传染到整份分发物。
 */

export interface DependencyLicense {
  name: string
  version: string
  license: string
  kind: 'runtime' | 'build'
}

export const DEPENDENCY_LICENSES: DependencyLicense[] = [
  {
    "name": "@tailwindcss/vite",
    "version": "4.3.5",
    "license": "MIT",
    "kind": "build"
  },
  {
    "name": "@tauri-apps/api",
    "version": "2.13.0",
    "license": "Apache-2.0 OR MIT",
    "kind": "runtime"
  },
  {
    "name": "@tauri-apps/cli",
    "version": "2.13.0",
    "license": "Apache-2.0 OR MIT",
    "kind": "build"
  },
  {
    "name": "@types/react",
    "version": "18.3.32",
    "license": "MIT",
    "kind": "build"
  },
  {
    "name": "@types/react-dom",
    "version": "18.3.7",
    "license": "MIT",
    "kind": "build"
  },
  {
    "name": "@vitejs/plugin-react",
    "version": "4.7.0",
    "license": "MIT",
    "kind": "build"
  },
  {
    "name": "dexie",
    "version": "4.4.7",
    "license": "Apache-2.0",
    "kind": "runtime"
  },
  {
    "name": "dexie-react-hooks",
    "version": "1.1.7",
    "license": "Apache-2.0",
    "kind": "runtime"
  },
  {
    "name": "esbuild",
    "version": "0.28.2",
    "license": "MIT",
    "kind": "build"
  },
  {
    "name": "fake-indexeddb",
    "version": "6.2.9",
    "license": "Apache-2.0",
    "kind": "build"
  },
  {
    "name": "playwright",
    "version": "1.65.2",
    "license": "Apache-2.0",
    "kind": "build"
  },
  {
    "name": "react",
    "version": "18.3.1",
    "license": "MIT",
    "kind": "runtime"
  },
  {
    "name": "react-dom",
    "version": "18.3.1",
    "license": "MIT",
    "kind": "runtime"
  },
  {
    "name": "react-router-dom",
    "version": "7.18.7",
    "license": "MIT",
    "kind": "runtime"
  },
  {
    "name": "tailwindcss",
    "version": "4.3.5",
    "license": "MIT",
    "kind": "build"
  },
  {
    "name": "typescript",
    "version": "5.9.3",
    "license": "Apache-2.0",
    "kind": "build"
  },
  {
    "name": "vite",
    "version": "6.4.6",
    "license": "MIT",
    "kind": "build"
  },
  {
    "name": "zustand",
    "version": "5.1.0",
    "license": "MIT",
    "kind": "runtime"
  }
]
