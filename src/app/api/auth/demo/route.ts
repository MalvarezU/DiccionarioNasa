// Demo user creation endpoint
import bcrypt from 'bcryptjs'
import { NextResponse } from 'next/server'
import { db } from '@/lib/db'

/**
 * POST /api/auth/demo
 * Create a demo user for testing purposes.
 * Only enabled when DEMO_MODE=1 is set (disabled by default in production).
 * Never returns the password in the response.
 */
export async function POST() {
  if (process.env.DEMO_MODE !== '1') {
    return NextResponse.json(
      { message: 'Not found' },
      { status: 404 }
    )
  }

  try {
    const existing = await db.user.findUnique({
      where: { email: 'demo@nasayuwe.com' },
    })

    if (existing) {
      return NextResponse.json({
        message: 'Demo user already exists',
        email: 'demo@nasayuwe.com',
      })
    }

    const hashedPassword = await bcrypt.hash('demo123', 12)

    await db.user.create({
      data: {
        email: 'demo@nasayuwe.com',
        name: 'Usuario Demo',
        password: hashedPassword,
        role: 'user',
        emailVerified: new Date(),
      },
    })

    return NextResponse.json({
      message: 'Demo user created',
      email: 'demo@nasayuwe.com',
    })
  } catch (error) {
    console.error('Demo user creation error:', error)
    return NextResponse.json(
      { message: 'Error creating demo user' },
      { status: 500 }
    )
  }
}