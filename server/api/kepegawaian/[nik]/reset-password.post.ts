import { defineEventHandler, getRouterParam, createError } from 'h3'
import { requireAdmin } from '../../../utils/auth'
import { prisma } from '../../../utils/prisma'
import { logActivity } from '../../../utils/logger'

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const nik = getRouterParam(event, 'nik')
  if (!nik) {
    throw createError({ statusCode: 400, statusMessage: 'NIK wajib disertakan' })
  }

  const karyawan = await prisma.tmst_karyawan.findUnique({ where: { nik } })
  if (!karyawan) {
    throw createError({ statusCode: 404, statusMessage: 'Data tendik tidak ditemukan' })
  }

  const bcrypt = await import('bcryptjs')
  const hashedPassword = bcrypt.hashSync(nik, 10)

  const existingUser: any[] = await prisma.$queryRaw`SELECT id FROM users WHERE username = ${nik} LIMIT 1`

  if (existingUser.length > 0) {
    await prisma.$executeRaw`
      UPDATE users
      SET password = ${hashedPassword}, active = 1
      WHERE id = ${existingUser[0].id}
    `
    await logActivity(event, 'RESET_PASSWORD_TENDIK', nik, `Reset password akun self-service Tendik: ${karyawan.nama || nik}`)
    return {
      success: true,
      message: `Password akun ${karyawan.nama || nik} berhasil direset ke NIK (${nik}).`
    }
  }

  // Auto-create akun self-service jika belum ada
  const email = `${nik}@unikarta.ac.id`
  await prisma.$executeRaw`
    INSERT INTO users (ip_address, username, password, email, first_name, last_name, company, active, created_on)
    VALUES ('127.0.0.1', ${nik}, ${hashedPassword}, ${email}, ${karyawan.nama || nik}, '', ${nik}, 1, UNIX_TIMESTAMP())
  `

  const groups: any[] = await prisma.$queryRaw`SELECT id FROM \`groups\` WHERE name = 'tendik' LIMIT 1`
  const groupId = groups.length > 0 ? groups[0].id : 2
  const newUserRows: any[] = await prisma.$queryRaw`SELECT id FROM users WHERE username = ${nik} LIMIT 1`
  if (newUserRows.length > 0) {
    await prisma.$executeRaw`
      INSERT IGNORE INTO users_groups (user_id, group_id)
      VALUES (${newUserRows[0].id}, ${groupId})
    `
  }

  await logActivity(event, 'CREATE_ACCOUNT_TENDIK', nik, `Membuat akun self-service Tendik: ${karyawan.nama || nik}`)
  return {
    success: true,
    message: `Akun self-service baru untuk ${karyawan.nama || nik} dibuat (Username & Password: ${nik}).`
  }
})
