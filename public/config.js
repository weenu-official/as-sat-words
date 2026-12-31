// A's Saturday: deployment settings. Leave supabaseUrl empty to run in local demo mode.
window.AS_CONFIG = {
  supabaseUrl: "https://hlwqsddmuoxmhvhoqrwo.supabase.co",
  supabaseAnonKey: "sb_publishable_uSjRP0MfZAMjJq12fYo_7g_3nVjldnz", // publishable (public) key

  // product measurement (screens, first-run steps, survey). Turn on only after the privacy policy update is posted.
  // web push (VAPID) public key; the private key is a Supabase secret. Empty = phone notifications hidden.
  vapidPublicKey: "BGmSGfo91D5rKWasEuSXuREzGKeYGri0QV83jOIfKjTRaJ-TFs9hFnJmq_eRGPO-D-8wSmxq9PxUEmSAk9lwHpU",

  metricsEnabled: true,
  metricsFrom: "2026-12-05T00:00:00+09:00",   // privacy policy update takes effect; nothing is recorded before this
  guardianFrom: "2026-12-29T00:00:00+09:00",   // guardian accounts: owner chose to open them on the posting day (terms re-posted effective 2026-12-29)
  pinFreeFrom: "2027-01-07T00:00:00+09:00",    // parent PIN removed: terms and privacy posted 2026-12-31, effective 2027-01-07 (7-day notice)

  paddleEnv: "production",    // live since the 2026-12 cutover ("sandbox" for testing)
  paddleClientToken: "live_96ed188e862dc60d5e2224c0c05", // Paddle > Developer tools > Authentication > client-side token
  priceProgram: "pri_01m3tdc83rxaf13ma9dnqvgzka",         // pri_... (1-year program with a 90-day study plan; add a KRW price override in Paddle)
  priceAdvanced: "pri_01m9ph1d1h9dz4krk2bhvdd96c",          // pri_... (Advanced 450 add-on: all 1,100 words, +1 year)
  priceBundle: "pri_01m9ph474m546n7ejsf12xv91v",            // pri_... (1,100-word bundle: 2 years)
  priceExtension: "pri_01m3tdensf5qhzd770thq1vwgs",         // pri_... (old 30-day extension: no longer sold; kept for old payments)

  // iPhone / Android apps: in-app purchase through RevenueCat (public SDK keys, safe to ship). Empty key = buying is off in that app.
  // Product ids must match App Store Connect and Google Play Console, and the RC_PRODUCT_* secrets of revenuecat-webhook.
  // App Store / Google Play reviewers can't receive the email code. This one account signs in with a
  // password instead; the owner creates it in Supabase (Authentication > Add user) and gives the
  // password only to Apple and Google in the review notes. Not a secret by itself.
  reviewEmail: "appreview@weenu.com",
  iap: { appleKey: "", googleKey: "goog_IJOlucOJHEwUYFDdYvzIVbOhSrB", products: { program: "asat_program_1y", advanced: "asat_advanced_1y", bundle: "asat_bundle_2y" } },

  // Labels shown in the app. Paddle checkout always shows the exact local price and tax.
  displayPrices: {
    en: { program: "$29 launch price (reg. $39)", advanced: "$29", bundle: "$59" },
    ko: { program: "39,000원 출시가 (정가 49,000원)", advanced: "39,000원", bundle: "79,000원" }
  }
};
