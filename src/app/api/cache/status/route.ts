import { NextRequest, NextResponse } from 'next/server';
import { getCacheStatus } from '@/lib/cacheMetrics';
import { validateRequest } from '@/lib/security/security';
import { redisClient } from '@/lib/redis/client';

export async function GET(request: NextRequest) {
  const validation = validateRequest(request);
  if (!validation.isValid) {
    return NextResponse.json(
      { success: false, error: 'Unauthorized - Invalid or missing API key' },
      { status: 401 }
    );
  }

  try {
    const { searchParams } = new URL(request.url);
    const testCache = searchParams.get('test') === 'true';

    // Check real Redis connectivity in Node runtime
    let redisConnected = false;
    let redisLatencyMs: number | null = null;
    try {
      if (redisClient && redisClient.isOpen) {
        const t0 = Date.now();
        const pong = await redisClient.ping();
        redisConnected = pong === 'PONG';
        redisLatencyMs = Date.now() - t0;
      }
    } catch {
      redisConnected = false;
    }

    const baseStatus = getCacheStatus();
    const status = {
      ...baseStatus,
      redisConnected,
      redisLatencyMs,
      memoryFallback: !redisConnected,
      errors: redisConnected
        ? baseStatus.errors.filter((e) => !e.includes('Edge Runtime'))
        : baseStatus.errors,
    };

    return NextResponse.json({
      success: true,
      data: status,
      test: testCache ? { success: redisConnected, message: redisConnected ? 'Redis PING OK' : 'Redis unavailable, using memory fallback' } : undefined,
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    console.error('❌ Error in /api/cache/status:', error);
    return NextResponse.json(
      { 
        success: false,
        error: 'Internal server error', 
        details: error instanceof Error ? error.message : 'Unknown error',
        timestamp: new Date().toISOString()
      },
      { status: 500 }
    );
  }
} 