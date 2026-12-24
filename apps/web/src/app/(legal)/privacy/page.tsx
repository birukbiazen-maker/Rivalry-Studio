export const metadata = { title: 'Privacy' };

export default function Privacy() {
  return (
    <>
      <h1>Privacy, plainly.</h1>
      <p>This summary describes how the SceneAi service handles your data. It must be reviewed by counsel for each launch market before going live.</p>
      <h2>What we store</h2>
      <ul>
        <li>Account details: email, username, display name, password hash (never the password itself).</li>
        <li>Your preferences: clubs, rivals, language, humour style, notification settings.</li>
        <li>What you create and post, and the AI generations you request.</li>
        <li>Billing records: plan, credit ledger and payment status. Card or mobile-money details are handled by the payment provider, not stored by us.</li>
        <li>Security logs: sign-ins, important account changes and moderation actions.</li>
      </ul>
      <h2>AI providers</h2>
      <p>To generate content, the prompts you write and the clubs/match context you choose are sent to the AI providers configured for the service. Uploaded images are stripped of location and camera metadata before storage.</p>
      <h2>Your saved voice</h2>
      <p>If you choose to save your voice (Settings → My voice), your two recordings and your name are sent to the voice service configured for SceneAi, which makes an AI copy of your voice. It is used only to speak your own scripts, and videos that use it are labelled. We delete the reading sample as soon as the copy is made, and keep the recording of you agreeing while the voice exists. Deleting your voice, or your account, deletes the recordings at once and tells the voice service to delete its copy.</p>
      <h2>Your cartoon fan</h2>
      <p>If you design a fan (My fan), we keep your choices: skin tone, hair, clothes, headwear and the rest. They describe a cartoon, not you, and no photo is involved. The design is only sent to you. Other people see it where you put it: in videos you share and, if you choose it, your profile picture.</p>
      <h2>Your controls</h2>
      <ul>
        <li>Change or delete your cartoon fan at any time from Settings → My fan.</li>
        <li>Delete your saved voice at any time from Settings → My voice.</li>
        <li>Download a copy of your data from Settings → Privacy.</li>
        <li>Make your profile visible to followers only, and hide your club from your profile.</li>
        <li>Delete your account from Settings. Your profile is anonymised and your posts, creations and media are removed; payment and credit records are retained only as required for accounting.</li>
      </ul>
    </>
  );
}
