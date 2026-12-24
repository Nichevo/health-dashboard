import { useEffect, useState } from 'preact/hooks';
import type { PhoneNote } from '../../server/phone';
import { phoneStands } from '../calc/status';
import { formatShort, todayIso } from '../data/dates';
import { connectLink, forgetPhone, keepPhoneKey, opens, tidyHalf, waitingKey, type PhoneKey } from '../data/phoneKey';
import { useApp } from '../state';
import { AskFirst, said, when } from './databaseParts';

// Settings › Your own database: the Android app. Its widgets, tiles and
// reminders get a key of their own once, and after that this shows whether they
// get the same from both places.

interface CardProps { phone: PhoneNote | null; own: boolean; onChange: () => Promise<unknown> }

const PILLS = { new: ['', 'Not connected'], waiting: ['', 'One step left'], quiet: ['warn', 'Not heard from'], off: ['warn', 'Not the same'], fine: ['good', 'Fine'] } as const;

export function PhoneCard({ phone, own, onChange }: CardProps) {
  const how = !phone ? 'new' : phone.waiting || !phone.seen ? 'waiting' : phoneStands(phone, todayIso(), own);
  const [colour, label] = PILLS[how];
  return (
    <div class="card stack">
      <div class="card-title">
        <h2>Your phone</h2>
        <span class={`status-pill ${colour}`}>{label}</span>
      </div>
      {how === 'new' && <div class="small">The widgets, tiles and reminders of the Android app {own ? 'can\'t reach your database yet' : 'only use your sheet so far'}. Connect them once: {own ? 'then they save in it' : 'then they save in both'}, and your phone tells you when a morning run of healthsync goes wrong. They get a key of their own, which opens nothing but what they show and save.</div>}
      {how === 'waiting' ? <Waiting key={phone?.at} onChange={onChange} /> : phone?.seen && <Connected phone={{ ...phone, seen: phone.seen }} own={own} />}
      <details>
        <summary class="small">{how === 'new' ? 'Connect it, on any device' : how === 'waiting' ? 'The steps, and another key' : 'Give it another key, for a new phone'}</summary>
        <Steps onChange={onChange} />
      </details>
      {phone && how !== 'waiting' && (
        <Disconnect own={own} onChange={onChange} />
      )}
    </div>
  );
}

/** What to do once in Cloudflare, and where the key goes. */
function Steps({ onChange }: Pick<CardProps, 'onChange'>) {
  const { toast } = useApp();
  const [key, setKey] = useState<PhoneKey>({ id: '', secret: '' });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await keepPhoneKey(key);
      setKey({ id: '', secret: '' });
      await onChange();
    } catch (e) {
      toast(said(e));
    }
    setBusy(false);
  };
  const half = (of: keyof PhoneKey, label: string) => (
    <label class="field">{label}<input type="text" value={key[of]} autocomplete="off" autocapitalize="off" spellcheck={false} onInput={(e) => setKey((k) => ({ ...k, [of]: tidyHalf(e.currentTarget.value) }))} /></label>
  );
  return (
    <div class="stack" style={{ marginTop: '6px' }}>
      <ol class="small" style={{ margin: 0, paddingLeft: '20px' }}>
        <li>On your phone, install the newest version of the Android app over the one you have.</li>
        <li>Open <a href="https://one.dash.cloudflare.com/?to=/:account/access/service-auth/service-tokens" target="_blank" rel="noreferrer">Service Tokens in Cloudflare</a> (Zero Trust, Access controls, Service credentials) and choose <b>Create Service Token</b>. Name it <b>phone</b> and generate it. Leave that page open, because it shows the secret only once.</li>
        <li>In another tab, open <b>Applications</b> under Access controls and edit this dashboard. Add a new policy: name it <b>phone</b>, with the action <b>Service Auth</b>, and Include, Service Token, phone. Save the policy, then the application. Leave the other policies as they are.</li>
        <li>Copy the Client ID and the Client Secret of step 2 into these two boxes.</li>
      </ol>
      {half('id', 'Client ID')}
      {half('secret', 'Client Secret')}
      <button class="btn primary" onClick={() => void save()} disabled={busy || !key.id || !key.secret}>{busy ? 'Saving…' : 'Save the key'}</button>
    </div>
  );
}

/** There's a key, and the phone hasn't got it. It's tried out from here, so that a slip in Cloudflare shows before you take your phone. */
function Waiting({ onChange }: Pick<CardProps, 'onChange'>) {
  const [works, setWorks] = useState<boolean | string>();
  const tryIt = async () => {
    setWorks(undefined);
    try {
      const key = await waitingKey();
      if (key) setWorks(await opens(key));
      else await onChange();
    } catch (e) {
      setWorks(said(e));
    }
  };
  useEffect(() => {
    void tryIt();
    // Back from the Android app, which has it now.
    const seen = () => { if (document.visibilityState === 'visible') void onChange(); };
    document.addEventListener('visibilitychange', seen);
    return () => document.removeEventListener('visibilitychange', seen);
  }, []);
  if (works === undefined) return <div class="small muted" role="status">Trying the key…</div>;
  if (works !== true) {
    return (
      <>
        <div class="alert" role="alert">
          <b>{works ? 'The key couldn\'t be tried' : 'Cloudflare doesn\'t let this key in yet'}</b>
          <p>{works || 'Look at step 3 below: the policy needs the action Service Auth, and the application has to be saved after it. That can take a minute to work. If it\'s all there, copy both halves of the key again.'}</p>
        </div>
        <button class="btn" onClick={() => void tryIt()}>Try again</button>
      </>
    );
  }
  return isAndroid() ? <ConnectAndroid /> : <div class="small" role="status"><b>The key works. Now open this page on your phone, and tap Connect Android app there.</b></div>;
}

function Connected({ phone: { seen, check }, own }: { phone: PhoneNote & { seen: NonNullable<PhoneNote['seen']> }; own: boolean }) {
  return (
    <>
      <div class="small">
        <b>It last asked {when(seen.at)}, with version {seen.app}.</b>
        {!own && ` ${!check ? 'Once a day, after midday, it looks whether the widgets would show the same from both. It hasn\'t done that yet.'
          : check.off.length ? `On ${formatShort(check.day)} these weren't the same from both: ${check.off.join(', ')}.`
          : `What the widgets show was the same from both on ${formatShort(check.day)}${check.since && check.since !== check.day ? `, and every day since ${formatShort(check.since)}` : ''}.`}`}
      </div>
      {!own && !!check?.off.length && <div class="small">What your sheet has is what the widgets use, so nothing goes wrong. It has to be the same before the database can take over.</div>}
      <div class="small muted">{own ? 'The widgets, tiles and reminders use your database.' : 'The widgets, tiles and reminders go by your sheet, and save in both.'} {seen.shows ? 'Your phone tells you when a morning run of healthsync goes wrong, so that no longer comes by email.' : 'The Android app may not show notifications, so a morning run of healthsync that goes wrong still comes by email. You can allow them under Reminders in that app.'}</div>
    </>
  );
}

function Disconnect({ own, onChange }: Pick<CardProps, 'own' | 'onChange'>) {
  const { toast } = useApp();
  return (
    <div class="row wrap">
      <AskFirst
        label="Disconnect it" yes="Yes, disconnect it" onYes={() => void forgetPhone().catch((e) => toast(said(e))).then(onChange)}
        about={`The widgets, tiles and reminders ${own ? 'stop working until you connect them again' : 'go on with your sheet alone'}. You can delete the service token in Cloudflare after that.`}
      />
    </div>
  );
}

const isAndroid = () => /android/i.test(navigator.userAgent);

/** On an Android phone: hands this dashboard's address and sheet to the Android app, and the key that's there for it. */
export function ConnectAndroid() {
  const { config } = useApp();
  const [key, setKey] = useState<PhoneKey | null>();
  useEffect(() => { waitingKey().then(setKey, () => setKey(null)); }, []);
  if (!config.healthSheetId || !isAndroid()) return null;
  return (
    <div class="stack" style={{ gap: '6px' }}>
      {key === undefined ? <button class="btn primary" disabled>Connect Android app</button> : <a class="btn primary" href={connectLink(location.host, config.healthSheetId, key)}>Connect Android app</a>}
      <div class="small muted">For the home-screen widgets and pull-down tiles. Install the Health Android app first; this sends it your dashboard's address and sheet{key ? ', and the key you made for it' : ', nothing else'}.</div>
    </div>
  );
}
