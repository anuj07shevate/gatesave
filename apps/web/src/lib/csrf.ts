export function verifySameOriginCsrf(req: Request): boolean {
  if (req.headers.get('x-gatesave-csrf') !== '1') {
    return false;
  }

  const host = (req.headers.get('x-forwarded-host') ?? req.headers.get('host') ?? '').toLowerCase();
  const origin = req.headers.get('origin');
  if (origin) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      if (!host || originHost !== host) return false;
    } catch {
      return false;
    }
  } else {
    const referer = req.headers.get('referer');
    if (referer) {
      try {
        const refHost = new URL(referer).host.toLowerCase();
        if (!host || refHost !== host) return false;
      } catch {
        return false;
      }
    }
  }

  return true;
}
