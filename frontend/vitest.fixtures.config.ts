import { defineConfig } from 'vitest/config'

// Regenerates shared/conformance/generated.json: npm run fixtures
export default defineConfig({ test: { include: ['scripts/*.gen.ts'] } })
