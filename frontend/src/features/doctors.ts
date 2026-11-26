import { useEffect, useState } from 'react';
import { medicos } from '../api/endpoints';
import { ApiError } from '../api/http';
import type { Doctor } from '../api/types';

// Appointments carry only a doctorId; profiles come from Médicos (MySQL,
// works even when the search index is down). Cached for the page's life.
const cache = new Map<string, Promise<Doctor | null>>();

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// A burst of profile lookups can trip the gateway's rate limit (429). That is
// transient, so wait (honouring Retry-After) and try again before giving up.
async function fetchDoctor(id: string): Promise<Doctor> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await medicos.doctor(id);
    } catch (err) {
      if (!(err instanceof ApiError) || err.status !== 429 || attempt >= 3) throw err;
      await sleep(Math.min((err.retryAfterSeconds ?? attempt + 1) * 1000, 5000));
    }
  }
}

export function loadDoctor(id: string): Promise<Doctor | null> {
  let hit = cache.get(id);
  if (!hit) {
    hit = fetchDoctor(id).catch(() => {
      cache.delete(id);
      return null;
    });
    cache.set(id, hit);
  }
  return hit;
}

export function useDoctors(ids: string[]): Record<string, Doctor | null> {
  const [byId, setById] = useState<Record<string, Doctor | null>>({});
  const key = [...new Set(ids)].sort().join(',');
  useEffect(() => {
    let alive = true;
    const unique = key ? key.split(',') : [];
    Promise.all(unique.map(async (id) => [id, await loadDoctor(id)] as const)).then((pairs) => {
      if (alive) setById(Object.fromEntries(pairs));
    });
    return () => {
      alive = false;
    };
  }, [key]);
  return byId;
}

export const doctorLabel = (doctor: Doctor | null | undefined, fallbackId: string) => doctor?.fullName ?? fallbackId;
