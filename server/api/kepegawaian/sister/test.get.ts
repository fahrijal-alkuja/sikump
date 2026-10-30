// server/api/kepegawaian/sister/test.get.ts
import { defineEventHandler } from 'h3'
import { requireAdmin } from '~~/server/utils/auth'
import { sisterService } from '~~/server/utils/sister'

export default defineEventHandler(async (event) => {
  requireAdmin(event)

  const result = await sisterService.testConnection()
  return {
    success: result.success,
    data: {
      ...result,
      endpoint: process.env.SISTER_BASE_URL || 'https://sister-api.kemdiktisaintek.go.id/ws.php/1.0',
      idPengguna: process.env.SISTER_ID_PENGGUNA || ''
    }
  }
})

