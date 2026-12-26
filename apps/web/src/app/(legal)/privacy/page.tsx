export const metadata = { title: 'Privacy' };

export default function Privacy() {
  return (
    <>
      <h1>Privacy, plainly.</h1>
      <p>This summary describes how the SceneAi service handles your data. It must be reviewed by counsel for each launch market before going live.</p>
      <h2>What we store</h2>
      <ul>
        <li>Account details: email, username, display name, password hash (never the password itself). If you sign in with Telegram, an email and a password are optional.</li>
        <li>Your preferences: clubs, rivals, language, humour style, notification settings.</li>
        <li>What you create and post, and the AI generations you request.</li>
        <li>Billing records: plan, credit ledger and payment status. Card or mobile-money details are handled by the payment provider, not stored by us.</li>
        <li>Security logs: sign-ins, important account changes and moderation actions.</li>
      </ul>
      <h2>Making a video without an account</h2>
      <p>You can make one short video before signing up. We keep what you write and upload for it, the clubs you pick and the finished video, together with a temporary, nameless record that a cookie in your browser points to. When you sign up or sign in, the video moves to your account. If you do neither, we delete it all after 7 days. Your unfinished idea is also kept in your own browser for a day. We count videos made from each network address to stop abuse.</p>
      <h2>Signing in with Telegram</h2>
      <p>If you continue with Telegram, Telegram tells us your Telegram user number, name and username, and nothing else: we do not ask for your phone number, contacts or chats, and we do not copy your profile picture. We use them to recognise you and, if you want messages, to write to you. Only you can see them, in Settings; other fans see the name and username you choose here. If messages are on, our bot sends you your SceneAi news, which passes through Telegram. Turn them off at any time in Settings → Telegram. Disconnecting Telegram or deleting your account deletes these details.</p>
      <h2>AI providers</h2>
      <p>To generate content, the prompts you write and the clubs/match context you choose are sent to the AI providers configured for the service. Uploaded images are stripped of location and camera metadata before storage.</p>
      <p>If you rate a script the AI wrote for you, we keep your answer and use it to choose better AI models. Our team sees only how many fans liked the scripts of each AI, and why others did not. Tap the same answer again to take it back; it is also deleted with your account.</p>
      <h2>Your own videos</h2>
      <p>For a clip mashup we keep a copy of each video you upload or record, without its location and camera details, for as long as the mashup exists. The file you sent is deleted once the copy is made. Only you can see the videos; other people see the finished mashup if you post it. Where SceneAi has an AI look at videos, a few small pictures from each moment and the video’s title go to the AI service; where it has speech written down, the sound goes to the service that does that. We use them to describe what happens, never to recognise anyone by their face or voice. Remove a video, or delete the mashup, and its files are deleted.</p>
      <h2>Posting elsewhere, and YouTube</h2>
      <p>
        We keep the words and the thumbnail you prepare for a video, which platform you took the file for and when, and the links of posts you add. Only you can see them, and SceneAi never posts to another platform for you. When you add a YouTube link, its public title, channel and picture, and where the service is set up for it the video’s length and its views, likes and comments, come from YouTube API Services. So do the results when you search YouTube in “Find videos”. We ask with the video’s id or the words you search for, never with anything about you, don’t keep your searches, only how many you made in a day, and delete what YouTube told us within 30 days unless it is read again. Google’s part is in the{' '}
        <a href="https://www.google.com/policies/privacy" target="_blank" rel="noopener noreferrer">
          Google Privacy Policy
        </a>
        . Removing the link, the video or your account deletes all this.
      </p>
      <h2>Your saved voice</h2>
      <p>If you choose to save your voice (Settings → My voice), your two recordings and your name are sent to the voice service configured for SceneAi, which makes an AI copy of your voice. It is used only to speak your own scripts, and videos that use it are labelled. We delete the reading sample as soon as the copy is made, and keep the recording of you agreeing while the voice exists. Deleting your voice, or your account, deletes the recordings at once and tells the voice service to delete its copy.</p>
      <h2>Your cartoon fan</h2>
      <p>If you design a fan (My fan), we keep your choices: skin tone, hair, clothes, headwear and the rest. They describe a cartoon, not you, and no photo is involved. Other people see it only where you put it: in videos you share, in a friend’s video you say yes to and, if you choose it, your profile picture.</p>
      <p>In a prediction league, the other members see your name, your points and, once a match has started, your guess for it. Anyone with the league’s link can see its name, how many are in it and who runs it. If you come last in a week, another member may make a joking video with your name, your points and a guess of yours, and post it. You can switch that off for each league in its settings; videos already posted stay until their author, or a moderator after a report, removes them. Leaving a league takes your guesses out of its tables, and deleting your account deletes them.</p>
      <p>If you invite a friend to play the rival in a video, anyone with the link can see your name, how your fan looks and the video’s words until someone says yes, you withdraw it or it runs out after 14 days. If you say yes to a friend’s invitation, they see your fan’s design in that video, and your name is shown with the video when they post it. You can leave at any time: your name goes and new versions are made without your fan, but copies already made or posted still show it. Your saved voice is never used in a friend’s video.</p>
      <h2>Your controls</h2>
      <ul>
        <li>Change or delete your cartoon fan at any time from Settings → My fan. Deleting it also takes it out of friends’ videos; you can leave a single one from the same page.</li>
        <li>Turn Telegram messages on or off, or disconnect Telegram, from Settings → Telegram.</li>
        <li>Delete your saved voice at any time from Settings → My voice.</li>
        <li>Download a copy of your data from Settings → Privacy.</li>
        <li>Make your profile visible to followers only, and hide your club from your profile.</li>
        <li>Delete your account from Settings. Your profile is anonymised and your posts, creations and media are removed; payment and credit records are retained only as required for accounting.</li>
      </ul>
    </>
  );
}
