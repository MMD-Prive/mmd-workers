// Unmodified input rules from #3515, aaa93df2518a82421cd177adedbc865058c24af3.
export const CURATED_BOOKING_URL = 'https://www.mmdbkk.com/profiles#profiles';
export const SIGIL_BOOKING_URL = 'https://sigil.mmdbkk.com/sigil/booking?scope=private&mode=search';
export const RUNTIME_PATCHES = [
  {
    // Production /api/member/app/* never names the world; the LIFF profile does,
    // and only says SĪGIL when the canonical member account verifies it. Anything
    // else resolved is Curated (the same rule the live Home uses).
    file: 'next-runtime.js',
    find: `        load('membership', () => B.provider.getMembership()),
      ]);
    }`,
    replace: `        load('membership', () => B.provider.getMembership()),
      ]);
      let verifiedWorld = 'public';
      try {
        const res = await fetch('/member/api/liff/profile', {credentials:'same-origin',cache:'no-store',redirect:'error',headers:{accept:'application/json'}});
        const body = res.ok ? await res.json() : null;
        if (res.headers.get('x-mmd-brand-authority') === 'canonical_member_account_v1' && body?.ok === true && body?.data?.brand_audience === 'sigil') verifiedWorld = 'sigil';
      } catch {}
      const read = rt.membership?.data;
      if (read && !['public', 'sigil'].includes(read.brandAudience) && B.isMembershipResolved(read)) read.brandAudience = verifiedWorld;
    }`,
  },
  {
    // Members book on the live booking pages, by the verified world (owner, 10 Dec):
    // Curated starts from the public profiles catalog, SĪGIL from the private booking
    // (the same targets Kenji uses). Staging keeps its own QA booking.
    file: 'next-runtime.js',
    find: `    if (isCustomerApp || isIsolatedQa) return w === 'sigil' ? '/sigil/booking' : '/booking';`,
    // SĪGIL booking is for current members only (standard / premium / vip / black card);
    // the booking backend also enforces tier and model visibility. A SĪGIL member
    // whose membership is not granted goes to the membership page to renew instead.
    replace: `    if (isCustomerApp) return rt.brand !== 'sigil' ? '${CURATED_BOOKING_URL}'
      : rt.membership?.data?.access === 'granted' ? '${SIGIL_BOOKING_URL}' : location.pathname + '?view=membership&world=sigil';
    if (isIsolatedQa) return w === 'sigil' ? '/sigil/booking' : '/booking';`,
  },
  {
    // Member-facing fixes from the owner's preview review (overlay/vfinal-production.js).
    file: 'index.live.html',
    find: '<script src="next-intro.js" defer></script>',
    replace: '<script src="next-intro.js" defer></script><link rel="stylesheet" href="vfinal-production.css"><script src="vfinal-production.js" defer></script>',
  },
];
