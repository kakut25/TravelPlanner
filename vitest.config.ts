import { defineConfig } from 'vitest/config'

// Vitest 専用設定。tsc -b の型チェック対象外（Vite 8 と Vitest 同梱 Vite の
// プラグイン型衝突を避けるため vite.config.ts とは分離している）。
export default defineConfig({
  test: {
    environment: 'jsdom',
    globals: true,
  },
})
