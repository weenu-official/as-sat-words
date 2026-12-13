// A's SAT Words: deployment settings. Leave supabaseUrl empty to run in local demo mode.
window.AS_CONFIG = {
  supabaseUrl: "https://hlwqsddmuoxmhvhoqrwo.supabase.co",
  supabaseAnonKey: "sb_publishable_uSjRP0MfZAMjJq12fYo_7g_3nVjldnz", // publishable (public) key

  // product measurement (screens, first-run steps, survey). Turn on only after the privacy policy update is posted.
  // web push (VAPID) public key; the private key is a Supabase secret. Empty = phone notifications hidden.
  vapidPublicKey: "BGmSGfo91D5rKWasEuSXuREzGKeYGri0QV83jOIfKjTRaJ-TFs9hFnJmq_eRGPO-D-8wSmxq9PxUEmSAk9lwHpU",

  metricsEnabled: true,
  metricsFrom: "2026-12-05T00:00:00+09:00",   // privacy policy update takes effect; nothing is recorded before this

  paddleEnv: "sandbox",       // "sandbox" while testing, "production" when live
  paddleClientToken: "test_963cc0b8697690ae5efdb3e4198", // Paddle > Developer tools > Authentication > client-side token
  priceProgram: "pri_01m3sgvynzp2t918q4355ayk6m",         // pri_... (1-year program with a 90-day study plan; add a KRW price override in Paddle)
  priceAdvanced: "pri_01m9pf1aymsrhbers4n4mrj3ee",          // pri_... (Advanced 450 add-on: all 1,100 words, +1 year)
  priceBundle: "pri_01m9pf4s90r9w38vgxd81kq6cv",            // pri_... (1,100-word bundle: 2 years)
  priceExtension: "pri_01m3sh040y3hqvn21pp4bfytbg",         // pri_... (old 30-day extension: no longer sold; kept for old payments)

  // Labels shown in the app. Paddle checkout always shows the exact local price and tax.
  displayPrices: {
    en: { program: "$29 launch price (reg. $39)", advanced: "$29", bundle: "$59" },
    ko: { program: "39,000원 출시가 (정가 49,000원)", advanced: "39,000원", bundle: "79,000원" }
  }
};
