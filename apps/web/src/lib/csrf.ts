export function verifySameOriginCsrf(req: Request): boolean {
  if (req.headers.get('x-gatesave-csrf') !== '1') {
    return false;
  }

  const host = req.headers.get('host')?.toLowerCase() ?? '';
  const forwardedHost = req.headers.get('x-forwarded-host')?.toLowerCase() ?? '';
  const matchesHost = (candidate: string) => {
    if (!candidate) return false;
    if (host && candidate === host) return true;
    if (process.env.NODE_ENV === 'production' && forwardedHost && candidate === forwardedHost) {
      return true;
    }
    return false;
  };

  const origin = req.headers.get('origin');
  if (origin) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      return matchesHost(originHost);
    } catch {
      return false;
    }
  }

  const referer = req.headers.get('referer');
  if (referer) {
    try {
      const refHost = new URL(referer).host.toLowerCase();
      return matchesHost(refHost);
    } catch {
      return false;
    }
  }

  return true;
}

export function verifyOptionalSameOrigin(req: Request): boolean {
  const origin = req.headers.get('origin');
  if (!origin) return true;
  const host = req.headers.get('host')?.toLowerCase() ?? '';
  const forwardedHost = req.headers.get('x-forwarded-host')?.toLowerCase() ?? '';
  try {
    const originHost = new URL(origin).host.toLowerCase();
    if (host && originHost === host) return true;
    if (process.env.NODE_ENV === 'production' && forwardedHost && originHost === forwardedHost) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}
