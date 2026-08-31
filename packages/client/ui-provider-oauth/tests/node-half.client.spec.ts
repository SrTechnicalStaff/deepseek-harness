/** The node half is a surface placeholder that mounts nothing host-side. */

import { describe, it } from 'vitest'
import { apply } from '../src/index.ts'

describe('ui-provider-oauth node half', () => {
  it('applies without registering host behavior', () => {
    apply()
  })
})


